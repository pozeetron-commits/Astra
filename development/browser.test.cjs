const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const http = require('node:http');
const {join} = require('node:path');
const {test} = require('node:test');
const {chromium, webkit, devices} = require('playwright');

const engine = process.env.ASTRA_BROWSER || 'chromium';
const browserType = {chromium, webkit}[engine];
assert.ok(browserType, 'ASTRA_BROWSER must be chromium or webkit');

const scope = '/Astra/';
const previousCommit = '7e85a40a562bc30b5c712c796271552fcc9fedf8';
const MIME = {
  'index.html': 'text/html; charset=utf-8',
  'astra-data.js': 'text/javascript; charset=utf-8',
  'sw.js': 'text/javascript; charset=utf-8',
  'manifest.json': 'application/manifest+json',
  'icon.svg': 'image/svg+xml',
  'apple-touch-icon.png': 'image/png',
  'astra-room.webp': 'image/webp',
  'astra-atlas.webp': 'image/webp'
};
const legacy = {
  done: [0], fav: [0], stats: {5: {total: 3, correct: 2, wrong: 1, last: false}},
  history: [{date: '10.12.2026', mode: 'quick', score: 4, total: 5}], last: 0
};

function legacyFile(name) {
  return process.env.ASTRA_BASELINE_DIR
    ? readFileSync(join(process.env.ASTRA_BASELINE_DIR, name))
    : execFileSync('git', ['show', previousCommit + ':' + name]);
}

async function setup(t, previous = false) {
  const prior = previous ? {
    'sw.js': legacyFile('sw.js'), 'index.html': legacyFile('index.html')
  } : null;
  let files = prior;
  const server = http.createServer((request, response) => {
    const {pathname} = new URL(request.url, 'http://localhost');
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
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const stop = async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  };
  t.after(stop);
  const browser = await browserType.launch({executablePath: process.env.ASTRA_BROWSER_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({...devices['iPhone 12'], acceptDownloads: true});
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

test(engine + ' | eight rooms, progress, quizzes, archive and backup round-trip', {timeout: 60_000}, async t => {
  const {page, url} = await setup(t);
  await page.addInitScript(progress => {
    if (!localStorage.getItem('astra-v1')) localStorage.setItem('astra-v1', JSON.stringify(progress));
  }, legacy);
  assert.equal((await page.goto(url)).status(), 200);
  assert.deepEqual(await saved(page), legacy);
  assert.deepEqual(await page.evaluate(() => [questions.length, lessons.length]), [600, 28]);
  assert.equal(await page.locator('.room-grid button').count(), 8);
  assert.equal(await page.evaluate(() => innerWidth), 390);
  assert.ok(await page.locator('.hero').evaluate(img => img.complete && img.naturalWidth > 0));
  for (const [width, height] of [[320, 700], [390, 844], [844, 390], [1280, 900]]) {
    await page.setViewportSize({width, height});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({width: 390, height: 844});

  await room(page, 0);
  assert.equal(await label(page), 'Учебные модули');
  await page.locator('.panel').nth(1).getByRole('button', {name: 'Читать'}).tap();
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
  await page.locator('.catalog-questions summary').tap();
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
  await answerCurrent(page, false);
  await advance(page);
  await home(page);
  await room(page, 3);
  assert.match(await page.locator('#app').innerText(), /1 вопрос для повторения/);

  await home(page);
  await room(page, 6);
  assert.equal(await label(page), 'Паспорт астролога');
  assert.match(await page.locator('#app').innerText(), /Уроки: 2\/28/);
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
  assert.deepEqual(await saved(page), legacy);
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
  assert.equal(available.length, 7);
  assert.ok(available.includes(scope + 'apple-touch-icon.png'));
  await context.setOffline(true);
  await stop();
  await page.goto(url + '?offline=1');
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(await page.locator('.room-grid button').count(), 8);
  assert.ok(await page.locator('.hero').evaluate(img => img.complete && img.naturalWidth > 0));
  assert.ok(await page.evaluate(async () => (await fetch('astra-atlas.webp')).ok));
  await room(page, 1);
  await answerCurrent(page);
  const recorded = await saved(page);
  assert.equal(Object.keys(recorded.stats).length, 1);
  await page.goto(url + 'index.html?offline=2');
  assert.deepEqual(await saved(page), recorded);
});

test(engine + ' | prior worker waits for open windows and upgrades with progress intact', {timeout: 60_000}, async t => {
  const {context, page, origin, url, upgrade} = await setup(t, true);
  await page.goto(url);
  await waitForController(page);
  await page.evaluate(progress => localStorage.setItem('astra-v1', JSON.stringify(progress)), legacy);
  const second = await context.newPage();
  await second.goto(url);
  await waitForController(second);
  await second.evaluate(() => caches.open('astra-shell:https://example.invalid/sibling/:r14-0'));
  upgrade();
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
  assert.equal(await second.locator('link[rel=apple-touch-icon]').count(), 0);
  await page.close();

  const observer = await context.newPage();
  await observer.goto(origin + '/outside.html');
  assert.ok(await observer.evaluate(async app => !!(await navigator.serviceWorker.getRegistration(app)).waiting, url));
  await second.close();
  await observer.waitForFunction(async app => {
    const registration = await navigator.serviceWorker.getRegistration(app);
    return registration?.active?.state === 'activated' && !registration.waiting &&
      !(await caches.keys()).includes('astra-r13-7');
  }, url);
  await observer.goto(url);
  await waitForController(observer);
  assert.equal(await observer.locator('link[rel=apple-touch-icon]').getAttribute('sizes'), '180x180');
  assert.deepEqual(await saved(observer), legacy);
  assert.ok(await observer.evaluate(async () => (await caches.keys()).some(key => key.includes('sibling'))));
});
