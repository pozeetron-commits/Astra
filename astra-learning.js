/* Shared learning policy. Times are UTC instants; intervals are elapsed days. */
const Learning = (() => {
 const day = 86_400_000;
 const minute = 60_000;
 const lengths = [5, 10, 20];
 const grades = ['Не помню', 'Трудно', 'Помню', 'Легко'];
 const stages = ['Не изучено', 'Начато изучение', 'Требуется закрепление', 'Устойчивое знание', 'Требуется повторение'];
 const topics = ['Планеты','Знаки зодиака','Стихии','Кресты','Дома','Аспекты','Орбисы','Управители','Диспозиторы',
  'Натальная интерпретация','Прогностические методы','Синастрия'];
 const fresh = () => ({version:1,length:5,format:'test',cards:{}});
 const integer = n => Number.isSafeInteger(n) && n >= 0;
 const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
 const boolOrNull = x => x === null || typeof x === 'boolean';
 const timestamp = n => integer(n) && n <= 8_640_000_000_000_000;

 function validEvent(e) {
  return Array.isArray(e) && e.length === 6 && timestamp(e[0]) && boolOrNull(e[1]) &&
   integer(e[2]) && e[2] <= 3 && boolOrNull(e[3]) && typeof e[4] === 'boolean' &&
   integer(e[5]) && e[5] <= 365;
 }
 function validCard(c) {
  return record(c) && [c.attempts,c.streak,c.spaced,c.confidentMisses,c.self,c.reps,c.interval].every(integer) &&
   c.interval<=365 && [c.at,c.due,c.evidence].every(timestamp) && boolOrNull(c.first) &&
   typeof c.ease==='number' && c.ease>=1.3 && c.ease<=4 &&
   Array.isArray(c.events) && c.events.length<=24 && c.events.every(validEvent);
 }
 function valid(data) {
  return record(data) && data.version===1 && lengths.includes(data.length) &&
   ['test','recall'].includes(data.format) && record(data.cards) &&
   Object.entries(data.cards).every(([id,c])=>/^\d+$/.test(id)&&validCard(c));
 }
 function card(state,id) { return state.learning.cards[id]; }

 function review(previous, {correct,grade,confidence=null,retry=false,firstEligible=false}, now) {
  const prior = previous || {attempts:0,streak:0,spaced:0,confidentMisses:0,self:0,reps:0,interval:0,
   at:0,due:0,evidence:0,first:null,ease:2.5,events:[]};
  const subjective = grades[grade]===undefined ? 2 : grade;
  const rating = correct===false ? 0 : subjective;
  const at = Math.max(now,prior.at);
  const recent = Boolean(prior.attempts && at-prior.at<5*minute);
  const early = retry || recent;
  const next = {...prior,at,attempts:prior.attempts+1,self:prior.self+Number(correct===null)};
  if(!prior.attempts&&firstEligible&&correct!==null&&!retry)next.first=correct;
  if(correct===false&&confidence===true)next.confidentMisses++;
  if(correct!==null)next.streak=correct ? prior.streak+1 : 0;
  if(rating===0){
   next.spaced=0;next.evidence=0;next.reps=0;next.interval=0;
   next.due=at+10*minute;
   const q=0;
   next.ease=Math.max(1.3,prior.ease+0.1-(5-q)*(0.08+(5-q)*0.02));
  }else if(!early&&(!prior.due||at>=prior.due)){
   const q=[0,3,4,5][rating];
   next.reps=prior.reps+1;
   next.interval=Math.min(365,next.reps===1?1:next.reps===2?6:Math.max(1,Math.round(prior.interval*prior.ease)));
   next.ease=Math.min(4,Math.max(1.3,prior.ease+0.1-(5-q)*(0.08+(5-q)*0.02)));
   next.due=at+next.interval*day;
   if(correct===true&&(!prior.evidence||at-prior.evidence>=day)){
    next.spaced=prior.spaced+1;next.evidence=at;
   }
  }
  next.events=[...prior.events.slice(-23),[at,correct,subjective,confidence,early,next.interval]];
  return next;
 }

 function status(state,q,now) {
  const c=card(state,q.id), s=state.stats[q.id];
  if(!c)return s?.last===false?2:s?.total?1:0;
  if(s?.last===false||!c.reps)return 2;
  if(c.spaced>=3)return c.due<=now?4:3;
  return c.due<=now?4:c.attempts>1?2:1;
 }
 function due(state,questions,now) {
  return questions.filter(q=>{
   const c=card(state,q.id);
   return c?c.due<=now:state.stats[q.id]?.last===false;
  }).sort((a,b)=>(card(state,a.id)?.due??0)-(card(state,b.id)?.due??0));
 }
 function tags(q) {
  const text=(q.q+' '+q.a[q.c]).toLowerCase();
  if(q.topic<10)return /управля|управител|обител/.test(text)?[0,7]:[0];
  if(q.topic>=14&&q.topic<=25)return /диспозитор|цепочк/.test(text)?[1,8]:/управля|управител/.test(text)?[1,7]:[1];
  if(q.topic===10){
   return /стихи|огнен|земля|земн|возду|водн|вода/.test(text)?
    (/крест|кардинал|фиксир|мутабел/.test(text)?[2,3]:[2]):[3];
  }
  if(q.topic===11)return /орбис|допуск|отклонен/.test(text)?[6]:[5];
  if(q.topic===12||q.topic===26)return /смысл|сценар|интерпрета|трактов/.test(q.q.toLowerCase())?[4,9]:[4];
  if(q.topic===13)return [10];
  if(q.topic===27)return /цепочк|диспозитор|рецепци|цикл/.test(text)?[8]:[7];
  return [];
 }
 function map(state,questions,now) {
  const rows=topics.map(name=>({name,total:0,states:[0,0,0,0,0],correct:0,wrong:0,attempted:0,recent:[0,0],earlier:[0,0]}));
  for(const q of questions){
   const s=state.stats[q.id], c=card(state,q.id);
   for(const i of tags(q)){
    const row=rows[i];
    row.total++;row.states[status(state,q,now)]++;
    row.wrong+=s?.wrong??0;row.correct+=s?.correct??0;
    row.attempted+=Number(Boolean(s?.total));
    for(const [at,correct] of c?.events??[]){
     const elapsed=now-at;
     if(correct===null||elapsed<0||elapsed>=14*day)continue;
     const window=elapsed<7*day?row.recent:row.earlier;
     window[0]+=Number(correct);window[1]++;
    }
   }
  }
  return rows;
 }

 function focus(state,questions,now) {
  const rows=new Map();
  for(const q of questions){
   const stat=state.stats[q.id], review=card(state,q.id);
   if(!stat?.total)continue;
   if(!rows.has(q.topic))rows.set(q.topic,{topic:q.topic,attempted:0,correct:0,wrong:0,unresolved:0,confident:0,stable:0});
   const row=rows.get(q.topic), stage=status(state,q,now);
   row.attempted++;row.correct+=stat.correct;row.wrong+=stat.wrong;
   row.unresolved+=Number(stat.last===false);
   row.confident+=review?.confidentMisses??0;
   row.stable+=Number(stage===3||stage===4&&review?.spaced>=3);
  }
  // A single response is useful feedback, but too little to label a whole lesson.
  return [...rows.values()].filter(r=>r.attempted>=2&&r.wrong>=3&&r.wrong>=r.correct&&r.stable<r.attempted)
   .sort((a,b)=>b.unresolved-a.unresolved||b.confident-a.confident||b.wrong-a.wrong||a.topic-b.topic);
 }
 function plan(state,questions,now,{goal=state.learning.length,nextLesson}={}) {
  const scheduled=due(state,questions,now);
  const last=Math.max(0,...Object.values(state.learning.cards).map(c=>c.at));
  const resumed=Boolean(last && now-last>7*day);
  const limit=resumed?Math.min(goal,5):goal;
  const focusTopics=focus(state,questions,now);
  const weakest=new Set(focusTopics.map(r=>r.topic));
  const seen=questions.filter(q=>state.done.includes(q.topic)||state.last===q.topic||q.topic===nextLesson);
  const blocked=q=>{const c=card(state,q.id);return c&&c.due>now;};
  const unseen=q=>!state.stats[q.id]?.total&&!card(state,q.id);
  const errors=questions.filter(q=>state.stats[q.id]?.last===false&&!blocked(q));
  const introductionLevel=q=>/как (?:различ|измен|сравн|провер)|почему|цепочк|сценар/i.test(q.q)?1:0;
  const practicedTopics=new Set(questions.filter(q=>card(state,q.id)?.spaced>=2).map(q=>q.topic));
  const introduced=seen.filter(unseen).sort((a,b)=>{
   const level=q=>Math.abs(introductionLevel(q)-Number(practicedTopics.has(q.topic)));
   return level(a)-level(b)||a.id-b.id;
  });
  const refresh=questions.filter(q=>!unseen(q)&&!blocked(q));
  const qualified=questions.filter(q=>weakest.has(q.topic)&&!unseen(q)&&!blocked(q)&&status(state,q,now)!==3);
  const candidates=[], used=new Set();
  const take=(pool,reason,n)=>{
   const available=pool.filter(q=>!used.has(q.id));
   for(let i=0;i<n&&available.length&&candidates.length<limit;i++){
    const lastTopic=candidates.at(-1)?.q.topic;
    const different=available.findIndex(q=>q.topic!==lastTopic);
    const [q]=available.splice(Math.max(0,different),1);
    used.add(q.id);candidates.push({q,reason:typeof reason==='function'?reason(q):reason});
   }
  };
  // Leave room for a small amount of new material without crowding out review.
  const novel=Math.min(introduced.length,Math.max(1,Math.floor(limit/5)));
  take(scheduled,'Наступил срок повторения',Math.max(1,limit-novel));
  take(errors,'Нужно разобрать прошлый ответ',Math.ceil(limit/4));
  take(qualified,'Закрепление темы с повторными ошибками',Math.ceil(limit/4));
  take(introduced,q=>state.done.includes(q.topic)||state.last===q.topic?
   'Новый вопрос по открытому уроку':'Новый вопрос следующего урока',novel);
  take(scheduled,'Наступил срок повторения',limit);
  take(refresh,'Практика по знакомому уроку',limit);
  return {candidates,limit,resumed};
 }
 function teachingAction(state,questions,now,nextLesson){
  const scheduled=due(state,questions,now);
  if(scheduled.length)return {kind:'review',count:scheduled.length};
  const weakest=focus(state,questions,now)[0];
  if(weakest)return {kind:'repair',topic:weakest.topic,wrong:weakest.wrong};
  if(Number.isInteger(nextLesson))return {kind:'lesson',topic:nextLesson};
  return {kind:'rest'};
 }
 function analytics(state) {
  const totals=Object.values(state.stats).reduce((a,s)=>[a[0]+s.correct,a[1]+s.total], [0,0]);
  const cards=Object.values(state.learning.cards);
  const first=cards.filter(c=>c.first!==null);
  return {totals,first:[first.filter(c=>c.first).length,first.length],
   self:cards.reduce((n,c)=>n+c.self,0), repeated:Object.values(state.stats).filter(s=>s.wrong>=2).length,
   active:new Set(cards.flatMap(c=>c.events.map(e=>Math.floor(e[0]/day)))).size};
 }
 function mentor(state,questions,now) {
  const scheduled=due(state,questions,now);
  if(scheduled.length){
   const names=[...new Set(scheduled.flatMap(tags).map(i=>topics[i]))].slice(0,3);
   return 'Сегодня повтори: '+names.join(', ')+'. Начни с вопросов, срок которых уже наступил.';
  }
  const quickFix=Object.values(state.learning.cards).some(c=>c.events.at(-1)?.[4]&&c.events.at(-1)?.[1]===true&&c.due>now);
  if(quickFix)return 'Был правильный ответ вскоре после подсказки. Устойчивость проверим в следующее запланированное повторение.';
  const weaknesses=map(state,questions,now).filter(r=>r.attempted>=2&&r.wrong>=3&&r.wrong>=r.correct);
  if(weaknesses.length)return 'Повторные ошибки заметны в теме «'+weaknesses[0].name+'». Разбери их в комнате «Мои ошибки».';
  if(!Object.values(state.learning.cards).length)return 'Для персонального плана пока мало данных. Открой следующий урок и попробуй ответить по памяти.';
  return 'Сроки повторений ещё не наступили. Можно изучить следующий урок или закончить занятие.';
 }
 return {day,lengths,grades,stages,fresh,valid,card,review,status,due,map,focus,plan,teachingAction,analytics,mentor};
})();
