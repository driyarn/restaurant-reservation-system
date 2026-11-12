import { Router } from 'express';
import QRCode from 'qrcode';
import { z,parse,uuid,paging } from '../../middleware/validate.js';
import { OPERATIONAL_ROLES,requireRole } from '../../middleware/auth.js';
import { AppError,unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
export function ticketRoutes() {
  const r=Router();
  r.get('/tickets',async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const result=await req.db.from('tickets').select('*,bookings(id,customer_id,package_title,guests,starts_at,total_centavos,status,profiles!bookings_customer_id_fkey(id,display_name)),events(title,venue,starts_at)',{count:'exact'}).order('guest_number',{ascending:true}).order('created_at',{ascending:false}).order('id').range(offset,offset+limit-1);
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
