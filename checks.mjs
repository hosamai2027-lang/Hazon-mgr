import {strict as assert} from 'node:assert';import worker from './worker/index.js';import{createHash}from'node:crypto';
const map=new Map();const BUCKET={async head(k){return map.get(k)},async get(k){let v=map.get(k);return v&&{...v,json:async()=>JSON.parse(v.body),text:async()=>v.body}},async put(k,b,o={}){let prior=map.get(k);if(o.onlyIf?.etagDoesNotMatch==='*'&&prior||o.onlyIf?.etagMatches&&prior?.etag!==o.onlyIf.etagMatches)return null;const object={key:k,etag:crypto.randomUUID(),body:typeof b==='string'?b:await new Response(b).arrayBuffer(),customMetadata:o.customMetadata};map.set(k,object);return object},async delete(k){map.delete(k)},async list({prefix}){return{objects:[...map.values()].filter(o=>o.key.startsWith(prefix))}}};let env={BUCKET,ADMIN_CODE_HASH:createHash('sha256').update('local-test').digest('hex')};
env.PUBLIC_ORIGIN='https://school.test';
Object.assign(env,{ADMIN_EMAIL:'admin@example.test',TEACHER_EMAIL_FROM:'sender@example.test',GMAIL_CLIENT_ID:'test',GMAIL_CLIENT_SECRET:'test',GMAIL_REFRESH_TOKEN:'test',TEACHER_LOGIN_SECRET:'X'.repeat(32)});
const digest=value=>createHash('sha256').update(value).digest('hex');
async function session(email){
 const token=digest(email), emailHash=digest(email), user=digest('email-teacher:'+email);
 await BUCKET.put('teacher-session/'+digest(token),JSON.stringify({user,emailHash,expires:Date.now()+60000}));
 await BUCKET.put('teacher-email/'+emailHash,JSON.stringify({user}));
 return '__Host-school-teacher='+token;
}
async function call(path,body,cookie=''){
 const headers={origin:env.PUBLIC_ORIGIN,cookie,'oai-authenticated-user-id':'ignored'};
 return worker.fetch(new Request(env.PUBLIC_ORIGIN+path,{method:body?'POST':'GET',headers,body}),env);
}
const admin=await session(env.ADMIN_EMAIL),teacher=await session('teacher@example.test');
assert.equal((await (await call('/api/state')).json()).signed,false);
assert.equal((await (await call('/api/state',null,admin)).json()).admin,true);
assert.equal((await (await call('/api/state',null,teacher)).json()).teacherOnly,true);
assert.equal((await call('/api/upload','{}')).status,401);
const form=new FormData();
for(const [k,v] of Object.entries({title:'Test',subject:'English',destination:'library',cls:'all'}))form.set(k,v);
form.set('file',new Blob(['lesson']),'lesson.txt');
const published=await call('/api/upload',form,teacher);
assert.equal(published.status,200,await published.text());
const state=await (await call('/api/state')).json();
assert.equal(state.materials.length,1);
assert.equal(await (await call('/file/'+state.materials[0].id)).text(),'lesson');
console.log('Verified student, administrator, teacher upload and student download');
