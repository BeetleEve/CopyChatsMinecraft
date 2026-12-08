import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EdgeRelay, meetingKey } from './edge-relay.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

const url = 'https://telemost.yandex.ru/j/123';
test('extension and helper agree on supported room URLs and reject lookalike domains', () => {
  const context = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(new URL('../edge-extension/rooms.js', import.meta.url), 'utf8'), context);
  for (const candidate of [url, url + '?skip_app=1', 'https://blatube.com/rooms/room123', 'https://blatube.com/rooms/room123/?a=1', 'https://blatube.com.evil.org/rooms/room123', 'https://evil@blatube.com/rooms/room123', 'http://blatube.com/rooms/a', 'https://blatube.com/rooms/a/b']) {
    assert.equal(context.ChatBridgeRooms.key(candidate), meetingKey(candidate));
  }
  assert.equal(meetingKey('https://blatube.com/rooms/room123'), 'blatube.com/rooms/room123');
});
function fixture() {
  const queue = { items: [{ id: 'one', target: 'telemost', text: 'S: привет', url }], remove(id) { this.items = this.items.filter(x => x.id !== id); } };
  return { queue, edge: new EdgeRelay(queue) };
}
test('Edge matches an existing meeting tab despite skip_app query parameters', () => {
  assert.equal(meetingKey(url), meetingKey(url + '?skip_app=1'));
  assert.equal(meetingKey('https://telemost.yandex.ru.evil.org/j/123'), null);
  assert.equal(meetingKey('https://telemost.yandex.ru/j/123/other'), null);
});
test('only one extension can lease a message; ack must match meeting and generation', () => {
  const { queue, edge } = fixture();
  edge.start(url);
  const job = edge.poll('client', 100);
  assert.equal(job.item.id, 'one');
  assert.equal(edge.poll('another', 101).item, null);
  const event = { client: 'client', id: 'one', url: url + '?skip_app=1', generation: job.generation };
  assert.equal(edge.valid(event, 102), true);
  assert.equal(edge.valid({ ...event, url: 'https://telemost.yandex.ru/j/999' }, 102), false);
  assert.equal(edge.ack(event, 103), true);
  assert.equal(queue.items.length, 0);
});
test('stop invalidates in-flight browser work and errors retain messages for retry', () => {
  const { queue, edge } = fixture();
  edge.start(url);
  const job = edge.poll('client', 100);
  const event = { client: 'client', id: 'one', url, generation: job.generation };
  assert.equal(edge.ack({ ...event, error: 'Черновик' }, 101), true);
  assert.equal(queue.items.length, 1);
  assert.equal(edge.poll('client', 200).item, null);
  assert.equal(edge.poll('client', 4000).item.id, 'one');
  edge.stop();
  assert.equal(edge.valid(event, 4001), false);
  assert.equal(edge.ack(event, 4001), false);
});
test('switching to BlaTube keeps old messages bound to Telemost and invalidates old work', () => {
  const { queue, edge } = fixture();
  edge.start(url);
  const old = edge.poll('client', 100);
  const blatube = 'https://blatube.com/rooms/room123';
  edge.start(blatube);
  assert.equal(edge.valid({ client: 'client', id: old.item.id, generation: old.generation, url }, 101), false);
  assert.equal(edge.poll('client', 102).item, null);
  queue.items.push({ id: 'two', target: 'telemost', text: 'B: BlaTube', url: blatube });
  const next = edge.poll('client', 103);
  assert.equal(next.item.id, 'two');
  assert.equal(edge.ack({ client: 'client', id: 'two', generation: next.generation, url: blatube }, 104), true);
  assert.deepEqual(queue.items.map(x => x.id), ['one']);
  edge.start(url);
  assert.equal(edge.poll('client', 105).item.id, 'one');
});
