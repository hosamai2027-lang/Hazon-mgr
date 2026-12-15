import {strict as assert} from 'node:assert';import worker from './worker/index.js';import{createHash}from'node:crypto';
const map=new Map();const BUCKET={async head(k){return map.get(k)},async get(k){let v=map.get(k);return v&&{...v,json:async()=>JSON.parse(v.body),text:async()=>v.body}},async put(k,b,o={}){let prior=map.get(k);if(o.onlyIf?.etagDoesNotMatch==='*'&&prior||o.onlyIf?.etagMatches&&prior?.etag!==o.onlyIf.etagMatches)return null;const object={key:k,etag:crypto.randomUUID(),body:typeof b==='string'?b:await new Response(b).arrayBuffer(),customMetadata:o.customMetadata};map.set(k,object);return object},async delete(k){map.delete(k)},async list({prefix}){return{objects:[...map.values()].filter(o=>o.key.startsWith(prefix))}}};let env={BUCKET,ADMIN_CODE_HASH:createHash('sha256').update('local-test').digest('hex')};
async function call(p,body,user='',cookie=''){const hdr={'Origin':'https://school.test'};if(cookie)hdr.Cookie=cookie;if(user){hdr['oai-authenticated-user-id']=user;hdr['oai-authenticated-user-email']=user+'@example.test'}return worker.fetch(new Request('https://school.test'+p,{method:body?'POST':'GET',headers:hdr,body:body instanceof FormData?body:body?JSON.stringify(body):null}),env)}
assert.equal((await call('/')).status,200);assert.equal((await call('/api/upload',{x:1})).status,401);assert.equal((await call('/api/activate',{code:'local-test'},'admin')).status,200);let {code}=await(await call('/api/invite',{email:'teacher@example.test'},'admin')).json();assert.match(code,/^\d{6}$/);assert.equal((await call('/api/activate',{code},'pupil')).status,403);assert.equal((await call('/api/activate',{code},'teacher')).status,200);
for(let i=0;i<22;i++){let f=new FormData();for(let [k,v]of Object.entries({title:'תרגול',subject:'נגרות',cls:'2',exam:String(i)}))f.set(k,v);f.set('file',new Blob(['lesson']), 'lesson.txt');assert.equal((await call('/api/upload',f,'teacher')).status,200)}
let data=await(await call('/api/state')).json();assert.equal(data.materials.length,22);assert.equal(await(await call('/file/'+data.materials[0].id)).text(),'lesson');console.log('Verified access, activation, invitations, uploads, 22 exam groups, download');

const teacherState = await (await call('/api/state', null, 'teacher')).json();
assert.equal(teacherState.teacherOnly, true);
assert.deepEqual(teacherState.publishing, []);
assert.equal(teacherState.materials[0].canDelete, true);
const otherTeacher = await (await call('/api/invite', {email:'otherteacher@example.test'}, 'admin')).json();
assert.equal((await call('/api/activate', {code:otherTeacher.code}, 'otherteacher')).status, 200);
const otherTeacherState = await (await call('/api/state', null, 'otherteacher')).json();
assert.deepEqual(otherTeacherState.materials, []);
assert.ok(otherTeacherState.exams.includes('0'));
assert.equal(data.materials[0].canDelete, false);
const materialPath = '/file/' + data.materials[0].id;
assert.equal((await call(materialPath, null, 'teacher')).status, 200);
assert.equal((await call(materialPath + '?viewAs=student', null, 'otherteacher')).status, 404);
const teacherPreview = await (await call('/api/state?viewAs=student', null, 'otherteacher')).json();
assert.equal(teacherPreview.teacherOnly, true);
assert.deepEqual(teacherPreview.materials, []);
for (const section of ['news', 'social', 'counseling']) {
 const path = '/api/posts?section=' + section;
 assert.equal((await call(path, null, 'teacher')).status, 403);
 assert.equal((await call(path + '&viewAs=student', null, 'teacher')).status, 403);
 assert.equal((await call(path)).status, 200);
 assert.equal((await call(path, null, 'admin')).status, 200);
}
const trashChange = {id: data.materials[0].id, restore: false};
assert.equal((await call('/api/material-trash', trashChange, 'otherteacher')).status, 403);
assert.equal((await call('/api/material-trash', trashChange, 'pupil')).status, 403);
assert.equal((await call('/api/material-trash', trashChange, 'teacher')).status, 200);
const ownTrash = await (await call('/api/state', null, 'teacher')).json();
const otherTrash = await (await call('/api/state', null, 'otherteacher')).json();
assert.equal(ownTrash.removedMaterials[0].id, trashChange.id);
assert.deepEqual(otherTrash.removedMaterials, []);
assert.equal((await call('/api/material-trash', {...trashChange,restore:true}, 'otherteacher')).status, 403);
assert.equal((await call('/api/material-trash', {...trashChange,restore:true}, 'teacher')).status, 200);
assert.equal((await call('/api/material-trash', trashChange, 'admin')).status, 200);
assert.equal((await call('/api/material-trash', {...trashChange,restore:true}, 'admin')).status, 200);
assert.equal((await call('/api/publish-post', {section:'news'}, 'teacher')).status, 403);
assert.equal((await call('/api/delete-post', {section:'news'}, 'teacher')).status, 403);
assert.equal((await call('/api/invite', {email:'other@example.test'}, 'teacher')).status, 403);
const supportInvite = await (await call('/api/invite', {email:'support@example.test',role:'social'}, 'admin')).json();
assert.equal((await call('/api/activate', {code:supportInvite.code}, 'support')).status, 200);
const post = new FormData();
for (const [key, value] of Object.entries({section:'social',audience:'all',title:'עדכון',body:'הודעת בית הספר'})) {
 post.set(key, value);
}
assert.equal((await call('/api/publish-post', post, 'support')).status, 403);
const published = await call('/api/publish-post', post, 'admin');
assert.equal(published.status, 200);
const announcement = (await published.json()).post;
assert.equal((await call('/post-file/social/' + announcement.id + '?viewAs=student', null, 'teacher')).status, 403);
assert.equal((await call('/api/delete-post', {section:announcement.section,id:announcement.id}, 'admin')).status, 200);
const exam = new FormData();
for (const [key, value] of Object.entries({title:'שאלון לדוגמה',subject:'נגרות',cls:'2',exam:'99',link:'https://example.test/exam.pdf'})) {
 exam.set(key, value);
}
assert.equal((await call('/api/upload', exam, 'teacher')).status, 200);
const examMaterial = (await (await call('/api/state')).json()).materials.find(item => item.exam === '99');
assert.equal((await call('/file/' + examMaterial.id)).headers.get('Location'), 'https://example.test/exam.pdf');
const invite = {email:'newteacher@example.test',sendEmail:true};
assert.equal((await call('/api/invite', invite, 'admin')).status, 503);
const oldInvite = await (await call('/api/invite', {email:invite.email}, 'admin')).json();
let sentMail, rejectMail = true;
const realFetch = globalThis.fetch;
Object.assign(env, {RESEND_API_KEY:'test-token', STAFF_EMAIL_FROM:'staff@example.test'});
globalThis.fetch = async (url, request) => {
 assert.equal(url, 'https://api.resend.com/emails');
 sentMail = JSON.parse(request.body);
 return new Response(null, {status:rejectMail ? 503 : 200});
};
try {
 assert.equal((await call('/api/invite', invite, 'admin')).status, 502);
 assert.equal((await call('/api/activate', {code:oldInvite.code}, 'newteacher')).status, 200);
 rejectMail = false;
 const recipient = 'anotherteacher@example.test';
 const accepted = await call('/api/invite', {email:recipient,sendEmail:true}, 'admin');
 assert.deepEqual(await accepted.json(), {emailSubmitted:true});
 assert.deepEqual(sentMail.to, [recipient]);
 assert.ok(sentMail.text.includes('https://school.test/?section=staff'));
 const sentCode = sentMail.text.match(/\b\d{6}\b/)[0];
 assert.equal((await call('/api/activate', {code:sentCode}, 'pupil')).status, 403);
 assert.equal((await call('/api/activate', {code:sentCode}, 'anotherteacher')).status, 200);
 assert.equal((await call('/api/activate', {code:sentCode}, 'anotherteacher')).status, 403);
} finally {
 globalThis.fetch = realFetch;
}
console.log('Verified teacher restrictions, exam links and email invitation handling');

const oldWellnessId = crypto.randomUUID();
await BUCKET.put('files/' + oldWellnessId, 'legacy file', {customMetadata:{item: JSON.stringify({
 title:'חומר קיים במדור', cls:'all', subject:'אורח חיים בריא', exam:'', kind:'file',
 ext:'txt', name:'legacy.txt', owner:createHash('sha256').update('teacher').digest('hex'), date:new Date().toISOString()
})}});
const wellnessUpload = new FormData();
wellnessUpload.set('title', 'קובץ חדש למדור');
wellnessUpload.set('collection', 'healthy-living');
wellnessUpload.set('file', new File(['Healthy lunch'], 'lunch.txt'));
assert.equal((await call('/api/upload', wellnessUpload, 'pupil')).status, 403);
assert.equal((await call('/api/upload', wellnessUpload, 'teacher')).status, 200);
const publicCollections = await (await call('/api/state')).json();
assert.ok(publicCollections.materials.every(item => item.subject !== 'אורח חיים בריא'));
assert.deepEqual(new Set(publicCollections.wellnessMaterials.map(item => item.title)),
 new Set(['חומר קיים במדור', 'קובץ חדש למדור']));
assert.ok(publicCollections.wellnessMaterials.every(item => !item.canDelete && !Object.hasOwn(item, 'subject')));
const ownerCollections = await (await call('/api/state', null, 'teacher')).json();
assert.ok(!ownerCollections.subjects.includes('אורח חיים בריא'));
assert.equal(ownerCollections.wellnessMaterials.length, 2);
assert.ok(ownerCollections.wellnessMaterials.every(item => item.canDelete));
const anotherCollections = await (await call('/api/state', null, 'otherteacher')).json();
assert.deepEqual(anotherCollections.wellnessMaterials, []);
console.log('Verified dedicated wellness uploads and compatibility with previously uploaded wellness files');


function materialFields(fields) {
 const form = new FormData();
 for (const [key,value] of Object.entries(fields)) form.set(key,value);
 return form;
}
const linkFields = {link:'https://example.test/new',cls:'all',subject:'English'};
const libraryOnly = materialFields({...linkFields,title:'חומר לימוד בלבד',destination:'library',exam:'old'});
const examOnly = materialFields({...linkFields,title:'שאלון בלבד',destination:'exams'});
assert.equal((await call('/api/upload',libraryOnly,'teacher')).status,200);
assert.equal((await call('/api/upload',examOnly,'teacher')).status,200);
const thinkingLink = materialFields({title:'משחק דוגמה',collection:'thinking-games',link:'https://example.test/game'});
assert.equal((await call('/api/upload',thinkingLink,'admin')).status,403);
assert.equal((await call('/api/upload',thinkingLink,'pupil')).status,403);
assert.equal((await call('/api/upload',thinkingLink,'teacher')).status,200);
const thinkingFile = materialFields({title:'קובץ משחק',collection:'thinking-games',file:new File(['game'],'game.txt')});
assert.equal((await call('/api/upload',thinkingFile,'teacher')).status,400);
const separated = await (await call('/api/state')).json();
assert.equal(separated.materials.find(item=>item.title==='חומר לימוד בלבד').destination,'library');
assert.equal(separated.materials.find(item=>item.title==='חומר לימוד בלבד').exam,'');
assert.equal(separated.materials.find(item=>item.title==='שאלון בלבד').destination,'exams');
assert.ok(separated.materials.filter(item=>item.exam).every(item=>item.destination==='exams'));
assert.equal(separated.games.length,1);
assert.equal(separated.games[0].title,'משחק דוגמה');
assert.ok(separated.materials.every(item=>!item.collection));
assert.equal((await call('/file/' + separated.games[0].id)).headers.get('Location'),'https://example.test/game');
assert.equal((await (await call('/api/state',null,'admin')).json()).canAddGames,false);
assert.equal((await (await call('/api/state',null,'teacher')).json()).canAddGames,true);
assert.equal((await (await call('/api/state',null,'otherteacher')).json()).games.length,0);
console.log('Verified separate library and exam destinations, and teacher-only game links');

const otpEmail = 'teacher@example.test';
assert.equal((await call('/api/teacher/request-code',{email:otpEmail})).status,503);
Object.assign(env,{
 TEACHER_EMAIL_FROM:'sender@example.test',GMAIL_CLIENT_ID:'test-id',GMAIL_CLIENT_SECRET:'test-client-secret',
 GMAIL_REFRESH_TOKEN:'test-refresh-token',TEACHER_LOGIN_SECRET:'test-only-key-at-least-32-characters'
});
let mailCount = 0;
let otp;
globalThis.fetch = async (url, request) => {
 if (url === 'https://oauth2.googleapis.com/token') {
  assert.equal(request.body.get('grant_type'),'refresh_token');
  return Response.json({access_token:'test-access'});
 }
 assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/sender%40example.test/messages/send');
 const mime = Buffer.from(JSON.parse(request.body).raw,'base64url').toString('utf8');
 assert.ok(mime.startsWith('From: sender@example.test\r\nTo: ' + otpEmail + '\r\n'));
 const message = Buffer.from(mime.split('\r\n\r\n')[1],'base64').toString('utf8');
 otp = message.match(/\b\d{6}\b/)[0];
 mailCount++;
 return Response.json({id:'test-mail'});
};
try {
 assert.equal((await call('/api/teacher/approve',{email:'unauthorized@example.test'},'teacher')).status,403);
 assert.equal((await call('/api/teacher/approve',{email:'approved@example.test'},'admin')).status,200);
 assert.deepEqual(await (await call('/api/teacher/request-code',{email:'unknown@example.test'})).json(),{ok:true});
 assert.equal(mailCount,0);
 assert.deepEqual(await (await call('/api/teacher/request-code',{email:otpEmail})).json(),{ok:true});
 assert.match(otp,/^\d{6}$/);
 await call('/api/teacher/request-code',{email:otpEmail});
 assert.equal(mailCount,1);
 const wrong = otp === '000000' ? '000001' : '000000';
 assert.equal((await call('/api/teacher/verify',{email:otpEmail,code:wrong})).status,403);
 const verified = await call('/api/teacher/verify',{email:otpEmail,code:otp});
 assert.equal(verified.status,200);
 const setCookie = verified.headers.get('Set-Cookie');
 assert.match(setCookie,/^__Host-school-teacher=[a-f0-9]{64}; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/);
 const cookie = setCookie.split(';')[0];
 assert.equal((await call('/api/teacher/verify',{email:otpEmail,code:otp})).status,403);
 const signedIn = await (await call('/api/state',null,'',cookie)).json();
 assert.equal(signedIn.teacherEmailSession,true);
 assert.ok(signedIn.materials.some(item=>item.title==='חומר לימוד בלבד'));
 assert.equal((await call('/api/posts?section=news',null,'',cookie)).status,403);
 assert.equal((await (await call('/api/state',null,'teacher')).json()).staff,false);
 assert.equal((await call('/api/teacher/logout',{},'',cookie)).status,200);
 assert.equal((await (await call('/api/state',null,'',cookie)).json()).staff,false);
} finally {
 globalThis.fetch = realFetch;
}
console.log('Verified Gmail code dispatch, previous teacher ownership, one-time verification and logout with a mock sender');
