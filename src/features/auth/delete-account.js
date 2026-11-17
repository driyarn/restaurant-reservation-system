import {AppError,unwrap} from '../../lib/errors.js';

export async function deleteCustomerAccount({clients,actor,password}) {
  if(actor.role!=='customer')throw new AppError(403,'FORBIDDEN','Only customers can delete their own account.');
  if(!clients?.admin||!clients.forPasswordVerification)throw new AppError(503,'NOT_CONFIGURED','Account deletion is unavailable.');
  const verifier=clients.forPasswordVerification();
  let verifiedSession=false;
  try {
    const {data,error}=await verifier.auth.signInWithPassword({email:actor.email,password});
    verifiedSession=Boolean(data?.session?.access_token);
    if(error||data?.user?.id!==actor.id||!verifiedSession)throw new AppError(400,'INVALID_PASSWORD','Enter your current password to delete your account.');
    const result=unwrap(await clients.admin.rpc('request_customer_deletion',{p_user_id:actor.id}));
    // The committed inactive profile immediately denies private-data access.
    // A revocation outage must not misreport the committed lifecycle as failed.
    try{await verifier.auth.signOut({scope:'global'});}catch{/* Inactive-profile guards remain effective. */}
    return result;
  } finally {
    // Revoke just the temporary password-verification session on every outcome.
    // Do not globally sign out the customer's other sessions when deletion fails.
    if(verifiedSession)try{await verifier.auth.signOut({scope:'local'});}catch{/* The deleted Auth identity may already be unavailable. */}
  }
}

export async function restoreCustomerAccount({clients,email,password}) {
  if(!clients?.admin||!clients.forPasswordVerification)throw new AppError(503,'NOT_CONFIGURED','Account recovery is unavailable.');
  const verifier=clients.forPasswordVerification();
  let verifiedSession=false;
  try {
    const {data,error}=await verifier.auth.signInWithPassword({email,password});
    verifiedSession=Boolean(data?.session?.access_token);
    if(error||!data?.user?.id||!verifiedSession)throw new AppError(400,'INVALID_CREDENTIALS','Check your email and current password.');
    // This service-only RPC enforces customer role, pending deletion and deadline.
    unwrap(await clients.admin.rpc('restore_customer_account',{p_user_id:data.user.id}));
    return {restored:true};
  } finally {
    if(verifiedSession)try{await verifier.auth.signOut({scope:'local'});}catch{/* Never return temporary credentials to the browser. */}
  }
}
