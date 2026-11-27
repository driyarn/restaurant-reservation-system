import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {state} from '../public/js/core.js';
import {profileView,bindProfile} from '../public/js/views/account.js';
import {authRoutes} from '../src/features/auth/routes.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function profileFixture(t,role='customer',phone=''){
 const previous={...state};
 state.user={id:'profile-id',display_name:'Test User',email:'user@example.test',role,phone};
 const dom=new JSDOM(`<div id="notifications"></div>${profileView()}`,{url:'https://example.test/'});
 const keys=['window','document','FormData','Event','fetch'];
 const saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
 for(const key of keys.filter(key=>key!=='fetch'))globalThis[key]=dom.window[key];
 const requests=[];
 globalThis.fetch=async(url,options)=>{requests.push({url,...options});return {ok:true,json:async()=>({data:{...state.user,...JSON.parse(options.body)}})};};
 bindProfile();
 t.after(()=>{Object.assign(globalThis,saved);Object.assign(state,previous);dom.window.close();});
 return {form:document.querySelector('#profile-form'),requests,async send(){this.form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();}};
}

for(const role of ['customer','staff','admin','super_admin'])test(`${role} profile uses a separate fixed +63 phone prefix`,t=>{
 const {form}=profileFixture(t,role);
 const input=form.elements.phone;
 assert.equal(form.querySelector('.phone-country-code')?.textContent,'+63');
 assert.equal(input.placeholder,'9XX XXX XXXX');
 assert.equal(input.maxLength,10);
 assert.equal(input.getAttribute('inputmode'),'numeric');
 assert.equal(input.pattern,'9[0-9]{9}');
});

test('profile rejects incomplete, malformed, or non-Philippine phone numbers before saving',async t=>{
 const f=profileFixture(t);
 const input=f.form.elements.phone;
 for(const invalid of ['9','917123456','09171234567','+639171234567','8171234567','917-123-4567','917123 4567','９１７１２３４５６７']){
  input.value=invalid;
  await f.send();
  assert.equal(f.requests.length,0,invalid);
  assert.equal(input.getAttribute('aria-invalid'),'true',invalid);
 }
});

test('profile stores a complete Philippine mobile number with the fixed +63 prefix',async t=>{
 const f=profileFixture(t);
 f.form.elements.phone.value='9171234567';
 await f.send();
 assert.equal(f.requests.length,1);
 assert.deepEqual(JSON.parse(f.requests[0].body),{display_name:'Test User',phone:'+639171234567'});
});

function patchHandler(calls){
 const data={id:'profile-id',display_name:'Test User'};
 const db={from(table){return {update(body){calls.push({table,body});return {eq(){return {select(){return {single:async()=>({data:{...data,...body}})}}}}}}}}};
 return {db,run:authRoutes().stack.find(layer=>layer.route?.path==='/me'&&layer.route.methods.patch).route.stack.at(-1).handle};
}

test('PATCH me accepts only the normalized +63 Philippine mobile format',async()=>{
 const calls=[];const h=patchHandler(calls);const res={json(){}};
 for(const phone of ['09171234567','9171234567','+628123456789','+639171234567x','+63917123456','+63917123456789']){
  await assert.rejects(()=>h.run({body:{phone},actor:{id:'profile-id'},db:h.db},res),error=>error.status===400);
 }
 assert.equal(calls.length,0);
 await h.run({body:{phone:'+639171234567'},actor:{id:'profile-id'},db:h.db},res);
 assert.deepEqual(calls.at(-1).body,{phone:'+639171234567'});
});
