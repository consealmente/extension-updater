const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('extension/popup.js','utf8');
const clone=x=>structuredClone(x);
let disk={},now=100000,accountId=7,posts=[],responses=[],alarm=null;
function response(status,headers={},body={}){return {status,ok:status>=200&&status<300,headers:{get:k=>headers[k]??null},json:async()=>body}}
function boot(){
 let callbacks={},timers=new Map(),seq=0;
 const event=k=>({addListener:fn=>callbacks[k]=fn});
 class FakeDate extends Date{static now(){return now}}
 const chrome={storage:{local:{get:async k=>clone(disk),set:async o=>{Object.assign(disk,clone(o))}}},
 alarms:{get:async()=>alarm,create:async(name)=>{alarm={name}},clear:async()=>{alarm=null},onAlarm:event('alarm')},
 runtime:{id:'test',onMessage:event('message'),onStartup:event('startup'),onInstalled:event('installed')}};
 const context=vm.createContext({chrome,console,Date:FakeDate,AbortController,
 setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq},
 clearTimeout:id=>timers.delete(id),
 fetch:async(url,opts)=>{if(url.includes('authenticated'))return response(200,{}, {id:accountId});posts.push({url,opts});return responses.shift()||response(200)}});
 vm.runInContext(source,context);
 const msg=(type,extra={})=>new Promise(resolve=>callbacks.message({type:'rfm:'+type,...extra},{id:'test'},resolve));
 return {msg,fastTick:async()=>{const next=[...timers.values()].find(x=>x.ms<=25000);assert.ok(next,'fast timer armed');next.fn();return (await msg('get')).state},tick:async()=>{callbacks.alarm({name:'rfmQueueWake'});return (await msg('get')).state}};
}
const items=[{id:11,name:'Alpha'},{id:12,name:'Beta'},{id:13,name:'Gamma'}];
(async()=>{
 let w=boot();await w.msg('get');
 let s=(await w.msg('start',{owner:7,items})).state;assert.equal(s.items.length,3);
 assert.ok((await w.msg('start',{owner:7,items})).error);
 responses.push(response(403,{'x-csrf-token':'csrf'}),response(200));
 s=await w.fastTick();assert.equal(s.index,1);assert.equal(posts[1].opts.headers['X-CSRF-TOKEN'],'csrf');
 now+=1200; s=(await w.msg('pause')).state;assert.equal(s.status,'paused');await w.tick();assert.equal(posts.length,2);
 w=boot();s=(await w.msg('get')).state;assert.equal(s.index,1);assert.equal(s.status,'paused');
 assert.equal((await w.msg('resume')).state.status,'running');
 responses.push(response(429,{'retry-after':'60'}));s=await w.tick();assert.equal(s.index,1);assert.equal(s.nextAt,now+60000);
 w=boot();await w.msg('get');await w.tick();assert.equal(posts.length,3);
 now+=60000;s=await w.tick();assert.equal(s.index,2);
 now+=1200;accountId=8;s=await w.tick();assert.equal(s.status,'paused');assert.equal(posts.length,4);assert.ok((await w.msg('resume')).error);
 accountId=7;await w.msg('resume');s=await w.tick();assert.equal(s.status,'done');assert.equal(s.index,3);assert.equal(alarm,null);
 // Simulate abrupt termination after recording an outgoing request.
 await w.msg('start',{owner:7,items});disk.rfmQueueV1.inFlight=true;
 w=boot();s=(await w.msg('get')).state;assert.equal(s.status,'paused');assert.match(s.message,/unknown/);assert.equal(s.index,0);
 s=(await w.msg('discard')).state;assert.equal(s.status,'cancelled');assert.equal(alarm,null);
 console.log('PASS: CSRF, persistent progress, pause, resume, cooldown, worker restart, account switch, completion, ambiguous interruption, discard');
})().catch(e=>{console.error(e);process.exitCode=1});
