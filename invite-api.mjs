const inviteDay = 24 * 60 * 60 * 1000;
const attemptWindow = 20 * 60 * 1000;
const maxFailures = 5;

function randomInviteCode() {
 const possibleCodes = 100_000_000;
 const limit = Math.floor(2 ** 32 / possibleCodes) * possibleCodes;
 const random = new Uint32Array(1);
 do {
  crypto.getRandomValues(random);
 } while (random[0] >= limit);
 return String(random[0] % possibleCodes).padStart(8, '0');
}

function normalizedActivationCode(raw) {
 const text = typeof raw === 'string' ? raw.trim() : '';
 const digits = text
  .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
  .replace(/[\s-]/g, '');
 return /^\d{8}$/.test(digits) ? digits : text;
}

async function numericInviteKey(email) {
 return 'numeric-invite/' + await hash(email);
}

function inviteCodeHash(env, email, code) {
 return hash(JSON.stringify(['teacher-invite', env.ADMIN_CODE_HASH ?? '', email, code]));
}

async function makeStaffInvite(request, env) {
 const data = await request.json();
 const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
  return json({error:'יש להזין כתובת דוא״ל תקינה'},400);
 }
 const role = data.role ?? 'teacher';
 if (!staffRoles.includes(role)) return json({error:'בקשה לא תקינה'},400);

 const code = randomInviteCode();
 await save(env.BUCKET, await numericInviteKey(email), {
  role,
  digest: await inviteCodeHash(env, email, code),
  expires: Date.now() + 7 * inviteDay,
  failures: 0,
  windowStarted: 0
 });
 return json({code});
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
  if (invite.used || invite.expires <= now) return invalidInvite();
  const inWindow = now - invite.windowStarted < attemptWindow;
  const failures = inWindow ? invite.failures : 0;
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
 if (/^\d{8}$/.test(code)) return redeemNumericInvite(env, user, email, code);

 // Codes issued before the change continue to work until they expire.
 const legacyKey = 'invite/' + digest;
 const invite = await read(bucket, legacyKey);
 if (!invite || invite.email !== email || invite.expires <= Date.now()) return invalidInvite();
 await save(bucket, 'staff/' + user, {email, role:invite.role ?? 'teacher'});
 await bucket.delete(legacyKey);
 return json({ok:true});
}
