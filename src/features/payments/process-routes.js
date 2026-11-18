import { Router } from 'express';
import { z, parse, uuid, amount } from '../../middleware/validate.js';
import { ADMIN_ROLES, requireRole } from '../../middleware/auth.js';
import { AppError, unwrap } from '../../lib/errors.js';
import { createXendit } from './xendit.js';
import { processXenditRefund, checkXenditRefund } from './process-refund.js';

const input=z.object({request_id:uuid,amount_centavos:amount,idempotency_key:z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/),confirm:z.literal(true)}).strict();
const empty=z.object({}).strict();
export function processRefundRoutes({config={},clients,xendit}={}) {
 const router=Router();
 const provider=xendit||createXendit({secretKey:config.xenditSecretKey});
 function ready(){
  if(!clients?.admin || (!xendit&&!config.xenditSecretKey))throw new AppError(503,'REFUND_CONFIGURATION','Refund processing requires the server Xendit API key and administrator database connection.');
 }
 router.post('/payments/:id/process-refund',requireRole(...ADMIN_ROLES),async(req,res)=>{
  const body=parse(input,req.body);const paymentId=parse(uuid,req.params.id);ready();
  const operation=await processXenditRefund({clients,provider,db:req.db,actor:req.actor,paymentId,requestId:body.request_id,amountCentavos:body.amount_centavos,idempotencyKey:body.idempotency_key});
  res.json({data:operation});
 });
 router.get('/payments/:id/refund-operations',async(req,res)=>{
  const paymentId=parse(uuid,req.params.id);
  const operations=unwrap(await req.db.from('xendit_refund_operations').select('*').eq('payment_id',paymentId).order('created_at',{ascending:false}).limit(100));
  res.json({data:operations});
 });
 router.post('/payments/:id/refund-operations/:operationId/check',requireRole(...ADMIN_ROLES),async(req,res)=>{
  parse(empty,req.body??{});const paymentId=parse(uuid,req.params.id);const operationId=parse(uuid,req.params.operationId);ready();
  const operation=unwrap(await req.db.from('xendit_refund_operations').select('*').eq('id',operationId).eq('payment_id',paymentId).maybeSingle());
  if(!operation)throw new AppError(404,'NOT_FOUND','This refund operation is not available.');
  const result=await checkXenditRefund({clients,provider,operation,db:req.db});
  res.json({data:result});
 });
 return router;
}
