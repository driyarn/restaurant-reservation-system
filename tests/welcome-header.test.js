import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
test('welcome headers use the requested typeface and green',async()=>{const css=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');const dom=new JSDOM('<style>'+css+'</style><header class="topbar"><h1 class="welcome">Welcome, Alexandra!</h1></header>');try{const style=dom.window.getComputedStyle(dom.window.document.querySelector('h1'));assert.match(style.fontFamily,/Playfair Display/);assert.equal(style.color,'rgb(23, 63, 53)');}finally{dom.window.close();}});
