import {state,esc} from './core.js';
import {visibleAnnouncements} from './views/promotions.js';

export function announcementNotifications(){
 if(!state.user||!state.session)return '';
 const announcements=visibleAnnouncements();
 return `<details class="announcement-notifications"><summary aria-label="Announcements" title="Announcements"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></summary><section class="announcement-dropdown" aria-label="Published announcements"><h2>Announcements</h2>${announcements.length?announcements.map(item=>`<article><h3>${esc(item.title)}</h3><p>${esc(item.message)}</p></article>`).join(''):'<p class="muted">No announcements at the moment.</p>'}</section></details>`;
}

let cleanup=()=>{};
export function bindAnnouncementNotifications(){
 cleanup();cleanup=()=>{};
 const details=document.querySelector('.announcement-notifications');
 if(!details)return;
 const summary=details.querySelector('summary'),panel=details.querySelector('.announcement-dropdown');
 const outside=event=>{if(!details.contains(event.target))details.open=false;};
 const escape=event=>{if(event.key==='Escape'&&details.open){details.open=false;summary.focus();}};
 const position=()=>{if(details.open)panel.style.top=summary.getBoundingClientRect().bottom+8+'px';};
 const scrollClose=()=>{if(details.open)details.open=false;};
 const view=document.defaultView||globalThis.window;
 document.addEventListener('click',outside);document.addEventListener('keydown',escape);details.addEventListener('toggle',position);
 view?.addEventListener('scroll',scrollClose,{passive:true});
 cleanup=()=>{document.removeEventListener('click',outside);document.removeEventListener('keydown',escape);details.removeEventListener('toggle',position);view?.removeEventListener('scroll',scrollClose);};
}
