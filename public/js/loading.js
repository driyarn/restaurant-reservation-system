const buttons=new WeakMap(),regions=new WeakMap(),pullBindings=new WeakMap();

export function skeleton(){
 return '<div class="loading-skeleton" data-loading-skeleton role="status"><span class="visually-hidden">Loading content…</span><div aria-hidden="true"><div class="skeleton-line skeleton-heading"></div><div class="skeleton-line skeleton-subtitle"></div><div class="skeleton-cards">'+Array.from({length:3},()=>'<div class="skeleton-card"><div class="skeleton-line"></div><div class="skeleton-line skeleton-short"></div></div>').join('')+'</div><div class="skeleton-table">'+Array.from({length:5},()=>'<div class="skeleton-line"></div>').join('')+'</div></div></div>';
}

export function buttonBusy(button){
 if(!button||button.tagName!=='BUTTON')return ()=>{};
 let pending=buttons.get(button);
 if(!pending){pending={count:0,disabled:button.disabled,busy:button.getAttribute('aria-busy')};buttons.set(button,pending);}
 pending.count++;button.disabled=true;button.setAttribute('aria-busy','true');let released=false;
 return ()=>{if(released)return;released=true;if(--pending.count)return;button.disabled=pending.disabled;if(pending.busy===null)button.removeAttribute('aria-busy');else button.setAttribute('aria-busy',pending.busy);buttons.delete(button);};
}

export function requestBusy(path,{button}={}){
 const releaseButton=buttonBusy(button);
 if(typeof document==='undefined')return releaseButton;
 const target=(path.startsWith('/bookings/quote')?document.querySelector('#booking-quote'):path.startsWith('/availability')?document.querySelector('#availability-result'):/^\/tickets\/[^/]+\/qr/.test(path)?document.querySelector('#ticket-qr'):null)||document.querySelector('#dialog[open] .dialog-body')||document.querySelector('#main');
 if(!target||target.hasAttribute('data-page-transition-pending')||target.querySelector('[data-loading-skeleton]'))return releaseButton;
 let pending=regions.get(target);
 if(!pending){
  const indicator=document.createElement('div');indicator.className='section-loading';indicator.dataset.sectionLoading='';indicator.setAttribute('role','status');
  indicator.innerHTML='<span class="loading-spinner" aria-hidden="true"></span><span>Loading…</span>';
  pending={count:0,busy:target.getAttribute('aria-busy'),positioned:target.classList.contains('section-pending'),indicator};regions.set(target,pending);target.prepend(indicator);target.classList.add('section-pending');target.setAttribute('aria-busy','true');
 }
 if(!pending.indicator.isConnected)target.prepend(pending.indicator);
 pending.count++;let released=false;
 return ()=>{if(released)return;released=true;releaseButton();if(--pending.count)return;pending.indicator.remove();if(!pending.positioned)target.classList.remove('section-pending');if(pending.busy===null)target.removeAttribute('aria-busy');else target.setAttribute('aria-busy',pending.busy);regions.delete(target);};
}

export function bindPullToRefresh(refresh){
 if(typeof document==='undefined')return ()=>{};
 const doc=document,win=doc.defaultView;
 if(pullBindings.has(doc))return pullBindings.get(doc);
 let gesture=null,indicator=null,busy=false,disposed=false,errorTimer;
 const remove=()=>{indicator?.remove();indicator=null;};
 const cancel=()=>{gesture=null;if(!busy)remove();};
 const show=label=>{
  if(!indicator){indicator=doc.createElement('div');indicator.className='pull-refresh';indicator.dataset.pullRefresh='';indicator.setAttribute('role','status');indicator.setAttribute('aria-live','polite');doc.body.append(indicator);}
  indicator.textContent=label;
 };
 const blocked=target=>{
  if((win.innerWidth>800&&!win.matchMedia?.('(pointer: coarse)').matches)||busy||doc.querySelector('dialog[open],.app-shell.nav-open')||(win.scrollY||doc.documentElement.scrollTop||doc.body.scrollTop)>0)return true;
  if(target.closest?.('input,textarea,select,button,a,[contenteditable],.sidebar,.public-header'))return true;
  for(let node=target;node&&node!==doc.body;node=node.parentElement)if(node.scrollTop>0)return true;
  return false;
 };
 const start=event=>{
  if(event.touches.length!==1||blocked(event.target)){cancel();return;}
  win.clearTimeout(errorTimer);remove();const point=event.touches[0];gesture={x:point.clientX,y:point.clientY,ready:false,hash:win.location.hash};
 };
 const move=event=>{
  if(!gesture||event.touches.length!==1)return;
  const point=event.touches[0],dy=point.clientY-gesture.y,dx=Math.abs(point.clientX-gesture.x);
  if(dy<=0||dx>Math.max(12,dy)||doc.querySelector('dialog[open]')||gesture.hash!==win.location.hash){cancel();return;}
  if(dy<12)return;
  if(event.cancelable)event.preventDefault();const ready=dy>=80;
  if(!indicator||ready!==gesture.ready)show(ready?'Release to refresh':'Pull down to refresh');
  gesture.ready=ready;
 };
 const end=async()=>{
  const ready=gesture?.ready&&gesture.hash===win.location.hash;gesture=null;
  if(!ready||busy){if(!busy)remove();return;}
  busy=true;show('Refreshing…');indicator.setAttribute('aria-busy','true');indicator.classList.add('pull-refresh-busy');
  try{await refresh();remove();}
  catch{if(!disposed){show('Could not refresh. Pull down to retry.');indicator.removeAttribute('aria-busy');indicator.classList.remove('pull-refresh-busy');errorTimer=win.setTimeout(remove,2500);}}
  finally{busy=false;}
 };
 doc.addEventListener('touchstart',start,{passive:true});doc.addEventListener('touchmove',move,{passive:false});doc.addEventListener('touchend',end);doc.addEventListener('touchcancel',cancel);win.addEventListener('hashchange',cancel);doc.documentElement.classList.add('pull-refresh-enabled');
 const dispose=()=>{disposed=true;doc.removeEventListener('touchstart',start);doc.removeEventListener('touchmove',move);doc.removeEventListener('touchend',end);doc.removeEventListener('touchcancel',cancel);win.removeEventListener('hashchange',cancel);win.clearTimeout(errorTimer);remove();pullBindings.delete(doc);doc.documentElement.classList.remove('pull-refresh-enabled');};
 pullBindings.set(doc,dispose);return dispose;
}
