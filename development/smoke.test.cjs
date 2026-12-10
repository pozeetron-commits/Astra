// Run from repository root: node --test development/smoke.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)].map(m=>m[1]?fs.readFileSync(m[1],'utf8'):m[2]);
function boot(){
 const elements=new Map(), storage=new Map();
 const ctx=vm.createContext({document:{getElementById(id){if(!elements.has(id))elements.set(id,{innerHTML:''});return elements.get(id)}},window:{scrollTo(){}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},location:{protocol:'http:',hostname:'test'},navigator:{}});
 for(const s of scripts)new vm.Script(s).runInContext(ctx);
 return {run:s=>vm.runInContext(s,ctx),elements,storage};
}
test('syntax of inline scripts and service worker',()=>{assert.equal(scripts.length,2);for(const s of scripts)new vm.Script(s);new vm.Script(fs.readFileSync('sw.js','utf8'))});
test('startup and eight rooms',()=>{const b=boot();assert.equal((b.elements.get('app').innerHTML.match(/class="room-art /g)||[]).length,8)});
test('question integrity',()=>{const b=boot();assert.ok(b.run('questions.length>=183'));assert.equal(b.run('new Set(questions.map(q=>q.id)).size'),b.run('questions.length'));assert.ok(b.run('questions.every(q=>Number.isInteger(q.topic)&&!!lessons[q.topic]&&Number.isInteger(q.c)&&q.c>=0&&q.c<q.a.length&&new Set(q.a).size===q.a.length&&q.e.trim())'))});
test('quick quiz, duplicate answer guard, persistence, Russian history',()=>{const b=boot();b.run("start('quick')");assert.equal(b.run('session.length'),5);b.run('answer(session[pos].c);answer(session[pos].c)');assert.equal(b.run('state.stats[session[0].id].total'),1);b.run('next();while(pos<session.length){answer(session[pos].c);next()}');assert.equal(b.run('state.history.at(-1).score'),5);assert.equal(JSON.parse(b.storage.get('astra-v1')).history.length,1);b.run("go('profile')");assert.match(b.elements.get('app').innerHTML,/Молния/)});
test('exam hides explanation until results',()=>{const b=boot();b.run("start('exam');answer(session[pos].c)");assert.equal(b.run('session.length'),20);assert.ok(!b.elements.get('app').innerHTML.includes(b.run('esc(session[0].e)')))});
test('lesson completion, favorites, search and errors',()=>{const b=boot();b.run("lesson(0);favorite(0);complete(0);go('fav')");assert.match(b.elements.get('catalog').innerHTML,/Солнце/);b.run("go('library');catalog('Двенадцать домов')");assert.match(b.elements.get('catalog').innerHTML,/Двенадцать домов/);b.run("start('one');answer((session[0].c+1)%session[0].a.length);go('errors')");assert.match(b.elements.get('app').innerHTML,/1 вопросов/)});
test("catalog groups partition all lessons",()=>{const b=boot();assert.equal(b.run('lessons.every((l,i)=>catalogGroups.filter(g=>i>=g[1]&&i<=g[2]).length===1)'),true); b.run("go('library');catalog('', 'library', 'Дома')"); assert.match(b.elements.get('catalog').innerHTML,/Найдено материалов: 2/);});
test("catalog normalization and empty results",()=>{const b=boot();assert.equal(b.run("catalogNormalize('  ЗВЁЗДЫ  ')"),'звезды'); b.run("go('library');catalog('zzzz-no-match-987')"); assert.match(b.elements.get('catalog').innerHTML,/Найдено материалов: 0/);});
test("topic quiz stays within selected lesson",()=>{const b=boot();b.run("start('topic',27)"); assert.equal(b.run('session.length'),5); assert.equal(b.run('session.every(q=>q.topic===27)'),true);});
test("correcting a mistake removes it from errors",()=>{const b=boot();b.run("start('one');answer((session[0].c+1)%session[0].a.length);start('weak')"); assert.equal(b.run('session.length'),1); b.run("answer(session[0].c);go('errors')"); assert.match(b.elements.get('app').innerHTML,/0 вопросов/);});
