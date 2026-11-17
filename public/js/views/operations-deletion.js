import {state,esc,api,field,formFooter,submit,modal,closeModal,notify,superAdmin,roleLabels} from '../core.js';

export function canManageUser(user) {
  return superAdmin()&&user.id!==state.user?.id&&['staff','admin'].includes(user.role)&&!user.deleted_at;
}

function deletionEligibility(user) {
  if(user.active)return {eligible:false,message:'Deactivate this account first. Seven complete days of continuous inactivity are required.'};
  const inactive=Date.parse(user.inactive_since);
  if(!Number.isFinite(inactive))return {eligible:false,message:'Seven complete days of recorded inactivity are required. Refresh after the inactivity date is available.'};
  const remaining=inactive+7*86400000-Date.now();
  if(remaining>0){const hours=Math.ceil(remaining/3600000);return {eligible:false,message:`Waiting time remaining: ${Math.floor(hours/24)} days ${hours%24} hours. Seven complete days of continuous inactivity are required.`};}
  return {eligible:true,message:'This account has completed seven days of continuous inactivity. The server rechecks eligibility before anonymization.'};
}

function confirmAnonymization(user) {
  if(!canManageUser(user)||!deletionEligibility(user).eligible)return;
  const dialog=modal('Permanently anonymize account',`<p>This action is irreversible and cannot be undone. The Auth identity and personal information will be removed. Bookings, financial records and audit history remain under <strong>Former Staff Member</strong>.</p><form>${field('reason','Audit reason',{type:'textarea',attrs:'minlength="3" maxlength="1000"'})}${field('password','Your current Super Admin password',{type:'password',attrs:'autocomplete="current-password" maxlength="1024"'})}<div class="form-check mb-3"><input class="form-check-input" type="checkbox" id="delete-user-confirm" name="confirm" required><label class="form-check-label" for="delete-user-confirm">I understand this permanently anonymizes the account and cannot be undone.</label></div>${formFooter('Permanently anonymize')}</form>`);
  dialog.querySelector('form').onsubmit=event=>{
    event.preventDefault();
    submit(event.target,async values=>{
      await api(`/users/${user.id}`,{method:'DELETE',body:{reason:values.reason,password:values.password}});
      closeModal();notify('Account anonymized. Operational history has been preserved.');window.dispatchEvent(new Event('app:refresh'));
    });
  };
}

export function openUserAccess(user) {
  if(!user||!canManageUser(user))return;
  const eligibility=deletionEligibility(user);
  const dialog=modal('Manage account access',`<p>${esc(user.display_name)} · ${esc(user.email)}</p><form>${field('role','Role',{value:user.role,options:['staff','admin'].map(role=>({value:role,label:roleLabels[role]}))})}${field('active','Account access',{value:String(user.active),options:[{value:'true',label:'Active'},{value:'false',label:'Inactive'}]})}${field('reason','Audit reason',{type:'textarea',attrs:'minlength="3" maxlength="1000"'})}${formFooter('Update account')}</form><hr><section aria-labelledby="user-anonymize-title"><h3 id="user-anonymize-title">Permanent anonymization</h3><p>${esc(eligibility.message)}</p><button class="btn btn-outline-danger" type="button" data-delete-user ${eligibility.eligible?'':'disabled'}>Permanently anonymize account</button></section>`);
  dialog.querySelector('[data-delete-user]').onclick=()=>confirmAnonymization(user);
  dialog.querySelector('form').onsubmit=event=>{
    event.preventDefault();submit(event.target,async values=>{
      await api(`/users/${user.id}`,{method:'PATCH',body:{role:values.role,active:values.active==='true',reason:values.reason}});
      closeModal();notify('Account access updated.');window.dispatchEvent(new Event('app:refresh'));
    });
  };
}
