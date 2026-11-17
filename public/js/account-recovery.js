import {state,esc,field,formFooter,modal,closeModal,formError,buttonBusy} from './core.js';

export function openAccountRecovery(email){
 const dialog=modal('Restore your account?',`<p>Your account is deactivated. Do you want to cancel deactivation and restore it? Recovery is available only within the 30-day grace period, before the deletion deadline. To confirm your identity, enter your current password again.</p><p>${esc(email)}</p><form>${field('restore_password','Current password',{type:'password',attrs:'autocomplete="current-password" maxlength="1024"'})}${formFooter('Restore my account')} <button class="btn btn-outline-primary" type="button" data-keep-deactivated>Keep deactivated</button></form>`);
 const form=dialog.querySelector('form');
 dialog.addEventListener('close',()=>{form.elements.restore_password.value='';},{once:true});
 dialog.querySelector('[data-keep-deactivated]').onclick=()=>closeModal();
 form.onsubmit=async event=>{
  event.preventDefault();const button=form.querySelector('[type="submit"]');
  if(button.disabled||!form.reportValidity())return;
  const release=buttonBusy(button),controls=[...dialog.querySelectorAll('[data-close],[data-keep-deactivated]')];
  controls.forEach(control=>{control.disabled=true;});
  const preventCancel=event=>event.preventDefault();dialog.addEventListener('cancel',preventCancel);
  form.querySelector('[data-form-error]').hidden=true;
  try{
   const response=await fetch('/api/account/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:form.elements.restore_password.value})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error?.message||'Your account could not be restored. Please try again.');
   if(result.data?.restored!==true)throw new Error('The server did not confirm account restoration. Please try again.');
   form.elements.restore_password.value='';
   state.accountLifecycleNotice='Your account has been restored. Please sign in normally.';
   closeModal();window.dispatchEvent(new Event('app:refresh'));
  }catch(error){formError(form,error);}
  finally{release();controls.forEach(control=>{control.disabled=false;});dialog.removeEventListener('cancel',preventCancel);}
 };
}
