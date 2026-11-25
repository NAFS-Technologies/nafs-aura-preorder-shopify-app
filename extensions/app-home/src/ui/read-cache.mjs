// Session-only presentation cache. Never use this cache for payment verification, writes,
// authentication, customer permissions or other authoritative decisions.
export function createReadCache({now=()=>Date.now(),ttl=15000,max=32}={}){
 const entries=new Map(),pending=new Map();let generation=0;
 function peek(key){const x=entries.get(key);if(!x)return null;if(now()-x.at>ttl*4){entries.delete(key);return null;}return {...x,fresh:now()-x.at<ttl&&x.generation===generation};}
 async function read(key,load,{force=false}={}){
  const cached=peek(key);
  if(!force&&cached?.fresh)return cached.value;
  const inFlight=pending.get(key);if(inFlight?.generation===generation)return inFlight.promise;
  const current=generation;
  const promise=Promise.resolve().then(load).then(value=>{
   if(current===generation){entries.delete(key);entries.set(key,{value,at:now(),generation:current});while(entries.size>max)entries.delete(entries.keys().next().value);}
   return value;
  }).finally(()=>{if(pending.get(key)?.promise===promise)pending.delete(key);});
  pending.set(key,{generation:current,promise});return promise;
 }
 // Invalidate all summaries after an attempted admin write, including ambiguous failures.
 // Keep no stale financial/customer snapshot available to a subsequent route.
 function invalidate(){generation++;entries.clear();pending.clear();}
 return {peek,read,invalidate};
}
export function createLoadingController(show,{delay=100,minimum=180,now=()=>Date.now(),schedule=(f,ms)=>setTimeout(f,ms),cancel=id=>clearTimeout(id)}={}){
 let count=0,visible=false,started=0,showTimer=null,hideTimer=null;
 const stop=()=>{if(showTimer!==null){cancel(showTimer);showTimer=null;}if(hideTimer!==null){cancel(hideTimer);hideTimer=null;}};
 const paint=value=>{if(visible===value)return;visible=value;if(value)started=now();try{show(value);}catch{}};
 return {begin(){
  count++;if(hideTimer!==null){cancel(hideTimer);hideTimer=null;}
  if(!visible&&showTimer===null)showTimer=schedule(()=>{showTimer=null;if(count>0)paint(true);},delay);
  let ended=false;return ()=>{if(ended)return;ended=true;count=Math.max(0,count-1);if(count)return;if(showTimer!==null){cancel(showTimer);showTimer=null;}if(!visible)return;const wait=Math.max(0,minimum-(now()-started));if(wait===0)paint(false);else hideTimer=schedule(()=>{hideTimer=null;if(!count)paint(false);},wait);};
 },reset(){count=0;stop();paint(false);}};
}
