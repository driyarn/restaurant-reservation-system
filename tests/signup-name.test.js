import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {authView,bindAuth} from '../public/js/views/public.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(t){
 const dom=new JSDOM('<div id="app"></div>',{url:'https://restaurant.example/#/signup'});
 const keys=['window','document','location','FormData'];
 const saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
 for(const key of keys)globalThis[key]=dom.window[key];
 const previous={client:state.client,user:state.user,session:state.session};
 const requests=[];
 state.client={auth:{signUp:async args=>{requests.push(args);return {data:{session:null},error:null};}}};
 document.querySelector('#app').innerHTML=authView('/signup');bindAuth('/signup');
 const form=document.querySelector('form');
 form.elements.email.value='customer@example.test';
 form.elements.password.value='Password123!';form.elements.confirm.value='Password123!';
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,previous);dom.window.close();});
 return {form,requests,send:async name=>{form.elements.display_name.value=name;form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();}};
}

for(const name of ['Prince',' Ana ','Ana Maria!','Ana123 Maria','Ana-Maria Cruz',"Ana O'Neil",'Ana 😀','\u0301 Ana','Ana \u0301','A'.repeat(99)+' B']){
 test(`signup rejects invalid full name ${JSON.stringify(name)} before contacting Auth`,async t=>{
  const ui=setup(t);await ui.send(name);
  assert.equal(ui.requests.length,0);
  const error=ui.form.querySelector('[data-form-error]');assert.equal(error.hidden,false);assert.match(error.textContent,/name/i);
  assert.match(error.textContent,/^Enter your full name/);
  assert.equal(ui.form.elements.display_name.getAttribute('aria-invalid'),'true');
  assert.equal(location.hash,'#/signup');
 });
}

for(const [input,expected] of [['  Ana   Maria  ','Ana Maria'],['Jose\u0301\tDela\u00a0Cruz','Jose\u0301 Dela Cruz'],['李 小龍','李 小龍'],['अमित कुमार','अमित कुमार'],['A'.repeat(98)+' B','A'.repeat(98)+' B']]){
 test(`signup accepts and normalizes ${JSON.stringify(input)}`,async t=>{
  const ui=setup(t);await ui.send(input);
  assert.equal(ui.requests.length,1);assert.equal(ui.requests[0].options.data.display_name,expected);
  assert.equal(location.hash,'#/verify');
 });
}

test('a corrected full name can be submitted after validation fails',async t=>{
 const ui=setup(t);await ui.send('Prince');assert.equal(ui.requests.length,0);
 await ui.send('Prince Rogers');assert.equal(ui.requests.length,1);
 assert.equal(ui.form.querySelector('[data-form-error]').hidden,true);
 assert.equal(ui.form.elements.display_name.hasAttribute('aria-invalid'),false);
});
