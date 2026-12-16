import fs from 'node:fs/promises';
import worker from './worker/index.js';

const output = '.vercel/output';
await fs.mkdir(output + '/static', {recursive:true});
for (const [path, file] of [['/', 'index.html'], ['/app.js', 'app.js']]) {
  const response = await worker.fetch(new Request('https://build.invalid' + path), {});
  if (!response.ok) throw new Error('Failed to generate ' + file);
  await fs.writeFile(output + '/static/' + file, await response.text());
}
const routes = [];
const apiPaths = '/(api|file|post-file)/(.*)';
if (process.env.SCHOOL_API_ORIGIN) {
  const origin = new URL(process.env.SCHOOL_API_ORIGIN);
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') throw new Error('SCHOOL_API_ORIGIN must be an HTTPS origin');
  routes.push({src:apiPaths, dest:origin.origin + '/$1/$2', headers:{'Cache-Control':'private, no-store'}});
} else {
  const directory = output + '/functions/public-library.func';
  await fs.mkdir(directory,{recursive:true});
  await fs.copyFile('public-library.mjs',directory + '/index.mjs');
  await fs.writeFile(directory + '/.vc-config.json', JSON.stringify({runtime:'nodejs22.x',handler:'index.mjs',launcherType:'Nodejs',shouldAddHelpers:false,supportsResponseStreaming:true}));
  routes.push({src:'/(api/state|api/posts|file/[a-f0-9-]{36}|post-file/(news|social|counseling)/[0-9]{13}-[a-f0-9-]{36})',methods:['GET'],dest:'/public-library?resource=/$1'});
  await fs.writeFile(output + '/static/storage-unavailable.json', JSON.stringify({error:'אחסון האתר עדיין אינו מחובר'}));
  routes.push({src:apiPaths, dest:'/storage-unavailable.json',status:503});
}
routes.push({handle:'filesystem'});
await fs.writeFile(output + '/config.json', JSON.stringify({version:3,routes},null,2));


