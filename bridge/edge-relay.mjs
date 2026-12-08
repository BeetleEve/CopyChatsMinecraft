export function meetingKey(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    const rule = ['telemost.yandex.ru', 'telemost.yandex.com'].includes(url.hostname) ? /^\/j\/([A-Za-z0-9_-]+)\/?$/ : url.hostname === 'blatube.com' ? /^\/rooms\/([A-Za-z0-9_-]+)\/?$/ : null;
    return rule?.test(url.pathname) ? url.hostname + url.pathname.replace(/\/$/, '') : null;
  } catch { return null; }
}

export class EdgeRelay {
  constructor(queue) {
    this.queue = queue;
    this.enabled = false;
    this.url = '';
    this.generation = 0;
    this.lease = null;
    this.lastPoll = 0;
    this.status = 'расширение Edge ещё не подключено';
  }
  start(url) {
    if (!meetingKey(url)) throw new Error('Недопустимая ссылка Телемоста/BlaTube');
    this.enabled = true;
    this.url = url;
    this.generation++;
    this.lease = null;
    this.status = 'ожидание расширения и открытой вкладки Edge';
  }
  stop() { this.enabled = false; this.generation++; this.lease = null; this.status = 'выключен'; }
  poll(client, now = Date.now()) {
    this.lastPoll = now;
    const result = { enabled: this.enabled, url: this.url, generation: this.generation, item: null, pending: this.queue.items.some(x => x.target === 'telemost' && meetingKey(x.url) === meetingKey(this.url)) };
    if (!this.enabled) return result;
    if (this.lease && this.lease.until > now) return result;
    const next = this.queue.items.find(x => x.target === 'telemost' && meetingKey(x.url) === meetingKey(this.url));
    if (next) {
      this.lease = { id: next.id, client, generation: this.generation, until: now + 30000 };
      result.item = { id: next.id, text: next.text };
    }
    return result;
  }
  valid({ client, id, generation, url }, now = Date.now()) {
    return this.enabled && this.lease?.client === client && this.lease.id === id && this.lease.generation === generation
      && this.generation === generation && this.lease.until > now && meetingKey(url) === meetingKey(this.url);
  }
  ack(event, now = Date.now()) {
    if (!this.valid(event, now)) return false;
    if (event.error) {
      this.status = String(event.error).slice(0, 400);
      // Brief cooldown, then allow another attempt without removing the message.
      this.lease.until = now + 3000;
    } else {
      this.queue.remove(event.id);
      this.lease = null;
      this.status = 'работает через открытую вкладку Edge';
    }
    return true;
  }
  report(text) { this.status = String(text).slice(0, 400); }
  describe() {
    if (!this.enabled) return 'выключен';
    if (!this.lastPoll || Date.now() - this.lastPoll > 45000) return 'нет связи с расширением Edge; сообщения в очереди';
    return this.status;
  }
}
