import {Router} from 'express';
import {AppError} from '../../lib/errors.js';
import {createLifecycleMailer} from './email.js';
import {runAccountLifecycle,schedulerAuthorized} from './worker.js';
import {createXendit} from '../payments/xendit.js';
import {runPendingXenditRefunds} from '../payments/process-refund.js';

export function lifecycleRoutes({config,clients,xendit,sendMail=createLifecycleMailer(config)}){
 const router=Router();
 router.get('/cron/account-lifecycle',async(req,res)=>{
  if(!schedulerAuthorized(req.headers.authorization,config.cronSecret))throw new AppError(401,'UNAUTHENTICATED','Scheduler authorization is required.');
  const data=await runAccountLifecycle({clients,sendMail,appUrl:config.appUrl});
  let refunds={checked:0,errors:0};
  if(clients?.admin&&(xendit||config.xenditSecretKey)){
   try{refunds=await runPendingXenditRefunds({clients,provider:xendit||createXendit({secretKey:config.xenditSecretKey})});}
   catch{refunds={checked:0,errors:1};}
  }
  res.json({data:{...data,emailConfigured:Boolean(sendMail),refunds}});
 });
 return router;
}
