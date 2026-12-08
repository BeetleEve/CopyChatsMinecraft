import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DurableQueue } from './queue.mjs';

test('outbox survives restart, acknowledges one target and clears on stop', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcbridge-'));
  try {
    const file = path.join(dir, 'outbox.json');
    let q = new DurableQueue(file);
    q.add({ id: '1', target: 'telegram', text: 'S: привет' });
    q.add({ id: '2', target: 'telemost', text: 'S: привет' });
    q = new DurableQueue(file);
    assert.equal(q.items.length, 2);
    q.remove('1');
    assert.deepEqual(new DurableQueue(file).items.map(x => x.target), ['telemost']);
    q.clear();
    assert.equal(new DurableQueue(file).items.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('damaged outbox is reported instead of silently discarded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcbridge-'));
  try {
    const file = path.join(dir, 'outbox.json');
    fs.writeFileSync(file, '{broken');
    assert.throws(() => new DurableQueue(file));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
