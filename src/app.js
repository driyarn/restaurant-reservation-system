import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClients } from './lib/supabase.js';
import { AppError,errorHandler } from './lib/errors.js';
import { authMiddleware } from './middleware/auth.js';
import { authRoutes } from './features/auth/routes.js';
import { catalogRoutes } from './features/catalog/routes.js';
import { bookingRoutes } from './features/bookings/routes.js';
import { userRoutes } from './features/users/routes.js';
import { ticketRoutes } from './features/tickets/routes.js';
import { accountingRoutes } from './features/accounting/routes.js';
import { auditRoutes } from './features/audit/routes.js';
import { paymentRoutes } from './features/payments/routes.js';
import { contentRoutes } from './features/content/routes.js';
import { lifecycleRoutes } from './features/lifecycle/routes.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function createApp({config,clients=createClients(config),paymongo,xendit}={}) {
  const app=express();
  app.disable('x-powered-by');
  if(config.vercel)app.set('trust proxy',1);
  app.use(helmet({referrerPolicy:{policy:'no-referrer'},frameguard:{action:'deny'},contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"],fontSrc:["'self'","https://fonts.gstatic.com"],imgSrc:["'self'","data:","blob:"],connectSrc:["'self'",...(config.supabaseUrl?[config.supabaseUrl,config.supabaseUrl.replace('https:','wss:')]:[])],frameAncestors:["'none'"],upgradeInsecureRequests:config.production?[]:null}}}));
  app.use('/api',(req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  app.use('/api',rateLimit({windowMs:60_000,limit:180,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'RATE_LIMIT',message:'Too many requests. Please wait a minute.'}}}));
  app.use((req,res,next)=>{
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin && req.headers.origin!==config.appUrl) return next(new AppError(403,'ORIGIN_DENIED','This origin is not allowed.'));
    next();
  });
  // Raw parsing for provider signatures is registered before JSON middleware.
  app.use('/api/webhooks/paymongo',express.raw({type:'application/json',limit:'256kb'}));
  app.use(express.json({limit:'64kb'}));
  app.get('/api/health',(req,res)=>res.json({data:{status:'ok',databaseConfigured:config.databaseConfigured}}));
  app.get('/api/config',(req,res)=>res.json({data:{supabaseUrl:config.supabaseUrl,supabasePublishableKey:config.supabasePublishableKey,paymentsEnabled:config.paymentsEnabled,legacyPaymentsEnabled:config.legacyPaymentsEnabled}}));
  app.use('/api', (req,res,next)=>{
    const publicRead=['/packages','/events','/resources','/availability'].includes(req.path)&&req.method==='GET';
    if(publicRead&&!req.headers.authorization)return next();
    if(['/webhooks/paymongo','/webhooks/xendit'].includes(req.path))return next();
    if(!/^\/(me|packages|events|resources|availability|bookings|dashboard|customers|users|tickets|payments|accounting|expenses|audit|settings)(\/|$)/.test(req.path))return next();
    return authMiddleware(clients)(req,res,next);
  });
  app.use('/api',lifecycleRoutes({config,clients}),catalogRoutes(clients),authRoutes({clients}),bookingRoutes(),userRoutes({clients,config}),ticketRoutes(),accountingRoutes(),auditRoutes(),contentRoutes(clients),paymentRoutes({config,clients,paymongo,xendit}));
  app.use('/vendor/bootstrap',express.static(path.join(root,'node_modules/bootstrap/dist/css')));
  app.get('/vendor/bootstrap/bootstrap.bundle.min.js',(req,res)=>res.sendFile(path.join(root,'node_modules/bootstrap/dist/js/bootstrap.bundle.min.js')));
  app.get('/vendor/supabase.js',(req,res)=>res.sendFile(path.join(root,'node_modules/@supabase/supabase-js/dist/umd/supabase.js')));
  app.use('/api',(req,res,next)=>next(new AppError(404,'NOT_FOUND','This API endpoint does not exist.')));
  app.use(express.static(path.join(root,'public')));
  app.use(errorHandler);
  return app;
}
