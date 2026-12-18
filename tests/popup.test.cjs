const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('extension/popup.js','utf8');
const html=fs.readFileSync('extension/popup.html','utf8');
const manifest=JSON.parse(fs.readFileSync('extension/manifest.json','utf8'));
assert.equal(manifest.background.service_worker,'popup.js');
assert.deepEqual(manifest.permissions,['storage','alarms']);
function el(){return {children:[],value:'',textContent:'',disabled:false,append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},remove(){},removeAttribute(){}}}
const els=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],el()]));
let changed, sent=[],job=null;
const document={getElementById:id=>{assert.ok(els[id],id);return els[id]},createElement:el};
const chrome={runtime:{sendMessage:async m=>{sent.push(m);if(m.type==='rfm:start')job={owner:m.owner,items:m.items,index:0,status:'running',message:''};if(m.type==='rfm:pause')job.status='paused';if(m.type==='rfm:resume')job.status='running';return {state:job?structuredClone(job):null}}},storage:{onChanged:{addListener:f=>changed=f}}};
const fetch=async (url,opts)=>{
 assert.ok(!url.includes('/unfriend'),'Popup must never directly unfriend');
 let body=url.includes('authenticated')?{id:7,name:'Test'}:url.includes('/count')?{count:1}:url.includes('/friends/find')?{data:[{id:11}]}:url.includes('thumbnails')?{data:[]}:{data:[{id:11,name:'Alpha',displayName:'Alpha'}]};
 return {ok:true,json:async()=>body};
};
vm.runInContext(source,vm.createContext({document,chrome,fetch,setTimeout,confirm:()=>true,console}));
const flush=()=>new Promise(setImmediate);
(async()=>{
 await flush();await flush();assert.equal(els.list.children.length,1);assert.match(els.account.textContent,/Test/);
 els.all.onclick();assert.equal(els.remove.textContent,'Unfriend (1)');
 els.remove.onclick();await flush();assert.equal(sent.at(-1).type,'rfm:start');assert.equal(sent.at(-1).owner,7);assert.equal(els.stop.disabled,false);
 els.stop.onclick();await flush();assert.equal(els.resume.disabled,false);
 els.resume.onclick();await flush();assert.equal(els.stop.disabled,false);
 job.items[0].result='removed';job.index=1;job.status='done';
 changed({rfmQueueV1:{newValue:structuredClone(job)}},'local');assert.equal(els.progress.value,1);assert.equal(els.list.children.length,0);assert.match(els.jobStatus.textContent,/1 removed/);
 console.log('PASS: manifest, popup loading, selection, background start, pause/resume, live progress update');
})().catch(e=>{console.error(e);process.exitCode=1});
