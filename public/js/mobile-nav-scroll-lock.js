export function createMobileNavScrollLock(documentRef,windowRef){
 let scrollY=null;
 return locked=>{
  const body=documentRef.body;
  if(locked){
   if(scrollY!==null)return;
   scrollY=windowRef.scrollY;
   body.classList.add('mobile-nav-locked');
   body.style.top=`-${scrollY}px`;
   return;
  }
  if(scrollY===null)return;
  const restoreY=scrollY;
  scrollY=null;
  body.classList.remove('mobile-nav-locked');
  body.style.removeProperty('top');
  windowRef.scrollTo(0,restoreY);
 };
}
