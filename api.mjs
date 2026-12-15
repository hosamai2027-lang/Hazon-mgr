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
 return json({ok:true});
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
 if (!hasFile && !enteredLink) return json({error:'יש לבחור קובץ או להזין קישור'},400);
 if (hasFile && enteredLink) return json({error:'יש לבחור קובץ או קישור אחד'},400);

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
export async function api(req,env){
const u = new URL(req.url), path = u.pathname, b = env.BUCKET;
const studentPreview = u.searchParams.get('viewAs') === 'student';
if (studentPreview && req.method !== 'GET') return json({error:'אין הרשאה לפעולה'},403);
if(!b)return json({error:'אחסון האתר עדיין אינו מחובר'},503);
if(req.method==='POST'&&req.headers.get('Origin')!==u.origin)return json({error:'בקשה לא תקינה'},403);
if (req.method === 'POST' && ['/api/teacher/request-code','/api/teacher/verify','/api/teacher/logout'].includes(path)) {
 return teacherLogin(req, env, path);
}
const id = req.headers.get('oai-authenticated-user-id');
const authenticatedUser = id ? await hash(id) : '';
const admin = authenticatedUser && await read(b, 'admin');
const authenticatedAdmin = Boolean(authenticatedUser && admin === authenticatedUser);
const staff = authenticatedUser && !authenticatedAdmin ? await read(b, 'staff/' + authenticatedUser) : null;
const authenticatedRole = authenticatedAdmin ? 'admin' : staff ? (staff.role ?? 'teacher') : null;
const teacherEmailLogin = teacherEmailLoginEnabled(env);
const sessionTeacher = authenticatedAdmin ? null : await emailTeacherSession(req, env);
const teacherOnly = Boolean(sessionTeacher || authenticatedRole === 'teacher');
const viewingAsStudent = studentPreview && !teacherOnly;
const user = viewingAsStudent ? '' : sessionTeacher ?? authenticatedUser;
const accountRole = teacherEmailLogin && authenticatedRole === 'teacher' ? null : authenticatedRole;
const role = viewingAsStudent ? null : sessionTeacher ? 'teacher' : accountRole;
const isAdmin = role === 'admin';
const teacher = isAdmin || role === 'teacher';
const canAddGames = role === 'teacher';
const actor = {user, isAdmin, teacher, canAddGames};
if (path === '/api/posts' || path === '/api/publish-post' || path === '/api/delete-post' || path.startsWith('/post-file/')) {
  if (teacherOnly && !teacher) return json({error:'אין הרשאה לפעולה'},403);
  return schoolPosts(req, b, role, actor);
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
  signed: Boolean(user), teacher, teacherOnly, admin: isAdmin, staff: Boolean(role),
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
if (path === '/api/teacher/approve' && isAdmin) return approveTeacherEmail(req, b);
if(path==='/api/upload'&&teacher)return publishMaterial(req,b,actor);
if(path==='/api/material-trash'&&teacher)return changeMaterialTrash(req,b,actor);
return json({error:'אין הרשאה לפעולה'},403)}
