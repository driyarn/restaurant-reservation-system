import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as core from '../public/js/core.js';
import {authView} from '../public/js/views/public.js';
import {dashboardView} from '../public/js/views/account.js';

const css=await readFile(new URL('../public/css/app.css',import.meta.url),'utf8');
function setup(){
 const dom=new JSDOM('<style>'+css+'</style><div id="app"></div><dialog id="dialog"></dialog>',{url:'https://example.com/'});
 Object.assign(globalThis,{document:dom.window.document,window:dom.window,location:dom.window.location,FormData:dom.window.FormData});
 const dialog=document.querySelector('dialog');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
 return dom;
}

test('password eyes independently reveal and conceal auth values without submitting or changing autocomplete',()=>{
 const dom=setup();try{
  assert.equal(typeof core.bindPasswordToggles,'function','password visibility controls have a binder');
  core.bindPasswordToggles();core.bindPasswordToggles();
  for(const route of ['/signin','/signup','/reset']){
   document.querySelector('#app').innerHTML=authView(route);
   const form=document.querySelector('form');let submitted=0;form.addEventListener('submit',event=>{event.preventDefault();submitted++;});
   const inputs=[...form.querySelectorAll('input[type="password"]')];
   assert.equal(inputs.length,route==='/signin'?1:2);
   for(const input of inputs){
    input.value='A secret & value';const autocomplete=input.autocomplete;
    const button=input.parentElement.querySelector('button');assert.ok(button,'eye sits inside the password field wrapper');
    assert.equal(button.type,'button');assert.equal(button.getAttribute('aria-controls'),input.id);assert.equal(button.getAttribute('aria-pressed'),'false');assert.match(button.getAttribute('aria-label'),/show/i);
    button.click();assert.equal(input.type,'text');assert.equal(button.getAttribute('aria-pressed'),'true');assert.match(button.getAttribute('aria-label'),/hide/i);
    assert.equal(input.autocomplete,autocomplete);assert.equal(new FormData(form).get(input.name),'A secret & value');
    assert.ok(inputs.filter(other=>other!==input).every(other=>other.type==='password'));
    button.click();assert.equal(input.type,'password');assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(submitted,0);
   }
  }
 }finally{dom.window.close();}
});

test('open modals clip the rounded shell and let the inner body scroll',()=>{
 const dom=setup();try{
  const dialog=core.modal('Long form','<form><textarea></textarea></form>');
  const shell=window.getComputedStyle(dialog),body=window.getComputedStyle(dialog.querySelector('.dialog-body'));
  assert.equal(shell.overflow,'hidden');assert.equal(shell.display,'flex');assert.equal(shell.flexDirection,'column');
  assert.equal(shell.borderRadius,'20px');assert.equal(shell.maxHeight,'90vh');assert.equal(body.overflowY,'auto');assert.equal(body.minHeight,'0');
  assert.equal(window.getComputedStyle(dialog.querySelector('.dialog-header')).flexShrink,'0');
 }finally{dom.window.close();}
});

test('shell headers can grow with wrapped page descriptions',()=>{
 const dom=setup();try{
  document.querySelector('#app').innerHTML='<header class="topbar"><div><h1>Point of sale</h1><p>Create package sales, manage payments, and review guest booking details.</p></div></header>';
  const header=window.getComputedStyle(document.querySelector('.topbar'));
  assert.equal(header.height,'auto');assert.equal(header.minHeight,'80px');
 }finally{dom.window.close();}
});
