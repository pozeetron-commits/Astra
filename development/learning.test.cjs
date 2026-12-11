const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const ctx=vm.createContext({});
for(const file of ['astra-data.js','astra-learning.js'])vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
const {engine:L,questions}=vm.runInContext('({engine:Learning,questions})',ctx);
const at=Date.UTC(2026,11,11,23,55);
const correct=(card,time,grade=2)=>L.review(card,{correct:true,grade,firstEligible:!card},time);
const state=()=>({learning:L.fresh(),stats:{},done:[0,1],last:0});
const ids=list=>Array.from(list,q=>q.id);

test('SM-2 stages, late and early recall, mastery and lapses',()=>{
 const s=state(), q=questions[0];
 let c=correct(undefined,at);
 assert.equal(c.due,at+L.day);
 assert.equal(c.first,true);
 assert.equal(c.spaced,1);
 s.learning.cards[q.id]=c;
 assert.equal(L.status(s,q,at),1);
 const early=correct(c,at+3*60_000,3);
 assert.equal(early.due,c.due);
 assert.equal(early.spaced,1);
 const second=correct(early,c.due,3);
 assert.equal(second.interval,6);
 assert.equal(second.spaced,2);
 const third=correct(second,second.due+2*L.day);
 assert.ok(third.interval>second.interval);
 s.learning.cards[q.id]=third;
 assert.equal(L.status(s,q,third.at),3);
 assert.equal(L.status(s,q,third.due),4);
 const wrong=L.review(third,{correct:false,grade:3,confidence:true},third.due);
 assert.equal(wrong.confidentMisses,1);
 assert.equal(wrong.spaced,0);
 assert.equal(wrong.interval,0);
 assert.equal(wrong.due,third.due+600_000);
 const retry=L.review(wrong,{correct:true,grade:2,retry:true},wrong.at+180_000);
 assert.equal(retry.due,wrong.due);
 assert.equal(retry.spaced,0);
});

test('today queue, legacy dates and skipped days',()=>{
 const s=state();
 s.stats[2]={correct:2,wrong:0,total:2,last:true};
 s.stats[3]={correct:0,wrong:1,total:1,last:false};
 s.learning.cards[0]=correct(undefined,at);
 s.learning.cards[1]=correct(undefined,at-2*L.day);
 assert.deepEqual(ids(L.due(s,questions,at)),[3,1]);
 assert.deepEqual(ids(L.due(s,questions,at+L.day)),[3,1,0]);
 assert.equal(L.card(s,2),undefined);
 assert.ok(L.mentor(s,questions,at).includes('Планеты'));
 const plan=L.plan(s,questions,at+12*L.day);
 assert.ok(plan.resumed);
 assert.equal(plan.limit,5);
 assert.equal(new Set(plan.candidates.map(item=>item.q.id)).size,plan.candidates.length);
 assert.ok(plan.candidates.some(item=>item.reason.includes('срок')));
 assert.ok(plan.candidates.some(item=>item.reason.includes('Новый')));
});

test('confidence, self assessment and analytics stay separate',()=>{
 const s=state();
 s.learning.cards[0]=L.review(undefined,{correct:null,grade:3,confidence:true},at);
 s.learning.cards[1]=L.review(undefined,{correct:false,grade:3,confidence:true,firstEligible:true},at);
 s.stats[1]={correct:0,wrong:1,total:1,last:false};
 const result=L.analytics(s);
 assert.equal(result.self,1);
 assert.deepEqual(Array.from(result.first),[0,1]);
 assert.deepEqual(Array.from(result.totals),[0,1]);
 assert.equal(s.learning.cards[0].spaced,0);
 const rows=L.map(s,questions,at);
 assert.equal(rows.find(r=>r.name==='Синастрия').total,0);
 assert.ok(rows.find(r=>r.name==='Управители').total>0);
 assert.deepEqual(Array.from(rows[0].recent),[0,1]);
 assert.equal(L.valid(s.learning),true);
 assert.equal(L.valid({...s.learning,length:99}),false);
});

test('timezone changes do not reschedule, and a backwards clock does not boost mastery',()=>{
 const previous=process.env.TZ;
 try{
  process.env.TZ='Pacific/Honolulu';
  const card=correct(undefined,at);
  const a=ids(L.due({learning:{cards:{0:card}},stats:{}},[questions[0]],at+L.day));
  process.env.TZ='Pacific/Kiritimati';
  const b=ids(L.due({learning:{cards:{0:card}},stats:{}},[questions[0]],at+L.day));
  assert.deepEqual(a,b);
  assert.equal(correct(card,at-L.day).spaced,1);
  assert.equal(correct(card,at-L.day).due,card.due);
 }finally{
  if(previous===undefined)delete process.env.TZ;
  else process.env.TZ=previous;
 }
});

test('original room assets remain byte-for-byte unchanged',()=>{
 for(const [file,expected] of [
  ['astra-atlas.webp','36a4f1ae94eb1eb62450564cab630619c5d3bd53c832d1b057a276a4d8a7d2a2'],
  ['astra-room.webp','ef65bbd50117df6f196851c88285ac240f4de8d72d2a4adddec6b35a3399f72c']
 ])assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),expected);
});

test('teacher uses evidence by lesson and recommends due work before weak material',()=>{
 const s=state();
 s.stats[5]={total:2,correct:0,wrong:2,last:false};
 assert.equal(L.focus(s,questions,at).length,0);
 s.stats[6]={total:3,correct:1,wrong:2,last:false};
 for(const id of [5,6])s.learning.cards[id]=L.review(undefined,{correct:false,grade:0,confidence:true},at);
 const weak=L.focus(s,questions,at)[0];
 assert.equal(weak.topic,1);
 assert.equal(weak.wrong,4);
 assert.equal(L.teachingAction(s,questions,at,2).topic,1);
 const later=at+10*60_000;
 assert.equal(L.teachingAction(s,questions,later,2).kind,'review');
 const plan=L.plan(s,questions,later,{goal:10,nextLesson:2});
 assert.ok(plan.candidates.some(item=>item.q.id===5));
 assert.equal(new Set(plan.candidates.map(item=>item.q.id)).size,plan.candidates.length);
 assert.equal(L.teachingAction(state(),questions,at,2).topic,2);
});
