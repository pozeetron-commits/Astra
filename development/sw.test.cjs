const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('sw.js','utf8');
const scope='https://astra.test/Astra/';
const current='astra-shell:'+scope+':r14-1';
const previous='astra-shell:'+scope+':r14-0';
const sibling='astra-shell:https://astra.test/Lab/:r14-1';

function boot() {
 const handlers={}, entries=new Map(), deleted=[], fetched=[];
 const response={ok:true};
 const cache={
  addAll:async requests=>{for(const r of requests)entries.set(r.url,{url:r.url,policy:r.cache})},
  match:async url=>entries.get(url)
 };
 let claimed=false;
 const stored={
  'astra-r12-4':['/Astra/index.html','/Lab/index.html'],
  'astra-r13-7':['/Astra/index.html','/Astra/astra-data.js'],
  'astra-r13-6':['/Lab/index.html']
 };
 vm.runInNewContext(source,{
  self:{
   registration:{scope},addEventListener:(k,v)=>handlers[k]=v,
   clients:{claim:()=>{claimed=true}}
  },
  URL,Request,fetch:async r=>{fetched.push(r.url);return response},
  caches:{
   open:async key=>stored[key]?{keys:async()=>stored[key].map(url=>({url:new URL(url,scope).href}))}:cache,
   keys:async()=>[...Object.keys(stored),current,previous,sibling,'unrelated'],
   delete:async key=>deleted.push(key)
  }
 });
 function lifecycle(event){let pending;handlers[event]({waitUntil:p=>{pending=p}});return pending}
 function request(path,mode='same-origin',method='GET'){
  let result;
  handlers.fetch({request:{url:new URL(path,scope).href,method,mode},respondWith:p=>{result=p}});
  return result;
 }
 return {response,entries,fetched,deleted,request,lifecycle,isClaimed:()=>claimed};
}

test('install precaches the complete release with fresh requests',async()=>{
 const b=boot();await b.lifecycle('install');
 assert.equal(b.isClaimed(),false);
 assert.deepEqual([...b.entries.keys()].map(url=>url.slice(scope.length)),[
  'index.html','astra-data.js','manifest.json','icon.svg','apple-touch-icon.png','astra-room.webp','astra-atlas.webp'
 ]);
 assert.ok([...b.entries.values()].every(r=>r.policy==='reload'));
});
test('activate removes only this installation’s previous caches',async()=>{
 const b=boot();await b.lifecycle('activate');
 assert.deepEqual(b.deleted,['astra-r13-7',previous]);
 assert.ok(b.isClaimed());
});
test('navigation and data use the same release snapshot',async()=>{
 const b=boot();await b.lifecycle('install');
 assert.equal(await b.request('?source=home','navigate'),b.entries.get(scope+'index.html'));
 assert.equal(await b.request('astra-data.js'),b.entries.get(scope+'astra-data.js'));
 assert.deepEqual(b.fetched,[]);
});
test('a missing shell entry falls back to the network',async()=>{
 const b=boot();
 assert.equal(await b.request('astra-data.js'),b.response);
 assert.deepEqual(b.fetched,[scope+'astra-data.js']);
});
test('unrelated requests and routes stay outside the release cache',()=>{
 const b=boot();
 assert.equal(b.request('https://other.test/Astra/'),undefined);
 assert.equal(b.request('/elsewhere/index.html','navigate'),undefined);
 assert.equal(b.request('unknown','navigate'),undefined);
 assert.equal(b.request('index.html','same-origin','POST'),undefined);
});
