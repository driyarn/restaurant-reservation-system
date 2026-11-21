import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {authView} from '../public/js/views/public.js';
import {enhanceAuthDocument,enhancePolicyBack,clearAuthDraft} from '../public/js/auth-form-enhancements.js';
import {infoView} from '../public/js/views/public.js';

test('sign up places the required agreement above the submit controls',()=>{
 const dom=new JSDOM(authView('/signup'));
 try{
  enhanceAuthDocument(dom.window.document,'/signup');
  const form=dom.window.document.querySelector('#auth-form');
  const agreement=form.elements.agreement.closest('div');
  const error=form.querySelector('[data-form-error]');
  const button=form.querySelector('button[type="submit"]');
  assert.equal(agreement.nextElementSibling,error,'agreement must precede the submit error region');
  assert.equal(error.nextElementSibling,button,'submit button must follow the error region');
 }finally{dom.window.close();}
});

test('sign in keeps the policy links outside the form agreement',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  enhanceAuthDocument(dom.window.document,'/signin');
  const document=dom.window.document;
  const form=document.querySelector('#auth-form');
  const remember=form.elements.remember.closest('div');
  assert.equal(form.elements.agreement,undefined);
  assert.equal(document.querySelector('.auth-links.small'),null);
  assert.ok(remember);
 }finally{dom.window.close();}
});

test('sign in keeps policy links in the required agreement and removes the bottom policy links',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  enhanceAuthDocument(dom.window.document,'/signin');
  const document=dom.window.document;
  assert.equal(document.querySelector('#signin-agreement'),null);
  assert.equal(document.querySelectorAll('a[href="#/terms"]').length,0);
  assert.equal(document.querySelectorAll('a[href="#/privacy"]').length,0);
  assert.ok(document.querySelector('.auth-links a[href="#/signup"]'));
 }finally{dom.window.close();}
});

test('sign-in fields survive the auth page being rendered again after policy navigation',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  const document=dom.window.document;
  enhanceAuthDocument(document,'/signin');
  document.querySelector('[name="email"]').value='customer@example.com';
  document.querySelector('[name="password"]').value='secret-password';
  document.querySelector('[name="email"]').dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  document.body.innerHTML=authView('/signin').match(/<main[\s\S]*<\/main>/)[0];
  enhanceAuthDocument(document,'/signin');
  assert.equal(document.querySelector('[name="email"]').value,'customer@example.com');
  assert.equal(document.querySelector('[name="password"]').value,'secret-password');
 }finally{dom.window.close();}
});

test('policy Back returns to the sign-up form that opened it',()=>{
 const dom=new JSDOM(infoView('/terms'));
 try{
  enhancePolicyBack(dom.window.document,'#/terms?from=/signup');
  const link=dom.window.document.querySelector('.privacy-copy a');
  assert.equal(link.getAttribute('href'),'#/signup');
  assert.equal(link.textContent,'Back to sign up');
 }finally{dom.window.close();}
});

test('privacy page explains necessary browser storage and its sign-in preference',()=>{
 const dom=new JSDOM(infoView('/privacy'));
 try{
  const text=dom.window.document.querySelector('.privacy-copy').textContent;
  assert.match(text,/browser storage/i);
  assert.match(text,/local storage/i);
  assert.match(text,/session storage/i);
  assert.match(text,/Remember me/);
  assert.match(text,/advertising or analytics cookies/i);
 }finally{dom.window.close();}
});

test('sign-in draft clears on sign-out unless Remember Me was selected',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  const form=dom.window.document.querySelector('#auth-form');
  enhanceAuthDocument(dom.window.document,'/signin');
  form.elements.email.value='customer@example.com';form.elements.password.value='secret';
  form.elements.email.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  clearAuthDraft('/signin',{preserveRemembered:true});
  const fresh=new JSDOM(authView('/signin'));enhanceAuthDocument(fresh.window.document,'/signin');
  assert.equal(fresh.window.document.querySelector('[name="email"]').value,'');
  assert.equal(fresh.window.document.querySelector('[name="password"]').value,'');fresh.window.close();
 }finally{dom.window.close();}
});

test('remembered sign-in draft survives sign-out',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  const form=dom.window.document.querySelector('#auth-form');enhanceAuthDocument(dom.window.document,'/signin');
  form.elements.email.value='customer@example.com';form.elements.password.value='secret';form.elements.remember.checked=true;
  form.elements.remember.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  clearAuthDraft('/signin',{preserveRemembered:true});
  const fresh=new JSDOM(authView('/signin'));enhanceAuthDocument(fresh.window.document,'/signin');
  assert.equal(fresh.window.document.querySelector('[name="email"]').value,'customer@example.com');
  assert.equal(fresh.window.document.querySelector('[name="password"]').value,'secret');fresh.window.close();
 }finally{dom.window.close();}
});

 for(const route of ['/signup','/forgot','/reset','/verify']){
 test(`${route} has no bottom policy links`,()=>{
  const dom=new JSDOM(authView(route));
  try{
   enhanceAuthDocument(dom.window.document,route);
   assert.equal(dom.window.document.querySelector('.auth-links.small'),null);
  }finally{dom.window.close();}
 });
}
