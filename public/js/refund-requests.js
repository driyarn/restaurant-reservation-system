import {state,admin,esc,money,date,api,modal,closeModal,field,formFooter,submit,notify,table} from './core.js';

export function hasOpenRefundRequest(booking){return (booking.refund_requests||[]).some(request=>['pending','approved'].includes(request.status));}

function entitlement(booking){
 const payments=(booking.payments||[]).filter(payment=>payment.status==='paid');
 const returned=payment=>(payment.refunds||[]).reduce((sum,refund)=>sum+Number(refund.amount_centavos||0),0);
 const allocated=payments.filter(payment=>!payment.reconciliation_required);
 const gross=payments.length?allocated.reduce((sum,payment)=>sum+Number(payment.amount_centavos||0),0):Number(booking.paid_centavos||0);
 const refunded=allocated.reduce((sum,payment)=>sum+returned(payment),0);
 const lateRemaining=payments.filter(payment=>payment.reconciliation_required).reduce((sum,payment)=>sum+Math.max(0,Number(payment.amount_centavos||0)-returned(payment)),0);
 const remaining=Math.max(0,gross-refunded)+lateRemaining;
 const review=booking.refund_percent===null||booking.refund_percent===undefined;
 const maximum=Math.max(0,Math.min(gross-refunded,Math.floor(gross*Number(booking.refund_percent||0)/100)-refunded))+lateRemaining;
 return {remaining,review,maximum:review?remaining:maximum};
}

function eligibility(booking){
 const {review,maximum}=entitlement(booking);
 return review?'Refund eligibility requires administrator review.':`Remaining refund policy entitlement: ${money(maximum)}.${maximum===0?' The refund policy entitlement is exhausted.':''}`;
}

export function refundRequestSection(booking){
 const requests=[...(booking.refund_requests||[])].sort((a,b)=>new Date(b.requested_at)-new Date(a.requested_at));
 if(booking.status!=='cancelled'&&!requests.length)return '';
 return `<section class="mt-4" aria-label="Refund requests"><h3>Refund requests</h3><p class="policy">${esc(eligibility(booking))} Approval does not confirm that money has been returned.</p>${requests.length?table(['Requested','Request reason','Status / amount','Decision reason',''],requests.map(request=>`<tr><td>${esc(date(request.requested_at))}</td><td>${esc(request.request_reason)}</td><td>${esc(request.status==='approved'?'Approved · awaiting money return':request.status==='fulfilled'?'Fulfilled · confirmed money returned':request.status==='pending'?'Pending administrator review':'Declined')}${request.approved_amount_centavos?`<small>${money(request.approved_amount_centavos)}</small>`:''}${request.fulfilled_at?`<small>${esc(date(request.fulfilled_at))}</small>`:''}</td><td>${esc(request.decision_reason||'—')}</td><td>${admin()&&request.status==='pending'?`<div class="refund-request-actions no-print"><button type="button" class="btn btn-sm btn-outline-primary" data-approve-refund-request="${esc(request.id)}">Approve refund request</button><button type="button" class="btn btn-sm btn-outline-danger" data-decline-refund-request="${esc(request.id)}">Decline refund request</button></div>`:''}</td></tr>`)):'<p class="small muted">No refund request submitted.</p>'}</section>`;
}

export function bindRefundRequests(dialog,booking,onRefresh){
 const cap=entitlement(booking);
 const customer=state.user?.role==='customer'&&(!booking.customer_id||booking.customer_id===state.user.id);
 if(customer&&booking.status==='cancelled'&&cap.remaining>0){
  const open=hasOpenRefundRequest(booking);
  const disabled=open||cap.maximum===0;
  dialog.querySelector('#print-receipt')?.insertAdjacentHTML('afterend',`<button class="btn btn-outline-primary" data-request-refund ${disabled?'disabled':''} ${open?'title="A refund request is already open"':disabled?'title="Refund policy entitlement is exhausted"':''}>Request refund</button>`);
  dialog.querySelector('[data-request-refund]')?.addEventListener('click',()=>{
   if(disabled)return;
   const formDialog=modal('Request refund',`<p class="policy">${esc(eligibility(booking))} An administrator will review your request. Money is returned and recorded separately.</p><form>${field('reason','Reason for refund request',{type:'textarea',attrs:'minlength="3" maxlength="1000"'})}${formFooter('Submit refund request')}</form>`);
   bindForm(formDialog,`/bookings/${booking.id}/refund-request`,values=>({reason:values.reason}),'Refund request submitted.',onRefresh);
  });
 }
 if(!admin())return;
 for(const decision of ['approve','decline'])dialog.querySelectorAll(`[data-${decision}-refund-request]`).forEach(button=>button.addEventListener('click',()=>{
  const id=button.getAttribute(`data-${decision}-refund-request`);
  const approving=decision==='approve';
  const formDialog=modal(approving?'Approve refund request':'Decline refund request',`<p class="policy">${esc(eligibility(booking))} ${approving?'Approval authorizes this amount and does not return money. Use the existing refund process to return money, then record the confirmed refund.':'The request and your decision reason remain in the booking history.'}</p><form>${approving?field('amount','Approved amount (PHP)',{type:'number',value:(cap.maximum/100).toFixed(2),attrs:`min="0.01" max="${(cap.maximum/100).toFixed(2)}" step="0.01"`}):''}${field('reason','Decision reason',{type:'textarea',attrs:'minlength="3" maxlength="1000"'})}${formFooter(approving?'Approve amount':'Decline request')}</form>`);
  bindForm(formDialog,`/bookings/${booking.id}/refund-requests/${id}/${decision}`,values=>({...approving?{amount_centavos:Math.round(Number(values.amount)*100)}:{},reason:values.reason}),approving?'Refund request approved; money return is still pending.':'Refund request declined.',onRefresh);
 }));
}

function bindForm(dialog,path,payload,message,onRefresh){
 const form=dialog.querySelector('form');
 form.onsubmit=event=>{
  event.preventDefault();
  return submit(event.target,async values=>{
   await api(path,{method:'POST',body:payload(values)});
   const current=dialog.open&&form.isConnected;
   if(current)closeModal();
   notify(message);window.dispatchEvent(new Event('app:refresh'));
   if(current)await onRefresh?.();
  });
 };
}
