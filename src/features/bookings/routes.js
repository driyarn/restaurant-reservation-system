import { Router } from 'express';
import { z,parse,uuid,text,amount,paging } from '../../middleware/validate.js';
import { ADMIN_ROLES,OPERATIONAL_ROLES,requireRole } from '../../middleware/auth.js';
import { AppError,unwrap } from '../../lib/errors.js';
import { command,readCommand } from '../../lib/commands.js';
import { bookingSchema,bookingPatch,bookingKind,quoteSchema } from './schemas.js';
const select='*,packages(*),events(*),resources(*),profiles!bookings_customer_id_fkey(id,display_name,phone),payments(*,refunds(*)),cancellation_requests!cancellation_requests_booking_id_fkey(*),refund_requests(*),xendit_refund_operations(*)';
export function bookingTotals(booking) {
  const paid=(booking.payments||[]).filter(p=>p.status==='paid'&&!p.reconciliation_required).reduce((s,p)=>s+p.amount_centavos-(p.refunds||[]).reduce((n,r)=>n+r.amount_centavos,0),0);
  return {...booking,paid_centavos:paid,outstanding_centavos:Math.max(0,booking.total_centavos-paid)};
}
export async function findBooking(req,id,extras='') {
  const row=unwrap(await req.db.from('bookings').select(select+extras).eq('id',id).maybeSingle());
  if(!row)throw new AppError(404,'NOT_FOUND','This booking is not available.');
  return bookingTotals(row);
}
export function bookingRoutes() {
  const r=Router();
  r.get('/dashboard',async(req,res)=>res.json({data:await readCommand(req,'summary',req.query.kind?{kind:parse(bookingKind,req.query.kind)}:{})}));
  r.get('/bookings',async(req,res)=>{
    const {limit,offset}=paging(req.query);
    let q=req.db.from('bookings').select(select,{count:'exact'}).order('created_at',{ascending:false}).range(offset,offset+limit-1);
    if(req.actor.role==='customer')q=q.eq('customer_id',req.actor.id);
    if(req.query.status)q=q.eq('status',parse(z.enum(['pending','confirmed','completed','cancelled']),req.query.status));
    if(req.query.kind)q=q.eq('kind',parse(bookingKind,req.query.kind));
    const result=await q;const data=unwrap(result);
    res.json({data:data.map(bookingTotals),meta:{total:result.count,limit,offset}});
  });
  r.get('/bookings/:id',async(req,res)=>res.json({data:await findBooking(req,parse(uuid,req.params.id),',tickets(*)')}));
  r.post('/bookings/quote',async(req,res)=>res.json({data:unwrap(await req.db.rpc('booking_quote',{p_payload:parse(quoteSchema,req.body)}))}));
  r.post('/bookings',async(req,res)=>{
    const body=parse(bookingSchema,req.body);
    if(req.actor.role==='customer'&&body.customer_id&&body.customer_id!==req.actor.id)throw new AppError(403,'FORBIDDEN','You may only create your own bookings.');
    res.status(201).json({data:await command(req,'create_booking',body)});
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
  for(const action of ['confirm','complete'])r.post(`/bookings/:id/${action}`,requireRole(...OPERATIONAL_ROLES),async(req,res)=>res.json({data:await command(req,`${action}_booking`,{id:parse(uuid,req.params.id)})}));
  r.get('/customers',requireRole(...OPERATIONAL_ROLES),async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const result=await req.db.from('profiles').select('id,display_name,phone,active,role',{count:'exact'}).eq('role','customer').eq('active',true).order('display_name').range(offset,offset+limit-1);
    res.json({data:unwrap(result),meta:{total:result.count,limit,offset}});
  });
  return r;
}
