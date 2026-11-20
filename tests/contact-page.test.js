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

test('contact message validates inputs before submitting',async()=>{
 const {contactMessage}=await import('../public/js/views/contact.js');
 const values={name:' Alex Taylor ',email:'alex@example.com',subject:' Event & registration? ',message:'A private celebration\nfor 12 guests.'};
 const data=contactMessage(values);assert.equal(data.subject,'Event & registration?');assert.equal(data.name,'Alex Taylor');assert.equal(data.message,values.message);
 for(const name of Object.keys(values))assert.throws(()=>contactMessage({...values,[name]:' '}));
 assert.throws(()=>contactMessage({...values,email:'not an email'}));assert.throws(()=>contactMessage({...values,message:'a'.repeat(2001)}));
 assert.throws(()=>contactMessage({...values,subject:'Hello\r\nBcc: other@example.com'}));
});

test('contact submission sends validated message and reports acceptance',async()=>{
 const {bindContact}=await import('../public/js/views/contact.js');
 const dom=new JSDOM('<div id="notifications"></div>'+infoView('/contact'),{url:'https://example.com/#/contact'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});
 try{
  const drafts=[];bindContact(url=>drafts.push(url));const form=document.querySelector('#contact-form');form.requestSubmit();assert.equal(drafts.length,0);
  Object.assign(form.elements.name,{value:'Alex'});form.elements.email.value='alex@example.com';form.elements.subject.value='Event';form.elements.message.value='A private celebration';form.requestSubmit();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(drafts.length,1);assert.match(document.querySelector('#contact-status').textContent,/submitted/i);assert.equal(drafts[0].email,'alex@example.com');assert.doesNotMatch(document.querySelector('#contact-status').textContent,/successfully sent|delivered/i);assert.equal(form.elements.message.value,'A private celebration');
 }finally{dom.window.close();}
});

test('contact SMTP failure retains the message and does not claim submission',async()=>{
 const {bindContact}=await import('../public/js/views/contact.js');const dom=new JSDOM('<div id="notifications"></div>'+infoView('/contact'),{url:'https://example.com/#/contact'});const keys=['window','document','FormData'];const previous=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));Object.assign(globalThis,{window:dom.window,document:dom.window.document,FormData:dom.window.FormData});
 try{bindContact(async()=>{throw Error('Your message could not be submitted.');});const form=document.querySelector('#contact-form');for(const [key,value] of Object.entries({name:'Alex',email:'alex@example.com',subject:'Event',message:'A private celebration'}))form.elements[key].value=value;form.requestSubmit();await new Promise(r=>setImmediate(r));assert.equal(document.querySelector('#contact-status').textContent,'');assert.match(form.textContent,/could not be submitted/);assert.equal(form.elements.message.value,'A private celebration');}finally{Object.assign(globalThis,previous);dom.window.close();}
});
test('contact name rejects digits and special characters',async()=>{const {contactMessage}=await import('../public/js/views/contact.js');const base={name:'Alex',email:'alex@example.com',subject:'Event',message:'Hello'};assert.throws(()=>contactMessage({...base,name:'Alex123'}));assert.throws(()=>contactMessage({...base,name:'Alex!'}));assert.equal(contactMessage({...base,name:"Alex O'Neil"}).name,"Alex O'Neil");});
