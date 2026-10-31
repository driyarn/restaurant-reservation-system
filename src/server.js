import { loadConfig } from './config.js';
import { createApp } from './app.js';
const config=loadConfig();
const app=createApp({config});
const server=app.listen(config.port,'127.0.0.1',()=>{
  console.log(`Restaurant events system: ${config.appUrl}`);
  if(!config.databaseConfigured)console.log('Supabase configuration is missing. Set environment variables using .env.example.');
});
process.on('SIGTERM',()=>server.close());
process.on('SIGINT',()=>server.close());
