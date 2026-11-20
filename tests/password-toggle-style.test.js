import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('password toggle focus styling stays compact on mobile',async()=>{
 const css=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');
 const mobile=await readFile(new URL('../public/css/mobile.css',import.meta.url),'utf8');
 assert.match(css,/\.password-toggle:focus-visible\{outline:2px solid var\(--gold-dark\)!important;outline-offset:0\}/);
 assert.match(mobile,/\.password-toggle\{width:36px;height:32px;right:4px\}/);
});
