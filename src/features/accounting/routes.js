import { Router } from 'express';
import { z,parse,uuid,text,amount,paging } from '../../middleware/validate.js';
import { ADMIN_ROLES,requireRole } from '../../middleware/auth.js';
import { AppError,unwrap } from '../../lib/errors.js';
import { readCommand } from '../../lib/commands.js';
import { buildReport,reportFilters } from './report.js';
import { csv } from './csv.js';
import { transactionColumns, transactionsWorkbook } from './workbook.js';
const expense=z.object({event_id:uuid.nullable().optional(),package_id:uuid.nullable().optional(),category:text(100),description:text(1000),amount_centavos:amount,incurred_on:z.iso.date()}).strict();
export function accountingRoutes() {
  const r=Router();r.use(['/accounting','/expenses'],requireRole(...ADMIN_ROLES));
  async function report(req) {return buildReport(await readCommand(req,'accounting',reportFilters(req.query)));}
  r.get('/accounting',async(req,res)=>res.json({data:await report(req)}));
  r.get('/accounting/export',async(req,res)=>{
    const format=parse(z.enum(['csv','xlsx']).default('csv'),req.query.format);
    const data=await report(req);
    res.set('Cache-Control','private, no-store');
    if(format==='xlsx'){
      const workbook=await transactionsWorkbook(data.transactions);
      return res.attachment('all-transactions.xlsx').send(workbook);
    }
    res.set('Content-Disposition','attachment; filename="package-transactions.csv"').type('text/csv').send(csv(data.transactions,transactionColumns));
  });
  r.get('/expenses',async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const result=await req.db.from('expenses').select('*,packages(title),events(title)',{count:'exact'}).eq('voided',false).order('incurred_on',{ascending:false}).range(offset,offset+limit-1);
    res.json({data:unwrap(result),meta:{total:result.count,limit,offset}});
  });
  r.post('/expenses',async(req,res)=>{
    const body=parse(expense,req.body);
    if(!body.event_id&&!body.package_id)throw new AppError(400,'INVALID','Choose an event or package for this expense.');
    res.status(201).json({data:unwrap(await req.db.from('expenses').insert({...body,created_by:req.actor.id}).select().single())});
  });
  r.patch('/expenses/:id',async(req,res)=>res.json({data:unwrap(await req.db.from('expenses').update(parse(expense.partial().refine(v=>Object.keys(v).length>0),req.body)).eq('id',parse(uuid,req.params.id)).select().single())}));
  r.delete('/expenses/:id',async(req,res)=>res.json({data:unwrap(await req.db.from('expenses').update({voided:true}).eq('id',parse(uuid,req.params.id)).select().single())}));
  return r;
}
