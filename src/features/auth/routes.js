import { Router } from 'express';
import { z,parse } from '../../middleware/validate.js';
import {normalizeInvitationName,validInvitationName,invitationNameMessage} from '../../../public/js/invitation-name.js';
import {isPhilippineMobileE164} from '../../../public/js/philippine-phone.js';
import { unwrap } from '../../lib/errors.js';
import {rateLimit} from 'express-rate-limit';
import {requireRole} from '../../middleware/auth.js';
import {deleteCustomerAccount,restoreCustomerAccount} from './delete-account.js';
export function authRoutes({clients}={}) {
  const router=Router();
  router.post('/account/restore',rateLimit({windowMs:15*60_000,limit:5,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'RATE_LIMIT',message:'Too many recovery attempts. Please wait 15 minutes before trying again.'}}}),async(req,res)=>{
    const {email,password}=parse(z.object({email:z.string().trim().email().max(254),password:z.string().min(1).max(1024)}).strict(),req.body);
    const data=await restoreCustomerAccount({clients,email,password});
    res.json({data});
  });
  router.get('/me',(req,res)=>{const {accessToken,...profile}=req.actor; res.json({data:profile});});
  router.delete('/me',requireRole('customer'),rateLimit({windowMs:15*60_000,limit:5,keyGenerator:req=>req.actor.id,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'RATE_LIMIT',message:'Too many deletion attempts. Please wait 15 minutes before trying again.'}}}),async(req,res)=>{
    const {password}=parse(z.object({password:z.string().min(1).max(1024)}).strict(),req.body);
    const data=await deleteCustomerAccount({clients,actor:req.actor,password});
    res.json({data});
  });
  router.patch('/me',async(req,res)=>{
    const body=parse(z.object({display_name:z.string().transform(normalizeInvitationName).refine(validInvitationName,invitationNameMessage).optional(),phone:z.string().refine(v=>v===''||isPhilippineMobileE164(v),'Enter a complete Philippine mobile number in +639XXXXXXXXX format.').optional()}).strict().refine(v=>Object.keys(v).length>0),req.body);
    const data=unwrap(await req.db.from('profiles').update(body).eq('id',req.actor.id).select().single());
    res.json({data:{...data,email:req.actor.email}});
  });
  return router;
}
