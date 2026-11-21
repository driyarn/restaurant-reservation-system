import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {table} from '../public/js/core.js';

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
