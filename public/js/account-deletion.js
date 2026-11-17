import {state,api,field,formFooter,modal,closeModal,formError,buttonBusy,notify,date} from './core.js';

const warning='Resolve all bookings, balances and refunds before deleting your account. After confirming your current password, your account is deactivated and you are signed out. You have a 30-day grace period to restore your account from Sign in. After the recovery deadline, your sign-in identity and personal profile details will be permanently removed. Anonymized reservation, payment and audit history will be retained.';

export function accountDeletionSection(){
 if(state.user?.role!=='customer')return '';
 return `<section class="panel"><div class="panel-body"><h3>Delete account</h3><p class="small muted">${warning}</p><button class="btn btn-outline-danger" type="button" id="delete-account">Delete my account</button></div></section>`;
}

export function bindAccountDeletion(){
 document.querySelector('#delete-account')?.addEventListener('click',()=>{
  if(state.user?.role!=='customer')return;
  const dialog=modal('Deactivate and schedule deletion',`<p>${warning}</p><form>${field('password','Current password',{type:'password',attrs:'autocomplete="current-password"'})}${formFooter('Deactivate my account')} <button class="btn btn-outline-primary" type="button" data-cancel-deletion>Cancel</button></form>`);
  const form=dialog.querySelector('form');
  const password=form.elements.password;
  dialog.addEventListener('close',()=>{password.value='';},{once:true});
  dialog.querySelector('[data-cancel-deletion]').onclick=()=>closeModal();
  form.onsubmit=async event=>{
   event.preventDefault();
   const button=form.querySelector('[type="submit"]');
   if(button.disabled||!form.reportValidity())return;
   const release=buttonBusy(button);
   const closeButtons=[...dialog.querySelectorAll('[data-close],[data-cancel-deletion]')];
   closeButtons.forEach(control=>{control.disabled=true;});
   const preventCancel=event=>event.preventDefault();
   dialog.addEventListener('cancel',preventCancel);
   form.querySelector('[data-form-error]').hidden=true;
   try{
    const result=await api('/me',{method:'DELETE',body:{password:password.value}});
    if(result?.deactivated!==true||!Number.isFinite(Date.parse(result.delete_after)))throw new Error('The server did not confirm account deactivation. Please try again.');
    password.value='';
    try{
     // The Auth SDK clears its stored session even when remote sign-out
     // returns an error after the account has been deactivated.
     await state.client.auth.signOut({scope:'local'});
    }catch{
     // A deactivated account must never keep the application signed in.
    }finally{
     state.user=null;state.session=null;state.promotions=[];state.accountLifecycleNotice=`Your account is deactivated. Restore it from Sign in before ${date(result.delete_after)} to cancel deletion.`;
     closeModal();location.hash='/signin';
    }
    notify(`Your account is deactivated. Restore it from Sign in before ${date(result.delete_after)} to cancel deletion.`);
   }catch(error){formError(form,error);}
   finally{
    release();closeButtons.forEach(control=>{control.disabled=false;});
    dialog.removeEventListener('cancel',preventCancel);
   }
  };
 });
}
