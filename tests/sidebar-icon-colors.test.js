import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('sidebar SVG icons use a uniform opacity under the shared icon color filter',async()=>{
 const icons=['120c1','44a25','cc8d6','54234','fb224','9aaae','342a3','d1676','5d4de','4454f','ca53e','2e2b7'];
 const values=new Set();
 for(const icon of icons){
  const svg=await readFile(new URL(`../public/assets/${icon}.svg`,import.meta.url),'utf8');
  for(const [,value] of svg.matchAll(/(?:stroke|fill)-opacity="([^"]+)"/g))values.add(Number(value));
 }
 assert.ok([...values].every(value=>value===1),'sidebar icons should not encode partially transparent paths');
 const css=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');
 assert.match(css,/\.sidebar \.nav-icon[^}]*filter:brightness\(0\) invert\(1\)/);
});
