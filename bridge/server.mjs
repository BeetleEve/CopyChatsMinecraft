import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DurableQueue } from './queue.mjs';
import { sendTelegram } from './telegram.mjs';
import { EdgeRelay, meetingKey } from './edge-relay.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const cfgPath = process.argv[2] || path.join(root, 'data', 'settings.json');
const config = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
if (!config.secret || config.secret.length < 20) throw new Error('Install.ps1 must create a local secret first');
const data = path.dirname(cfgPath);
const queue = new DurableQueue(path.join(data, 'outbox.json'));
const edge = new EdgeRelay(queue);
const state = { telegram: 'выключен', telemost: 'выключен' };
const enabled = { telegram: false, telemost: false };
let meetingUrl = '', generation = 0;
const limits = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function validMeeting(url) {
  return Boolean(meetingKey(url));
}
async function openTelegram() {
  if (!config.telegramBotToken || !config.telegramChatId) throw new Error('Настрой Telegram через Install.ps1: токен бота и /start');
  state.telegram = 'бот настроен; соединение проверяется при отправке';
}
async function sendBot(text) {
  await sendTelegram(config, text);
}
for (const target of ['telegram']) {
  (async () => {
    let failures = 0;
    while (true) {
      await sleep(500);
      if (!enabled[target] || Date.now() < (limits.get(target) || 0)) continue;
      const item = queue.items.find(x => x.target === target);
      if (!item) continue;
      const epoch = generation;
      try {
        await sendBot(item.text);
        if (epoch === generation) { queue.remove(item.id); state[target] = 'работает'; }
        failures = 0;
        limits.set(target, Date.now() + 1100);
      } catch (e) {
        state[target] = String(e.message).replaceAll(config.telegramBotToken || '\0', '[token]');
        limits.set(target, Date.now() + Math.max((e.retryAfter || 0) * 1000, Math.min(60000, 2000 * 2 ** Math.min(failures++, 5))));
        console.error(new Date().toISOString(), target, state[target]);
      }
    }
  })().catch(e => { console.error(e); process.exit(1); });
}

const server = http.createServer(async (req, res) => {
  const reply = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (req.url === '/health' && req.method === 'GET') return reply(200, 'chatbridge');
  const edgeRoute = ['/edge/poll', '/edge/check', '/edge/ack', '/edge/report'].includes(req.url);
  if ((req.url !== '/event' && !edgeRoute) || req.method !== 'POST') return reply(404, 'Not found');
  if (req.headers.authorization !== `Bearer ${config.secret}`) return reply(403, 'Forbidden');
  let body = '';
  try {
    for await (const chunk of req) { body += chunk; if (body.length > 32768) return reply(413, 'Too large'); }
    const event = JSON.parse(body);
    if (edgeRoute) {
      if (typeof event.client !== 'string' || event.client.length > 100) return reply(400, 'Invalid client');
      if (req.url === '/edge/poll') return reply(200, JSON.stringify(edge.poll(event.client)));
      if (req.url === '/edge/check') return reply(200, JSON.stringify({ valid: edge.valid(event) }));
      if (req.url === '/edge/ack') return reply(200, JSON.stringify({ accepted: edge.ack(event) }));
      edge.report(event.text);
      return reply(200, JSON.stringify({ ok: true }));
    }
    if (event.action === 'stop') {
      edge.stop();
      generation++; enabled.telegram = enabled.telemost = false; queue.clear();
      state.telegram = state.telemost = 'выключен';
      return reply(200, 'Остановлено. Очередь очищена. Уже отправленный сетевой запрос отменить невозможно.');
    }
    if (event.action === 'start') {
      if (!['telegram', 'telemost'].includes(event.target)) return reply(400, 'Invalid target');
      if (event.target === 'telemost' && !validMeeting(event.url)) return reply(400, 'Invalid URL');
      if (event.target === 'telemost') {
        try { edge.start(event.url); } catch (e) { return reply(409, e.message); }
        meetingUrl = event.url;
      }
      enabled[event.target] = true;
      state[event.target] = 'запускается';
      const work = event.target === 'telegram' ? openTelegram() : Promise.resolve();
      work.catch(e => { state[event.target] = e.message; console.error(e.message); });
      return reply(200, 'Запуск принят. !статус покажет готовность и ошибки.');
    }
    if (event.action === 'message') {
      if (typeof event.text !== 'string' || !/^[BS]: /.test(event.text) || event.text.length > 16000) return reply(400, 'Invalid message');
      if (event.telemost === true && event.url && !validMeeting(event.url)) return reply(400, 'Invalid room URL');
      for (const target of ['telegram', 'telemost']) {
        if (event[target] === true && enabled[target]) {
          for (let i = 0; i < event.text.length; i += 4000) queue.add({ id: crypto.randomUUID(), target, text: event.text.slice(i, i + 4000), ...(target === 'telemost' ? { url: event.url || meetingUrl } : {}), created: Date.now() });
        }
      }
      return reply(200, 'queued');
    }
    if (event.action === 'status') return reply(200, `Telegram: ${state.telegram}; чат Edge: ${edge.describe()}; ссылка: ${edge.url}; очередь: ${queue.items.length}`);
    return reply(400, 'Invalid action');
  } catch (e) { return reply(500, e.message); }
});
server.on('error', e => { console.error(e.message); process.exit(1); });
server.listen(config.port || 28761, '127.0.0.1', () => console.log('Chat Bridge ready on loopback; queue:', queue.items.length));
