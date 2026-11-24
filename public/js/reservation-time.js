import {field,localDate} from './core.js';

function bookingWindowEnd(now){
 const [year,month,day]=localDate(new Date(now)).slice(0,10).split('-').map(Number);
 const nextYear=year+1;
 const lastDay=new Date(Date.UTC(nextYear,month,0)).getUTCDate();
 return `${nextYear}-${String(month).padStart(2,'0')}-${String(Math.min(day,lastDay)).padStart(2,'0')}`;
}

// Use explicit options: native datetime pickers do not consistently constrain
// their menus to the step attribute in every browser.
export function bindReservationTime(form,initial){
 const input=form.elements.starts_at;if(!input)return;
 const original=localDate(initial.starts_at);
 const originalTime=original.slice(11,16);
 const legacy=Boolean(initial.id&&original&&(!/(00|15|30|45)$/.test(original)||originalTime<'12:00'||originalTime>'23:00'));
 input.type='hidden';
 const holder=input.closest('.mb-3');holder.querySelector('label')?.remove();
 const options=[{value:'',label:'Choose a time'},...Array.from({length:45},(_,i)=>{const hour=12+Math.floor(i/4),minutes=String(i%4*15).padStart(2,'0');return{value:`${String(hour).padStart(2,'0')}:${minutes}`,label:`${hour%12||12}:${minutes} PM`};})];
 holder.insertAdjacentHTML('beforeend',field('starts_date','Reservation date (Asia/Manila)',{type:'date',value:original.slice(0,10),attrs:`min="${input.min.slice(0,10)}"`})+field('starts_time','Reservation time (Asia/Manila)',{value:legacy?'':original.slice(11,16),required:!legacy,options}));
 const day=form.elements.starts_date,time=form.elements.starts_time;
 // The empty legacy choice is only a display value; never a menu selection.
 time.options[0].disabled=true;time.options[0].hidden=true;
 if(legacy){const note=document.createElement('p');note.className='form-text';const hour=Number(originalTime.slice(0,2));note.textContent=`Existing time ${hour%12||12}:${originalTime.slice(3)} ${hour>=12?'PM':'AM'} is preserved unless you choose a new date or time.`;holder.append(note);}
 const sync=()=>{time.required=true;input.value=day.value&&time.value?`${day.value}T${time.value}`:'';input.dispatchEvent(new input.ownerDocument.defaultView.Event('input',{bubbles:true}));};
 const refresh=()=>{
  const now=Date.now();
  const today=localDate(new Date(now)).slice(0,10);
  if(!initial.id){
   day.max=bookingWindowEnd(now);
   if(day.value&&day.value>day.max){day.value='';time.value='';sync();}
  }
  day.min=[input.min.slice(0,10),today].sort().at(-1);
  const minimum=input.min?Date.parse(`${input.min}:00+08:00`):0;
  for(const option of time.options){
   if(!option.value)continue;
   const start=day.value?Date.parse(`${day.value}T${option.value}:00+08:00`):NaN;
   option.disabled=Number.isFinite(start)&&(start<now||start<minimum);
  }
  const preserved=initial.id&&day.value===original.slice(0,10)&&time.value===originalTime;
  if(time.value&&time.selectedOptions[0]?.disabled&&!preserved){time.value='';sync();}
 };
 day.addEventListener('change',()=>{refresh();sync();});
 day.addEventListener('focus',refresh);
 day.addEventListener('pointerdown',refresh);
 day.addEventListener('keydown',refresh);
 time.addEventListener('change',()=>{refresh();sync();});
 time.addEventListener('focus',refresh);
 time.addEventListener('pointerdown',refresh);
 time.addEventListener('keydown',refresh);
 form.addEventListener('submit',refresh,true);
 refresh();
}
