import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {infoView} from '../public/js/views/public.js';

test('Contact Us includes the Figma information, form and original icons without blur',async()=>{
 const dom=new JSDOM(infoView('/contact'));try{
  const d=dom.window.document;
  assert.equal(d.querySelector('h1').textContent,'Get in Touch');
  for(const text of ['Any concerns?','Send us a Message','Brgy. Yakal, Tagaytay City, Cavite','0967-070-9069','(+63) 67-070-9069','krustykrab@gmail.com','12 pm to 12 am','FOLLOW US'])assert.ok(d.body.textContent.includes(text),text);
  for(const name of ['name','email','subject','message']){const input=d.querySelector(`[name="${name}"]`);assert.ok(input);assert.ok(input.labels.length);assert.equal(input.required,true);}
  assert.equal(d.querySelector('[name="email"]').type,'email');assert.ok(d.querySelector('a[href="mailto:krustykrab@gmail.com"]'));assert.ok(d.querySelector('a[href="tel:09670709069"]'));
  for(const name of ['39a76.svg','5a3fd.svg','c4733.svg','35b03.svg','6f05b.svg','abcee.svg','baacf.png']){assert.ok(d.querySelector(`img[src="/assets/${name}"]`),name);assert.ok((await stat(new URL('../public/assets/'+name,import.meta.url))).size>0);}
  const css=await readFile(new URL('../public/css/contact.css',import.meta.url),'utf8');assert.doesNotMatch(css,/(?:backdrop-)?filter\s*:[^;}]*blur\(/i);
 }finally{dom.window.close();}
});

test('contact draft validates inputs and encodes the intended recipient, subject and message',async()=>{
 const {contactDraft}=await import('../public/js/views/contact.js');
 const values={name:' Alex & Taylor ',email:'alex@example.com',subject:' Event & registration? ',message:'A private celebration\nfor 12 guests.'};
 const url=new URL(contactDraft(values));assert.equal(url.pathname,'krustykrab@gmail.com');assert.equal(url.searchParams.get('subject'),'Event & registration?');assert.match(url.searchParams.get('body'),/Alex & Taylor/);assert.match(url.searchParams.get('body'),/A private celebration\nfor 12 guests\./);
 for(const name of Object.keys(values))assert.throws(()=>contactDraft({...values,[name]:' '}));
 assert.throws(()=>contactDraft({...values,email:'not an email'}));assert.throws(()=>contactDraft({...values,message:'a'.repeat(2001)}));
 const safe=new URL(contactDraft({...values,subject:'Hello\r\nBcc: other@example.com'}));assert.doesNotMatch(safe.searchParams.get('subject'),/[\r\n]/);
});

test('contact submission opens a draft only after valid input and does not claim delivery',async()=>{
 const {bindContact}=await import('../public/js/views/contact.js');
 const dom=new JSDOM('<div id="notifications"></div>'+infoView('/contact'),{url:'https://example.com/#/contact'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});
 try{
  const drafts=[];bindContact(url=>drafts.push(url));const form=document.querySelector('#contact-form');form.requestSubmit();assert.equal(drafts.length,0);
  Object.assign(form.elements.name,{value:'Alex'});form.elements.email.value='alex@example.com';form.elements.subject.value='Event';form.elements.message.value='A private celebration';form.requestSubmit();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(drafts.length,1);assert.match(document.querySelector('#contact-status').textContent,/draft/i);assert.doesNotMatch(document.querySelector('#contact-status').textContent,/successfully sent|delivered/i);assert.equal(form.elements.message.value,'A private celebration');
 }finally{dom.window.close();}
});
