import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendTelegram } from './telegram.mjs';

const config = { telegramBotToken: '123:fake', telegramChatId: '456' };
test('Telegram sends literal Unicode text to the configured destination without parse_mode', async () => {
  await sendTelegram(config, 'S: привет <b>текст</b>', async (url, options) => {
    assert.equal(url, 'https://api.telegram.org/bot123:fake/sendMessage');
    assert.deepEqual(JSON.parse(options.body), { chat_id: '456', text: 'S: привет <b>текст</b>' });
    return { ok: true, json: async () => ({ ok: true }) };
  });
});
test('Telegram rate limit preserves retry_after for the queue', async () => {
  await assert.rejects(sendTelegram(config, 'B: hi', async () => ({
    ok: false, status: 429, json: async () => ({ ok: false, description: 'Too many requests', parameters: { retry_after: 12 } })
  })), error => error.retryAfter === 12);
});
test('network failures and forbidden destination remain failures for retry', async () => {
  await assert.rejects(sendTelegram(config, 'B: hi', async () => { throw new Error('offline'); }), /offline/);
  await assert.rejects(sendTelegram(config, 'B: hi', async () => ({ ok: false, status: 403, json: async () => ({ ok: false, description: 'Forbidden' }) })), /Forbidden/);
});
