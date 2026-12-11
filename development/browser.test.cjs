const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdtempSync, readFileSync, rmSync} = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium, webkit, devices} = require('playwright');

const engine = process.env.ASTRA_BROWSER || 'chromium';
const browserType = {chromium, webkit}[engine];
assert.ok(browserType, 'ASTRA_BROWSER must be chromium or webkit');

const scope = '/Astra/';
const stableR15 = 'a9cb5c073304bfde0791ee36eb36581be106cd9e';
const r161 = '01e1c6e528c2765360a1cf1fb84fb834693b14ce';
const r14Stable = '1518d185e25c51f07f2afa58272dff85867bad0c';
const testedR16 = '33158c81c0dfd9fa4d3f455e87644acd9b6d7240';
const redirectRegressionR14 = 'bca861c744eaef99a42e00d021a8891ab9f8ee2f';
const MIME = {
  'index.html': 'text/html; charset=utf-8',
  'update.html': 'text/html; charset=utf-8',
  'astra-data.js': 'text/javascript; charset=utf-8',
  'astra-learning.js': 'text/javascript; charset=utf-8',
  'astra-academy.js': 'text/javascript; charset=utf-8',
  'sw.js': 'text/javascript; charset=utf-8',
  'manifest.json': 'application/manifest+json',
  'icon.svg': 'image/svg+xml',
  'apple-touch-icon.png': 'image/png',
  'astra-room.webp': 'image/webp',
  'astra-atlas.webp': 'image/webp',
  'astra-riddle.webp': 'image/webp',
  'astra-elixir.webp': 'image/webp',
  'astra-riddle-icon.png': 'image/png',
  'astra-elixir-icon.png': 'image/png'
};
const legacy = {
  done: [0], fav: [0], stats: {5: {total: 3, correct: 2, wrong: 1, last: false}},
  history: [{date: '10.12.2026', mode: 'quick', score: 4, total: 5}], last: 0
};

function historicalFile(commit, name) {
  const localDirectory = commit === r161||commit===r14Stable ? undefined : commit === stableR15 ? process.env.ASTRA_R15_DIR : commit === testedR16 ? process.env.ASTRA_R16_DIR : process.env.ASTRA_BASELINE_DIR;
  return localDirectory
    ? readFileSync(join(localDirectory, name))
    : execFileSync('git', ['show', commit + ':' + name]);
}

async function setup(t, previous = null, protection = '') {
  const historicalPaths=['sw.js','index.html','astra-data.js'];
  if(previous===testedR16||previous===r161)historicalPaths.push('astra-learning.js');
  const prior = previous ? Object.fromEntries(historicalPaths
    .map(name => [name, historicalFile(previous, name)])) : null;
  let files = prior;
  const handle = (request, response) => {
    const {pathname, searchParams} = new URL(request.url, 'http://localhost');
    if (protection && pathname === '/fixture-session') {
      response.writeHead(200, {'Set-Cookie':'astra_test_session=1; Path=/; HttpOnly; Secure; SameSite=Lax'});
      return response.end('Test session started');
    }
    const signInPage = () => {
      response.writeHead(200, {'Content-Type': MIME['index.html']});
      return response.end('<!doctype html><title>Sign in</title><form>Sign in to ASTRA preview</form>');
    };
    if (protection && pathname === '/fixture-sign-in') return signInPage();
    if (protection && pathname.startsWith(scope)) {
      const session = request.headers.cookie?.includes('astra_test_session=1');
      const html = pathname === scope || pathname === scope + 'index.html';
      const authorizationFailed = !session || (html && protection === 'login-redirect' &&
        !searchParams.has('fixture'));
      if (authorizationFailed) {
        response.writeHead(302, {'Location': '/fixture-sign-in'});
        return response.end();
      }
      if (html && !searchParams.has('fixture') && protection === 'login-document') return signInPage();
      if (protection === 'canonical' && pathname === scope + 'index.html') {
        response.writeHead(308, {'Location': scope});
        return response.end();
      }
    }
    if (pathname === '/outside.html') {
      response.writeHead(200, {'Content-Type': MIME['index.html']});
      return response.end('<!doctype html><title>ASTRA test origin</title>');
    }
    const name = pathname === scope ? 'index.html' : pathname.slice(scope.length);
    if (!pathname.startsWith(scope) || !Object.hasOwn(MIME, name)) {
      response.writeHead(404);
      return response.end();
    }
    response.writeHead(200, {'Content-Type': MIME[name], 'Cache-Control': 'no-store'});
    response.end(files?.[name] ?? readFileSync(name));
  };
  let server;
  if (protection) {
    const directory = mkdtempSync(join(tmpdir(), 'astra-test-tls-'));
    t.after(() => rmSync(directory, {recursive:true, force:true}));
    const key = join(directory, 'key.pem');
    const cert = join(directory, 'cert.pem');
    execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],
    {stdio:'ignore'});
    server = https.createServer({key: readFileSync(key), cert: readFileSync(cert)}, handle);
  } else {
    server = http.createServer(handle);
  }
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = (protection?'https':'http')+'://127.0.0.1:' + server.address().port;
  const stop = async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  };
  t.after(stop);
  const browser = await browserType.launch({
    executablePath: process.env.ASTRA_BROWSER_EXECUTABLE || undefined,
    args: protection && engine === 'chromium' ? ['--ignore-certificate-errors'] : []
  });
  t.after(() => browser.close());
  const context = await browser.newContext({...devices['iPhone 12'], acceptDownloads: true, ignoreHTTPSErrors: !!protection});
  const page = await context.newPage();
  const errors = [];
  context.on('page', newPage => newPage.on('pageerror', error => errors.push(error.message)));
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  return {context, page, url: origin + scope, origin, stop, upgrade: () => { files = null; }};
}

async function waitForController(page) {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('astra-v1')));
const label = page => page.locator('#app h2').first().textContent();
const home = page => page.locator('nav').getByRole('button', {name: /База/}).tap();
const room = (page, index) => page.locator('.room-grid button').nth(index).tap();
const profile = page => page.locator('nav').getByRole('button', {name: /Профиль/}).tap();
const advance = page => page.locator('#app button.primary').tap();
async function answerCurrent(page, correct = true) {
  // Read the answer key from the active fixture, then use the real touch target.
  const choice = await page.evaluate(wanted => {
    const q = session[pos];
    return wanted ? q.c : (q.c + 1) % q.a.length;
  }, correct);
  await page.locator('.answer').nth(choice).tap();
  assert.ok(await page.locator('.answer').first().isDisabled());
}

test(engine + ' | ten rooms, progress, quizzes, archive and backup round-trip', {timeout: 60_000}, async t => {
  const {page, url} = await setup(t);
  await page.addInitScript(progress => {
    if (!localStorage.getItem('astra-v1')) localStorage.setItem('astra-v1', JSON.stringify(progress));
  }, legacy);
  assert.equal((await page.goto(url)).status(), 200);
  assert.deepEqual(await saved(page), legacy);
  assert.deepEqual(await page.evaluate(() => [questions.length, lessons.length]), [600, 28]);
  assert.equal(await page.locator('.room-grid button').count(), 10);
  assert.equal(await page.evaluate(() => innerWidth), 390);
  assert.ok(await page.locator('.hero').evaluate(img => img.complete && img.naturalWidth > 0));
  for (const [width, height] of [[320, 700], [390, 844], [844, 390], [1280, 900]]) {
    await page.setViewportSize({width, height});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({width: 390, height: 844});

  await room(page, 0);
  assert.equal(await label(page), 'Учебные модули');
  await page.getByRole('button',{name:'Читать',exact:true}).nth(1).tap();
  await page.getByRole('button', {name: /Отметить прочитанным/}).tap();
  assert.deepEqual((await saved(page)).done, [0, 1]);
  await home(page);
  await room(page, 3);
  assert.equal(await label(page), 'Мои ошибки');
  await page.getByRole('button', {name: 'Повторить ошибки'}).tap();
  assert.deepEqual(await page.evaluate(() => session.map(q => q.id)), [5]);
  await answerCurrent(page);
  await advance(page);
  assert.equal((await saved(page)).stats[5].last, true);

  await home(page);
  await room(page, 1);
  assert.equal(await page.evaluate(() => new Set(session.map(q => q.id)).size), 5);
  for (let i = 0; i < 5; i++) {
    await answerCurrent(page);
    await advance(page);
  }
  assert.equal(await label(page), 'Результат: 100%');

  await home(page);
  await room(page, 2);
  assert.equal(await label(page), 'Архив знаний');
  await page.getByRole('combobox', {name: 'Тематический раздел'}).selectOption('Планеты');
  const search = page.getByRole('searchbox');
  await search.fill('  РЕДАКТОР описывает, двух лидеров ');
  assert.equal(await page.locator('.catalog-questions').count(), 1);
  await page.locator('.catalog-questions > summary').tap();
  await page.locator('#catalog').getByRole('button', {name: 'Убрать из избранного'}).tap();
  assert.match(await search.inputValue(), /лидеров/);
  assert.ok(await page.locator('.catalog-questions').evaluate(el => el.open));
  await page.locator('#catalog').getByRole('button', {name: 'В избранное'}).tap();
  await page.locator('.catalog-questions li button').tap();
  assert.deepEqual(await page.evaluate(() => session.map(q => q.id)), [323]);
  await answerCurrent(page);
  await advance(page);

  await home(page);
  await room(page, 4);
  assert.equal(await label(page), 'Экзаменационный зал');
  await page.getByRole('button', {name: 'Начать экзамен'}).tap();
  assert.equal(await page.evaluate(() => session.length), 20);
  await answerCurrent(page);
  assert.doesNotMatch(await page.locator('#app').innerText(), /✓ Верно|✗ Ошибка/);
  await home(page);
  await room(page, 5);
  assert.equal(await label(page), 'Избранное');
  assert.match(await page.locator('#catalog').innerText(), /Солнце/);
  await home(page);
  await room(page, 7);
  assert.equal(await label(page), '✦ Открытие');

  await home(page);
  await page.getByRole('button', {name: /Случайный вопрос/}).tap();
  const random = await page.evaluate(() => session.map(q => q.id));
  assert.equal(random.length, 1);
  assert.ok(random[0] >= 0 && random[0] < 600);
  await page.getByRole('button',{name:'Уверен',exact:true}).tap();
  await answerCurrent(page, false);
  await advance(page);
  await page.getByRole('button',{name:'Следующий случайный вопрос'}).tap();
  assert.notEqual(await page.evaluate(()=>session[0].id),random[0]);
  await home(page);
  await room(page, 3);
  assert.match(await page.locator('#app').innerText(), /1 вопрос для повторения/);

  await home(page);
  await room(page, 6);
  assert.equal(await label(page), 'Паспорт астролога');
  assert.match(await page.locator('#app').innerText(), /Уроки: 2\/28/);
  await page.getByText('История сессий',{exact:true}).tap();
  assert.match(await page.locator('#app').innerText(), /Молния · 5\/5/);
  assert.match(await page.locator('#app').innerText(), /Случайный вопрос · 0\/1/);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Экспорт прогресса'}).tap();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'astra-progress.json');
  const snapshot = await saved(page);
  assert.deepEqual(JSON.parse(readFileSync(await download.path(), 'utf8')), snapshot);
  const input = page.locator('input[type=file]');
  page.once('dialog', async dialog => {
    assert.equal(dialog.type(), 'alert');
    await dialog.accept();
  });
  await input.setInputFiles({name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"history":[null]}')});
  await page.waitForFunction(() => !document.querySelector('input[type=file]').value);
  assert.deepEqual(await saved(page), snapshot);
  page.once('dialog', dialog => dialog.accept());
  await input.setInputFiles({name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy))});
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('astra-v1')).history.length === 1);
  await page.reload();
  assert.deepEqual(await saved(page), {...legacy,learning:{version:1,length:5,format:'test',cards:{}}});
  await profile(page);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('input[type=file]').setInputFiles({
    name:'r16.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot))
  });
  await page.waitForFunction(()=>Object.keys(JSON.parse(localStorage.getItem('astra-v1')).learning.cards).length>0);
  assert.deepEqual(await saved(page),snapshot);
});

test(engine + ' | fresh browser navigates and studies with network and server down', {timeout: 45_000}, async t => {
  const {context, page, url, stop} = await setup(t);
  await page.goto(url);
  await waitForController(page);
  await profile(page);
  await page.getByText('Автономный режим готов.', {exact: true}).waitFor();
  const available = await page.evaluate(async () => {
    const key = (await caches.keys()).find(k => k.startsWith('astra-shell:'));
    const entries = await (await caches.open(key)).keys();
    return entries.map(entry => new URL(entry.url).pathname);
  });
  assert.equal(available.length, 13);
  assert.ok(available.includes(scope+'astra-academy.js'));
  assert.ok(available.includes(scope + 'apple-touch-icon.png'));
  await context.setOffline(true);
  await stop();
  await page.goto(url + '?offline=1');
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(await page.locator('.room-grid button').count(), 10);
  assert.ok(await page.locator('.hero').evaluate(img => img.complete && img.naturalWidth > 0));
  assert.ok(await page.evaluate(async () => (await fetch('astra-atlas.webp')).ok));
  await room(page, 1);
  await answerCurrent(page);
  const recorded = await saved(page);
  assert.equal(Object.keys(recorded.stats).length, 1);
  await page.goto(url + 'index.html?offline=2');
  assert.deepEqual(await saved(page), recorded);
});

for(const [previous,revision] of [[stableR15,'r15-1'],[testedR16,'r16-1'],[r161,'r16-1-1']]){
test(engine + ' | '+revision+' upgrades to R1.7 and preserves progress offline', {timeout: 60_000}, async t => {
  const {context, page, origin, url, upgrade, stop} = await setup(t, previous, 'canonical');
  await page.goto(origin+'/fixture-session');
  await page.goto(url);
  await waitForController(page);
  await page.evaluate(progress => localStorage.setItem('astra-v1', JSON.stringify(progress)), legacy);
  if(previous===testedR16||previous===r161){
    await page.reload();
    await room(page,8);
    await answerCurrent(page,false);
    await advance(page);
  }
  const expectedProgress=await saved(page);
  const second = await context.newPage();
  await second.goto(url);
  await waitForController(second);
  await second.evaluate(() => caches.open('astra-shell:https://example.invalid/sibling/:r14-0'));
  upgrade();
  await page.goto(url+'update.html');
  await page.getByText(/Обновление загружено/).waitFor();
  assert.ok(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting));
  assert.equal(await second.locator('meta[name=astra-shell]').getAttribute('content'),revision);
  assert.equal(await second.evaluate(()=>questions[21].a[questions[21].c]),'Овен');
  await page.close();

  const observer = await context.newPage();
  await observer.goto(origin + '/outside.html');
  assert.ok(await observer.evaluate(async app => !!(await navigator.serviceWorker.getRegistration(app)).waiting, url));
  await second.close();
  await observer.waitForFunction(async ({app,revision}) => {
    const registration = await navigator.serviceWorker.getRegistration(app);
    if(registration?.active?.state !== 'activated' || registration.waiting)return false;
    const result = await new Promise(resolve=>{
      const channel=new MessageChannel();
      const finish=value=>{
        clearTimeout(timeout);
        channel.port1.close();
        resolve(value);
      };
      const timeout=setTimeout(()=>finish(null),500);
      channel.port1.onmessage=event=>finish(event.data);
      registration.active.postMessage({type:'astra-offline-status'},[channel.port2]);
    });
    return result?.revision==='r17-2'&&result.ready&&
      !(await caches.keys()).includes('astra-shell:'+app+':'+revision);
  }, {app:url,revision});
  // WebKit can hand the first navigation to the retiring worker. Give the
  // document and its controller one reopen, keeping the same origin and data.
  await observer.goto(url+'?after=update');
  const openedRevision=await observer.locator('meta[name=astra-shell]').getAttribute('content');
  if(openedRevision===revision){
    console.log(engine+' requested one additional navigation after the previous worker retired');
    await observer.goto(url+'?after=reopen');
  }
  await waitForController(observer);
  assert.equal(await observer.locator('meta[name=astra-shell]').getAttribute('content'), 'r17-2');
  await profile(observer);
  await observer.getByText('Автономный режим готов.', {exact:true}).waitFor();
  assert.deepEqual(await saved(observer), expectedProgress);
  assert.ok(await observer.evaluate(async () => (await caches.keys()).some(key => key.includes('sibling'))));
  await context.setOffline(true);
  await stop();
  await observer.goto(url);
  assert.equal(await observer.locator('meta[name=astra-shell]').getAttribute('content'), 'r17-2');
  assert.deepEqual(await saved(observer), expectedProgress);
  assert.equal(await observer.evaluate(()=>questions[21].a[questions[21].c]),'Овен');
  assert.match(await observer.evaluate(()=>lessons[27].text),/Водолей — Уран/);
  assert.equal(await observer.locator('.room-grid button').count(),10);
  await room(observer,5);
  assert.match(await observer.locator('#catalog').innerText(),/Солнце/);
  await home(observer);
  await room(observer,3);
  assert.match(await observer.locator('#app').innerText(),/вопрос(?:а)? для повторения/);
});
}

test(engine + ' | previous release caches a redirected HTML response on a closed HTTPS site',
 async t=>{
  const {context, page, url, origin, stop} = await setup(t, redirectRegressionR14, 'canonical');
  await page.goto(origin+'/fixture-session');
  await page.goto(url);
  await waitForController(page);
  const cached = await page.evaluate(async () => {
    const cache = await caches.open('astra-shell:'+location.href+':r14-1');
    const response = await cache.match(new URL('index.html', location.href));
    return {redirected:response.redirected, url:response.url};
  });
  assert.deepEqual(cached,{redirected:true,url});
  await context.setOffline(true);
  await stop();
  await assert.rejects(page.goto(url+'?offline=icon'),/redirect|load|fail|navigation/i);
});

test(engine + ' | closed HTTPS with canonical redirect launches offline and checks actual cache',
 async t=>{
  const {context, page, url, origin, stop} = await setup(t, false, 'canonical');
  // The host redirects unauthenticated requests before serving ASTRA.
  assert.equal((await page.goto(url)).url(), origin+'/fixture-sign-in');
  await page.goto(origin+'/fixture-session');
  await page.goto(url);
  await waitForController(page);
  await profile(page);
  await page.getByText('Автономный режим готов.', {exact:true}).waitFor();
  const cached = await page.evaluate(async app=>{
    const cache=await caches.open('astra-shell:'+app+':r17-2');
    const response=await cache.match(new URL('index.html',app));
    return {redirected:response.redirected,html:await response.text()};
  },url);
  assert.equal(cached.redirected,false);
  assert.match(cached.html,/<meta name="astra-shell" content="r17-2">/);
  await context.setOffline(true);
  await stop();
  for (const route of ['?from=icon', 'index.html?from=icon']){
    await page.goto(url+route);
    assert.equal(await page.locator('.room-grid button').count(),10);
    assert.equal(await page.evaluate(()=>questions.length),600);
  }
  await page.evaluate(async app=>{
    const cache=await caches.open('astra-shell:'+app+':r17-2');
    await cache.delete(new URL('astra-atlas.webp',app));
  },url);
  await profile(page);
  await page.getByText(/Автономный режим пока недоступен/).waitFor();
});

for (const protection of ['login-redirect', 'login-document']){
 test(engine + ' | protected HTTPS rejects '+protection+' during precache', async t=>{
  const {page, url, origin} = await setup(t, false, protection);
  await page.goto(origin+'/fixture-session');
  await page.goto(url+'?fixture=preview');
  assert.equal(await page.locator('.room-grid button').count(),10);
  await profile(page);
  await page.getByText(/Автономный режим пока недоступен/).waitFor();
  const ready=await page.evaluate(async ()=>({
    controlled:!!navigator.serviceWorker.controller,
    caches:(await caches.keys()).filter(key=>key.startsWith('astra-shell:'))
  }));
  assert.deepEqual(ready,{controlled:false,caches:[]});
 });
}


test(engine + ' | adaptive tools, recall and both new art scenes survive an offline reopen',
 {timeout: 60_000}, async t=>{
  const {context,page,url,stop}=await setup(t);
  await page.goto(url);
  await waitForController(page);
  await page.evaluate(progress=>{
   state=parseProgress(JSON.stringify(progress));
   const now=Date.now();
   state.stats[0]={total:1,correct:1,wrong:0,last:true};
   state.learning.cards[0]=Learning.review(undefined,{
    correct:true,grade:2,firstEligible:true
   },now-2*Learning.day);
   save();
  },legacy);
  await profile(page);
  await page.getByText('Автономный режим готов.',{exact:true}).waitFor();
  await context.setOffline(true);
  await stop();
  await page.close();

  const reopened=await context.newPage();
  await reopened.goto(url+'?offline=learning');
  assert.equal(await reopened.locator('.room-grid .room-art').count(),10);
  assert.ok(await reopened.locator('.room-grid .room-art img').evaluateAll(imgs=>
   imgs.length===2&&imgs.every(img=>img.complete&&img.naturalWidth===640&&img.naturalHeight===420)));
  for(const image of ['astra-riddle.webp','astra-elixir.webp']){
   assert.ok(await reopened.evaluate(async name=>(await fetch(name)).ok,image));
  }
  await room(reopened,9);
  assert.equal(await label(reopened),'Эликсир памяти');
  assert.match(await reopened.locator('#app').innerText(),/Доступно сейчас: 2/);
  await reopened.getByRole('button',{name:'Начать повторение'}).tap();
  assert.deepEqual(await reopened.evaluate(()=>session.map(q=>q.id)),[5,0]);
  await reopened.getByRole('button',{name:'Ответ по памяти'}).tap();
  assert.equal(await reopened.locator('.answer').count(),0);
  await reopened.getByRole('button',{name:'Открыть правильный ответ'}).tap();
  await reopened.getByRole('button',{name:'Трудно',exact:true}).tap();
  await advance(reopened);
  await reopened.getByRole('button',{name:'Открыть правильный ответ'}).tap();
  await reopened.getByRole('button',{name:'Помню',exact:true}).tap();
  await advance(reopened);
  assert.equal(await label(reopened),'Самооценка завершена');
  const reviewed=await saved(reopened);
  assert.equal(reviewed.stats[5].total,legacy.stats[5].total);
  assert.equal(reviewed.history.at(-1).kind,'self');
  assert.equal(reviewed.learning.cards[5].events.at(-1)[2],1);
  assert.ok(reviewed.learning.cards[0].due>Date.now());

  await home(reopened);
  await room(reopened,3);
  assert.match(await reopened.locator('#app').innerText(),/1 вопрос для повторения/);
  await home(reopened);
  await room(reopened,0);
  await reopened.getByRole('button',{name:'Мой урок сегодня'}).tap();
  assert.equal(await label(reopened),'Мой урок сегодня');
  await reopened.getByRole('button',{name:/20 вопросов/}).tap();
  await reopened.getByRole('button',{name:'Начать личный урок'}).tap();
  const personal=await reopened.evaluate(()=>session.map(q=>q.id));
  assert.ok(personal.length>0&&personal.length<=20);
  assert.equal(new Set(personal).size,personal.length);
  assert.ok(!personal.includes(0));

  await profile(reopened);
  await reopened.getByText('Карта знаний',{exact:true}).tap();
  assert.match(await reopened.locator('#app').innerText(),/Синастрия\s+Недостаточно учебных данных/);
  assert.match(await reopened.locator('#app').innerText(),/Самооценки: 2/);
  await reopened.goto(url+'index.html?offline=again');
  assert.equal((await saved(reopened)).learning.length,20);
  assert.equal((await saved(reopened)).learning.cards[5].events.at(-1)[2],1);
 });


test(engine+' | iPhone-width home exposes both study routes and separate card icons offline',{timeout:60_000},async t=>{
 const {context,page,url,stop}=await setup(t);
 await page.goto(url);
 for(const [index,name] of [[8,'riddle'],[9,'elixir']]){
  const card=page.locator('.room-grid button').nth(index);
  const icon=card.locator('.room-icon');
  await icon.waitFor({state:'visible'});
  assert.equal(await icon.getAttribute('src'),'./astra-'+name+'-icon.png');
  assert.ok(await icon.evaluate(async img=>{
   await img.decode();
   return img.naturalWidth===56&&img.getBoundingClientRect().width>=28;
  }));
  const scene=card.locator('.room-art img');
  assert.equal(await scene.getAttribute('src'),'./astra-'+name+'.webp');
  assert.equal(await scene.evaluate(async img=>{
   await img.decode();
   return img.naturalWidth;
  }),640);
  await room(page,index);
  assert.equal(await page.locator('.room-banner img').getAttribute('src'),'./astra-'+name+'.webp');
  await home(page);
 }
 const entries=page.locator('.home-learning button');
 for(const entry of await entries.all())assert.ok(await entry.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
 await page.evaluate(()=>{
  const now=Date.now();
  for(const q of questions.slice(0,25)){
   state.stats[q.id]={total:1,correct:1,wrong:0,last:true};
   state.learning.cards[q.id]=Learning.review(undefined,{correct:true,grade:2,firstEligible:true},now-2*Learning.day);
  }
  save();
 });
 await waitForController(page);
 await profile(page);
 await page.getByText('ASTRA R1.7 · сборка r17-2',{exact:true}).waitFor();
 await page.getByText('Автономный режим готов.',{exact:true}).waitFor();
 await context.setOffline(true);
 await stop();
 const reopened=await context.newPage();
 await page.close();
 await reopened.goto(url+'?acceptance=offline');
 assert.deepEqual(await reopened.locator('.room-icon').evaluateAll(imgs=>Promise.all(imgs.map(async img=>{
  await img.decode();
  return img.naturalWidth;
 }))),[56,56]);
 for(const length of [5,10,20]){
  await reopened.locator('.home-learning').getByRole('button',{name:'Мой урок сегодня',exact:true}).tap();
  const choice=reopened.getByRole('group',{name:'Продолжительность урока'})
   .getByRole('button',{name:new RegExp('^'+length+' вопросов')});
  await choice.tap();
  assert.equal(await choice.getAttribute('aria-pressed'),'true');
  await reopened.getByRole('button',{name:'Начать личный урок',exact:true}).tap();
  const planned=await reopened.evaluate(()=>({mode,ids:session.map(q=>q.id),reasons:[...planReasons.values()]}));
  assert.equal(planned.mode,'personal');
  assert.equal(planned.ids.length,length);
  assert.equal(new Set(planned.ids).size,length);
  const dueReasons=planned.reasons.filter(reason=>reason==='Наступил срок повторения');
  assert.ok(dueReasons.length>=length-Math.max(1,Math.floor(length/5)));
  assert.equal(planned.ids.filter(id=>id<25).length,dueReasons.length);
  await home(reopened);
 }
 await room(reopened,1);
 assert.deepEqual(await reopened.evaluate(()=>({mode,count:session.length})),{mode:'quick',count:5});
 await home(reopened);
 const before=await saved(reopened);
 await reopened.locator('.home-learning').getByRole('button',{name:'Ответ по памяти',exact:true}).tap();
 assert.equal(await reopened.evaluate(()=>mode),'recall');
 assert.equal(await reopened.locator('.answer').count(),0);
 assert.equal(await reopened.locator('.ratings').count(),0);
 await reopened.getByRole('button',{name:'Открыть правильный ответ'}).tap();
 assert.match(await reopened.locator('#app').innerText(),/Ответ: /);
 await reopened.getByRole('button',{name:'Помню',exact:true}).tap();
 const after=await saved(reopened);
 assert.deepEqual(after.stats,before.stats);
 assert.ok(Object.values(after.learning.cards).some(card=>card.events.at(-1)[1]===null));
});

test(engine+' | a wrong answer becomes a visible error and returns through Elixir at exactly ten minutes',
 {timeout:60_000},async t=>{
  const {context,page,url,stop}=await setup(t);
  const time=Date.UTC(2026,11,11,15,0);
  await page.addInitScript(time=>{
   const offset=new URL(location.href).searchParams.get('clock')||0;
   Date.now=()=>time+Number(offset);
  },time);
  await page.goto(url);
  await waitForController(page);
  await context.setOffline(true);
  await stop();
  await room(page,8);
  const question=await page.evaluate(()=>session[0]);
  await answerCurrent(page,false);
  const review=await saved(page);
  assert.equal(review.stats[question.id].wrong,1);
  assert.equal(review.learning.cards[question.id].due,time+600000);
  assert.ok((await page.locator('#app').innerText()).includes(question.e));
  await home(page);
  await room(page,3);
  assert.equal(await label(page),'Мои ошибки');
  assert.match(await page.locator('#app').innerText(),/1 вопрос для повторения/);
  const details=page.locator('#app summary').filter({hasText:question.q});
  await details.tap();
  assert.ok((await page.locator('#app').innerText()).includes(question.a[question.c]));
  assert.ok((await page.locator('#app').innerText()).includes(question.e));

  await page.goto(url+'?clock=599999');
  await room(page,9);
  assert.match(await page.locator('#app').innerText(),/Доступно сейчас: 0/);
  assert.match(await page.locator('#app').innerText(),/Ближайшие повторения/);
  await page.goto(url+'?clock=600000');
  await room(page,9);
  assert.match(await page.locator('#app').innerText(),/Доступно сейчас: 1/);
  await page.getByRole('button',{name:'Начать повторение',exact:true}).tap();
  assert.deepEqual(await page.evaluate(()=>session.map(q=>q.id)),[question.id]);
  await answerCurrent(page);
  const corrected=await saved(page);
  assert.equal(corrected.stats[question.id].wrong,1);
  assert.equal(corrected.stats[question.id].last,true);
  assert.ok(corrected.learning.cards[question.id].due>time+600000);
 });

test(engine+' | academic route, protected exam, historical archive and 2/2 calendar work offline',{timeout:70_000},async t=>{
 const {context,page,url,stop}=await setup(t);
 await context.addInitScript(()=>{
  const day=Number(new URL(location.href).searchParams.get('day')||11);
  Date.now=()=>+new Date(2026,11,day,12);
 });
 await page.goto(url);
 await waitForController(page);
 await context.setOffline(true);
 await stop();
 const reopened=await context.newPage();
 await page.close();
 await reopened.goto(url+'?day=11');
 const course=reopened.locator('nav').getByRole('button',{name:/Учёба/});
 await course.tap();
 await reopened.getByText('Десять планет',{exact:true}).waitFor();
 await reopened.getByRole('button',{name:/Рекомендуемый:.*Солнце/}).tap();
 await reopened.getByText('Практика на натальной карте',{exact:true}).tap();
 assert.equal(await reopened.locator('.chart-wheel').first().locator('.chart-point').count(),10);
 await reopened.getByText('Положения объектов',{exact:true}).first().tap();
 assert.match(await reopened.locator('.chart-data').first().innerText(),/Солнце · 18° Лев · дом 1/);
 await reopened.getByText('Разбор карты',{exact:true}).tap();
 assert.match(await reopened.locator('#app').innerText(),/Солнце во Льве в I доме/);
 await reopened.getByText('Сравни две карты',{exact:true}).tap();
 await reopened.getByText('Положения объектов',{exact:true}).last().tap();
 assert.match(await reopened.locator('.chart-data').last().innerText(),/Солнце · 18° Лев · дом 9/);
 await reopened.getByRole('button',{name:/Отметить прочитанным/}).tap();
 assert.deepEqual((await saved(reopened)).done,[0]);
 await reopened.getByRole('button',{name:/Рекомендуемый:.*Луна/}).waitFor();
 await reopened.getByRole('button',{name:'Промежуточный экзамен',exact:true}).first().tap();
 assert.equal(await reopened.evaluate(()=>session.length),8);
 for(let i=0;i<8;i++){
  await answerCurrent(reopened,i!==0);
  assert.doesNotMatch(await reopened.locator('#app').innerText(),/✓ Верно|✗ Ошибка/);
  await advance(reopened);
 }
 assert.equal((await saved(reopened)).history.at(-1).checkpoint,0);
 assert.equal((await saved(reopened)).history.at(-1).score,7);
 await reopened.getByRole('button',{name:'К моим ошибкам'}).tap();
 assert.match(await reopened.locator('#app').innerText(),/1 вопрос для повторения/);
 await reopened.locator('nav').getByRole('button',{name:/Архив/}).tap();
 await reopened.getByRole('button',{name:'Справка о других школах'}).tap();
 await reopened.getByText('Водолей — Сатурн',{exact:true}).waitFor();
 assert.equal((await saved(reopened)).history.length,1);
 await home(reopened);
 await reopened.getByRole('button',{name:'Мой урок сегодня',exact:true}).tap();
 assert.match(await reopened.locator('#app').innerText(),/Рабочий день · По графику до 5 вопросов/);
 await reopened.getByRole('button',{name:'Учебный календарь',exact:true}).tap();
 await reopened.getByLabel('Выходных дней подряд').fill('3');
 await reopened.getByLabel('Нагрузка в выходной').selectOption('20');
 await reopened.getByRole('button',{name:'Сохранить график'}).tap();
 assert.match(await reopened.locator('#calendar-status').innerText(),/График сохранён/);
 await reopened.goto(url+'?day=12');
 await reopened.getByRole('button',{name:'Мой урок сегодня',exact:true}).tap();
 assert.match(await reopened.locator('#app').innerText(),/Выходной · По графику до 20 вопросов/);
 assert.equal((await saved(reopened)).calendar.restDays,3);
 await profile(reopened);
 const exported=await downloadBackup(reopened);
 await reopened.getByRole('button',{name:'Учебный календарь',exact:true}).tap();
 await reopened.getByLabel('Выходных дней подряд').fill('1');
 await reopened.getByRole('button',{name:'Сохранить график'}).tap();
 assert.equal((await saved(reopened)).calendar.restDays,1);
 await profile(reopened);
 await restoreBackup(reopened,exported);
 assert.deepEqual(await saved(reopened),JSON.parse(exported));
});

async function downloadBackup(page){
 const requested=page.waitForEvent('download');
 await page.getByRole('button',{name:'Экспорт прогресса'}).tap();
 const download=await requested;
 assert.equal(download.suggestedFilename(),'astra-progress.json');
 return readFileSync(await download.path());
}
async function restoreBackup(page,buffer){
 page.once('dialog',async dialog=>{
  assert.equal(dialog.type(),'confirm');
  await dialog.accept();
 });
 await page.getByLabel('Резервная копия').setInputFiles({name:'astra-progress.json',mimeType:'application/json',buffer});
 await page.getByText(/Прогресс восстановлен/).waitFor();
}

for(const [commit,version] of [[r14Stable,'R1.4'],[r161,'R1.6.1']]){
 test(engine+' | migrates real '+version+' export to R1.7 on a separate origin offline',{timeout:70_000},async t=>{
  const prior=await setup(t,commit);
  const target=await setup(t);
  await prior.page.goto(prior.url);
  await prior.page.evaluate(value=>localStorage.setItem('astra-v1',JSON.stringify(value)),legacy);
  await prior.page.reload();
  if(commit===r161){
   await room(prior.page,8);
   await answerCurrent(prior.page,false);
   await advance(prior.page);
  }
  await profile(prior.page);
  const copy=await downloadBackup(prior.page);
  const original=JSON.parse(copy);
  assert.equal(original.fav.length,1);
  assert.equal(original.done.length,1);
  assert.ok(original.stats[5]?.wrong);
  await target.page.goto(target.url);
  assert.notEqual(new URL(prior.url).origin,new URL(target.url).origin);
  await waitForController(target.page);
  await profile(target.page);
  await target.page.getByText('Автономный режим готов.',{exact:true}).waitFor();
  await target.stop();
  await target.context.setOffline(true);
  await restoreBackup(target.page,copy);
  const expected={...original,learning:original.learning??{version:1,length:5,format:'test',cards:{}}};
  assert.deepEqual(await saved(target.page),expected);
  await target.page.reload();
  await profile(target.page);
  assert.deepEqual(JSON.parse(await downloadBackup(target.page)),expected);
  assert.deepEqual(await saved(prior.page),original);
 });
}
