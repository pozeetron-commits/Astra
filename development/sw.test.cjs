const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('sw.js','utf8');
function boot(offline=false){
 const handlers={}, entries=new Map();
 const response={ok:true,clone(){return this}};
 const cache={put:async(k,v)=>{entries.set(k,v)}};
 vm.runInNewContext(source,{self:{addEventListener:(k,v)=>handlers[k]=v},URL,location:{origin:'https://astra.test'},fetch:async()=>{if(offline)throw Error('offline');return response},caches:{open:async()=>cache,match:async k=>entries.get(k)},Response:{error:()=>({error:true})}});
 function request(req){let result;const waits=[];handlers.fetch({request:req,respondWith:p=>result=p,waitUntil:p=>waits.push(p)});return {result,waits}}
 return {entries,response,request};
}
test('successful fetch extends lifetime for cache write',async()=>{const b=boot();const req={url:'https://astra.test/index.html',method:'GET'};const e=b.request(req);assert.equal(await e.result,b.response);assert.equal(e.waits.length,1);await Promise.all(e.waits);assert.equal(b.entries.get(req),b.response)});
test('offline navigation falls back to cached index',async()=>{const b=boot(true);b.entries.set('./index.html',b.response);assert.equal(await b.request({url:'https://astra.test/other',method:'GET',mode:'navigate'}).result,b.response)});
test('offline uncached asset returns error',async()=>{const b=boot(true);assert.equal((await b.request({url:'https://astra.test/missing',method:'GET'}).result).error,true)});
test('cross-origin and non-GET requests ignored',()=>{const b=boot();assert.equal(b.request({url:'https://other.test/',method:'GET'}).result,undefined);assert.equal(b.request({url:'https://astra.test/',method:'POST'}).result,undefined)});
