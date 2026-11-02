import {field,localDate} from './core.js';

// Use explicit options: native datetime pickers do not consistently constrain
// their menus to the step attribute in every browser.
export function bindReservationTime(form,initial){
 const input=form.elements.starts_at;if(!input)return;
 const original=localDate(initial.starts_at);
 const legacy=Boolean(initial.id&&original&&!/(00|15|30|45)$/.test(original));
 input.type='hidden';
 const holder=input.closest('.mb-3');holder.querySelector('label')?.remove();
 const options=[{value:'',label:'Choose a time'},...Array.from({length:96},(_,i)=>{const value=`${String(Math.floor(i/4)).padStart(2,'0')}:${String(i%4*15).padStart(2,'0')}`;return{value,label:value};})];
 holder.insertAdjacentHTML('beforeend',field('starts_date','Reservation date (Asia/Manila)',{type:'date',value:original.slice(0,10),attrs:`min="${input.min.slice(0,10)}"`})+field('starts_time','Reservation time (Asia/Manila)',{value:legacy?'':original.slice(11,16),required:!legacy,options}));
 const day=form.elements.starts_date,time=form.elements.starts_time;
 // The empty legacy choice is only a display value; never a menu selection.
 time.options[0].disabled=true;time.options[0].hidden=true;
 if(legacy){const note=document.createElement('p');note.className='form-text';note.textContent=`Existing time ${original.slice(11)} is preserved unless you choose a new date or time.`;holder.append(note);}
 const sync=()=>{time.required=true;input.value=day.value&&time.value?`${day.value}T${time.value}`:'';input.dispatchEvent(new input.ownerDocument.defaultView.Event('input',{bubbles:true}));};
 day.addEventListener('change',sync);time.addEventListener('change',sync);
}
