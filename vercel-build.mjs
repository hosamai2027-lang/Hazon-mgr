import fs from 'node:fs/promises';

const portal = 'https://school-studio-6class-4f27.middleparakeet32.chatgpt.site';
const output = '.vercel/output';
await fs.mkdir(output + '/static', {recursive:true});
await fs.writeFile(output + '/config.json',JSON.stringify({
  version:3,
  routes:[{src:'^/(.*)$',status:307,headers:{Location:portal+'/$1'}}]
},null,2));
