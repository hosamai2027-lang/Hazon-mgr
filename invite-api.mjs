const inviteDay = 24 * 60 * 60 * 1000;
const attemptWindow = 20 * 60 * 1000;
const maxFailures = 5;

function randomInviteCode() {
 const possibleCodes = 1_000_000;
 const limit = Math.floor(2 ** 32 / possibleCodes) * possibleCodes;
 const random = new Uint32Array(1);
 do {
  crypto.getRandomValues(random);
 } while (random[0] >= limit);
 return String(random[0] % possibleCodes).padStart(6, '0');
}

function normalizedActivationCode(raw) {
 const text = typeof raw === 'string' ? raw.trim() : '';
 const digits = text
  .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
  .replace(/[\s-]/g, '');
 return /^(?:\d{6}|\d{8})$/.test(digits) ? digits : text;
}

async function numericInviteKey(email) {
 return 'numeric-invite/' + await hash(email);
}

function inviteCodeHash(env, email, code) {
 return hash(JSON.stringify(['teacher-invite', env.ADMIN_CODE_HASH ?? '', email, code]));
}

function emailInvitesConfigured(env) {
 return Boolean(env.RESEND_API_KEY && env.STAFF_EMAIL_FROM);
}

async function sendStaffEmail(env, recipient, subject, text, deliveryId) {
 const mail = await fetch('https://api.resend.com/emails', {
  method: 'POST',
  headers: {
   Authorization: 'Bearer ' + env.RESEND_API_KEY,
   'Content-Type': 'application/json',
   'Idempotency-Key': deliveryId
  },
  body: JSON.stringify({
   from: env.STAFF_EMAIL_FROM,
   to: [recipient],
   subject,
   text
  }),
  signal: AbortSignal.timeout(8000)
 });
 if (!mail.ok) throw new Error('Email submission failed');
}

async function sendStaffInviteEmail(env, recipient, code, entry, deliveryId) {
 await sendStaffEmail(env, recipient, 'קוד כניסה אישי לצוות מפתן חזון', [
    'שלום,',
    '',
    'קוד ההפעלה האישי שלך לאתר מפתן חזון הוא ' + code,
    'פתחו את הקישור והיכנסו באמצעות כתובת הדוא״ל שאליה נשלחה ההודעה.',
    entry,
    'הקוד חד־פעמי ותקף לשבעה ימים. אין להעביר אותו.',
    '',
    'رمز التفعيل الشخصي لموقع مدرسه المفتان حزور هو ' + code,
    'افتحوا الرابط وسجّلوا الدخول بعنوان البريد الإلكتروني الذي وصلته الرسالة.',
    entry,
    'الرمز للاستخدام مرة واحدة، وهو صالح لمدة سبعة أيام. لا تشاركوه.'
 ].join('\n'), 'staff-invite/' + deliveryId);
}

function normalizedStaffEmail(value) {
 const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
 return email.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ? email : '';
}

async function makeStaffInvite(request, env) {
 const data = await request.json();
 const email = normalizedStaffEmail(data.email);
 if (!email) {
  return json({error:'יש להזין כתובת דוא״ל תקינה'},400);
 }
 const role = data.role ?? 'teacher';
 if (!staffRoles.includes(role)) return json({error:'בקשה לא תקינה'},400);

 const sendEmail = data.sendEmail === true;
 if (sendEmail && !emailInvitesConfigured(env)) {
  return json({error:'שליחת מייל אוטומטית עדיין אינה מחוברת.'},503);
 }
 const bucket = env.BUCKET;
 const key = await numericInviteKey(email);
 const previous = await bucket.get(key);
 const previousInvite = previous ? await previous.json() : null;
 const deliveryInProgress = () => json({error:'יש להמתין לסיום שליחת הקוד ולנסות שוב.'},409);
 const now = Date.now();
 if (previousInvite?.sendingSince && now - previousInvite.sendingSince < 30_000) {
  return deliveryInProgress();
 }
 const code = randomInviteCode();
 const invite = {
  role,
  digest: await inviteCodeHash(env, email, code),
  expires: now + 7 * inviteDay,
  codeLength: 6,
  failures: 0,
  windowStarted: 0
 };
 const saved = await bucket.put(key, JSON.stringify(sendEmail ? {...invite, sendingSince: now} : invite), {
  onlyIf: previous ? {etagMatches: previous.etag} : {etagDoesNotMatch:'*'}
 });
 if (!saved) return deliveryInProgress();
 if (!sendEmail) return json({code});

 try {
  const entry = new URL('/?section=staff', request.url).href;
  await sendStaffInviteEmail(env, email, code, entry, crypto.randomUUID());
 } catch {
  await bucket.put(key, JSON.stringify(previousInvite ?? {...invite, expires: 0}), {
   onlyIf: {etagMatches: saved.etag}
  });
  return json({error:'שליחת הקוד למייל נכשלה. אפשר לנסות שוב.'},502);
 }
 const active = await bucket.put(key, JSON.stringify(invite), {onlyIf:{etagMatches:saved.etag}});
 if (!active) return deliveryInProgress();
 return json({emailSubmitted:true});
}

function invalidInvite() {
 return json({error:'הקוד אינו תקף לחשבון זה'},403);
}

function tooManyInviteAttempts() {
 return json({error:'יותר מדי ניסיונות. אפשר לנסות שוב בעוד כמה דקות.'},429);
}

async function redeemNumericInvite(env, user, email, code) {
 const bucket = env.BUCKET;
 const key = await numericInviteKey(email);
 const digest = await inviteCodeHash(env, email, code);
 // Keep the attempt counter and redemption in the same conditional R2 update.
 for (let attempt = 0; attempt < 4; attempt++) {
  const object = await bucket.get(key);
  if (!object) return invalidInvite();
  const invite = await object.json();
  const now = Date.now();
  if (invite.used || invite.sendingSince || invite.expires <= now) return invalidInvite();
  if (invite.codeLength === 6 && invite.failures >= maxFailures) {
   return json({error:'הקוד נחסם אחרי כמה ניסיונות. בקשו ממנהל האתר קוד חדש.'},429);
  }
  const inWindow = now - invite.windowStarted < attemptWindow;
  const failures = invite.codeLength === 6 || inWindow ? invite.failures : 0;
  if (failures >= maxFailures) return tooManyInviteAttempts();

  const matches = digest === invite.digest;
  const updated = matches
   ? {...invite, used:true}
   : {...invite, failures:failures + 1, windowStarted:inWindow ? invite.windowStarted : now};
  const result = await bucket.put(key, JSON.stringify(updated), {onlyIf:{etagMatches:object.etag}});
  if (!result) continue;
  if (!matches) return invalidInvite();
  try {
   await save(bucket, 'staff/' + user, {email, role:invite.role});
  } catch (error) {
   await bucket.put(key, JSON.stringify(invite), {onlyIf:{etagMatches:result.etag}}).catch(() => {});
   throw error;
  }
  return json({ok:true});
 }
 return tooManyInviteAttempts();
}

async function activateStaff(request, env, user, email, admin) {
 const bucket = env.BUCKET;
 const data = await request.json();
 const code = normalizedActivationCode(data.code);
 if (!code || code.length > 64) return invalidInvite();
 const digest = await hash(code);
 if (!admin && env.ADMIN_CODE_HASH && digest === env.ADMIN_CODE_HASH) {
  const claimed = await bucket.put('admin', JSON.stringify(user), {onlyIf:{etagDoesNotMatch:'*'}});
  return claimed ? json({ok:true}) : json({error:'כבר הוגדר מנהל'},409);
 }
 if (!email) return invalidInvite();
 if (/^(?:\d{6}|\d{8})$/.test(code)) return redeemNumericInvite(env, user, email, code);

 // Codes issued before the change continue to work until they expire.
 const legacyKey = 'invite/' + digest;
 const invite = await read(bucket, legacyKey);
 if (!invite || invite.email !== email || invite.expires <= Date.now()) return invalidInvite();
 await save(bucket, 'staff/' + user, {email, role:invite.role ?? 'teacher'});
 await bucket.delete(legacyKey);
 return json({ok:true});
}
