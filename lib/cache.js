// Small per-instance cache. Failed lookups are never stored.
export class TtlCache {
  constructor({ maxEntries = 500, now = Date.now } = {}) {
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = new Map();
    this.pending = new Map();
  }

  async get(key, ttlMs, load) {
    const hit = this.entries.get(key);
    if (hit && hit.expires > this.now()) return hit.value;
    if (this.pending.has(key)) return this.pending.get(key);
    const work = (async () => {
      try {
        const value = await load();
        this.entries.delete(key);
        this.entries.set(key, { value, expires: this.now() + (typeof ttlMs === "function" ? ttlMs(value) : ttlMs) });
        while (this.entries.size > this.maxEntries) {
          this.entries.delete(this.entries.keys().next().value);
        }
        return value;
      } finally {
        this.pending.delete(key);
      }
    })();
    this.pending.set(key, work);
    return work;
  }
}
