import { AppError, unwrap } from '../../lib/errors.js';
import { ADMIN_ROLES } from '../../middleware/auth.js';
import { phpToCentavos } from './xendit.js';

const terminal = op => ['succeeded','failed'].includes(op.status);
const stateError = () => new AppError(409,'REFUND_STATE','This refund needs administrator review. Check its status before taking further action.');
function validOperation(op) {
 if(!op?.id || op.reference_id!==op.id || !Number.isSafeInteger(op.amount_centavos) || op.amount_centavos<1)throw stateError();
}
function matches(refund,operation,payment) {
 return typeof refund?.refund_id==='string' && /^rfd-[A-Za-z0-9_-]+$/.test(refund.refund_id)
  && refund.reference_id===operation.reference_id && refund.payment_id===payment.provider_payment_id
  && refund.currency==='PHP' && phpToCentavos(refund.amount)===operation.amount_centavos;
}
async function update(clients,operation,result) {
 return unwrap(await clients.admin.rpc('update_xendit_refund',{p_id:operation.id,p_result:result}));
}
async function paymentFor(db,operation) {
 const payment=unwrap(await db.from('payments').select('id,method,status,provider_payment_id').eq('id',operation.payment_id).maybeSingle());
 if(!payment || payment.id!==operation.payment_id || payment.method!=='xendit' || payment.status!=='paid' || !/^py-[A-Za-z0-9_-]+$/.test(payment.provider_payment_id||''))throw stateError();
 return payment;
}
async function verifyAndSave({clients,provider,operation,payment,candidate}) {
 if(!matches(candidate,operation,payment))return update(clients,operation,{status:'review'});
 let verified;
 try{verified=await provider.retrieveRefund(candidate.refund_id);}catch{return update(clients,operation,{status:'review',provider_refund_id:candidate.refund_id});}
 if(!matches(verified,operation,payment) || verified.refund_id!==candidate.refund_id)return update(clients,operation,{status:'review'});
 if(['SUCCEEDED','FAILED'].includes(verified.status))return update(clients,operation,{
  status:verified.status,refund_id:verified.refund_id,payment_id:verified.payment_id,
  amount_centavos:operation.amount_centavos,currency:'PHP',reference_id:operation.reference_id,
 });
 return update(clients,operation,{status:verified.status==='PENDING'?'pending':'review',provider_refund_id:verified.refund_id});
}
async function reconcile({clients,provider,operation,payment,submit=false}) {
 let listed;
 try{listed=await provider.listRefunds(payment.provider_payment_id);}catch{return update(clients,operation,{status:'review'});}
 // Xendit's list-for-payment contract returns a complete bare array. Unknown
 // envelopes (including any pagination metadata) require review.
 if(!Array.isArray(listed))return update(clients,operation,{status:'review'});
 const candidates=listed.filter(refund=>refund?.reference_id===operation.reference_id);
 if(candidates.length>1)return update(clients,operation,{status:'review'});
 if(candidates.length===1)return verifyAndSave({clients,provider,operation,payment,candidate:candidates[0]});
 // A saved provider ID permits retrieval when the list has not caught up.
 if(operation.provider_refund_id){
  let candidate;try{candidate=await provider.retrieveRefund(operation.provider_refund_id);}catch{return update(clients,operation,{status:'review'});}
  if(candidate?.refund_id!==operation.provider_refund_id)return update(clients,operation,{status:'review'});
  return verifyAndSave({clients,provider,operation,payment,candidate});
 }
 // An ambiguous claim is never retried, even when the provider list is empty.
 if(!submit)return update(clients,operation,{status:'review'});
 let candidate;
 try{candidate=await provider.createRefund({paymentId:payment.provider_payment_id,amountCentavos:operation.amount_centavos,referenceId:operation.reference_id});}
 catch{return update(clients,operation,{status:'review'});}
 return verifyAndSave({clients,provider,operation,payment,candidate});
}

export async function processXenditRefund({clients,db,actor,paymentId,requestId,amountCentavos,idempotencyKey,provider}) {
 if(!ADMIN_ROLES.includes(actor?.role))throw new AppError(403,'FORBIDDEN','An administrator must process online refunds.');
 const operation=unwrap(await db.rpc('prepare_xendit_refund',{p_payload:{payment_id:paymentId,request_id:requestId,amount_centavos:amountCentavos,idempotency_key:idempotencyKey}}));
 validOperation(operation);
 if(operation.payment_id!==paymentId || operation.request_id!==requestId || operation.amount_centavos!==amountCentavos)throw stateError();
 if(terminal(operation))return operation;
 const payment=await paymentFor(db,operation);
 const claimed=unwrap(await clients.admin.rpc('claim_xendit_refund',{p_id:operation.id}));
 validOperation(claimed);
 if(claimed.id!==operation.id || claimed.payment_id!==operation.payment_id || claimed.request_id!==operation.request_id || claimed.amount_centavos!==operation.amount_centavos)throw stateError();
 if(terminal(claimed))return claimed;
 return reconcile({clients,provider,operation:claimed,payment,submit:claimed.submit===true && claimed.status==='creating'});
}

/** Checks are read-only at the provider, including for unclaimed creating rows. */
export async function checkXenditRefund({clients,provider,operation,db=clients.admin}) {
 validOperation(operation);
 if(terminal(operation))return operation;
 // A status check can race between authenticated preparation and the first
 // creation claim. Preserve that unclaimed row so the original request can
 // still claim it; there is no provider attempt to reconcile yet.
 if(operation.status==='creating' && operation.creation_claimed_at==null)return operation;
 const payment=await paymentFor(db,operation);
 return reconcile({clients,provider,operation,payment});
}

export async function runPendingXenditRefunds({clients,provider,limit=5}) {
 const bounded=Math.min(20,Math.max(1,Number.isSafeInteger(limit)?limit:5));
 const operations=unwrap(await clients.admin.from('xendit_refund_operations').select('*')
  .or('status.in.(pending,review),and(status.eq.creating,creation_claimed_at.not.is.null)')
  .order('updated_at',{ascending:true}).limit(bounded));
 let checked=0,errors=0;
 for(const operation of operations){try{await checkXenditRefund({clients,provider,operation});checked++;}catch{errors++;}}
 return {checked,errors};
}
