import {Router} from 'express';
import {AppError} from '../../lib/errors.js';
import {createLifecycleMailer} from './email.js';
import {runAccountLifecycle,schedulerAuthorized} from './worker.js';

export function lifecycleRoutes({config,clients,sendMail=createLifecycleMailer(config)}){
 const router=Router();
 router.get('/cron/account-lifecycle',async(req,res)=>{
  if(!schedulerAuthorized(req.headers.authorization,config.cronSecret))throw new AppError(401,'UNAUTHENTICATED','Scheduler authorization is required.');
  const data=await runAccountLifecycle({clients,sendMail,appUrl:config.appUrl});
  res.json({data:{...data,emailConfigured:Boolean(sendMail)}});
 });
 return router;
}
