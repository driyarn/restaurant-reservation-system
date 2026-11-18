import nodemailer from 'nodemailer';

export function smtpOptions(smtp){
 return {host:smtp.host,port:smtp.port,secure:smtp.port===465,requireTLS:true,auth:{user:smtp.user,pass:smtp.password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,disableFileAccess:true,disableUrlAccess:true};
}
export function lifecycleMessage(item,appUrl){
 if(item.kind==='deactivated'){
  const deadline=new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'long',timeStyle:'short'}).format(new Date(item.delete_after));
  return {subject:'Your account has been deactivated',text:`Your Krusty Krab account has been deactivated. To restore it before ${deadline} (Asia/Manila), sign in at ${appUrl}/#/signin and confirm the account restoration prompt. After the 30-day grace period, permanent deletion is scheduled. Financial and audit history will be retained without your personal profile details. If you did not request this, restore your account and change your password.`};
 }
 if(item.kind==='deleted')return {subject:'Your account has been permanently deleted',text:'Your Krusty Krab sign-in account and personal profile details have been permanently deleted. Required reservation, financial and audit history has been anonymized. Backups expire under their normal retention cycle. This account can no longer be restored.'};
 throw new Error('Unknown lifecycle notification.');
}
export function createLifecycleMailer(config){
 if(!config.smtp?.configured)return null;
 const transport=nodemailer.createTransport(smtpOptions(config.smtp));
 return async message=>{
  const result=await transport.sendMail({...message,from:{name:config.smtp.fromName,address:config.smtp.from},disableFileAccess:true,disableUrlAccess:true});
  if(!result.accepted?.length)throw new Error('SMTP did not accept the notification.');
  return result;
 };
}
