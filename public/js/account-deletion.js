import {state,api,field,formFooter,modal,closeModal,formError,buttonBusy,notify} from './core.js';

const warning='Deleting your account is permanent. Your sign-in identity and personal profile details will be deleted. Anonymized reservation and payment history will be retained. Resolve active bookings and pending refunds before deleting your account.';

export function accountDeletionSection(){
 if(state.user?.role!=='customer')return '';
 return `<section class="panel"><div class="panel-body"><h3>Delete account</h3><p class="small muted">${warning}</p><button class="btn btn-outline-danger" type="button" id="delete-account">Delete my account</button></div></section>`;
}

export function bindAccountDeletion(){
 document.querySelector('#delete-account')?.addEventListener('click',()=>{
  if(state.user?.role!=='customer')return;
  const dialog=modal('Permanently delete account',`<p>${warning}</p><form>${field('password','Current password',{type:'password',attrs:'autocomplete="current-password"'})}${formFooter('Permanently delete my account')} <button class="btn btn-outline-primary" type="button" data-cancel-deletion>Cancel</button></form>`);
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
    if(result?.deleted!==true)throw new Error('The server did not confirm account deletion. Please try again.');
    password.value='';
    try{
     // The Auth SDK clears its stored session even when remote sign-out
     // returns an error after the identity has been deleted.
     await state.client.auth.signOut({scope:'local'});
    }catch{
     // A deleted identity must never keep the application signed in.
    }finally{
     state.user=null;state.session=null;state.promotions=[];
     closeModal();location.hash='/signin';
    }
    notify('Your account has been permanently deleted.');
   }catch(error){formError(form,error);}
   finally{
    release();closeButtons.forEach(control=>{control.disabled=false;});
    dialog.removeEventListener('cancel',preventCancel);
   }
  };
 });
}
