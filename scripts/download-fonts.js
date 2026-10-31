// Optional maintenance helper: download the original design font families locally.
import fs from 'node:fs/promises';
const url='https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;500;600;700&family=DM+Sans:wght@400;500;600;700&family=Satisfy&family=Sahitya:wght@400;700&family=Beau+Rivage&display=swap';
const response=await fetch(url);
if(!response.ok)throw new Error('Font stylesheet download failed');
let css=await response.text();
await fs.mkdir('public/assets/fonts',{recursive:true});
let index=0;
for(const remote of [...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)]+/g)||[])]) {
  const r=await fetch(remote);
  if(!r.ok)throw new Error('Font download failed');
  const name=`font-${++index}.${remote.includes('.woff2')?'woff2':'ttf'}`;
  await fs.writeFile(`public/assets/fonts/${name}`,Buffer.from(await r.arrayBuffer()));
  css=css.replaceAll(remote,`/assets/fonts/${name}`);
}
await fs.mkdir('public/css',{recursive:true});
await fs.writeFile('public/css/fonts.css',css);
console.log(`Downloaded ${index} original font files.`);
