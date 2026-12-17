// 评论存储：单个 JSON 文件，写入时先写临时文件再原子替换
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';

export class Store {
  constructor(file) {
    this.file = file;
    this.comments = [];
    this.nextId = 1;
    this.queue = Promise.resolve();
  }

  async load() {
    try {
      const raw = await readFile(this.file, 'utf8');
      const data = JSON.parse(raw);
      this.comments = Array.isArray(data.comments) ? data.comments : [];
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.comments = [];
    }
    const maxId = this.comments.reduce((m, c) => Math.max(m, Number(c.id) || 0), 0);
    this.nextId = Math.max(Number(this.nextId) || 1, maxId + 1);
  }

  listByPost(post, limit) {
    return this.comments
      .filter((c) => c.post === post)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }

  listRecent(limit) {
    return [...this.comments].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  async add(item) {
    const comment = { id: this.nextId++, ...item };
    this.comments.push(comment);
    await this.save();
    return comment;
  }

  async remove(id) {
    const index = this.comments.findIndex((c) => c.id === id);
    if (index === -1) return false;
    this.comments.splice(index, 1);
    await this.save();
    return true;
  }

  save() {
    const payload = JSON.stringify({ version: 1, nextId: this.nextId, comments: this.comments }, null, 2);
    const run = this.queue.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      await writeFile(tmp, payload, 'utf8');
      await rename(tmp, this.file);
    });
    this.queue = run.catch(() => {});
    return run;
  }
}
