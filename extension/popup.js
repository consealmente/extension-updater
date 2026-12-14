const $=id=>document.getElementById(id);let friends=[],selected=new Set(),busy=false,stop=false,token='';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const request=(url,opts={})=>fetch(url,{credentials:'include',...opts});
function visible(){const q=$('search').value.toLowerCase();return friends.filter(f=>`${f.name} ${f.displayName}`.toLowerCase().includes(q))}
function render(){ $('list').replaceChildren();for(const f of visible()){const row=document.createElement('div');row.className='friend';const check=document.createElement('input');check.type='checkbox';check.checked=selected.has(f.id);check.disabled=busy;check.onchange=()=>{check.checked?selected.add(f.id):selected.delete(f.id);controls()};const name=document.createElement('div');name.className='name';name.textContent=f.displayName||f.name;const sub=document.createElement('small');sub.textContent=' @'+f.name;name.append(document.createElement('br'),sub);const b=document.createElement('button');b.textContent='Unfriend';b.disabled=busy;b.onclick=()=>remove([f.id]);row.append(check,name,b);$('list').append(row)}controls()}
function controls(){ $('remove').textContent=`Unfriend (${selected.size})`;$('remove').disabled=busy||!selected.size;for(const id of ['all','clear','reload'])$(id).disabled=busy;$('stop').disabled=!busy}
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
async function load(){if(busy)return;busy=true;friends=[];selected.clear();render();try{const r=await request('https://users.roblox.com/v1/users/authenticated');if(!r.ok)throw Error('Log into Roblox in this browser first.');const me=await r.json();$('account').textContent='Signed in as @'+me.name;const {entries,expected}=await fetchFriends(me.id);friends=await resolveFriends(entries);selected.clear();$('status').textContent=`${friends.length}${Number.isFinite(expected)?' of '+expected:''} friends loaded.`+(Number.isFinite(expected)&&friends.length<expected?' Some friends could not be retrieved. Refresh to retry.':'');}catch(e){$('status').textContent=e.message}finally{busy=false;render()}}
async function unfriend(id){for(let i=0;i<5;i++){if(stop)return false;const r=await request(`https://friends.roblox.com/v1/users/${id}/unfriend`,{method:'POST',headers:{'X-CSRF-TOKEN':token}});if(r.ok)return true;const next=r.headers.get('x-csrf-token');if(r.status===403&&next&&next!==token){token=next;continue}if(r.status===429){const delay=Math.max(5000,Number(r.headers.get('retry-after'))*1000||15000);$('status').textContent='Rate limited. Waiting before retrying…';await sleep(delay);continue}throw Error('HTTP '+r.status)}throw Error('Retry limit reached')}
async function remove(ids){if(busy||!ids.length||!confirm(`Remove ${ids.length} friend(s)?\n${friends.filter(f=>ids.includes(f.id)).slice(0,10).map(f=>"@"+f.name).join(", ")}${ids.length>10?" …":""}\nThis cannot be undone automatically.`))return;busy=true;stop=false;render();let ok=0,fail=0;const errors=[];$('progress').max=ids.length;$('progress').value=0;try{for(const id of ids){if(stop)break;try{if(!await unfriend(id))break;ok++;friends=friends.filter(f=>f.id!==id);selected.delete(id)}catch(e){fail++;errors.push(`${id}: ${e.message}`)}$('progress').value=ok+fail;$('status').textContent=`Removed ${ok} · Failed ${fail} · Remaining ${ids.length-ok-fail}`;render();await sleep(1200)}}finally{busy=false;render();$('status').textContent=`${stop?'Stopped. ':''}Removed ${ok}; failed ${fail}; not processed ${ids.length-ok-fail}.`+(errors.length?'\n'+errors.join('\n'):'')}}
$('search').oninput=render;$('all').onclick=()=>{visible().forEach(f=>selected.add(f.id));render()};$('clear').onclick=()=>{selected.clear();render()};$('remove').onclick=()=>remove([...selected]);$('stop').onclick=()=>{stop=true;$('status').textContent='Stopping after current request…'};$('reload').onclick=load;load();