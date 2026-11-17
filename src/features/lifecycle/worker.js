import {timingSafeEqual} from 'node:crypto';
import {AppError,unwrap} from '../../lib/errors.js';
import {lifecycleMessage} from './email.js';

export function schedulerAuthorized(header,secret){
 if(!secret||typeof header!=='string')return false;
 const actual=Buffer.from(header),expected=Buffer.from('Bearer '+secret);
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export async function runAccountLifecycle({clients,sendMail,appUrl}){
 if(!clients?.admin)throw new AppError(503,'NOT_CONFIGURED','Account lifecycle processing is unavailable.');
 const admin=clients.admin,result={deleted:0,deletionFailed:0,emailsSent:0,emailFailed:0};
 const jobs=unwrap(await admin.rpc('claim_account_deletions',{p_limit:5}))||[];
 for(const job of jobs){
  let success=false;
  try{const removed=await admin.auth.admin.deleteUser(job.id,false);success=!removed.error||removed.error.code==='user_not_found';}catch{/* Retry the durable claim later. */}
  unwrap(await admin.rpc('finish_account_deletion',{p_user_id:job.id,p_claim_id:job.claim_id,p_success:success}));
  result[success?'deleted':'deletionFailed']++;
 }
 if(sendMail){
  const emails=unwrap(await admin.rpc('claim_lifecycle_emails',{p_limit:10}))||[];
  for(const item of emails){
   let success=false;
   try{await sendMail({...lifecycleMessage(item,appUrl),to:item.recipient,messageId:`<lifecycle-${item.id}@notifications.local>`});success=true;}catch{/* No recipients or provider credentials in logs/responses. */}
   unwrap(await admin.rpc('finish_lifecycle_email',{p_id:item.id,p_claim_id:item.claim_id,p_success:success}));
   result[success?'emailsSent':'emailFailed']++;
  }
 }
 return result;
}
