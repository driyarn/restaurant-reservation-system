import {Router} from 'express';
import {rateLimit} from 'express-rate-limit';
import {z,parse,text} from '../../middleware/validate.js';
import {AppError} from '../../lib/errors.js';
import {createLifecycleMailer} from '../lifecycle/email.js';

const input=z.object({name:text(100).refine(v=>/^\p{L}[\p{L}\p{M}]*(?:[ '\u2019-]\p{L}[\p{L}\p{M}]*)*$/u.test(v.trim()),'Name may contain letters, spaces, apostrophes and hyphens only').refine(v=>!/[\r\n]/.test(v)),email:z.email().max(254),subject:text(150).refine(v=>!/[\r\n]/.test(v)),message:text(2000)}).strict();
export function contactRoutes({config,sendMail=createLifecycleMailer(config)}){
 const router=Router();
 router.post('/contact',rateLimit({windowMs:15*60_000,limit:5,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'RATE_LIMIT',message:'Too many messages. Please try again later.'}}}),async(req,res)=>{
  const body=parse(input,req.body);
  if(!sendMail)throw new AppError(503,'CONTACT_UNAVAILABLE','Message sending is temporarily unavailable. Please contact the restaurant directly.');
  try{await sendMail({to:'krabkrusty479@gmail.com',replyTo:body.email,subject:`Contact Us: ${body.subject}`,text:`Name: ${body.name}\nEmail: ${body.email}\n\n${body.message}`});}
  catch{throw new AppError(503,'CONTACT_UNAVAILABLE','Your message could not be submitted. Please try again later.');}
  res.status(202).json({data:{submitted:true}});
 });
 return router;
}
