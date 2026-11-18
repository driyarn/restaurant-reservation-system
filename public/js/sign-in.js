import {state,api} from './core.js';
import {openAccountRecovery} from './account-recovery.js';

export async function signInAccount(form,values){
 state.authenticating=true;
 try{
  state.authStorage?.setRememberMe(Boolean(form.elements.remember.checked));
  const result=await state.client.auth.signInWithPassword({email:values.email,password:values.password});
  if(result.error)throw result.error;
  state.session=result.data.session;
  try{state.user=await api('/me');}
  catch(error){
   // A verified Auth identity is not permission to use an inactive profile.
   // Remove the temporary session before offering the explicit recovery step.
   try{await state.client.auth.signOut({scope:'local'});}catch{/* Profile guards still deny access. */}
   state.user=null;state.session=null;state.promotions=[];
   form.elements.password.value='';
   if(error.code==='ACCOUNT_RESTORE_AVAILABLE'){openAccountRecovery(values.email);return;}
   throw error;
  }
  state.accountLifecycleNotice=null;
  location.hash='/dashboard';window.dispatchEvent(new Event('app:refresh'));
 }finally{state.authenticating=false;}
}
