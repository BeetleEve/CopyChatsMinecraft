import fs from 'node:fs';
import path from 'node:path';

export class DurableQueue {
  constructor(file) {
    this.file = file;
    this.items = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    if (!Array.isArray(this.items)) throw new Error('Queue is damaged');
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.items), { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
  }
  add(item) {
    if (this.items.length >= 10000) throw new Error('Очередь заполнена (10000). Освободи её через !стоп.');
    this.items.push(item);
    try { this.save(); } catch (e) { this.items.pop(); throw e; }
  }
  remove(id) { this.items = this.items.filter(x => x.id !== id); this.save(); }
  clear() { this.items = []; this.save(); }
}
