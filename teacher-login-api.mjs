const teacherCookie = '__Host-school-teacher';
const teacherSessionSeconds = 8 * 60 * 60;
const teacherCodeMinutes = 10;
const teacherRequestWindow = 30 * 60 * 1000;
const teacherEmailNotice = {ok:true};

function teacherEmailLoginEnabled(env) {
 return Boolean(env.TEACHER_EMAIL_FROM && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET &&
  env.GMAIL_REFRESH_TOKEN && env.TEACHER_LOGIN_SECRET?.length >= 32 && teacherEmailAllowlist(env).length);
}

function teacherEmailAllowlist(env) {
 return [...new Set(String(env.TEACHER_EMAIL_ALLOWLIST ?? '').split(/[;,\s]+/)
  .map(normalizedStaffEmail).filter(Boolean))];
}

async function teacherEmailHashAllowlisted(env, emailHash) {
 for (const email of teacherEmailAllowlist(env)) {
  if (await hash(email) === emailHash) return true;
 }
 return false;
}

function base64Text(value) {
 return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
}

async function sendTeacherLoginMail(env, recipient, code) {
 const message = [
  'קוד הכניסה שלך לאתר מפתן חזון הוא ' + code + '.',
  'הקוד תקף ל־10 דקות ולשימוש אחד.',
  '',
  'رمز الدخول إلى موقع مدرسه المفتان حزور هو ' + code + '.',
  'الرمز صالح لمدة عشر دقائق وللاستخدام مرة واحدة.'
 ].join('\r\n');
 return sendSchoolGmail(env,recipient,'קוד כניסה למורים',message);
}

async function sendSchoolGmail(env,recipient,subject,message) {
 const sender = normalizedStaffEmail(env.TEACHER_EMAIL_FROM);
 if (!sender) throw new Error('Missing sender');
 const access = await fetch('https://oauth2.googleapis.com/token', {
  method:'POST',
  body:new URLSearchParams({
   client_id:env.GMAIL_CLIENT_ID, client_secret:env.GMAIL_CLIENT_SECRET,
   refresh_token:env.GMAIL_REFRESH_TOKEN, grant_type:'refresh_token'
  }),
  signal:AbortSignal.timeout(8000)
 });
 if (!access.ok) throw new Error('Gmail authorization failed');
 const {access_token: token} = await access.json();
 if (!token) throw new Error('Gmail authorization failed');
 const mime = [
  'From: ' + sender, 'To: ' + recipient, 'Subject: =?UTF-8?B?' + base64Text(subject) + '?=',
  'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: base64', '', base64Text(message).match(/.{1,76}/g).join('\r\n')
 ].join('\r\n');
 const raw = base64Text(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
 const sent = await fetch('https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(sender) + '/messages/send', {
  method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
  body:JSON.stringify({raw}), signal:AbortSignal.timeout(8000)
 });
 if (!sent.ok) throw new Error('Gmail delivery failed');
}

async function legacyTeacherOwner(bucket, email) {
 const records = await list(bucket, 'staff/');
 for (const record of records) {
  const staff = await read(bucket, record.key);
  if (normalizedStaffEmail(staff?.email) === email && (staff.role ?? 'teacher') === 'teacher') {
   return record.key.slice('staff/'.length);
  }
 }
 return null;
}

async function activeEmailGrant(bucket, approval) {
 if (!approval) return null;
 const staff = await read(bucket, 'staff/' + approval.user);
 if (staff && (staff.role ?? 'teacher') !== 'teacher') return null;
 return hasTeacherAccess(staff ?? approval) ? approval : null;
}
async function teacherEmailApproval(bucket, email, env) {
 if (!teacherEmailAllowlist(env).includes(email)) return null;
 const user = await hash('email-teacher:' + email);
 const staffKey = 'staff/' + user;
 let staff = await read(bucket, staffKey);
 if (!hasTeacherAccess(staff) || (staff.role ?? 'teacher') !== 'teacher') {
  staff = staffGrant(email);
  await save(bucket, staffKey, staff);
 }
 const approval = {user,allowlist:true};
 await save(bucket, 'teacher-email/' + await hash(email), approval);
 return activeEmailGrant(bucket, approval);
}

function bytesAsHex(bytes) {
 return Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
}

const teacherTextEncoder = new TextEncoder();
function teacherOtpKey(env) {
 return crypto.subtle.importKey('raw', teacherTextEncoder.encode(env.TEACHER_LOGIN_SECRET),
  {name:'HMAC',hash:'SHA-256'}, false, ['sign','verify']);
}

function teacherOtpMessage(email, challengeId, code) {
 return teacherTextEncoder.encode(JSON.stringify([email, challengeId, code]));
}

async function requestTeacherCode(env, email) {
 const bucket = env.BUCKET;
 if (!await teacherEmailApproval(bucket, email, env)) return json(teacherEmailNotice);
 const key = 'teacher-otp/' + await hash(email);
 const prior = await bucket.get(key);
 const previous = prior ? await prior.json() : null;
 const now = Date.now();
 const inWindow = previous && now - previous.windowStarted < teacherRequestWindow;
 if (previous?.nextSend > now || (inWindow && previous.sends >= 5)) return json(teacherEmailNotice);
 const code = randomInviteCode();
 const challengeId = crypto.randomUUID();
 const signed = await crypto.subtle.sign('HMAC', await teacherOtpKey(env), teacherOtpMessage(email, challengeId, code));
 const challenge = {
  challengeId, digest:bytesAsHex(new Uint8Array(signed)), sent:false, failures:0,
  expires:now + teacherCodeMinutes * 60_000, nextSend:now + 60_000,
  windowStarted:inWindow ? previous.windowStarted : now, sends:inWindow ? previous.sends + 1 : 1
 };
 const saved = await bucket.put(key, JSON.stringify(challenge), {
  onlyIf:prior ? {etagMatches:prior.etag} : {etagDoesNotMatch:'*'}
 });
 if (!saved) return json(teacherEmailNotice);
 try {
  await sendTeacherLoginMail(env, email, code);
 } catch {
  return json({error:'לא ניתן לשלוח את הקוד כרגע. נסו שוב בעוד דקה.'},502);
 }
 await bucket.put(key, JSON.stringify({...challenge,sent:true}), {onlyIf:{etagMatches:saved.etag}});
 return json(teacherEmailNotice);
}

function teacherSessionReply(token, seconds) {
 const reply = json({ok:true});
 reply.headers.set('Set-Cookie', teacherCookie + '=' + token + '; Path=/; Max-Age=' + seconds +
  '; HttpOnly; Secure; SameSite=Lax');
 return reply;
}

function teacherSessionToken(request) {
 const prefix = teacherCookie + '=';
 const cookie = request.headers.get('Cookie') ?? '';
 const token = cookie.split(';').map(value => value.trim()).find(value => value.startsWith(prefix))?.slice(prefix.length);
 return /^[a-f0-9]{64}$/.test(token ?? '') ? token : '';
}

async function emailTeacherSession(request, env) {
 if (!teacherEmailLoginEnabled(env)) return null;
 const token = teacherSessionToken(request);
 if (!token) return null;
 const key = 'teacher-session/' + await hash(token);
 const session = await read(env.BUCKET, key);
 if (!session) return null;
 if (session.expires <= Date.now()) {
  await env.BUCKET.delete(key);
  return null;
 }
 const approval = await read(env.BUCKET, 'teacher-email/' + session.emailHash);
 const allowed = !approval?.allowlist || await teacherEmailHashAllowlisted(env, session.emailHash);
 return allowed && approval?.user === session.user && await activeEmailGrant(env.BUCKET,approval) ? session.user : null;
}

async function verifyTeacherCode(env, email, code) {
 const expired = () => json({error:'הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.'},403);
 if (!/^\d{6}$/.test(code)) return expired();
 const bucket = env.BUCKET;
 const emailHash = await hash(email);
 const key = 'teacher-otp/' + emailHash;
 const verifier = await teacherOtpKey(env);
 for (let attempt = 0; attempt < 4; attempt++) {
  const object = await bucket.get(key);
  if (!object) return expired();
  const challenge = await object.json();
  if (!challenge.sent || challenge.used || challenge.expires <= Date.now() || challenge.failures >= maxFailures) return expired();
  const digest = Uint8Array.from(challenge.digest.match(/../g), byte => parseInt(byte,16));
  const matches = await crypto.subtle.verify('HMAC', verifier, digest, teacherOtpMessage(email, challenge.challengeId, code));
  const updated = matches ? {...challenge,used:true} : {...challenge,failures:challenge.failures + 1};
  const consumed = await bucket.put(key, JSON.stringify(updated), {onlyIf:{etagMatches:object.etag}});
  if (!consumed) continue;
  if (!matches) return expired();
  const approval = await teacherEmailApproval(bucket, email, env);
  if (!approval) return expired();
  const token = bytesAsHex(crypto.getRandomValues(new Uint8Array(32)));
  try {
   await save(bucket, 'teacher-session/' + await hash(token), {
    user:approval.user,emailHash,expires:Date.now() + teacherSessionSeconds * 1000
   });
  } catch (error) {
   await bucket.put(key, JSON.stringify(challenge), {onlyIf:{etagMatches:consumed.etag}}).catch(() => {});
   throw error;
  }
  return teacherSessionReply(token, teacherSessionSeconds);
 }
 return expired();
}

async function teacherLogin(request, env, path) {
 if (path === '/api/teacher/logout') {
  const token = teacherSessionToken(request);
  if (token) await env.BUCKET.delete('teacher-session/' + await hash(token));
  return teacherSessionReply('', 0);
 }
 if (!teacherEmailLoginEnabled(env)) return json({error:'שליחת הקודים במייל עדיין אינה מחוברת.'},503);
 const data = await request.json().catch(() => null);
 const email = normalizedStaffEmail(data?.email);
 if (!email) return json({error:'יש להזין כתובת דוא״ל תקינה'},400);
 return path === '/api/teacher/request-code'
  ? requestTeacherCode(env, email)
  : verifyTeacherCode(env, email, normalizedActivationCode(data.code));
}
