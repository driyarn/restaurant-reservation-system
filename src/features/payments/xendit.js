import { AppError } from '../../lib/errors.js';
const identifier=/^[A-Za-z0-9_-]{1,128}$/;
const hosts=new Set(['xen.to','dev.xen.to','checkout.xendit.co','checkout-staging.xendit.co']);
const unavailable=()=>new AppError(503,'XENDIT_UNAVAILABLE','Xendit checkout is unavailable. Ask an administrator to review the payment configuration.');
const refundFailure = status => {
 if(status===404)return new AppError(422,'REFUND_NOT_FOUND','No V3 refund was found for that reference in the configured Xendit account and mode. Check the refund ID from the completed refund; legacy refund references are not supported.');
 if(status===401||status===403)return new AppError(503,'REFUND_CONFIGURATION','Xendit could not authorize refund verification. Ask an administrator to check the server API key, permissions, account and test/live mode.');
 return new AppError(503,'REFUND_VERIFICATION_UNAVAILABLE','Xendit refund verification is temporarily unavailable. Try recording the same confirmed refund again later; do not issue another refund.');
};
export function phpToCentavos(value) {
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0) return null;
 const cents=Math.round(value*100);
 return Number.isSafeInteger(cents)&&Math.abs(value*100-cents)<0.000001?cents:null;
}
export function checkoutUrl(value) {
 try {const url=new URL(value);if(url.protocol!=='https:'||!hosts.has(url.hostname)||url.port||url.username||url.password)throw unavailable();return url.href;}catch{throw unavailable();}
}
/** Server-only adapter. A local database claim, not an undocumented provider
 * idempotency header, prevents multiple POSTs after uncertain creation. */
export function createXendit({secretKey,baseUrl,fetchImpl=fetch,diagnosticLogger=entry=>console.warn(JSON.stringify(entry))}={}) {
 const knownErrors=new Set(['DATA_NOT_FOUND','NOT_FOUND','API_ENDPOINT_NOT_FOUND','ROUTE_NOT_FOUND','INVALID_API_KEY','UNAUTHORIZED','FORBIDDEN','INVALID_VALUE_ERROR','API_VALIDATION_ERROR','REFUND_NOT_SUPPORTED','PARTIAL_REFUND_NOT_SUPPORTED','INELIGIBLE_TRANSACTION_STATUS','INVALID_MERCHANT_SETTINGS','INSUFFICIENT_BALANCE','DUPLICATE_ERROR','RATE_LIMIT_EXCEEDED','SERVER_ERROR']);
 async function report(path,body,res,failure){
  let code='UNKNOWN';
  if(failure==='http_error'&&res?.body){
   const reader=res.body.getReader();let bytes=0;const chunks=[];
   try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>8192){await reader.cancel();break;}chunks.push(part.value);}if(bytes<=8192){const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(knownErrors.has(data?.error_code))code=data.error_code;}}catch{}finally{reader.releaseLock();}
  }
  const raw=res?.headers?.get('request-id')||res?.headers?.get('x-request-id');
  const requestId=typeof raw==='string'&&/^[A-Za-z0-9:_-]{1,128}$/.test(raw)&&raw!==secretKey&&!raw.includes('xnd_')?raw:null;
  const operation=path.startsWith('/v3/refunds?')?'list_refunds':body?'create_refund':'retrieve_refund';
  try{diagnosticLogger({event:'xendit_refund_diagnostic',operation,method:body?'POST':'GET',http_status:res?.status??null,provider_error_code:code,request_id:requestId,failure});}catch{}
 }
 async function request(path,{body,version,refund=false,array=false}={}) {
  if(!secretKey)throw refund?refundFailure(401):unavailable();
  let res;
  try {
   res=await fetchImpl(`https://api.xendit.co${path}`,{method:body?'POST':'GET',headers:{Authorization:`Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(version?{'api-version':'2024-11-11'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000),redirect:'error'});
  }catch{if(refund)await report(path,body,null,'network_error');throw refund?refundFailure():unavailable();}
  if(!res.ok){if(refund)await report(path,body,res,'http_error');throw refund?refundFailure(res.status):unavailable();}
  try {const json=await res.json();if(!json||typeof json!=='object'||(array?!Array.isArray(json):Array.isArray(json)))throw unavailable();return json;}
  catch{if(refund)await report(path,body,res,'invalid_response');throw refund?refundFailure():unavailable();}
 }
 function validId(id,prefix){if(typeof id!=='string'||!identifier.test(id)||!id.startsWith(prefix))throw new AppError(400,'INVALID_PAYMENT_INPUT','Invalid provider reference.');}
 return {
  async createCheckout({booking,amountCentavos,referenceId,expiresAt}={}) {
   if(!booking?.id||!Number.isSafeInteger(amountCentavos)||amountCentavos<1||!identifier.test(referenceId||'')||referenceId.length>64)throw new AppError(400,'INVALID_PAYMENT_INPUT','A valid booking, integer amount and payment reference are required.');
   let origin;try{origin=new URL(baseUrl);if(origin.protocol!=='https:'||origin.username||origin.password)throw unavailable();}catch{throw unavailable();}
   if(!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)-Date.now()<10*60000)throw new AppError(409,'CHECKOUT_HOLD_TOO_SHORT','At least ten minutes must remain in the reservation hold.');
   const data=await request('/sessions',{body:{reference_id:referenceId,session_type:'PAY',mode:'PAYMENT_LINK',capture_method:'AUTOMATIC',allow_save_payment_method:'DISABLED',amount:amountCentavos/100,currency:'PHP',country:'PH',expires_at:expiresAt,description:booking.package_name||'Booking payment',success_return_url:new URL('/?payment=success',origin).href,cancel_return_url:new URL('/?payment=cancelled',origin).href}});
   validId(data.payment_session_id,'ps-');
   if(data.reference_id!==referenceId||data.session_type!=='PAY'||data.mode!=='PAYMENT_LINK'||data.capture_method!=='AUTOMATIC'||data.currency!=='PHP'||data.country!=='PH'||phpToCentavos(data.amount)!==amountCentavos)throw unavailable();
   return {id:data.payment_session_id,url:checkoutUrl(data.payment_link_url),expiresAt:data.expires_at||expiresAt};
  },
  async retrieveCheckout(id){validId(id,'ps-');return request(`/sessions/${id}`);},
  async retrievePayment(id){validId(id,'py-');return request(`/v3/payments/${id}`,{version:true});},
  async createRefund({paymentId,amountCentavos,referenceId}={}) {
   validId(paymentId,'py-');
   if(!Number.isSafeInteger(amountCentavos)||amountCentavos<1||!identifier.test(referenceId||'')||referenceId.length>64)throw new AppError(400,'INVALID_PAYMENT_INPUT','A valid refund amount and reference are required.');
   return request('/v3/refunds',{version:true,refund:true,body:{payment_id:paymentId,amount:amountCentavos/100,reason:'REQUESTED_BY_CUSTOMER',reference_id:referenceId}});
  },
  async listRefunds(paymentId){validId(paymentId,'py-');return request(`/v3/refunds?payment_id=${encodeURIComponent(paymentId)}`,{version:true,refund:true,array:true});},
  async retrieveRefund(id){validId(id,'rfd-');return request(`/v3/refunds/${id}`,{version:true,refund:true});},
 };
}
