import { Router } from 'express';
import QRCode from 'qrcode';
import { z,parse,uuid,paging } from '../../middleware/validate.js';
import { OPERATIONAL_ROLES,requireRole } from '../../middleware/auth.js';
import { AppError,unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
export function ticketRoutes() {
  const r=Router();
  r.get('/ticket-counts',async(req,res)=>{
    const counts=await Promise.all(['valid','used','void'].map(async status=>{
      const result=await req.db.from('tickets').select('id',{count:'exact',head:true}).eq('status',status);
      unwrap(result);return [status,result.count||0];
    }));
    res.json({data:Object.fromEntries(counts)});
  });
  r.get('/tickets',async(req,res)=>{
    const {limit,offset}=paging(req.query);
    let query=req.db.from('tickets').select('*,bookings(id,customer_id,package_title,guests,starts_at,total_centavos,status,profiles!bookings_customer_id_fkey(id,display_name)),events(title,venue,starts_at)',{count:'exact'}).order('guest_number',{ascending:true}).order('created_at',{ascending:false}).order('id').range(offset,offset+limit-1);
    if(req.query.status)query=query.eq('status',parse(z.enum(['valid','used','void']),req.query.status));
    if(req.query.event_id)query=query.eq('event_id',parse(uuid,req.query.event_id));
    if(req.query.q){
      const term=parse(z.string().trim().min(1).max(120),req.query.q).replace(/[%,().:"\\*]/g,' ').trim();
      if(term){
        const bookings=unwrap(await req.db.from('bookings').select('id').ilike('package_title',`%${term}%`).limit(1000));
        const profiles=unwrap(await req.db.from('profiles').select('id').ilike('display_name',`%${term}%`).limit(1000));
        const bookingIds=new Set(bookings.map(row=>row.id));
        if(profiles.length)for(const row of unwrap(await req.db.from('bookings').select('id').in('customer_id',profiles.map(profile=>profile.id)).limit(1000)))bookingIds.add(row.id);
        const eventIds=unwrap(await req.db.from('events').select('id').ilike('title',`%${term}%`).limit(1000)).map(row=>row.id);
        const clauses=[`code.ilike.%${term}%`];
        if(bookingIds.size)clauses.push(`booking_id.in.(${[...bookingIds].join(',')})`);
        if(eventIds.length)clauses.push(`event_id.in.(${eventIds.join(',')})`);
        query=query.or(clauses.join(','));
      }
    }
    const result=await query;
    res.json({data:unwrap(result),meta:{total:result.count,limit,offset}});
  });
  async function ticket(req) {
    const row=unwrap(await req.db.from('tickets').select('*,bookings(package_title,customer_id),events(title,venue,starts_at)').eq('id',parse(uuid,req.params.id)).maybeSingle());
    if(!row)throw new AppError(404,'NOT_FOUND','Ticket is not available.');return row;
  }
  r.get('/tickets/:id',async(req,res)=>res.json({data:await ticket(req)}));
  r.get('/tickets/:id/qr',async(req,res)=>{const row=await ticket(req);res.set('Cache-Control','private, no-store').type('png').send(await QRCode.toBuffer(row.code,{width:256,margin:2}));});
  r.post('/tickets/check-in',requireRole(...OPERATIONAL_ROLES),async(req,res)=>res.json({data:await command(req,'check_in_ticket',parse(z.object({code:uuid,event_id:uuid}).strict(),req.body))}));
  return r;
}
