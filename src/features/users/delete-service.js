import {AppError,unwrap} from '../../lib/errors.js';

export async function deleteOperationsAccount({clients,actor,userId,password,reason}) {
  if(actor.role!=='super_admin'||actor.id===userId)throw new AppError(403,'FORBIDDEN','Only another Staff or Admin account can be anonymized.');
  if(!clients?.admin||!clients.forPasswordVerification)throw new AppError(503,'NOT_CONFIGURED','Account anonymization is unavailable.');
  const verifier=clients.forPasswordVerification();
  let verifiedSession=false;
  try {
    let result;
    try {result=await verifier.auth.signInWithPassword({email:actor.email,password});}
    catch {throw new AppError(400,'INVALID_PASSWORD','Enter your current Super Admin password.');}
    verifiedSession=Boolean(result.data?.session?.access_token);
    if(result.error||result.data?.user?.id!==actor.id||!verifiedSession)throw new AppError(400,'INVALID_PASSWORD','Enter your current Super Admin password.');
    // The service-only RPC locks and rechecks both profiles and the continuous inactivity period.
    const claim=unwrap(await clients.admin.rpc('request_operations_deletion',{p_actor_id:actor.id,p_user_id:userId,p_reason:reason}));
    if(claim?.id!==userId||!['staff','admin'].includes(claim.role)||!claim.claim_id)throw new AppError(503,'DELETE_FAILED','Account anonymization could not be authorized. Please try again.');
    let success=false;
    try {success=!(await clients.admin.auth.admin.deleteUser(userId,false)).error;}
    catch {/* Record failure below so the inactive account remains retryable. */}
    unwrap(await clients.admin.rpc('finish_account_deletion',{p_user_id:userId,p_claim_id:claim.claim_id,p_success:success}));
    if(!success)throw new AppError(503,'DELETE_FAILED','Account anonymization could not be completed. Please try again.');
    return {anonymized:true};
  } finally {
    // Never revoke the acting Super Admin's other sessions.
    if(verifiedSession)try{await verifier.auth.signOut({scope:'local'});}catch{/* Best-effort isolated session cleanup. */}
  }
}
