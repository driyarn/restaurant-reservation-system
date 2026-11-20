import {state,contentText,api,contactTelephone,field,formFooter,submit} from '../core.js';

export function contactView(backdrop=''){return `<main id="main" class="contact-page"><section class="contact-card" aria-label="Contact Us"><div class="contact-info"><h1>Get in Touch</h1><p class="contact-intro">${contentText('contactIntro')}</p><div class="contact-details"><div class="contact-detail"><img src="/assets/39a76.svg" alt=""><address><strong>${contentText('restaurantName')} Restaurant</strong><br>${contentText('location')}</address></div><div class="contact-detail"><img src="/assets/c4733.svg" alt=""><a href="mailto:${contentText('contactEmail')}">${contentText('contactEmail')}</a></div><div class="contact-detail contact-phone"><img src="/assets/5a3fd.svg" alt=""><p><a href="tel:${contactTelephone()}">${contentText('telephone')}</a>${contactTelephone()==='09670709069'?'<br><a href="tel:+63670709069">(+63) 67-070-9069</a>':''}</p></div><div class="contact-detail contact-hours"><img src="/assets/35b03.svg" alt=""><p>${contentText('openingHours')}</p></div></div><div class="contact-follow"><div class="contact-rule"><img src="/assets/6f05b.svg" alt=""></div><p>FOLLOW US</p><div class="contact-socials"><img src="/assets/baacf.png" alt="Facebook, Instagram and Twitter"></div></div></div><div class="contact-message"><a class="contact-close" href="#/" aria-label="Close contact page"><img src="/assets/abcee.svg" alt=""></a><h2>Any concerns?</h2><p class="contact-subtitle">Send us a Message</p><form id="contact-form" aria-describedby="contact-delivery"><div class="contact-fields">${field('name','Name',{value:state.user?.display_name||'',attrs:'autocomplete="name" maxlength="100"'})}${field('email','Email Address',{type:'email',value:state.user?.email||'',attrs:'autocomplete="email" maxlength="254"'})}</div>${field('subject','Subject',{attrs:'maxlength="150"'})}${field('message','Message',{type:'textarea',attrs:'rows="3" maxlength="2000"'})}<p id="contact-delivery" class="contact-delivery">Send your message directly to our team.</p><div class="contact-send">${formFooter('SEND')}</div><p id="contact-status" class="contact-status" role="status" aria-live="polite"></p></form></div></section>${backdrop?`<div class="contact-backdrop" aria-hidden="true" inert>${backdrop}</div>`:''}</main>`;}

const namePattern=/^\p{L}[\p{L}\p{M}]*(?:[ '’-]\p{L}[\p{L}\p{M}]*)*$/u;
export function contactName(value){return String(value??'').trim().replace(/\s+/gu,' ');}

export function contactMessage(values){
 const data=Object.fromEntries(['name','email','subject','message'].map(name=>[name,String(values[name]??'').trim()]));
 data.name=contactName(data.name);
 if(!namePattern.test(data.name))throw new Error('Name may contain letters, spaces, apostrophes and hyphens only.');
 if(/[\r\n]/.test(data.subject)||/[\r\n]/.test(data.name))throw new Error('Name and subject must be a single line.');
 for(const [name,max] of Object.entries({name:100,email:254,subject:150,message:2000}))if(!data[name]||data[name].length>max)throw new Error(`Please enter a valid ${name} (up to ${max} characters).`);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))throw new Error('Please enter a valid email address.');
 return data;
}

export function bindContact(sendMessage=body=>api('/contact',{method:'POST',body})){
 const form=document.querySelector('#contact-form');if(!form)return;
 const nameInput=form.elements.name;nameInput.addEventListener('input',()=>{const normalized=contactName(nameInput.value);if(nameInput.value!==normalized)nameInput.value=normalized;nameInput.setCustomValidity(normalized&&!namePattern.test(normalized)?'Name may contain letters, spaces, apostrophes and hyphens only.':'');});
 form.onsubmit=event=>{event.preventDefault();submit(form,async values=>{
  const message=contactMessage(values);await sendMessage(message);
  document.querySelector('#contact-status').textContent='Your message has been submitted to our team.';
 });};
}
