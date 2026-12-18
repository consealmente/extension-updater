// Runs only in the MV3 service worker, not the popup.
function background(){
 const KEY='rfmQueueV1', ALARM='rfmQueueWake';
 let chain=Promise.resolve(), timer, csrf='';
 const serial=fn=>{const p=chain.then(fn);chain=p.catch(()=>{});return p};
 const read=async()=> (await chrome.storage.local.get(KEY))[KEY]||null;
 const save=s=>chrome.storage.local.set({[KEY]:s});
 const valid=id=>Number.isSafeInteger(id)&&id>0;
 const active=s=>s?.status==='running';
 async function schedule(s){
  clearTimeout(timer);
  if(!active(s)){await chrome.alarms.clear(ALARM);return}
  if(!await chrome.alarms.get(ALARM))await chrome.alarms.create(ALARM,{periodInMinutes:1});
  const wait=Math.max(0,s.nextAt-Date.now());
  if(wait<=25000)timer=setTimeout(wake,wait);
 }
 async function api(url,opts={}){
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),10000);
  try{return await fetch(url,{credentials:'include',...opts,signal:controller.signal})}
  finally{clearTimeout(timeout)}
 }
 async function account(){
  const r=await api('https://users.roblox.com/v1/users/authenticated');
  if(!r.ok){const e=Error('Account check HTTP '+r.status);e.response=r;throw e}
  return Number((await r.json()).id);
 }
 function delay(r,attempt){
  const h=r.headers.get('retry-after');
  const seconds=h===null?0:Number(h);
  const date=h===null?0:Date.parse(h)-Date.now();
  return Math.max(5000,Number.isFinite(seconds)?seconds*1000:0,Number.isFinite(date)?date:0,Math.min(300000,15000*2**Math.min(attempt-1,5)));
 }
 function limit(s,r){
  s.attempts++;s.inFlight=false;s.nextAt=Date.now()+delay(r,s.attempts);
  s.message='Roblox rate limit — retry after '+new Date(s.nextAt).toLocaleTimeString();
  if(s.attempts>=6){s.status='paused';s.message+='; resume manually after the cooldown.'}
 }
 function finish(s,ok,message){
  const item=s.items[s.index++];item.result=ok?'removed':'failed';item.error=message||'';
  s.inFlight=false;s.attempts=0;s.nextAt=Date.now()+1200;s.message=message||'';
  if(s.index===s.items.length){s.status='done';s.message='Queue finished.'}
 }
 async function tick(){
  const s=await read();if(!active(s)){await schedule(s);return}
  if(s.inFlight){s.status='paused';s.message='A request was interrupted; its result is unknown. Resume to retry the same user.';s.inFlight=false;await save(s);await schedule(s);return}
  if(Date.now()<s.nextAt){await schedule(s);return}
  try{
   if(await account()!==s.owner){s.status='paused';s.message='Roblox account changed. Sign back into the original account to resume.'}
   else{
    const item=s.items[s.index];
    s.inFlight=true;await save(s);
    let r=await api('https://friends.roblox.com/v1/users/'+item.id+'/unfriend',{method:'POST',headers:csrf?{'X-CSRF-TOKEN':csrf}:{}});
    const next=r.headers.get('x-csrf-token');
    if(r.status===403&&next&&next!==csrf){csrf=next;r=await api('https://friends.roblox.com/v1/users/'+item.id+'/unfriend',{method:'POST',headers:{'X-CSRF-TOKEN':csrf}})}
    if(r.ok)finish(s,true);
    else if(r.status===429)limit(s,r);
    else if(r.status===401||r.status===403){s.status='paused';s.message='Roblox authorization failed. Check your login and resume.';s.inFlight=false;csrf=''}
    else if(r.status>=500){s.status='paused';s.message='Roblox server error; result uncertain. Resume to retry this user.';s.inFlight=false}
    else finish(s,false,'HTTP '+r.status+' for @'+item.name);
   }
  }catch(e){
   if(e.response?.status===429)limit(s,e.response);
   else{s.status='paused';s.message='Request interrupted or login unavailable. Resume to retry the current user.';s.inFlight=false}
  }
  await save(s);await schedule(s);
 }
 function wake(){return serial(tick).catch(console.error)}
 async function command(msg){
  let s=await read();
  if(msg.type==='rfm:start'){
   if(s&&['running','paused'].includes(s.status))throw Error('Finish or discard the existing queue first.');
   if(!valid(msg.owner)||!Array.isArray(msg.items)||!msg.items.length||msg.items.length>10000)throw Error('Invalid queue.');
   const items=[...new Map(msg.items.filter(x=>valid(x.id)&&typeof x.name==='string'&&x.name.trim()).map(x=>[x.id,{id:x.id,name:x.name.slice(0,100)}])).values()];
   if(!items.length)throw Error('No valid users selected.');
   if(await account()!==msg.owner)throw Error('Roblox account changed. Refresh the list.');
   s={owner:msg.owner,items,index:0,status:'running',nextAt:Date.now(),inFlight:false,attempts:0,message:''};
   // Establish a wake-up alarm before recording the new queue.
   await chrome.alarms.create(ALARM,{periodInMinutes:1});await save(s);
  }else if(msg.type==='rfm:pause'&&active(s)){
   s.status='paused';s.message='Paused. Resume when ready.';await save(s);
  }else if(msg.type==='rfm:resume'&&s?.status==='paused'){
   if(await account()!==s.owner)throw Error('Sign into the original Roblox account.');
   s.status='running';s.inFlight=false;s.attempts=0;s.message='Resuming…';await chrome.alarms.create(ALARM,{periodInMinutes:1});await save(s);
  }else if(msg.type==='rfm:discard'&&s?.status==='paused'){
   s.status='cancelled';s.message='Remaining queue discarded.';await save(s);
  }
  await schedule(s);return s;
 }
 chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||!['rfm:start','rfm:pause','rfm:resume','rfm:discard','rfm:get'].includes(msg?.type))return false;
  serial(()=>command(msg)).then(state=>reply({state}),e=>reply({error:e.message}));return true;
 });
 chrome.alarms.onAlarm.addListener(a=>{if(a.name===ALARM)wake()});
 chrome.runtime.onStartup.addListener(wake);
 chrome.runtime.onInstalled.addListener(wake);
 wake();
}

if(typeof document==='undefined'){background()}else{
const $=id=>document.getElementById(id);let friends=[],selected=new Set(),busy=false,job=null,owner=null,pending=false;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const request=(url,opts={})=>fetch(url,{credentials:'include',...opts});
function visible(){const q=$('search').value.toLowerCase();return friends.filter(f=>`${f.name} ${f.displayName}`.toLowerCase().includes(q))}
function render(){ $('list').replaceChildren();for(const f of visible()){const row=document.createElement('div');row.className='friend';const check=document.createElement('input');check.type='checkbox';check.checked=selected.has(f.id);check.disabled=locked();check.onchange=()=>{check.checked?selected.add(f.id):selected.delete(f.id);controls()};const name=document.createElement('div');name.className='name';name.textContent=f.displayName||f.name;const sub=document.createElement('small');sub.textContent=' @'+f.name;name.append(document.createElement('br'),sub);const b=document.createElement('button');b.textContent='Unfriend';b.disabled=locked();b.onclick=()=>remove([f.id]);const avatar=document.createElement('button');avatar.className='avatar';avatar.title='Preview avatar';const img=document.createElement('img');img.alt='';img.loading='lazy';if(f.headshot)img.src=f.headshot;else avatar.textContent='?';avatar.append(img);img.onerror=()=>{img.remove();avatar.textContent='?'};avatar.onclick=()=>preview(f);const link=document.createElement('a');link.href=`https://www.roblox.com/users/${f.id}/profile`;link.target='_blank';link.rel='noopener noreferrer';link.textContent=sub.textContent;sub.replaceChildren(link);row.append(check,avatar,name,b);$('list').append(row)}controls()}
function locked(){return busy||pending||['running','paused'].includes(job?.status)}
function controls(){ $('remove').textContent=`Unfriend (${selected.size})`;$('remove').disabled=locked()||!selected.size;for(const id of ['all','clear'])$(id).disabled=locked();$('reload').disabled=busy||pending;$('stop').disabled=pending||job?.status!=='running';$('resume').disabled=pending||job?.status!=='paused';$('discard').disabled=pending||job?.status!=='paused';}
async function resolveFriends(entries){
 const ids=[...new Set(entries.map(f=>Number(f.id??f.userId??f.UserId??f.user?.id)).filter(n=>Number.isSafeInteger(n)&&n>0))];
 if(entries.length&&!ids.length)throw Error('Roblox returned no usable friend IDs.');
 const result=[];
 for(let i=0;i<ids.length;i+=100){
  const batch=ids.slice(i,i+100);
  const r=await request('https://users.roblox.com/v1/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userIds:batch,excludeBannedUsers:false})});
  if(!r.ok)throw Error('Username lookup failed: HTTP '+r.status);
  const payload=await r.json();
  if(!Array.isArray(payload.data))throw Error('Unexpected username lookup response');
  for(const u of payload.data){if(batch.includes(Number(u.id))&&typeof u.name==='string'&&u.name.trim())result.push({id:Number(u.id),name:u.name,displayName:u.displayName||u.name});}
 }
 if(ids.length&&!result.length)throw Error('No friend usernames could be resolved.');
 return result;
}
async function fetchFriends(id){
 const base=`https://friends.roblox.com/v1/users/${id}`;
 const countRequest=request(base+'/friends/count').then(async r=>r.ok?Number((await r.json()).count):null).catch(()=>null);
 const entries=[],seen=new Set();let cursor='',complete=false;
 try{do{const url=base+'/friends/find?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):'');const r=await request(url);if(!r.ok)throw Error('HTTP '+r.status);const p=await r.json();const page=p.data??p.PageItems??p.pageItems;if(!Array.isArray(page))throw Error('Unexpected page');entries.push(...page);const next=p.nextPageCursor??p.NextCursor??p.nextCursor??null;if(!next){complete=true;break}if(seen.has(next))throw Error('Repeated cursor');seen.add(next);cursor=next;}while(seen.size<100);}catch(e){complete=false;}
 const expected=await countRequest;
 const unique=a=>new Set(a.map(f=>Number(f.id??f.userId??f.UserId??f.user?.id)).filter(n=>Number.isSafeInteger(n)&&n>0)).size;
 if(!complete||!entries.length||(Number.isFinite(expected)&&unique(entries)<expected)){const r=await request(base+'/friends');if(r.ok){const p=await r.json();if(Array.isArray(p.data))entries.push(...p.data);}}
 return {entries,expected};
}
async function thumbnails(ids,type,size){const out=new Map();for(let i=0;i<ids.length;i+=100){try{const r=await fetch(`https://thumbnails.roblox.com/v1/users/${type}?userIds=${ids.slice(i,i+100).join(',')}&size=${size}&format=Png&isCircular=false`,{credentials:'omit'});if(!r.ok)continue;const p=await r.json();for(const t of p.data||[])if(t.state==='Completed'&&typeof t.imageUrl==='string'&&t.imageUrl.startsWith('https://'))out.set(Number(t.targetId),t.imageUrl)}catch{}}return out}
let previewSequence=0;async function preview(f){const seq=++previewSequence;const d=$('preview');$('previewName').textContent=f.displayName+' (@'+f.name+')';$('previewImage').removeAttribute('src');$('previewStatus').textContent='Loading avatar…';if(!d.open)d.showModal();const urls=await thumbnails([f.id],'avatar','420x420');if(seq!==previewSequence||!d.open)return;const url=urls.get(f.id);$('previewStatus').textContent=url?'':'Avatar unavailable';if(url)$('previewImage').src=url;}
$('closePreview').onclick=()=>{$('preview').close();previewSequence++};
async function load(){if(busy)return;busy=true;owner=null;friends=[];selected.clear();render();try{const r=await request('https://users.roblox.com/v1/users/authenticated');if(!r.ok)throw Error('Log into Roblox in this browser first.');const me=await r.json();owner=Number(me.id);$('account').textContent='Signed in as @'+me.name;const {entries,expected}=await fetchFriends(me.id);friends=await resolveFriends(entries);render();const heads=await thumbnails(friends.map(f=>f.id),'avatar-headshot','150x150');for(const f of friends)f.headshot=heads.get(f.id);selected.clear();$('status').textContent=`${friends.length}${Number.isFinite(expected)?' of '+expected:''} friends loaded.`+(Number.isFinite(expected)&&friends.length<expected?' Some friends could not be retrieved. Refresh to retry.':'');}catch(e){$('status').textContent=e.message}finally{busy=false;applyJob(job);render()}}
async function send(type,extra={}){
 const res=await chrome.runtime.sendMessage({type,...extra});if(!res||res.error)throw Error(res?.error||'Background worker unavailable');return res.state;
}
function applyJob(s){
 job=s;
 if(s){
  const same=owner===s.owner;
  if(same){const removed=new Set(s.items.filter(x=>x.result==='removed').map(x=>x.id));friends=friends.filter(f=>!removed.has(f.id));for(const id of removed)selected.delete(id)}
  const ok=s.items.filter(x=>x.result==='removed').length, fail=s.items.filter(x=>x.result==='failed').length;
  $('progress').max=s.items.length;$('progress').value=s.index;
  $('jobStatus').textContent=(same||owner===null?'':'Queue belongs to another account. ')+s.status.toUpperCase()+' · '+ok+' removed · '+fail+' failed · '+(s.items.length-s.index)+' remaining. '+s.message;
 }
 controls();
}
async function action(type,extra={}){
 if(pending)return;pending=true;render();
 try{applyJob(await send(type,extra));$('actionError').textContent=''}
 catch(e){$('actionError').textContent=e.message}
 finally{pending=false;render()}
}
function remove(ids){
 if(locked()||!ids.length)return;
 const items=friends.filter(f=>ids.includes(f.id)).map(({id,name})=>({id,name}));
 if(!items.length||!confirm('Remove '+items.length+' friend(s)?\n'+items.slice(0,10).map(f=>'@'+f.name).join(', ')+(items.length>10?' …':'')+'\nThe queue continues when the popup closes. This cannot be undone automatically.'))return;
 action('rfm:start',{items,owner});
}
$('search').oninput=render;
$('all').onclick=()=>{visible().forEach(f=>selected.add(f.id));render()};
$('clear').onclick=()=>{selected.clear();render()};
$('remove').onclick=()=>remove([...selected]);
$('stop').onclick=()=>action('rfm:pause');
$('resume').onclick=()=>action('rfm:resume');
$('discard').onclick=()=>{if(confirm('Discard the remaining queue? Already removed friends stay removed.'))action('rfm:discard')};
$('reload').onclick=load;
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.rfmQueueV1){applyJob(changes.rfmQueueV1.newValue);render()}});
(async()=>{pending=true;controls();try{applyJob(await send('rfm:get'))}catch(e){$('actionError').textContent=e.message}finally{pending=false;await load()}})();

}
