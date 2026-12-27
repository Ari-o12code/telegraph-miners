// Small per-instance cache. Failed lookups are never stored. Requests don't wait
// on each other's lookups, so one dropped request can't hold up the next.
export class TtlCache {
  constructor({ maxEntries = 500, now = Date.now } = {}) {
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = new Map();
  }

  async get(key, ttlMs, load) {
    const hit = this.entries.get(key);
    if (hit && hit.expires > this.now()) return hit.value;
    const value = await load();
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + (typeof ttlMs === "function" ? ttlMs(value) : ttlMs) });
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value);
    return value;
  }
}
