import {admin,esc,money,date,modal,closeModal,field,formFooter,submit,api,uuid,notify,table,buttonBusy} from './core.js';
const unresolved=operation=>['creating','pending','review'].includes(operation.status);
const label=status=>({creating:'Processing',pending:'Processing',review:'Needs verification',succeeded:'Refund succeeded',failed:'Refund failed'})[status]||'Needs verification';
export function processRefundHistory(booking){
 const rows=booking.xendit_refund_operations||[];
 if(!rows.length)return '';
 return `<section class="mt-4" aria-label="Xendit refund processing"><h3>Xendit refund processing</h3><p class="small muted">Only confirmed successful refunds are included in Accounting. Check an uncertain attempt before trying another refund.</p>${table(['Requested','Amount','Status',''],rows.map(operation=>`<tr><td>${esc(date(operation.created_at))}</td><td>${money(operation.amount_centavos)}</td><td>${esc(label(operation.status))}</td><td>${admin()&&unresolved(operation)?`<button type="button" class="btn btn-sm btn-outline-primary no-print" data-check-xendit-refund="${esc(operation.id)}" data-payment-id="${esc(operation.payment_id)}">Check status</button>`:''}</td></tr>`))}</section>`;
}
export function bindProcessRefunds(dialog,booking,onRefresh){
 if(!admin())return;
 const operations=booking.xendit_refund_operations||[];
 const payments=(booking.payments||[]).filter(payment=>payment.status==='paid');
 const refunded=payments.reduce((sum,payment)=>sum+(payment.refunds||[]).reduce((n,refund)=>n+Number(refund.amount_centavos||0),0),0);
 const approved=(booking.refund_requests||[]).find(request=>request.status==='approved');
 const outstanding=operations.filter(unresolved);
 const resumable=outstanding.length===1&&outstanding[0].status==='creating'&&!outstanding[0].creation_claimed_at&&!outstanding[0].provider_refund_id?outstanding[0]:null;
 if(booking.status==='cancelled'&&approved&&(!outstanding.length||resumable?.request_id===approved.id)){
  const remaining=Math.max(0,Number(approved.baseline_refunded_centavos||0)+Number(approved.approved_amount_centavos)-refunded);
  for(const payment of payments.filter(p=>p.method==='xendit')){
   if(resumable&&resumable.payment_id!==payment.id)continue;
   const maximum=resumable?Number(resumable.amount_centavos):Math.min(remaining,Number(payment.amount_centavos)-(payment.refunds||[]).reduce((n,r)=>n+Number(r.amount_centavos||0),0));
   if(maximum<=0)continue;
   const anchor=[...dialog.querySelectorAll('[data-refund]')].find(button=>button.dataset.refund===payment.id);
   anchor?.insertAdjacentHTML('afterend',` <button type="button" class="btn btn-sm btn-primary no-print" data-process-xendit-refund="${esc(payment.id)}" ${payment.provider_payment_id?'':'disabled title="The original Xendit payment reference needs administrator review"'}>${resumable?'Resume Xendit refund':'Process Xendit refund'}</button>`);
   [...dialog.querySelectorAll("[data-process-xendit-refund]")].find(button=>button.dataset.processXenditRefund===payment.id)?.addEventListener('click',()=>{
    const key=resumable?.idempotency_key||uuid();
    const confirmation=modal(resumable?'Resume Xendit refund':'Process Xendit refund',`${resumable?'<p>This resumes the existing attempt with its saved amount and reference. It has not yet been submitted to Xendit.</p>':''}<p>This sends a refund request to Xendit for the original payment. Confirm the booking, receipt and approved amount before continuing.</p><dl><dt>Booking</dt><dd class="ticket-code">${esc(booking.id)}</dd><dt>Original Xendit receipt</dt><dd class="ticket-code">${esc(payment.id)}</dd><dt>Remaining approved amount for this receipt</dt><dd>${money(maximum)}</dd></dl><form>${field('amount','Refund amount (PHP)',{type:'number',value:(maximum/100).toFixed(2),attrs:`min="0.01" max="${(maximum/100).toFixed(2)}" step="0.01" ${resumable?'readonly':''}`})}<div class="form-check mb-3"><input class="form-check-input" id="confirm-xendit-refund" name="confirm" type="checkbox" required><label class="form-check-label" for="confirm-xendit-refund">I confirm this payment and amount and authorize sending this refund through Xendit.</label></div>${formFooter('Confirm and process refund')}</form>`);
    confirmation.querySelector('form').onsubmit=event=>{
     event.preventDefault();return submit(event.target,async values=>{
      await api(`/payments/${payment.id}/process-refund`,{method:'POST',body:{request_id:approved.id,amount_centavos:Math.round(Number(values.amount)*100),idempotency_key:key,confirm:true}});
      const current=confirmation.open&&event.target.isConnected;if(current)closeModal();
      notify('Refund attempt saved. Check its status; only a successful refund is recorded as money returned.');window.dispatchEvent(new Event('app:refresh'));if(current)await onRefresh?.();
     });
    };
   });
  }
 }
 dialog.querySelectorAll('[data-check-xendit-refund]').forEach(button=>button.addEventListener('click',async()=>{
  if(button.disabled)return;const release=buttonBusy(button);
  try{const result=await api(`/payments/${button.dataset.paymentId}/refund-operations/${button.dataset.checkXenditRefund}/check`,{method:'POST',body:{}});if(button.isConnected)await onRefresh?.();if(result.diagnostic)modal('Refund verification needs attention',`<p role="alert">${esc(result.diagnostic.message)}</p><p class="small muted">Reference: ${esc(result.id)} · ${esc(result.diagnostic.code)}</p>`);else notify('Refund status checked.');}
  catch(error){notify(error.message,true);}finally{release();}
 }));
}
