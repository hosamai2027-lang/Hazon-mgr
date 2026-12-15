const classIds = new Set(catalog.classes.map(({ id }) => id));
function currentClassId(id) {
  return Object.hasOwn(catalog.legacyClassIds, id) ? catalog.legacyClassIds[id] : id;
}
function materialMetadata(object, actor) {
  const item = JSON.parse(object.customMetadata.item);
  const {owner, ...material} = item;
  return {...material, cls: currentClassId(material.cls), id: object.key.slice(6), canDelete: canManageMaterial(owner, actor)};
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

async function openMaterial(bucket, url) {
 const key = url.pathname.slice('/file/'.length);
 if (!/^[a-f0-9-]{36}$/.test(key)) return new Response(null, {status: 404});
 const [object, removed] = await Promise.all([bucket.get('files/' + key), bucket.head('trash/' + key)]);
 if (!object || removed) return new Response(null, {status: 404});
 const metadata = JSON.parse(object.customMetadata.item);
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

async function publishMaterial(request, bucket, owner) {
 const limit = 15 * 1024 * 1024;
 if (Number(request.headers.get('Content-Length')) > limit + 2 * 1024 * 1024) return json({error:'הקובץ גדול מדי'},413);
 const fields = await request.formData();
 const file = fields.get('file');
 const hasFile = file && typeof file !== 'string' && file.size > 0;
 const enteredLink = String(fields.get('link') ?? '').trim();
 if (!hasFile && !enteredLink) return json({error:'יש לבחור קובץ או להזין קישור'},400);
 if (hasFile && enteredLink) return json({error:'יש לבחור קובץ או קישור אחד'},400);

 const title = String(fields.get('title') ?? '').trim();
 const cls = currentClassId(fields.get('cls'));
 const exam = String(fields.get('exam') ?? '').trim();
 if (!title || title.length > 90 || (cls !== 'all' && !classIds.has(cls)) || exam.length > 50) {
  return json({error:'יש לבדוק את פרטי החומר ואת גודל הקובץ'},400);
 }
 const rawSubject = fields.get('subject');
 const subject = typeof rawSubject === 'string' ? rawSubject.normalize('NFC').trim().replace(/ +/g, ' ') : '';
 if (!subject || subject.length > 60 || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(subject)) {
  return json({error:'יש להזין שם מקצוע באורך של עד 60 תווים'},400);
 }
 const key = 'files/' + crypto.randomUUID();
 const material = {title, subject, cls, exam, owner, date: new Date().toISOString()};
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
const viewingAsStudent = u.searchParams.get('viewAs') === 'student';
if (viewingAsStudent && req.method !== 'GET') return json({error:'אין הרשאה לפעולה'},403);
const id = viewingAsStudent ? null : req.headers.get('oai-authenticated-user-id');
const email = id ? (req.headers.get('oai-authenticated-user-email') || '').trim().toLowerCase() : '';
if(!b)return json({error:'אחסון האתר עדיין אינו מחובר'},503);
if(req.method==='POST'&&req.headers.get('Origin')!==u.origin)return json({error:'בקשה לא תקינה'},403);
const user = id ? await hash(id) : '';
const admin = user && await read(b, 'admin');
const isAdmin = Boolean(user && admin === user);
const staff = user && !isAdmin ? await read(b, 'staff/' + user) : null;
const role = isAdmin ? 'admin' : staff ? (staff.role ?? 'teacher') : null;
const teacher = isAdmin || role === 'teacher';
const actor = {user, isAdmin, teacher};
if (path === '/api/posts' || path === '/api/publish-post' || path.startsWith('/post-file/')) {
  return schoolPosts(req, b, role);
}
if (path === '/api/state' && req.method === 'GET') {
 const {materials, removedMaterials} = await schoolMaterials(b, actor);
 return json({signed:!!id,teacher,admin:isAdmin,staff:Boolean(role),publishing:publishingSections(role),materials,removedMaterials});
}
if(path.startsWith('/file/')&&req.method==='GET')return openMaterial(b,u);
if(req.method!=='POST'||!user)return json({error:'יש להיכנס לחשבון כדי לנהל חומרים'},401);
if (path === '/api/activate') return activateStaff(req, env, user, email, admin);
if (path === '/api/invite' && isAdmin) return makeStaffInvite(req, env);
if(path==='/api/upload'&&teacher)return publishMaterial(req,b,user);
if(path==='/api/material-trash'&&teacher)return changeMaterialTrash(req,b,actor);
return json({error:'אין הרשאה לפעולה'},403)}
