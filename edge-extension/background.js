importScripts('rooms.js', 'config.js');
const config = self.CHATBRIDGE;
const client = crypto.randomUUID();
let busy = false;
const patterns = ['https://telemost.yandex.ru/j/*', 'https://telemost.yandex.com/j/*', 'https://blatube.com/rooms/*'];

const key = ChatBridgeRooms.key;
async function api(route, event) {
  const response = await fetch(config.endpoint + route, {
    method: 'POST', headers: { Authorization: 'Bearer ' + config.secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...event, client }), signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw new Error('Локальный мост: HTTP ' + response.status);
  return response.json();
}
async function badge(text, color) {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
}
async function inject(tabs) {
  for (const tab of tabs) {
    if (!key(tab.url)) continue;
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['rooms.js', 'content.js'] }); } catch {}
  }
}
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const work = await api('/edge/poll', {});
    if (!work.enabled) { await badge('', '#666666'); return; }
    const tabs = (await chrome.tabs.query({ url: patterns })).filter(tab => key(tab.url) === key(work.url));
    if (!tabs.length) {
      const error = 'В Edge нет открытой вкладки Телемоста/BlaTube по ссылке Minecraft';
      if (work.item) await api('/edge/ack', { ...work.item, generation: work.generation, url: work.url, error });
      else await api('/edge/report', { text: error });
      await badge('!', '#b45309'); return;
    }
    if (!work.item) {
      if (!work.pending) await api('/edge/report', { text: 'вкладка Edge найдена; готов к пересылке' });
      await badge(work.pending ? '…' : 'ON', '#15803d'); return;
    }
    // Only the tab whose meeting ID matches the Minecraft link is allowed to receive a message.
    const tab = tabs.sort((a, b) => a.id - b.id)[0];
    await inject([tab]);
    let result;
    try { result = await chrome.tabs.sendMessage(tab.id, { type: 'relay', item: work.item, generation: work.generation, url: work.url }); }
    catch { result = { error: 'Расширение не подключилось к вкладке; обнови расширение на edge://extensions' }; }
    if (result?.ok !== true && !result?.error) result = { error: 'Вкладка не подтвердила отправку; сообщение осталось в очереди' };
    await api('/edge/ack', { id: work.item.id, generation: work.generation, url: tab.url, ...(result?.error ? { error: result.error } : {}) });
    await badge(result?.error ? '!' : 'ON', result?.error ? '#b45309' : '#15803d');
  } catch { await badge('OFF', '#666666'); }
  finally { busy = false; }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!key(sender.url)) return false;
  if (message.type === 'tick') { tick(); respond({ ok: true }); return false; }
  if (message.type === 'check') {
    api('/edge/check', { id: message.id, generation: message.generation, url: sender.url }).then(respond, () => respond({ valid: false }));
    return true;
  }
});
chrome.alarms.create('relay', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => tick());
chrome.action.onClicked.addListener(() => tick());
async function boot() { await inject(await chrome.tabs.query({ url: patterns })); await tick(); }
chrome.runtime.onInstalled.addListener(boot);
chrome.runtime.onStartup.addListener(boot);
boot();
