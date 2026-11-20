import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {authView} from '../public/js/views/public.js';

test('sign in places the required agreement between remember me and the submit controls',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  const document=dom.window.document;
  const form=document.querySelector('#auth-form');
  const remember=form.elements.remember.closest('div');
  const agreement=form.elements.agreement.closest('div');
  const error=form.querySelector('[data-form-error]');
  const button=form.querySelector('button[type="submit"]');
  assert.equal(remember.nextElementSibling,agreement,'agreement must follow Remember me');
  assert.equal(agreement.nextElementSibling,error,'agreement must precede the submit error region');
  assert.equal(error.nextElementSibling,button,'submit button must follow the error region');
 }finally{dom.window.close();}
});

test('sign in keeps policy links in the required agreement and removes the bottom policy links',()=>{
 const dom=new JSDOM(authView('/signin'));
 try{
  const document=dom.window.document;
  assert.equal(document.querySelector('.auth-links.small'),null);
  const agreement=document.querySelector('#signin-agreement');
  assert.ok(agreement);
  assert.equal(agreement.type,'checkbox');
  assert.equal(agreement.required,true);
  const label=agreement.labels[0];
  assert.equal(label.querySelector('a[href="#/terms"]').textContent,'Terms and Conditions');
  assert.equal(label.querySelector('a[href="#/privacy"]').textContent,'Privacy Policy');
  assert.equal(document.querySelectorAll('a[href="#/terms"]').length,1);
  assert.equal(document.querySelectorAll('a[href="#/privacy"]').length,1);
  assert.ok(document.querySelector('.auth-links a[href="#/signup"]'));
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
