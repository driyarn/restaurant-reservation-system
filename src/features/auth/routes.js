import { Router } from 'express';
import { z,parse,text } from '../../middleware/validate.js';
import { unwrap } from '../../lib/errors.js';
export function authRoutes() {
  const router=Router();
  router.get('/me',(req,res)=>{const {accessToken,...profile}=req.actor; res.json({data:profile});});
  router.patch('/me',async(req,res)=>{
    const body=parse(z.object({display_name:text(100).optional(),phone:z.string().trim().max(30).regex(/^[+\d()\s-]*$/).optional()}).strict().refine(v=>Object.keys(v).length>0),req.body);
    const data=unwrap(await req.db.from('profiles').update(body).eq('id',req.actor.id).select().single());
    res.json({data:{...data,email:req.actor.email}});
  });
  return router;
}
