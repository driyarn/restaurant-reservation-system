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
    unwrap(await clients.admin.rpc('check_customer_deletion',{p_user_id:actor.id}));
    // The Auth deletion transaction also runs the obligation/anonymization trigger.
    // Its session cascades revoke refresh tokens; inactive-profile RLS rejects old JWTs.
    const removed=await clients.admin.auth.admin.deleteUser(actor.id,false);
    if(removed.error)throw new AppError(503,'DELETE_FAILED','Your account could not be deleted. Please try again; resolve any active reservations or pending refunds first.');
    return {deleted:true};
  } finally {
    // Revoke just the temporary password-verification session on every outcome.
    // Do not globally sign out the customer's other sessions when deletion fails.
    if(verifiedSession)try{await verifier.auth.signOut({scope:'local'});}catch{/* The deleted Auth identity may already be unavailable. */}
  }
}
