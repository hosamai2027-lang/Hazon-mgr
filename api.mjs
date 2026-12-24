const classIds = new Set(catalog.classes.map(({ id }) => id));
const wellnessCollection = 'healthy-living';
const gamesCollection = 'thinking-games';
const legacyWellnessSubject = 'אורח חיים בריא';
function currentClassId(id) {
  return Object.hasOwn(catalog.legacyClassIds, id) ? catalog.legacyClassIds[id] : id;
}
function materialMetadata(object, actor) {
  const item = JSON.parse(object.customMetadata.item);
  const {owner, subject, exam, ...material} = item;
  const collection = subject === legacyWellnessSubject ? wellnessCollection : item.collection;
  const details = collection ? {collection} : {
   subject, exam, destination:item.destination ?? (exam ? 'exams' : 'library')
  };
  return {...material, ...details, cls: currentClassId(material.cls), id: object.key.slice(6), canDelete: canManageMaterial(owner, actor)};
}
const types={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',txt:'text/plain'};
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
async function read(b,k){let o=await b.get(k);return o?o.json():null}
const save=(b,k,v)=>b.put(k,JSON.stringify(v));
async function writeActivity(bucket, item, id = crypto.randomUUID()) {
 const entry = {id, at:new Date().toISOString(), ...item};
 await bucket.put('activity/' + id, JSON.stringify(entry), {onlyIf:{etagDoesNotMatch:'*'}});
 return entry;
}
async function list(b,prefix){let rows=[],cursor;do{let p=await b.list({prefix,cursor,include:['customMetadata']});rows.push(...p.objects);cursor=p.truncated?p.cursor:null}while(cursor);return rows}
function canManageMaterial(owner, actor) {
 return actor.isAdmin || Boolean(actor.teacher && owner && owner === actor.user);
}
async function schoolMaterials(bucket, actor) {
 const [files, trash] = await Promise.all([list(bucket, 'files/'), list(bucket, 'trash/')]);
 const removed = new Set(trash.map(marker => marker.key.slice('trash/'.length)));
 const materials = [], removedMaterials = [];
 const items = files.map(object => materialMetadata(object, actor)).sort((a,b)=>b.date.localeCompare(a.date));
 for (const item of items) {
  if (!removed.has(item.id)) materials.push(item);
  else if (item.canDelete) removedMaterials.push(item);
 }
 return {materials, removedMaterials};
}

async function changeMaterialTrash(request, bucket, actor) {
 const {id, restore} = await request.json();
 if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof restore !== 'boolean') {
  return json({error:'בקשה לא תקינה'},400);
 }
 const object = await bucket.head('files/' + id);
 if (!object) return json({error:'החומר אינו זמין'},404);
 const {owner} = JSON.parse(object.customMetadata.item);
 if (!canManageMaterial(owner, actor)) return json({error:'אין הרשאה לפעולה'},403);
 const marker = 'trash/' + id;
 if (restore) await bucket.delete(marker);
 else await bucket.put(marker, '');
 let notificationSent = false;
 const recipient = 'hosamai2027@gmail.com';
 const subjectLine = exam ? 'שאלון חדש הועלה לאתר מפתן חזון' : 'חומר לימוד חדש הועלה לאתר מפתן חזון';
 const className = cls === 'all' ? 'כל הכיתות' : catalog.classes.find(item => item.id === cls)?.name ?? cls;
 const message = [
  'שלום,', '', exam ? 'מורה העלה שאלון חדש לאתר מפתן חזון.' : 'מורה העלה חומר לימוד חדש לאתר מפתן חזון.',
  'כותרת: ' + title,
  'מקצוע: ' + (subject || 'ללא מקצוע'),
  'כיתה: ' + className,
  exam ? 'שאלון: ' + exam : '',
  '', new URL('/?section=staff', request.url).href
 ].filter(Boolean).join('\n');
 const gmail = Boolean(normalizedStaffEmail(env.TEACHER_EMAIL_FROM) && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
 if (actor.teacher && !actor.isAdmin) {
  try {
   if (gmail) {
    await sendSchoolGmail(env, recipient, subjectLine, message);
    notificationSent = true;
   } else if (emailInvitesConfigured(env)) {
    await sendStaffEmail(env, recipient, subjectLine, message, crypto.randomUUID());
    notificationSent = true;
   }
  } catch {
   notificationSent = false;
  }
 }
 return json({ok:true, notificationSent});
}
const previewFiles = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'txt']);

function materialUrl(value) {
 if (typeof value !== 'string' || !value || value.length > 2048 || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
 try {
  const url = new URL(value);
  return /^https:\/\//i.test(value) && url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
 } catch {
  return null;
 }
}

async function openMaterial(bucket, url, teacherOwner) {
 const key = url.pathname.slice('/file/'.length);
 if (!/^[a-f0-9-]{36}$/.test(key)) return new Response(null, {status: 404});
 const [object, removed] = await Promise.all([bucket.get('files/' + key), bucket.head('trash/' + key)]);
 if (!object || removed) return new Response(null, {status: 404});
 const metadata = JSON.parse(object.customMetadata.item);
 if (teacherOwner && metadata.owner !== teacherOwner) return new Response(null, {status: 404});
 if (metadata.kind === 'link') {
  const destination = materialUrl(await object.text());
  if (!destination) return new Response(null, {status: 404});
  return new Response(null, {status: 302, headers: {Location: destination, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'}});
 }
 const inline = previewFiles.has(metadata.ext) && url.searchParams.has('view');
 return new Response(object.body, {headers: {
  'Content-Type': types[metadata.ext],
  'Content-Disposition': (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(metadata.name),
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': inline && metadata.ext === 'pdf' ? "default-src 'none'; frame-ancestors 'self'" : "default-src 'none'; sandbox",
  'Cache-Control': 'private, no-store'
 }});
}

async function publishMaterial(request, bucket, actor) {
 const limit = 15 * 1024 * 1024;
 if (Number(request.headers.get('Content-Length')) > limit + 2 * 1024 * 1024) return json({error:'הקובץ גדול מדי'},413);
 const fields = await request.formData();
 const file = fields.get('file');
 const hasFile = file && typeof file !== 'string' && file.size > 0;
 const enteredLink = String(fields.get('link') ?? '').trim();
 const enteredArabicLink = String(fields.get('arabicLink') ?? '').trim();
 const arabicLink = enteredArabicLink ? materialUrl(enteredArabicLink) : '';
 if (enteredArabicLink && !arabicLink) return json({error:'יש להזין קישור תקין לגרסה בערבית שמתחיל ב־https://'},400);
 if (!hasFile && !enteredLink) return json({error:'יש לבחור קובץ או להזין קישור'},400);
 if (hasFile && enteredLink) return json({error:'יש לבחור קובץ או קישור אחד'},400);
 if (hasFile && !actor.isAdmin) return json({error:'רק מנהל האתר יכול להעלות קבצים. מורים יכולים להוסיף קישורים בלבד.'},403);

 const title = String(fields.get('title') ?? '').trim();
 const rawSubject = fields.get('subject');
 const subject = typeof rawSubject === 'string' ? rawSubject.normalize('NFC').trim().replace(/ +/g, ' ') : '';
 const collection = fields.get('collection') ?? (subject === legacyWellnessSubject ? wellnessCollection : null);
 if (collection !== null && collection !== wellnessCollection && collection !== gamesCollection) {
  return json({error:'בקשה לא תקינה'},400);
 }
 if (collection === gamesCollection && !actor.canAddGames) return json({error:'אין הרשאה לפעולה'},403);
 if (collection === gamesCollection && (!enteredLink || hasFile)) return json({error:'למשחקי חשיבה אפשר להוסיף קישורים בלבד.'},400);
 const examLabel = String(fields.get('exam') ?? '').trim();
 const destination = fields.get('destination') ?? (examLabel ? 'exams' : 'library');
 if (!collection && destination !== 'library' && destination !== 'exams') return json({error:'בחרו לאיזו לשונית לפרסם.'},400);
 const cls = collection ? 'all' : currentClassId(fields.get('cls'));
 const exam = !collection && destination === 'exams' ? examLabel : '';
 if (!title || title.length > 90 || (cls !== 'all' && !classIds.has(cls)) || exam.length > 50) {
  return json({error:'יש לבדוק את פרטי החומר ואת גודל הקובץ'},400);
 }
 if (!collection && (!subject || subject.length > 60 || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(subject))) {
  return json({error:'יש להזין שם מקצוע באורך של עד 60 תווים'},400);
 }
 const key = 'files/' + crypto.randomUUID();
 const details = collection ? {collection} : {subject, exam, destination};
 const material = {title, cls, owner:actor.user, date: new Date().toISOString(), ...details};
 if (arabicLink) material.arabicLink = arabicLink;
 if (hasFile) {
  if (file.size > limit) return json({error:'הקובץ גדול מדי'},413);
  const ext = file.name.split('.').pop().toLowerCase();
  if (!Object.hasOwn(types, ext)) return json({error:'סוג קובץ לא נתמך'},400);
  Object.assign(material, {kind:'file', ext, name:file.name.slice(-100)});
  await bucket.put(key, file.stream(), {customMetadata:{item:JSON.stringify(material)}});
 } else {
  const destination = materialUrl(enteredLink);
  if (!destination) return json({error:'יש להזין קישור תקין שמתחיל ב־https://'},400);
  material.kind = 'link';
  await bucket.put(key, destination, {customMetadata:{item:JSON.stringify(material)}});
 }
 return json({ok:true});
}
async function socialContactRecipient(bucket) {
 const recipients = new Set();
 for (const entry of await list(bucket,'staff/')) {
  const staff = await read(bucket,entry.key);
  if (staff?.role === 'social' && normalizedStaffEmail(staff.email)) recipients.add(normalizedStaffEmail(staff.email));
 }
 return recipients.size === 1 ? [...recipients][0] : '';
}
async function socialContact(req,env) {
 const gmail = Boolean(normalizedStaffEmail(env.TEACHER_EMAIL_FROM) && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
 const recipient = normalizedStaffEmail(env.SOCIAL_CONTACT_EMAIL) || await socialContactRecipient(env.BUCKET);
 const available = Boolean(recipient && (gmail || emailInvitesConfigured(env)));
 if(req.method==='GET') return json({available:Boolean(recipient),compose:available?'':recipient});
 if(req.method!=='POST') return json({},405);
 if(!available) return json({error:'שליחת פניות אינה זמינה כרגע'},503);
 const d = await req.json();
 const valid = (v,max)=>typeof v==='string' && v.trim().length>0 && v.length<=max;
 if (!valid(d.first,80)||!valid(d.last,80)||!valid(d.message,3000)||!normalizedStaffEmail(d.email)||!/^\+?[0-9 ()-]{6,24}$/.test(d.phone)) return json({error:'יש לבדוק את פרטי הפנייה'},400);
 const key='contact-limit/'+await hash(req.headers.get('cf-connecting-ip') || req.headers.get('oai-authenticated-user-id') || 'public');
 const previous=await env.BUCKET.get(key);
 if(previous && Number(await previous.text())>Date.now()) return json({error:'יש להמתין דקה לפני שליחה נוספת'},429);
 const lock=await env.BUCKET.put(key,String(Date.now()+60000),{onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'}});
 if(!lock) return json({error:'יש להמתין דקה לפני שליחה נוספת'},429);
 const body=['שם פרטי: '+d.first.trim(),'שם משפחה: '+d.last.trim(),'טלפון: '+d.phone,'דוא״ל: '+d.email,'',d.message.trim()].join('\n');
 const subject='פנייה פרטית דרך אתר בית הספר';
 try {
  if(gmail) await sendSchoolGmail(env,recipient,subject,body);
  else await sendStaffEmail(env,recipient,subject,body,crypto.randomUUID());
 }catch{return json({error:'השליחה לא אושרה. אפשר לנסות שוב בעוד דקה'},502)}
 return json({ok:true});
}
export async function api(req,env){
const u = new URL(req.url), path = u.pathname, b = env.BUCKET;
const studentPreview = u.searchParams.get('viewAs') === 'student';
if (studentPreview && req.method !== 'GET') return json({error:'אין הרשאה לפעולה'},403);
if(!b)return json({error:'אחסון האתר עדיין אינו מחובר'},503);
if(req.method==='POST'&&req.headers.get('Origin')!==u.origin)return json({error:'בקשה לא תקינה'},403);
if(path==='/api/social-contact') return socialContact(req,env);
if (req.method === 'POST' && ['/api/teacher/request-code','/api/teacher/verify','/api/teacher/logout'].includes(path)) {
 return teacherLogin(req, env, path);
}
const id = req.headers.get('oai-authenticated-user-id');
const authenticatedUser = id ? await hash(id) : '';
const admin = authenticatedUser && await read(b, 'admin');
const authenticatedAdmin = Boolean(authenticatedUser && admin === authenticatedUser);
const staff = authenticatedUser && !authenticatedAdmin ? await read(b, 'staff/' + authenticatedUser) : null;
const authenticatedRole = authenticatedAdmin ? 'admin' : staff && ((staff.role && staff.role !== 'teacher') || hasTeacherAccess(staff)) ? (staff.role ?? 'teacher') : null;
const teacherEmailLogin = teacherEmailLoginEnabled(env);
const sessionTeacher = authenticatedAdmin ? null : await emailTeacherSession(req, env);
const teacherOnly = Boolean(sessionTeacher?.role === 'teacher' || authenticatedRole === 'teacher');
const viewingAsStudent = studentPreview && !teacherOnly;
const user = viewingAsStudent ? '' : sessionTeacher?.user ?? authenticatedUser;
const accountRole = teacherEmailLogin && authenticatedRole === 'teacher' ? null : authenticatedRole;
const role = viewingAsStudent ? null : sessionTeacher?.role ?? accountRole;
const isAdmin = role === 'admin';
const teacher = isAdmin || role === 'teacher';
const canAddGames = role === 'teacher';
const canEditCalendar = isAdmin;
const actor = {user, isAdmin, teacher, canAddGames};
if (path === '/api/activity') {
 if (req.method === 'GET') {
  if (!isAdmin) return json({error:'אין הרשאה לפעולה'},403);
  const rows = await list(b, 'activity/');
  const loginItems = (await Promise.all(rows.map(row => read(b, row.key))))
   .filter(item => item?.type === 'login');
  const fileRows = await list(b, 'files/');
  const uploadItems = [];
  for (const row of fileRows) {
   let material;
   try { material = JSON.parse(row.customMetadata?.item ?? '{}'); } catch { continue; }
   if (!material.owner || !material.date) continue;
   const staffRecord = await read(b, 'staff/' + material.owner);
   const email = normalizedStaffEmail(staffRecord?.email);
   if (!email || (staffRecord?.role && staffRecord.role !== 'teacher')) continue;
   uploadItems.push({
    id:'material-' + row.key.slice(6), at:material.date, type:'upload', email,
    title:material.title, subject:material.subject || '', exam:material.exam || '',
    cls:material.cls, destination:material.destination ?? (material.exam ? 'exams' : 'library')
   });
  }
  const items = [...loginItems, ...uploadItems].sort((a,c) => c.at.localeCompare(a.at)).slice(0,100);
  return json({items});
 }
 if (req.method === 'POST') {
  if (!teacher || isAdmin) return json({error:'אין הרשאה לפעולה'},403);
  const data = await req.json().catch(() => ({}));
  if (typeof data.sessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(data.sessionId)) return json({error:'בקשה לא תקינה'},400);
  const staffRecord = await read(b, 'staff/' + user);
  const id = await hash('teacher-session-activity:' + user + ':' + data.sessionId);
  if (!await b.head('activity/' + id)) {
   try { await writeActivity(b, {type:'login', email:normalizedStaffEmail(staffRecord?.email)}, id); } catch {}
  }
  return json({ok:true});
 }
 return json({},405);
}
if (path === '/api/posts' || path === '/api/publish-post' || path === '/api/delete-post' || path.startsWith('/post-file/')) {
  if (teacherOnly && !teacher) return json({error:'אין הרשאה לפעולה'},403);
  return schoolPosts(req, b, role, actor);
}
if (path === '/api/calendar' && req.method === 'POST') {
 if (!canEditCalendar) return json({error:'אין הרשאה לפעולה'},403);
 const data = await req.json();
 if (data.remove) {
  if (!/^[a-f0-9-]{36}$/.test(data.remove)) return json({error:'בקשה לא תקינה'},400);
  await b.delete('calendar/' + data.remove);
 } else {
  const {date,kind,color} = data;
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date ||
      !['closed','event'].includes(kind) || !['coral','blue','green','gold'].includes(color) || title.length > 140 || (kind === 'event' && !title)) return json({error:'יש לבדוק את התאריך ואת התיאור'},400);
  let previous;
  if (data.id) {
   if (!/^[a-f0-9-]{36}$/.test(data.id)) return json({error:'בקשה לא תקינה'},400);
   previous = await b.head('calendar/' + data.id);
   if (!previous) return json({error:'האירוע כבר נמחק'},404);
  }
  const item = {id:data.id || crypto.randomUUID(),date,kind,color,title};
  const saved = await b.put('calendar/' + item.id,'',{customMetadata:{item:JSON.stringify(item)},onlyIf:previous ? {etagMatches:previous.etag} : {etagDoesNotMatch:'*'}});
  if (!saved) return json({error:'לוח השנה השתנה. יש לרענן ולנסות שוב'},409);
 }
 return json({ok:true});
}
if (path === '/api/state' && req.method === 'GET') {
 const {materials, removedMaterials} = await schoolMaterials(b, actor);
 const learningMaterials = materials.filter(item => !item.collection);
 const visible = item => !teacherOnly || item.canDelete;
 const teacherCatalog = teacherOnly ? {
  subjects: [...new Set(learningMaterials.map(item => item.subject))],
  exams: [...new Set(learningMaterials.map(item => item.exam).filter(Boolean))]
 } : {};
 return json({
  canEditCalendar, calendarItems:(await list(b,"calendar/")).map(row=>JSON.parse(row.customMetadata.item)),
  signed: Boolean(user), teacher, teacherOnly, admin: isAdmin, staff: Boolean(role), role,
  teacherEmailLogin, teacherEmailSession: Boolean(sessionTeacher), canAddGames,
  emailInvites: isAdmin && emailInvitesConfigured(env), publishing: publishingSections(role),
  materials: learningMaterials.filter(visible),
  wellnessMaterials: materials.filter(item => item.collection === wellnessCollection && visible(item)),
  games: materials.filter(item => item.collection === gamesCollection && visible(item)),
  removedMaterials,
  ...teacherCatalog
 });
}
if(path.startsWith('/file/')&&req.method==='GET'){
 if (teacherOnly && !teacher) return json({error:'יש להיכנס לחשבון כדי לנהל חומרים'},401);
 return openMaterial(b,u,teacherOnly ? user : null);
}
if(req.method!=='POST'||!user)return json({error:'יש להיכנס לחשבון כדי לנהל חומרים'},401);
if (path === '/api/activate' && id) {
 const email = (req.headers.get('oai-authenticated-user-email') || '').trim().toLowerCase();
 return activateStaff(req, env, user, email, admin);
}
if (path === '/api/invite' && isAdmin) return makeStaffInvite(req, env);

if(path==='/api/upload'&&teacher)return publishMaterial(req,b,actor);
if(path==='/api/material-trash'&&teacher)return changeMaterialTrash(req,b,actor);
return json({error:'אין הרשאה לפעולה'},403)}

