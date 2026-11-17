import {state,field,formFooter,formError,buttonBusy,notify} from './core.js';

export function accountRecoveryView(){
 return `<main id="main" class="auth-bg"><section class="auth-card"><div class="auth-form"><h1>Restore your account</h1><p class="subtitle">Cancel a requested account deletion within the 30-day grace period, before your recovery deadline. Enter the email and current password for that account. Suspended accounts cannot be restored here.</p><form id="auth-form">${field('email','Email address',{type:'email',attrs:'autocomplete="email" maxlength="254"'})}${field('password','Current password',{type:'password',attrs:'autocomplete="current-password" maxlength="1024"'})}${formFooter('Restore my account')}</form><p class="mt-3"><a href="#/signin">Back to sign in</a></p></div><aside class="auth-art" aria-label="Candlelit fine dining"></aside></section></main>`;
}

export function bindAccountRecovery(){
 const form=document.querySelector('#auth-form');
 if(!form)return;
 form.onsubmit=async event=>{
  event.preventDefault();
  const button=form.querySelector('[type="submit"]');
  if(button.disabled||!form.reportValidity())return;
  const release=buttonBusy(button);
  form.querySelector('[data-form-error]').hidden=true;
  try{
   // This public endpoint verifies credentials on the server. It must never
   // sign the browser into a pending-deletion account or refresh its session.
   const response=await fetch('/api/account/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:form.elements.email.value,password:form.elements.password.value})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error?.message||'Your account could not be restored. Please try again.');
   if(result.data?.restored!==true)throw new Error('The server did not confirm account restoration. Please try again.');
   form.elements.password.value='';
   try{await state.client?.auth.signOut({scope:'local'});}catch{/* Local application state is cleared below. */}
   state.session=null;state.user=null;state.promotions=[];state.accountLifecycleNotice='Your account has been restored. Please sign in normally.';
   location.hash='/signin';
   notify('Your account has been restored. Please sign in normally.');
  }catch(error){formError(form,error);}
  finally{release();}
 };
}
