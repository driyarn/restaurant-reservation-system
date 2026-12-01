import { Router } from 'express';
import { z,parse,uuid,text,amount,paging } from '../../middleware/validate.js';
import { ADMIN_ROLES,OPERATIONAL_ROLES,requireRole } from '../../middleware/auth.js';
import { AppError,unwrap } from '../../lib/errors.js';
import { command,readCommand } from '../../lib/commands.js';
import { bookingSchema,bookingPatch,bookingKind,quoteSchema } from './schemas.js';
import { createLifecycleMailer } from '../lifecycle/email.js';
import { bookingEmail } from './email.js';
const select='*,packages(*),events(*),resources(*),profiles!bookings_customer_id_fkey(id,display_name,phone),payments(*,refunds(*)),cancellation_requests!cancellation_requests_booking_id_fkey(*),refund_requests(*)';
export function bookingTotals(booking) {
  const paid=(booking.payments||[]).filter(p=>p.status==='paid'&&!p.reconciliation_required).reduce((s,p)=>s+p.amount_centavos-(p.refunds||[]).reduce((n,r)=>n+r.amount_centavos,0),0);
  return {...booking,paid_centavos:paid,outstanding_centavos:Math.max(0,booking.total_centavos-paid)};
}
export async function findBooking(req,id,extras='') {
  const row=unwrap(await req.db.from('bookings').select(select+extras).eq('id',id).maybeSingle());
  if(!row)throw new AppError(404,'NOT_FOUND','This booking is not available.');
  return bookingTotals(row);
}
export function bookingRoutes({config,clients,sendMail=config?createLifecycleMailer(config):null}={}) {
  const r=Router();
  async function emailCustomer(req,booking,kind){
    if(!sendMail)return;
    try{
      let recipient=req.actor.id===booking.customer_id?req.actor.email:null;
      if(!recipient&&clients?.admin){const result=await clients.admin.auth.admin.getUserById(booking.customer_id);recipient=result.data?.user?.email;}
      if(recipient)await sendMail({...bookingEmail(booking,kind,config.appUrl),to:recipient,messageId:`<booking-${kind}-${booking.id}@notifications.local>`});
    }catch{console.warn('Booking email delivery failed.',{bookingId:booking.id,kind});}
  }
  r.get('/dashboard',async(req,res)=>res.json({data:await readCommand(req,'summary',req.query.kind?{kind:parse(bookingKind,req.query.kind)}:{})}));
  r.get('/booking-counts',async(req,res)=>{
    const kind=req.query.kind?parse(bookingKind,req.query.kind):null;
    const statuses=['pending','confirmed','completed','cancelled'];
    const counts=await Promise.all(statuses.map(async status=>{
      let q=req.db.from('bookings').select('id',{count:'exact',head:true}).eq('status',status);
      if(req.actor.role==='customer')q=q.eq('customer_id',req.actor.id);
      if(kind)q=q.eq('kind',kind);
      const result=await q;unwrap(result);return [status,result.count||0];
    }));
    res.json({data:Object.fromEntries(counts)});
  });
  r.get('/booking-calendar',async(req,res)=>{
    const now=new Date();
    const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit'}).format(now);
    const [year,monthNumber]=month.split('-').map(Number);
    const start=new Date(`${month}-01T00:00:00+08:00`);
    const end=new Date(Date.UTC(year,monthNumber,1)-8*60*60*1000);
    const result=await req.db.from('bookings').select('starts_at').neq('status','cancelled').gte('starts_at',start.toISOString()).lt('starts_at',end.toISOString()).limit(5000);
    res.json({data:[...new Set(unwrap(result).map(row=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.starts_at))))]});
  });
  r.get('/bookings',async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const upcoming=req.query.upcoming==='true';
    let q=req.db.from('bookings').select(select,{count:'exact'});
    if(upcoming)q=q.order('starts_at',{ascending:true}).order('id');
    else q=q.order('created_at',{ascending:false}).order('id');
    if(req.actor.role==='customer')q=q.eq('customer_id',req.actor.id);
    if(req.query.status)q=q.eq('status',parse(z.enum(['pending','confirmed','completed','cancelled']),req.query.status));
    if(req.query.kind)q=q.eq('kind',parse(bookingKind,req.query.kind));
    if(upcoming)q=q.gt('starts_at',new Date().toISOString()).neq('status','cancelled');
    if(req.query.q){
      const term=parse(z.string().trim().min(1).max(120),req.query.q).replace(/[%,().:"\\*]/g,' ').trim();
      if(term){
        const profileMatches=unwrap(await req.db.from('profiles').select('id').ilike('display_name',`%${term}%`).limit(1000));
        const clauses=[`package_title.ilike.%${term}%`,`notes.ilike.%${term}%`];
        if(z.uuid().safeParse(term).success)clauses.push(`id.eq.${term}`);
        if(profileMatches.length)clauses.push(`customer_id.in.(${profileMatches.map(row=>row.id).join(',')})`);
        q=q.or(clauses.join(','));
      }
    }
    if(req.query.assistance==='true'){
      const openRefunds=unwrap(await req.db.from('refund_requests').select('booking_id').in('status',['pending','approved']).limit(5000));
      const clauses=['cancellation_request_id.not.is.null','reconciliation_required.eq.true'];
      if(openRefunds.length)clauses.push(`id.in.(${openRefunds.map(row=>row.booking_id).join(',')})`);
      q=q.or(clauses.join(','));
    }
    const result=await q.range(offset,offset+limit-1);const data=unwrap(result);
    res.json({data:data.map(bookingTotals),meta:{total:result.count,limit,offset}});
  });
  r.get('/bookings/:id',async(req,res)=>res.json({data:await findBooking(req,parse(uuid,req.params.id),',tickets(*)')}));
  r.post('/bookings/quote',async(req,res)=>res.json({data:unwrap(await req.db.rpc('booking_quote',{p_payload:parse(quoteSchema,req.body)}))}));
  r.post('/bookings',async(req,res)=>{
    const body=parse(bookingSchema,req.body);
    if(req.actor.role==='customer'&&body.customer_id&&body.customer_id!==req.actor.id)throw new AppError(403,'FORBIDDEN','You may only create your own bookings.');
    const data=await command(req,'create_booking',body);
    const booking=await findBooking(req,data.id);
    await emailCustomer(req,booking,'receipt');
    res.status(201).json({data});
  });
  r.patch('/bookings/:id',async(req,res)=>res.json({data:await command(req,'update_booking',{...parse(bookingPatch,req.body),id:parse(uuid,req.params.id)})}));
  r.post('/bookings/:id/cancel',requireRole('customer',...ADMIN_ROLES),async(req,res)=>res.json({data:await command(req,'cancel_booking',{...parse(z.object({reason:text(1000)}).strict(),req.body),id:parse(uuid,req.params.id)})}));
  r.post('/bookings/:id/cancel-request',async(req,res)=>res.json({data:await command(req,'request_cancellation',{...parse(z.object({reason:text(1000)}).strict(),req.body),id:parse(uuid,req.params.id)})}));
  r.post('/bookings/:id/refund-request',requireRole('customer'),async(req,res)=>{
    const body=parse(z.object({reason:text(1000)}).strict(),req.body);
    res.status(201).json({data:unwrap(await req.db.rpc('refund_request_command',{p_action:'request_refund',p_payload:{id:parse(uuid,req.params.id),...body}}))});
  });
  for(const decision of ['approve','decline'])r.post(`/bookings/:id/refund-requests/:requestId/${decision}`,requireRole(...ADMIN_ROLES),async(req,res)=>{
    const body=parse(z.object({reason:text(1000),...(decision==='approve'?{amount_centavos:amount}:{})}).strict(),req.body);
    res.json({data:unwrap(await req.db.rpc('refund_request_command',{p_action:`${decision}_refund_request`,p_payload:{id:parse(uuid,req.params.id),request_id:parse(uuid,req.params.requestId),...body}}))});
  });
  for(const decision of ['approve','decline'])r.post(`/bookings/:id/cancellation/:requestId/${decision}`,requireRole(...ADMIN_ROLES),async(req,res)=>res.json({data:await command(req,`${decision}_cancellation`,{...parse(z.object({reason:text(1000)}).strict(),req.body),id:parse(uuid,req.params.id),request_id:parse(uuid,req.params.requestId)})}));
  for(const action of ['confirm','complete'])r.post(`/bookings/:id/${action}`,requireRole(...OPERATIONAL_ROLES),async(req,res)=>{const id=parse(uuid,req.params.id);const data=await command(req,`${action}_booking`,{id});if(action==='confirm')await emailCustomer(req,await findBooking(req,id),'confirmed');res.json({data});});
  r.get('/customers',requireRole(...OPERATIONAL_ROLES),async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const result=await req.db.from('profiles').select('id,display_name,phone,active,role',{count:'exact'}).eq('role','customer').eq('active',true).order('display_name').range(offset,offset+limit-1);
    res.json({data:unwrap(result),meta:{total:result.count,limit,offset}});
  });
  return r;
}
