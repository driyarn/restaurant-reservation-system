import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {table} from '../public/js/core.js';
import {createMobileNavScrollLock} from '../public/js/mobile-nav-scroll-lock.js';

test('table supports a scoped class for mobile responsive data tables',()=>{
 const document=new JSDOM(table(['Reservation'],['<tr><td>Private dinner</td></tr>'],{className:'operational-data-table'})).window.document;
 assert.ok(document.querySelector('.table-responsive.operational-data-table'));
});

test('operational data tables preserve horizontal cells only in the mobile stylesheet',async()=>{
 const css=await readFile(new URL('../public/css/mobile.css',import.meta.url),'utf8');
 assert.match(css,/\.operational-data-table\s*\.table\s*\{[^}]*min-width:/);
 assert.match(css,/\.operational-data-table\s+\.table\s+(?:th,|td)/);
 assert.match(css,/\.operational-data-table\s+\.btn\s*\{[^}]*white-space:\s*nowrap/);
});

test('catalog, accounting, and user tables use scoped mobile overflow rules',async()=>{
 const css=await readFile(new URL('../public/css/mobile.css',import.meta.url),'utf8');
 assert.match(css,/#catalog-list \.table-responsive,#users-list \.table-responsive,\.charts-grid\+section \.table-responsive/);
 assert.match(css,/#catalog-list \.table,#users-list \.table,\.charts-grid\+section \.table/);
 assert.match(css,/#catalog-list \.btn,#users-list \.btn/);
});

test('promotion actions and receipt payment tables have dedicated mobile layout rules',async()=>{
 const css=await readFile(new URL('../public/css/mobile.css',import.meta.url),'utf8');
 assert.match(css,/\.promotion-row>\[data-edit-promotion\],\.promotion-row>\[data-archive-promotion\]\s*\{/);
 assert.match(css,/\.receipt h3\+\.table-responsive\s*\{/);
 assert.match(css,/\.receipt h3\+\.table-responsive \.btn\s*\{[^}]*white-space:\s*nowrap/);
});

test('mobile navigation locks page scrolling and keeps drawer scrolling enabled',async()=>{
 const css=await readFile(new URL('../public/css/mobile.css',import.meta.url),'utf8');
 const app=await readFile(new URL('../public/js/app.js',import.meta.url),'utf8');
 assert.match(app,/setMobileNavScrollLock\(isOpen&&window\.matchMedia\('\(max-width: 800px\)'\)\.matches\)/);
 assert.match(css,/@media screen and \(max-width:800px\)[\s\S]*?body\.mobile-nav-locked\s*\{[^}]*position:\s*fixed/);
 assert.match(css,/body\.mobile-nav-locked[^}]*touch-action:\s*none/);
 assert.match(css,/\.mobile-nav-locked \.sidebar nav[^}]*touch-action:\s*pan-y/);
});

test('mobile navigation lock restores the page scroll position when released',()=>{
 const dom=new JSDOM('<body></body>');
 const {document}=dom.window;
 const scrollCalls=[];
 Object.defineProperty(dom.window,'scrollY',{value:420,configurable:true});
 dom.window.scrollTo=(x,y)=>scrollCalls.push([x,y]);
 const setLocked=createMobileNavScrollLock(document,dom.window);
 setLocked(true);
 assert.ok(document.body.classList.contains('mobile-nav-locked'));
 assert.equal(document.body.style.top,'-420px');
 setLocked(false);
 assert.equal(document.body.classList.contains('mobile-nav-locked'),false);
 assert.equal(document.body.style.top,'');
 assert.deepEqual(scrollCalls,[[0,420]]);
});

test('operational reservations heading shares the mobile action row at a compact size',async()=>{
 const css=await readFile(new URL('../public/css/mobile.css',import.meta.url),'utf8');
 assert.match(css,/\.topbar\.reservations-header\.reservation-header:not\(\.welcome-header\)\s*\{[^}]*grid-template-columns:\s*44px minmax\(0,1fr\) auto/);
 assert.match(css,/\.topbar\.reservations-header\.reservation-header:not\(\.welcome-header\)>div:first-child>div\s*\{[^}]*grid-row:\s*1/);
 assert.match(css,/\.topbar\.reservations-header\.reservation-header:not\(\.welcome-header\) h1\s*\{[^}]*font-size:\s*clamp\(15px,4vw,19px\)/);
});
