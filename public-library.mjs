import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const school = 'https://school-studio-6class-4f27.middleparakeet32.chatgpt.site';
export default async function handler(req,res) {
  const incoming = new URL(req.url,'https://school.invalid');
  const path = incoming.searchParams.get('resource') ?? incoming.pathname;
  const allowed = ['/api/state','/api/posts'].includes(path) ||
    /^\/file\/[a-f0-9-]{36}$/.test(path) ||
    /^\/post-file\/(news|social|counseling)\/[0-9]{13}-[a-f0-9-]{36}$/.test(path);
  if (req.method !== 'GET' || !allowed) { res.statusCode = 404; return res.end(); }
  const target = new URL(path,school);
  target.searchParams.set('viewAs','student');
  for (const key of ['section','cursor','view']) {
    if (incoming.searchParams.has(key)) target.searchParams.set(key,incoming.searchParams.get(key));
  }
  const response = await fetch(target,{redirect:'manual'});
  res.setHeader('Cache-Control','private, no-store');
  for (const key of ['content-type','content-disposition','content-security-policy','x-content-type-options','referrer-policy']) {
    if (response.headers.has(key)) res.setHeader(key,response.headers.get(key));
  }
  if (response.status === 302 && path.startsWith('/file/')) {
    const location = response.headers.get('location');
    if (location && new URL(location).protocol === 'https:') {
      res.writeHead(302,{Location:location}); return res.end();
    }
  }
  if (response.status >= 300 && response.status < 400) { res.statusCode=502; return res.end(); }
  res.statusCode = response.status;
  if (response.body) await pipeline(Readable.fromWeb(response.body),res);
  else res.end();
}

