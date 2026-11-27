import { z,parse,uuid } from '../../middleware/validate.js';
import { AppError } from '../../lib/errors.js';
const calendar=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Choose a valid calendar date.');
export function reportFilters(query) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const value=parse(z.object({from:calendar,to:calendar,package_id:uuid.optional(),event_id:uuid.optional()}).strict(),{from:query.from||`${today.slice(0,7)}-01`,to:query.to||today,...(query.packageId||query.package_id?{package_id:query.packageId||query.package_id}:{}),...(query.eventId||query.event_id?{event_id:query.eventId||query.event_id}:{})});
  if(value.from>value.to || Date.parse(value.to)-Date.parse(value.from)>365*86400000)throw new AppError(400,'INVALID','Choose a date range of up to 366 days, with the start before the end.');
  return value;
}
const fields=['receipts_centavos','refunds_centavos','expenses_centavos','outstanding_centavos','reconciliation_centavos','net_revenue_centavos','net_centavos'];
export function buildReport(raw) {
  const summary=Object.fromEntries(fields.map(k=>[k,Number(raw.totals?.[k]||0)]));
  const transactions=[
    ...(raw.receipts||[]).map(p=>({id:p.id,type:'Revenue',date:p.paid_at,description:p.package_title||'Package payment',category:p.method||'Payment',amount_centavos:p.amount_centavos,status:'Paid',booking_id:p.booking_id})),
    ...(raw.refunds||[]).map(p=>({id:p.id,type:'Refund',date:p.created_at,description:p.reason||'Package refund',category:'Refunds',amount_centavos:-p.amount_centavos,status:'Refunded',booking_id:p.booking_id})),
    ...(raw.expenses||[]).map(p=>({id:p.id,type:'Expense',date:p.incurred_on,description:p.description,category:p.category,amount_centavos:-p.amount_centavos,status:'Paid'})),
  ].sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.id).localeCompare(String(b.id)));
  const periods=new Map(),categories=new Map();
  for(const row of transactions) {
    const date=row.date?.length===10?row.date:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.date));
    const period=date.slice(0,7);
    const point=periods.get(period)||{period,revenue_centavos:0,expenses_centavos:0,net_centavos:0};
    if(row.type==='Expense'){point.expenses_centavos-=row.amount_centavos;categories.set(row.category,(categories.get(row.category)||0)-row.amount_centavos);}else point.revenue_centavos+=row.amount_centavos;
    point.net_centavos=point.revenue_centavos-point.expenses_centavos;periods.set(period,point);
  }
  return {summary,transactions,series:[...periods.values()].sort((a,b)=>a.period.localeCompare(b.period)),categories:[...categories].map(([category,amount_centavos])=>({category,amount_centavos})),reconciliation:raw.reconciliation||[],reconciliation_refunds:raw.reconciliation_refunds||[],bookings:raw.bookings||[]};
}
