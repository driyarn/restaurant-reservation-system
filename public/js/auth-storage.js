// Supabase supplies session and flow-related keys; never enumerate browser storage.
function resilientStorage(storage){
 const fallback=new Map();
 return {
  getItem(key){
   if(fallback.has(key))return fallback.get(key);
   try{return storage?.getItem(key)??null;}catch{return null;}
  },
  setItem(key,value){
   try{
    if(!storage)throw new Error('Storage unavailable');
    storage.setItem(key,value);fallback.delete(key);
   }catch{fallback.set(key,value);}
  },
  removeItem(key){
   try{storage?.removeItem(key);fallback.delete(key);}
   // A tombstone also hides a stale value when browser removal is blocked.
   catch{fallback.set(key,null);return;}
  }
 };
}

export function createAuthStorage({local,session}={}){
 const remembered=resilientStorage(local),temporary=resilientStorage(session);
 let rememberMe=false,explicitChoice=false;
 return {
  setRememberMe(value){rememberMe=Boolean(value);explicitChoice=true;},
  getItem(key){
   const sessionValue=temporary.getItem(key);
   if(sessionValue!==null){
    if(!explicitChoice)rememberMe=false;
    return sessionValue;
   }
   const localValue=remembered.getItem(key);
   if(localValue!==null&&!explicitChoice)rememberMe=true;
   return localValue;
  },
  setItem(key,value){
   // Commit to the chosen destination before retiring the previous session.
   const selected=rememberMe?remembered:temporary;
   const other=rememberMe?temporary:remembered;
   selected.setItem(key,value);other.removeItem(key);
  },
  removeItem(key){temporary.removeItem(key);remembered.removeItem(key);}
 };
}
