import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';

test('Edge content script sends through the observed ProseMirror editor and preserves user drafts', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://telemost.yandex.ru/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">
      <div class="ProseMirror" contenteditable="true"><p><span class="md-placeholder">Сообщение…</span></p></div>
      <div role="button" aria-label="Отправить сообщение" data-test-tag="compose-submit">Отправить</div>
      <div id="sent"></div>` }));
    await page.goto('https://telemost.yandex.ru/j/123?skip_app=1');
    await page.evaluate(() => {
      window.chrome = { runtime: {
        onMessage: { addListener(fn) { window.relayListener = fn; } },
        sendMessage: async message => message.type === 'check' ? { valid: window.allowed !== false } : { ok: true }
      } };
      document.querySelector('[data-test-tag="compose-submit"]').onclick = () => {
        const editor = document.querySelector('.ProseMirror');
        document.querySelector('#sent').textContent += editor.innerText;
        window.sentCount = (window.sentCount || 0) + 1;
        editor.innerHTML = '<p><span class="md-placeholder">Сообщение…</span></p>';
      };
    });
    await page.addScriptTag({ content: fs.readFileSync(new URL('../edge-extension/rooms.js', import.meta.url), 'utf8') });
    await page.addScriptTag({ content: fs.readFileSync(new URL('../edge-extension/content.js', import.meta.url), 'utf8') });
    const relay = id => page.evaluate(id => new Promise(resolve => window.relayListener({
      type: 'relay', item: { id, text: 'S: привет <b>текст</b>' }, generation: 1, url: 'https://telemost.yandex.ru/j/123'
    }, {}, resolve)), id);
    assert.deepEqual(await relay('1'), { ok: true });
    assert.equal(await page.locator('#sent').innerText(), 'S: привет <b>текст</b>');
    assert.deepEqual(await relay('1'), { ok: true });
    assert.equal(await page.evaluate(() => window.sentCount), 1);
    await page.locator('.ProseMirror').fill('Мой черновик');
    assert.match((await relay('2')).error, /черновик/);
    assert.equal(await page.locator('.ProseMirror').innerText(), 'Мой черновик');
    await page.locator('.ProseMirror').fill('');
    await page.evaluate(() => { window.allowed = false; });
    assert.match((await relay('3')).error, /остановлена/);
    assert.equal(await page.evaluate(() => window.sentCount), 1);
  } finally { await browser.close(); }
});

test('BlaTube textarea sends through its chat button, updates input binding and rejects another room', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://blatube.com/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">
      <input placeholder="Ссылка или поиск">
      <textarea class="RoomChatPanel__input" placeholder="Напишите сообщение"></textarea>
      <button class="RoomChatPanel__send" type="submit" title="Отправить">send</button><div id="sent"></div>` }));
    await page.goto('https://blatube.com/rooms/room123');
    await page.evaluate(() => {
      window.chrome = { runtime: {
        onMessage: { addListener(fn) { window.relayListener = fn; } },
        sendMessage: async message => message.type === 'check' ? { valid: window.allowed !== false } : { ok: true }
      } };
      const editor = document.querySelector('textarea');
      editor.oninput = () => { window.model = editor.value; };
      document.querySelector('button').onclick = () => {
        document.querySelector('#sent').textContent = window.model;
        window.sentCount = (window.sentCount || 0) + 1;
        editor.value = '';
      };
    });
    for (const script of ['rooms.js', 'content.js']) await page.addScriptTag({ content: fs.readFileSync(new URL('../edge-extension/' + script, import.meta.url), 'utf8') });
    const relay = (id, url = 'https://blatube.com/rooms/room123') => page.evaluate(({ id, url }) => new Promise(resolve => window.relayListener({
      type: 'relay', item: { id, text: 'B: Привет из Minecraft 😀' }, generation: 1, url
    }, {}, resolve)), { id, url });
    assert.deepEqual(await relay('b1'), { ok: true });
    assert.equal(await page.locator('#sent').innerText(), 'B: Привет из Minecraft 😀');
    assert.equal(await page.locator('input').inputValue(), '');
    assert.match((await relay('b2', 'https://blatube.com/rooms/another')).error, /другая комната/);
    await page.locator('textarea').fill('черновик');
    assert.match((await relay('b3')).error, /черновик/);
    assert.equal(await page.locator('textarea').inputValue(), 'черновик');
    await page.locator('textarea').fill('');
    await page.evaluate(() => { window.allowed = false; });
    assert.match((await relay('b4')).error, /остановлена/);
    assert.equal(await page.evaluate(() => window.sentCount), 1);
  } finally { await browser.close(); }
});
