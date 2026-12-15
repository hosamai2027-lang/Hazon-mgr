import fs from 'node:fs';
import { createHash } from 'node:crypto';
let html=fs.readFileSync('portal.html','utf8'),client=fs.readFileSync('material-preview.js','utf8')+'\n'+fs.readFileSync('library-client.js','utf8')+'\n'+fs.readFileSync('news-client.js','utf8')+'\n'+fs.readFileSync('client.js','utf8'),api=fs.readFileSync('invite-api.mjs','utf8')+'\n'+fs.readFileSync('api.mjs','utf8')+'\n'+fs.readFileSync('news-api.mjs','utf8');
html=html.replace('__WORKSHOP__','data:image/webp;base64,'+fs.readFileSync('workshop.webp').toString('base64'));
const school = JSON.parse(fs.readFileSync('school.json', 'utf8'));
const inlineAvif = name => 'data:image/avif;base64,' + fs.readFileSync(name).toString('base64');
html = html.replace('__LOGO__', inlineAvif('school-logo.avif'));
const trackCards = school.classes.map(({id, name, art, photo}) => {
  const visual = photo ? '<img class="track-photo" alt="" src="' + inlineAvif(photo) + '">' : '<span aria-hidden="true" class="art art' + art + '"></span>';
  return '<button type="button" class="subject" data-class-id="' + id + '">' + visual + '<strong>' + name + '</strong></button>';
 }
).join('');
html = html.replace('__TRACK_CARDS__', trackCards);
html = html.replace('__TECH_TRACKS__', 'data:image/webp;base64,' + fs.readFileSync('tech-tracks.webp').toString('base64'));
const catalog = JSON.stringify(school);
const arabic = JSON.stringify(JSON.parse(fs.readFileSync('ar.json', 'utf8')));
client = 'const catalog = ' + catalog + ';\nconst arabic = ' + arabic + ';\n' + client;
const clientVersion = createHash('sha256').update(client).digest('hex').slice(0, 12);
html = html.replace('/app.js', '/app.js?v=' + clientVersion);
let source='const catalog = ' + catalog + ';\n' + api+'\nconst html='+JSON.stringify(html)+';\nconst client='+JSON.stringify(client)+';\n'+`export default {async fetch(req,env){let p=new URL(req.url).pathname;try{if(req.method==='GET'&&(p==='/'||p==='/app.js'))return new Response(p==='/'?html:client,{headers:{'Content-Type':p==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8','X-Content-Type-Options':'nosniff'}});return await api(req,env)}catch{return json({error:'לא ניתן להשלים את הפעולה כרגע'},500)}}};`;
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});fs.writeFileSync('worker/index.js',source);fs.writeFileSync('dist/server/index.js',source);fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
