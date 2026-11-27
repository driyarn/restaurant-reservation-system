import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('public navigation stays fixed and clears space for every page',async()=>{
 const css=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');
 assert.match(css,/\.public-header\s*\{[^}]*position:\s*fixed/);
 assert.match(css,/\.public-header\s*\{[^}]*top:\s*0/);
 assert.match(css,/\.public-header\s*\+\s*#main\s*\{[^}]*margin-top:\s*var\(--public-header-height\)/);
});

test('Home and Contact Us fit the desktop viewport below the fixed header',async()=>{
 const appCss=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');
 const contactCss=await readFile(new URL('../public/css/contact.css',import.meta.url),'utf8');
 assert.match(appCss,/@media\s*\(min-width:\s*801px\)[^{]*\{[^}]*\.public-home\s*\{[^}]*height:\s*calc\(100dvh\s*-\s*var\(--public-header-height\)\)[^}]*overflow:\s*hidden/);
 assert.match(appCss,/\.public-home\s*\.home-hero\s*\{[^}]*height:\s*100%/);
 assert.match(contactCss,/@media\s*\(min-width:\s*801px\)[^{]*\{[^}]*\.contact-page\s*\{[^}]*height:\s*calc\(100dvh\s*-\s*var\(--public-header-height\)\)[^}]*overflow:\s*hidden/);
});
