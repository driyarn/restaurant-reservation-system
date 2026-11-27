import { contentDefaults } from './website-content.js';
import {requestBusy} from './loading.js';
export {buttonBusy,skeleton} from './loading.js';

export const state = {client:null,session:null,user:null,authStorage:null,authenticating:false,accountLifecycleNotice:null,config:{},packages:[],events:[],resources:[],catalogLoaded:false,content:contentDefaults};
export const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money = value => new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(value||0)/100);
export const date = value => value ? new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '—';
export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const localDate = v => v ? new Date(new Date(v).getTime()+8*3600000).toISOString().slice(0,16) : '';
export const utcDate = v => {if(!v)return undefined;if(!/^\d{4}-\d{2}-\d{2}T\d{2}:(00|15|30|45)$/.test(v))throw new Error('Choose a time in 15-minute intervals.');return new Date(v+':00+08:00').toISOString();};
export const operational = () => state.user?.role==='staff'||admin();
export const admin = () => ['admin','super_admin'].includes(state.user?.role);
export const superAdmin = () => state.user?.role==='super_admin';
export const roleLabels = {customer:'Customer',staff:'Staff',admin:'Admin',super_admin:'Super Admin'};
export const uuid = () => crypto.randomUUID();
export const title = row => row?.title || row?.package_title || row?.packages?.title || row?.events?.title || (row?.kind==='table'?'Table reservation':'Reservation');
export const imgUrl = value => {try {const u=new URL(value,location.origin);return ['http:','https:'].includes(u.protocol)?esc(u.href):'';}catch{return '';}};
export function notify(message,bad=false){const el=document.createElement('div');el.className='notice '+(bad?'notice-error':'');el.textContent=message;document.querySelector('#notifications').append(el);setTimeout(()=>el.remove(),7000);}
export function websiteText(key) {
 const value = state.content?.text?.[key] ?? contentDefaults.text[key];
 if (key === 'restaurantName') return value;
 return value.replaceAll('{restaurantName}', () => websiteText('restaurantName'));
}
export const contentText = key => esc(websiteText(key));
export const contentImage = key => esc(state.content?.images?.[key] ?? contentDefaults.images[key]);
export const contactTelephone = () => websiteText('telephone').replace(/[^+\d]/g, '');
export async function api(path,{method='GET',body,blob=false,contentType='application/json',button,withMeta=false}={},retry=true){
 const release=requestBusy(path,{button});try{
 const headers={};if(state.session?.access_token)headers.Authorization=`Bearer ${state.session.access_token}`;if(body!==undefined)headers['Content-Type']=contentType;
 const payload=body!==undefined&&contentType==='application/json'?JSON.stringify(body):body;
 const response=await fetch('/api'+path,{method,headers,body:payload});
 if(response.status===401&&retry&&state.client){const {data,error}=await state.client.auth.refreshSession();if(!error&&data.session){state.session=data.session;return await api(path,{method,body,blob,contentType,button,withMeta},false);}}
 if(response.ok&&blob)return await response.blob();let result;try{result=await response.json();}catch{throw new Error('The server returned an unexpected response. Please try again.');}
 if(!response.ok){const e=new Error(result.error?.message||'Unable to complete this request.');e.fields=result.error?.fields;e.code=result.error?.code;throw e;}
 if(withMeta)return result;
 if(method==='GET'&&Array.isArray(result.data)&&result.meta?.total>result.data.length&&!/[?&](offset|limit)=/.test(path)){const rows=[...result.data];for(let offset=result.meta.limit||rows.length;offset<Math.min(result.meta.total,100000);offset+=200){const page=await api(path+(path.includes('?')?'&':'?')+`limit=200&offset=${offset}`);rows.push(...page);if(page.length<200)break;}return rows;}
 return result.data;
 }finally{release();}
}
export const pagedApi=(path,options={})=>api(path,{...options,withMeta:true});
export function pagination({total=0,limit=10,offset=0}={},attribute='data-page-offset'){
 const count=Math.max(0,Number(total)||0),size=Math.max(1,Number(limit)||10),start=Math.max(0,Number(offset)||0);
 if(count<=size)return '';
 const end=Math.min(start+size,count),previous=Math.max(0,start-size),next=start+size;
 return `<nav class="audit-pagination" aria-label="Result pages"><button type="button" class="btn btn-sm btn-outline-primary" ${attribute}="${previous}" ${start===0?'disabled':''}>Previous</button><span class="small muted">${start+1}–${end} of ${count}</span><button type="button" class="btn btn-sm btn-outline-primary" ${attribute}="${next}" ${end>=count?'disabled':''}>Next</button></nav>`;
}
export async function catalog(){const values=await Promise.all([api('/packages'),api('/events'),api('/resources')]);[state.packages,state.events,state.resources]=values.map(v=>Array.isArray(v)?v:[]);state.catalogLoaded=true;}
export async function ensureCatalog(){if(!state.catalogLoaded)await catalog();}
export function badge(s){return `<span class="status status-${esc(s)}">${esc(s||'pending')}</span>`;}
export function empty(label='Nothing here yet',detail='Your records will appear here as soon as they are available.'){return `<div class="empty"><span class="empty-symbol">◇</span><h3>${esc(label)}</h3><p>${esc(detail)}</p></div>`;}
export function field(name,label,{type='text',value='',required=true,options,attrs='',help=''}={}){const id='f-'+name;return `<div class="mb-3"><label class="form-label" for="${id}">${esc(label)}</label>${options?`<select class="form-select" id="${id}" name="${esc(name)}" ${required?'required':''} ${attrs}>${options.map(o=>`<option value="${esc(o.value)}" ${String(o.value)===String(value)?'selected':''} ${required&&String(o.value)===''?'disabled hidden':''}>${esc(o.label)}</option>`).join('')}</select>`:type==='textarea'?`<textarea class="form-control" id="${id}" name="${esc(name)}" ${required?'required':''} maxlength="2000" ${attrs}>${esc(value)}</textarea>`:`${type==='password'?'<div class="password-field">':''}<input class="form-control" id="${id}" name="${esc(name)}" type="${type}" ${type==='datetime-local'?'step="900" '+(/\bmin\s*=/.test(attrs)?'':'min="1970-01-01T00:00"'):''} value="${esc(value)}" ${required?'required':''} ${attrs}>${type==='password'?`<button class="password-toggle" type="button" aria-label="Show ${esc(label.toLowerCase())}" aria-controls="${id}" aria-pressed="false" data-password-toggle><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="password-eye-slash" d="m3 3 18 18"/></svg></button></div>`:''}`}${help?`<div class="form-text">${esc(help)}</div>`:''}</div>`;}
export function formValues(form){return Object.fromEntries(new FormData(form));}
const passwordToggleRoots=new WeakSet();
export function bindPasswordToggles(root=document){
 if(passwordToggleRoots.has(root))return;
 passwordToggleRoots.add(root);
 root.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-password-toggle]');
  if(!button||!root.contains(button))return;
  const input=button.closest('.password-field')?.querySelector('input');
  if(!input)return;
  const visible=input.type==='password';
  input.type=visible?'text':'password';
  button.setAttribute('aria-pressed',String(visible));
  const label=input.labels?.[0]?.textContent.toLowerCase()||'password';
  button.setAttribute('aria-label',`${visible?'Hide':'Show'} ${label}`);
 });
}
export function formError(form,error){const el=form.querySelector('[data-form-error]');const issues=Array.isArray(error.fields)?error.fields.slice(0,8):[];if(el){el.textContent=issues.length?issues.map(i=>`${i.field}: ${i.message}`).join(' '):error.message;el.hidden=false;el.focus();for(const issue of issues){const name=({unit_price_centavos:'price',amount_centavos:'amount'})[issue.field]||issue.field;form.elements.namedItem(name)?.setAttribute('aria-invalid','true');}}else notify(error.message,true);}
export async function submit(form,fn){document.querySelector('#notifications')?.replaceChildren();form.querySelectorAll('[aria-invalid]').forEach(x=>x.removeAttribute('aria-invalid'));const errors=form.querySelector('[data-form-error]');if(errors)errors.hidden=true;for(const input of form.querySelectorAll('input[type="datetime-local"]')){input.setCustomValidity(input.value!==input.dataset.preservedValue&&input.value&&!/^\d{4}-\d{2}-\d{2}T\d{2}:(00|15|30|45)$/.test(input.value)?'Choose a time in 15-minute intervals.':'');if(input.validationMessage){input.addEventListener('input',()=>input.setCustomValidity(''),{once:true});formError(form,new Error(input.validationMessage));return;}}if(!form.reportValidity())return;const button=form.querySelector('[type="submit"]');if(button.disabled)return;button.disabled=true;button.setAttribute('aria-busy','true');try{await fn(formValues(form));}catch(e){formError(form,e);}finally{button.disabled=false;button.removeAttribute('aria-busy');}}
export function formFooter(text='Save changes'){return `<div data-form-error class="alert alert-danger" tabindex="-1" role="alert" hidden></div><button class="btn btn-primary" type="submit">${esc(text)}</button>`;}
export function modal(name,content,{wide=false}={}){const d=document.querySelector('#dialog');d.className=wide?'dialog-wide':'';d.innerHTML=`<header class="dialog-header"><h2 id="dialog-title">${esc(name)}</h2><button class="btn-close" type="button" aria-label="Close dialog" data-close></button></header><div class="dialog-body">${content}</div>`;d.querySelector('[data-close]').onclick=()=>d.close();bindPasswordToggles();if(!d.open)d.showModal();return d;}
export function closeModal(){document.querySelector('#dialog').close();}
export async function confirmation(name,detail,action,{reason=false,label='Confirm'}={}){const d=modal(name,`<p>${esc(detail)}</p><form>${reason?field('reason','Reason',{type:'textarea',attrs:'minlength="3" maxlength="1000"'}):''}${formFooter(label)}</form>`);d.querySelector('form').onsubmit=e=>{e.preventDefault();submit(e.target,async values=>{await action(values);closeModal();});};}
export const icon = (name) => `<img class="nav-icon" alt="" src="/assets/${({home:'120c1.svg',reservations:'44a25.svg',packages:'fb224.svg',tickets:'cc8d6.svg',pos:'54234.svg',accounting:'9aaae.svg',audit:'342a3.svg',users:'d1676.svg',profile:'5d4de.svg',logout:'4454f.svg'})[name]||'120c1.svg'}">`;
export function stats(items){return `<div class="stats-grid">${items.map(([label,value,detail])=>`<article class="stat-card"><span class="eyebrow">${esc(label)}</span><strong>${esc(value)}</strong>${detail?`<small>${esc(detail)}</small>`:''}</article>`).join('')}</div>`;}
export function table(headers,rows,{className=''}={}){return `<div class="table-responsive ${esc(className)}"><table class="table align-middle"><thead><tr>${headers.map(x=>`<th scope="col">${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;}
export function requireLogin(){if(!state.user){location.hash='/signin';return false;}return true;}
