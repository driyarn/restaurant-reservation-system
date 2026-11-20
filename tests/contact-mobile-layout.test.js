import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('mobile contact layout keeps details and form fields in compact two-column grids',async()=>{
 const css=await readFile(new URL('../public/css/contact.css',import.meta.url),'utf8');
 assert.match(css,/\.contact-details,\.contact-fields\{grid-template-columns:1fr 1fr;gap:10px\}/);
 assert.match(css,/\.contact-delivery\{display:inline-block;vertical-align:middle/);
 assert.match(css,/\.contact-send \.btn\{width:auto;min-width:0/);
});
