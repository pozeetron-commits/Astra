const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('sw.js','utf8');
const scope='https://astra.test/Astra/';
const index=scope+'index.html';
const current='astra-shell:'+scope+':r17-1';
const previous='astra-shell:'+scope+':r16-1-1';
const sibling='astra-shell:https://astra.test/Lab/:r14-1';
const app='<meta name="astra-shell" content="r17-1"><title>ASTRA</title>';
const types={'astra-data.js':'text/javascript','astra-learning.js':'text/javascript','astra-academy.js':'text/javascript','manifest.json':'application/manifest+json',
 'icon.svg':'image/svg+xml','apple-touch-icon.png':'image/png','astra-room.webp':'image/webp','astra-atlas.webp':'image/webp','astra-riddle.webp':'image/webp','astra-elixir.webp':'image/webp','astra-riddle-icon.png':'image/png','astra-elixir-icon.png':'image/png'};

function boot(overrides={}) {
 const handlers={}, entries=new Map(), deleted=[], fetched=[];
 const cache={
  put:async (url,response)=>entries.set(url,response),
  match:async url=>entries.get(url)?.clone()
 };
 let claimed=false;
 const stored={
  'astra-r12-4':['/Astra/index.html','/Lab/index.html'],
  'astra-r13-7':['/Astra/index.html','/Astra/astra-data.js'],
  'astra-r13-6':['/Lab/index.html']
 };
 const makeResponse=(url,body,type)=>{
  const response=new Response(body,{headers:{'Content-Type':type}});
  Object.defineProperty(response,'url',{value:url});
  return response;
 };
 vm.runInNewContext(source,{
  self:{
   registration:{scope},addEventListener:(k,v)=>handlers[k]=v,
   clients:{claim:()=>{claimed=true}}
  },
  URL,Headers,Response,fetch:async (input,options)=>{
   const url=typeof input==='string'?input:input.url;
   fetched.push({url,options});
   if(overrides[url])return overrides[url](url,options,makeResponse);
   if(url===scope||url===index)return makeResponse(url,app,'text/html');
   return makeResponse(url,'asset',types[url.slice(scope.length)]);
  },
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
 async function readiness(){
  let result,pending;
  handlers.message({data:{type:'astra-offline-status'},ports:[{postMessage:value=>{result=value}}],
   waitUntil:p=>{pending=p}});
  await pending;
  return result;
 }
 return {entries,fetched,deleted,request,lifecycle,isClaimed:()=>claimed,readiness};
}

test('install validates fresh direct responses before caching the complete release',async()=>{
 const b=boot();await b.lifecycle('install');
 assert.equal(b.isClaimed(),false);
 assert.deepEqual([...b.entries.keys()].map(url=>url.slice(scope.length)),['index.html',...Object.keys(types)]);
 assert.ok(b.fetched.every(({options})=>options.cache==='reload'&&options.redirect==='error'));
 assert.equal((await b.readiness()).ready,true);
});
test('activate removes only this installation’s previous caches',async()=>{
 const b=boot();await b.lifecycle('activate');
 assert.deepEqual(b.deleted,['astra-r13-7',previous]);
 assert.ok(b.isClaimed());
});
test('navigation returns synthetic HTML without redirect or upstream URL',async()=>{
 const b=boot();await b.lifecycle('install');
 b.fetched.length=0;
 const root=await b.request('?source=home','navigate');
 assert.equal(await root.text(),app);
 assert.equal(root.redirected,false);
 assert.equal(root.url,'');
 assert.equal(await (await b.request('index.html?from=icon','navigate')).text(),app);
 assert.equal(await (await b.request('astra-data.js')).text(),'asset');
 assert.deepEqual(b.fetched,[]);
});
test('a direct index can be used when the root URL redirects',async()=>{
 const b=boot({[scope]:()=>{throw new TypeError('Redirect')}});
 await b.lifecycle('install');
 assert.equal((await b.readiness()).ready,true);
 assert.ok(b.fetched.some(r=>r.url===index));
});
test('auth redirects and a same-URL sign-in document cannot produce an offline cache',async()=>{
 const b=boot({
  [scope]:()=>{throw new TypeError('Redirect to login')},
  [index]:(url,_,response)=>response(url,'<title>Sign in</title>','text/html')
 });
 await assert.rejects(b.lifecycle('install'),/shell is unavailable/);
 assert.equal(b.entries.size,0);
 assert.equal((await b.readiness()).ready,false);
});
test('auth HTML replacing a required asset blocks the entire installation',async()=>{
 const url=scope+'astra-data.js';
 const b=boot({[url]:(url,_,response)=>response(url,'<title>Sign in</title>','text/html')});
 await assert.rejects(b.lifecycle('install'),/Invalid ASTRA asset/);
 assert.equal(b.entries.size,0);
});
test('readiness turns false if a required cached asset is lost',async()=>{
 const b=boot();await b.lifecycle('install');
 b.entries.delete(scope+'astra-atlas.webp');
 assert.equal((await b.readiness()).ready,false);
});
test('a missing shell entry falls back to the network',async()=>{
 const b=boot();
 assert.equal(await (await b.request('astra-data.js')).text(),'asset');
 assert.deepEqual(b.fetched.map(r=>r.url),[scope+'astra-data.js']);
});
test('unrelated requests and routes stay outside the release cache',()=>{
 const b=boot();
 assert.equal(b.request('https://other.test/Astra/'),undefined);
 assert.equal(b.request('/elsewhere/index.html','navigate'),undefined);
 assert.equal(b.request('unknown','navigate'),undefined);
 assert.equal(b.request('index.html','same-origin','POST'),undefined);
});
