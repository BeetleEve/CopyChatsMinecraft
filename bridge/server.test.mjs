import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import net from 'node:net';

test('local protocol checks authorization, persists undelivered messages, reports failure and stops', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcbridge-api-'));
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const secret = 'test-secret-with-more-than-20-characters';
  const settings = path.join(dir, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ secret, port }));
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url)), settings], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let logs = '';
  child.stdout.on('data', d => logs += d);
  child.stderr.on('data', d => logs += d);
  const url = `http://127.0.0.1:${port}`;
  const event = async (value, auth = secret) => fetch(url + '/event', {
    method: 'POST', headers: { Authorization: 'Bearer ' + auth }, body: JSON.stringify(value)
  });
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(url + '/health')).ok) { ready = true; break; } } catch {}
      await new Promise(r => setTimeout(r, 50));
    }
    assert.ok(ready, logs);
    assert.equal((await event({ action: 'stop' }, 'wrong')).status, 403);
    assert.equal((await event({ action: 'start', target: 'other' })).status, 400);
    assert.equal((await event({ action: 'start', target: 'telemost', url: 'https://evil.org/j/123' })).status, 400);
    assert.equal((await event({ action: 'start', target: 'telegram' })).status, 200);
    assert.equal((await event({ action: 'message', telegram: true, text: 'S: привет' })).status, 200);
    await new Promise(r => setTimeout(r, 700));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'outbox.json'))).length, 1);
    const status = await (await event({ action: 'status' })).text();
    assert.match(status, /Настрой|Не настроен/);
    assert.match(status, /очередь: 1/);
    assert.equal((await event({ action: 'stop' })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'outbox.json'))), []);
    assert.match(await (await event({ action: 'status' })).text(), /выключен/);
    const meeting = 'https://telemost.yandex.ru/j/123';
    assert.equal((await event({ action: 'start', target: 'telemost', url: meeting })).status, 200);
    await event({ action: 'message', telemost: true, text: 'S: проверка Edge' });
    const edgeRequest = async (route, value) => (await fetch(url + route, {
      method: 'POST', headers: { Authorization: 'Bearer ' + secret }, body: JSON.stringify({ client: 'fixture', ...value })
    })).json();
    const job = await edgeRequest('/edge/poll', {});
    assert.equal(job.item.text, 'S: проверка Edge');
    const ack = { id: job.item.id, generation: job.generation, url: meeting + '?skip_app=1' };
    assert.equal((await edgeRequest('/edge/check', ack)).valid, true);
    assert.equal((await edgeRequest('/edge/ack', { ...ack, url: 'https://telemost.yandex.ru/j/999' })).accepted, false);
    assert.equal((await edgeRequest('/edge/ack', ack)).accepted, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'outbox.json'))).length, 0);
    const blatube = 'https://blatube.com/rooms/room123';
    assert.equal((await event({ action: 'start', target: 'telemost', url: blatube })).status, 200);
    await event({ action: 'message', telemost: true, url: blatube, text: 'B: BlaTube' });
    const blaJob = await edgeRequest('/edge/poll', {});
    assert.equal(blaJob.url, blatube);
    assert.equal(blaJob.item.text, 'B: BlaTube');
    const blaAck = { id: blaJob.item.id, generation: blaJob.generation, url: blatube };
    assert.equal((await edgeRequest('/edge/check', { ...blaAck, url: meeting })).valid, false);
    assert.equal((await edgeRequest('/edge/ack', blaAck)).accepted, true);
    await event({ action: 'stop' });
    assert.equal((await edgeRequest('/edge/check', ack)).valid, false);
  } finally {
    child.kill();
    await once(child, 'exit');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
