import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {authView} from '../public/js/views/public.js';
import {enhanceAuthDocument} from '../public/js/auth-form-enhancements.js';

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
  assert.ok(document.querySelector('.auth-links.small a[href="#/terms"]'));
  assert.ok(remember);
 }finally{dom.window.close();}
});

test('sign in keeps policy links in the required agreement and removes the bottom policy links',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  enhanceAuthDocument(dom.window.document,'/signin');
  const document=dom.window.document;
  assert.equal(document.querySelector('#signin-agreement'),null);
  assert.equal(document.querySelectorAll('a[href="#/terms"]').length,1);
  assert.equal(document.querySelectorAll('a[href="#/privacy"]').length,1);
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

for(const route of ['/signup','/forgot','/reset','/verify']){
 test(`${route} retains its bottom Booking terms and Privacy links`,()=>{
  const dom=new JSDOM(authView(route));
  try{
   const links=dom.window.document.querySelector('.auth-links.small');
   assert.ok(links);
   assert.equal(links.querySelector('a[href="#/terms"]').textContent,'Booking terms');
   assert.equal(links.querySelector('a[href="#/privacy"]').textContent,'Privacy');
  }finally{dom.window.close();}
 });
}
