// Run from repository root: node --test development/smoke.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)].map(m=>m[1]?fs.readFileSync(m[1],'utf8'):m[2]);
function boot(initial=null){
 const elements=new Map(), storage=new Map();
 if(initial!==null)storage.set('astra-v1',initial);
 const ctx=vm.createContext({document:{getElementById(id){if(!elements.has(id))elements.set(id,{innerHTML:'',value:'',querySelectorAll:()=>[],querySelector:()=>null});return elements.get(id)}},window:{scrollTo(){}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},location:{protocol:'http:',hostname:'test'},navigator:{},confirm:()=>true,alert:()=>{}});
 for(const s of scripts)new vm.Script(s).runInContext(ctx);
 return {run:s=>vm.runInContext(s,ctx),elements,storage};
}
test('syntax of inline scripts and service worker',()=>{assert.equal(scripts.length,4);for(const s of scripts)new vm.Script(s);new vm.Script(fs.readFileSync('sw.js','utf8'))});
test('startup and ten illustrated rooms',()=>{const b=boot();assert.equal((b.elements.get('app').innerHTML.match(/class="room-art /g)||[]).length,10)});
test('question integrity',()=>{
 const b=boot();
 const data=JSON.parse(b.run('JSON.stringify({questions,lessons})'));
 const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 assert.equal(data.questions.length,600);
 assert.equal(data.lessons.length,28);
 const ids=new Set(),prompts=new Set();
 for(const q of data.questions){
  assert.ok(Number.isInteger(q.id)&&!ids.has(q.id),`Invalid or duplicated ID: ${q.id}`);
  const prompt=normalize(q.q);
  assert.ok(prompt&&!prompts.has(prompt),`Invalid or duplicated prompt: ${q.id}`);
  assert.ok(Number.isInteger(q.topic)&&data.lessons[q.topic],`Invalid topic: ${q.id}`);
  assert.ok((q.id<323?q.a.length>=3:q.a.length===4)&&q.a.every(a=>a.trim())&&new Set(q.a.map(a=>normalize(a)||a.trim())).size===q.a.length,`Invalid choices: ${q.id}`);
  assert.ok(Number.isInteger(q.c)&&q.c>=0&&q.c<q.a.length&&q.e.trim(),`Invalid answer or explanation: ${q.id}`);
  ids.add(q.id);
  prompts.add(prompt);
 }
 assert.deepEqual([...ids],Array.from({length:600},(_,id)=>id));
 assert.deepEqual(data.lessons.map((_,topic)=>data.questions.filter(q=>q.topic===topic&&q.id>=323).length),[8,8,8,8,8,8,8,8,8,8,19,23,0,0,9,9,9,9,9,9,9,9,9,9,9,9,24,23]);
});
test('quick quiz, duplicate answer guard, persistence, Russian history',()=>{const b=boot();b.run("start('quick')");assert.equal(b.run('session.length'),5);b.run('answer(session[pos].c);answer(session[pos].c)');assert.equal(b.run('state.stats[session[0].id].total'),1);b.run('next();while(pos<session.length){answer(session[pos].c);next()}');assert.equal(b.run('state.history.at(-1).score'),5);assert.equal(JSON.parse(b.storage.get('astra-v1')).history.length,1);b.run("go('profile')");assert.match(b.elements.get('app').innerHTML,/Молния/)});
test('exam hides explanation until results',()=>{const b=boot();b.run("start('exam');answer(session[pos].c)");assert.equal(b.run('session.length'),20);assert.ok(!b.elements.get('app').innerHTML.includes(b.run('esc(session[0].e)')))});
test('lesson completion, favorites, search and errors',()=>{const b=boot();b.run("lesson(0);favorite(0);complete(0);go('fav')");assert.match(b.elements.get('catalog').innerHTML,/Солнце/);b.run("go('library');catalog('Двенадцать домов')");assert.match(b.elements.get('catalog').innerHTML,/Двенадцать домов/);b.run("start('one');answer((session[0].c+1)%session[0].a.length);go('errors')");assert.match(b.elements.get('app').innerHTML,/1 вопрос для повторения/)});
test("catalog groups partition all lessons",()=>{const b=boot();assert.equal(b.run('lessons.every((l,i)=>catalogGroups.filter(g=>i>=g[1]&&i<=g[2]).length===1)'),true); b.run("go('library');catalog('', 'library', 'Дома')"); assert.match(b.elements.get('catalog').innerHTML,/Найдено материалов: 2/);});
test("catalog normalization and empty results",()=>{const b=boot();assert.equal(b.run("catalogNormalize('  ЗВЁЗДЫ  ')"),'звезды'); b.run("go('library');catalog('zzzz-no-match-987')"); assert.match(b.elements.get('catalog').innerHTML,/Найдено материалов: 0/);});
test("topic quiz stays within selected lesson",()=>{const b=boot();b.run("start('topic',27)"); assert.equal(b.run('session.length'),5); assert.equal(b.run('session.every(q=>q.topic===27)'),true);});
test("correcting a mistake removes it from errors",()=>{const b=boot();b.run("start('one');answer((session[0].c+1)%session[0].a.length);start('weak')"); assert.equal(b.run('session.length'),1); b.run("answer(session[0].c);go('errors')"); assert.match(b.elements.get('app').innerHTML,/Нет вопросов для повторения/);});

test('empty mistakes do not start a random quiz',()=>{
 const b=boot();
 b.run("start('weak')");
 assert.match(b.elements.get('app').innerHTML,/Нет вопросов для повторения/);
 assert.equal(b.run('session.length'),0);
});
test('archive opens a matched question by stable ID',()=>{
 const b=boot();
 b.run("go('library'); catalog(questions[0].q, 'library', 'Планеты')");
 assert.match(b.elements.get('catalog').innerHTML,/start\('catalog',0\)/);
 b.run("start('catalog',0)");
 assert.equal(b.run('session.length'),1);
 assert.equal(b.run('session[0].id'),0);
 b.run('answer(session[0].c);next();next()');
 assert.equal(b.run('state.history.length'),1);
});

test('curriculum outside the R1.7 review is identical to R1.6.1',()=>{
 const b=boot();
 const data=JSON.parse(b.run('JSON.stringify({questions,lessons})'));
 const reviewedQuestions=new Set([21,26,31,36,41,46,63,65,66,90,92,94,96,99,100,101,102,103,104,105,106,184,185,188,189,190,199,201,212,213,284,289,290,295,298,299,320,329,330,346,352,360,365,368,376,381,392,396,398,408,414,420,424,426,430,442,447,461,467,474,492,498,501,507,529,554,572,578,582,583,585,586,587,588,589,590,593,594,596]);
 const reviewedLessons=new Set([0,1,2,3,4,5,6,7,8,9,10,11,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27]);
 const unchanged={
  questions:data.questions.filter(q=>!reviewedQuestions.has(q.id)),
  lessons:data.lessons.filter((_,i)=>!reviewedLessons.has(i))
 };
 const digest=createHash('sha256').update(JSON.stringify(unchanged)).digest('hex');
 assert.equal(digest,'83aa3df12f99b904881b221b5879b210fc486205469a5f0edaa9c2201a3b9e40');
});
test('all twelve sign lessons, rulership questions and the ASTRA table agree',()=>{
 const b=boot();
 const {questions,lessons}=JSON.parse(b.run('JSON.stringify({questions,lessons})'));
 const expected=[
  ['Овен','Марс',100],['Телец','Венера',16],['Близнецы','Меркурий',11],
  ['Рак','Луна',101],['Лев','Солнце',102],['Дева','Меркурий',103],
  ['Весы','Венера',104],['Скорпион','Плутон',188],['Стрелец','Юпитер',106],
  ['Козерог','Сатурн',105],['Водолей','Уран',190],['Рыбы','Нептун',189]
 ];
 const extraRulers={16:'Телец и Весы',11:'Близнецы и Дева'};
 for(const [index,[sign,ruler,id]] of expected.entries()){
  assert.equal(lessons[14+index].title,sign);
  const primary=lessons[14+index].text.split('\n').find(line=>line.includes('Основной управитель'));
  assert.ok(primary?.includes('в современной схеме ASTRA: '+ruler),sign);
  assert.ok(lessons[27].text.includes(sign+' — '+ruler),sign);
  assert.equal(questions[id].a[questions[id].c],extraRulers[id]??ruler);
  assert.match(questions[id].q,/современной схеме ASTRA/);
 }
 assert.equal(questions[21].a[questions[21].c],'Овен');
 assert.equal(questions[26].a[questions[26].c],'Стрелец');
 assert.doesNotMatch(lessons[27].text,/Скорпион — Марс|Водолей — Сатурн|Рыбы — Юпитер/);
});
test('orbs from distances and circular longitudes match 32 numeric answer keys',()=>{
 const b=boot();
 const q=JSON.parse(b.run('JSON.stringify(questions)'));
 const angle=(a,b)=>Math.min(Math.abs(a-b),360-Math.abs(a-b));
 for(const item of q.slice(79,89)){
  const [distance,exact]=[...item.q.matchAll(/(\d+)°/g)].map(m=>Number(m[1]));
  assert.equal(item.a[item.c],Math.abs(distance-exact)+'°',String(item.id));
 }
 for(const item of q.slice(163,183)){
  const [a,b,exact]=[...item.q.matchAll(/(\d+)°/g)].map(m=>Number(m[1]));
  assert.equal(item.a[item.c],Math.abs(angle(a,b)-exact)+'°',String(item.id));
 }
 for(const item of q.slice(316,318)){
  const [a,b]=[...item.q.matchAll(/(\d+)°/g)].map(m=>Number(m[1]));
  assert.equal(item.a[item.c],angle(a,b)+'°',String(item.id));
 }
});
test('Lightning accepts Capricorn and the archive preserves traditional Saturn',()=>{
 const b=boot();
 b.run(`shuffle=pool=>[pool.find(q=>q.id===31),...pool.filter(q=>q.id!==31)];start('quick')`);
 assert.equal(b.run('session[0].id'),31);
 assert.match(b.elements.get('app').innerHTML,/основной современной схеме ASTRA/);
 assert.equal(b.run('session[0].a[session[0].c]'),'Козерог');
 b.run('answer(session[0].c)');
 assert.equal(b.run('state.stats[31].last'),true);
 assert.doesNotMatch(b.elements.get('app').innerHTML,/традиционной системе/);
 b.run("go('schools')");
 assert.match(b.elements.get('app').innerHTML,/Водолей — Сатурн/);
 assert.equal(b.run('state.stats[31].total'),1);
 assert.match(b.elements.get('app').innerHTML,/В традиционной системе Сатурн управляет Козерогом и Водолеем/);
});
test('archive preserves planet glyphs and matches terms within one result',()=>{
 const b=boot();
 b.run("go('library');catalog('♇')");
 assert.match(b.elements.get('catalog').innerHTML,/Найдено материалов: 1/);
 assert.match(b.elements.get('catalog').innerHTML,/Плутон/);
 // These stems appear in distinct questions in the same lesson.
 b.run("catalog('идеализации гигант', 'library', 'Планеты')");
 assert.match(b.elements.get('catalog').innerHTML,/Найдено материалов: 0/);
});

test('legacy progress survives reading, updating and reloading',()=>{
 const legacy={done:[0],fav:[1],stats:{599:{total:3,correct:1,wrong:2,last:false}},
  history:[{date:'10.12.2026',mode:'quick',score:4,total:5}],last:0};
 const b=boot(JSON.stringify(legacy));
 assert.deepEqual(JSON.parse(b.run('JSON.stringify(state)')),{...legacy,learning:{version:1,length:5,format:'test',cards:{}}});
 b.run('favorite(2)');
 const reloaded=boot(b.storage.get('astra-v1'));
 assert.deepEqual(JSON.parse(reloaded.run('JSON.stringify(state)')),{...legacy,fav:[1,2],learning:{version:1,length:5,format:'test',cards:{}}});
});
test('unreadable saved progress is not overwritten by normal use',()=>{
 const corrupted='{"history":[null],"stats":{"4":null}}';
 const b=boot(corrupted);
 assert.match(b.elements.get('app').innerHTML,/Не удалось прочитать/);
 b.run("lesson(0);favorite(0);go('profile')");
 assert.equal(b.storage.get('astra-v1'),corrupted);
 assert.match(b.elements.get('app').innerHTML,/Паспорт астролога/);
});
test('invalid backup cannot replace stored progress; a valid backup restores it',async()=>{
 const b=boot('{"fav":null}');
 const original=b.storage.get('astra-v1');
 await b.run(`importData({files:[{text:async()=>JSON.stringify({...emptyProgress(),history:[null]})}]})`);
 assert.equal(b.storage.get('astra-v1'),original);
 await b.run(`importData({files:[{text:async()=>JSON.stringify({...emptyProgress(),fav:[27]})}]})`);
 assert.deepEqual(JSON.parse(b.storage.get('astra-v1')).fav,[27]);
 assert.equal(b.run('storageError'),'');
});

test('academy preserves all lesson IDs and offers notes, oral recall and a worked chart',()=>{
 const b=boot();
 assert.equal(b.run('new Set(courseOrder).size'),28);
 assert.equal(b.run('Academy.modules[0][0]'),'Десять планет');
 assert.equal(b.run('Academy.recommended(state)'),0);
 b.run('lesson(0)');
 const html=b.elements.get('app').innerHTML;
 for(const item of ['Конспект от руки','Вслух по памяти','Практика на натальной карте','Разбор карты','18° Лев · дом 1'])assert.ok(html.includes(item),item);
 b.run('complete(0)');
 assert.equal(b.run('Academy.recommended(state)'),1);
 assert.equal(b.run('state.done.length'),1);
 assert.equal(b.run('state.history.length'),0);
 assert.equal(b.run('state.stats[0]'),undefined);
});

test('planets checkpoint covers each of its five topics and shows feedback only at the end',()=>{
 const b=boot();
 b.run("start('checkpoint',1);answer(session[0].c)");
 assert.equal(b.run('session.length'),8);
 assert.equal(b.run('new Set(session.map(q=>q.id)).size'),8);
 assert.equal(b.run('new Set(session.map(q=>q.topic)).size'),5);
 assert.equal(b.run('session.every(q=>q.topic>=5&&q.topic<10)'),true);
 assert.ok(!b.elements.get('app').innerHTML.includes(b.run('esc(session[0].e)')));
 b.run("setFormat('recall');next();while(pos<session.length){answer(session[pos].c);next()}");
 assert.equal(b.run('state.history.at(-1).checkpoint'),1);
 assert.equal(b.run('state.history.at(-1).score'),8);
 assert.match(b.elements.get('app').innerHTML,/экзамен сдан/);
 assert.match(b.elements.get('app').innerHTML,/К моим ошибкам/);
});

test('2/2 calendar follows the owner’s anchor civil date and honours daily overrides',()=>{
 const b=boot();
 const days=b.run(`JSON.stringify(['2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13','2026-12-14']
  .map(day=>StudyCalendar.shift(StudyCalendar.defaults,day).load))`);
 assert.deepEqual(JSON.parse(days),[10,5,5,10,10,5]);
 assert.equal(b.run("StudyCalendar.valid({...StudyCalendar.defaults,anchor:'2026-02-29'})"),false);
 b.run(`state.calendar={...StudyCalendar.defaults,override:{date:'2026-12-11',length:20}}`);
 assert.equal(b.run('StudyCalendar.load(state.calendar,+new Date(2026,11,11,23,59))'),20);
 assert.equal(b.run('StudyCalendar.load(state.calendar,+new Date(2026,11,12,0,1))'),10);
 b.run(`saveCalendar({elements:{namedItem:k=>({value:({anchor:'2026-12-12',workDays:1,restDays:3,workLoad:10,restLoad:20})[k]})}})`);
 const data=JSON.parse(b.storage.get('astra-v1'));
 assert.equal(data.calendar.anchor,'2026-12-12');
 assert.equal(data.calendar.override,undefined);
 assert.equal(data.calendar.restLoad,20);
 assert.equal(boot(JSON.stringify(data)).run('state.calendar.restDays'),3);
 assert.throws(()=>b.run(`parseProgress(JSON.stringify({...state,calendar:{...state.calendar,workDays:0}}))`),/Invalid study calendar/);
});

test('calendar skips DST gaps by civil day',()=>{
 const b=boot();
 const before=process.env.TZ;
 try{
  process.env.TZ='America/New_York';
  const days=b.run("JSON.stringify(StudyCalendar.week(StudyCalendar.defaults,+new Date(2026,2,7,23,30)).map(d=>d.date))");
  assert.deepEqual(JSON.parse(days).slice(0,4),['2026-03-07','2026-03-08','2026-03-09','2026-03-10']);
 }finally{
  if(before===undefined)delete process.env.TZ;
  else process.env.TZ=before;
 }
});
