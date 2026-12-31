import path from 'node:path';
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';

/**
 * Keep one cache directory within its quotas: expired files go first, then
 * the oldest, until both quotas hold. Other extensions are left alone.
 *
 * @param {object} options
 * @param {string|null} options.dir Null does nothing.
 * @param {string} [options.extension]
 * @param {number} [options.ttlMs] Infinity removes by quota only.
 * @param {number} options.maxEntries
 * @param {number} options.maxBytes
 * @param {() => number} [options.now]
 */
export function createDiskPruner({
  dir,
  extension = '.json',
  ttlMs = Infinity,
  maxEntries,
  maxBytes,
  now = () => Date.now(),
}) {
  let pruning = null;
  let prunePending = false;

  async function pass() {
    if (!dir) return;
    let names;
    try {
      names = (await fsp.readdir(dir)).filter((name) =>
        name.endsWith(extension),
      );
    } catch {
      return;
    }
    const files = [];
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        const stat = await fsp.stat(file);
        files.push({ file, size: stat.size, mtime: stat.mtimeMs });
      } catch {
        /* removed meanwhile */
      }
    }
    const cutoff = now() - ttlMs;
    const keep = [];
    for (const entry of files) {
      if (entry.mtime < cutoff) await fsp.rm(entry.file, { force: true });
      else keep.push(entry);
    }
    keep.sort((a, b) => a.mtime - b.mtime);
    let bytes = keep.reduce((sum, entry) => sum + entry.size, 0);
    while (keep.length && (keep.length > maxEntries || bytes > maxBytes)) {
      const oldest = keep.shift();
      bytes -= oldest.size;
      await fsp.rm(oldest.file, { force: true });
    }
  }

  /** Run one prune at a time; a request during a prune schedules one more. */
  function schedule() {
    if (pruning) {
      prunePending = true;
      return pruning;
    }
    pruning = pass()
      .catch(() => {})
      .finally(() => {
        pruning = null;
        if (prunePending) {
          prunePending = false;
          schedule();
        }
      });
    return pruning;
  }

  return {
    schedule,
    /** Run a prune and wait until no pass is running or queued. */
    async prune() {
      schedule();
      while (pruning) await pruning;
    },
  };
}

/** Evict a Map's oldest entries until its count and total bytes both fit. */
export function trimMemoryCache(map, { maxEntries, maxBytes, sizeOf }) {
  let bytes = 0;
  for (const entry of map.values()) bytes += sizeOf(entry);
  for (const [key, entry] of map) {
    if (map.size <= maxEntries && bytes <= maxBytes) return;
    bytes -= sizeOf(entry);
    map.delete(key);
  }
}

/**
 * A bounded two-level cache for JSON answers: memory (entry count) and disk
 * (entry count, total bytes, age). Every memory insertion goes through one
 * function, so a disk hit is bounded like a fresh answer; disk writes are
 * followed by a prune that removes expired files first, then the oldest,
 * until both quotas hold.
 *
 * @param {object} options
 * @param {string|null} options.dir Disk directory; null keeps memory only.
 * @param {number} options.ttlMs Age past which an entry is not served.
 * @param {number} [options.maxMemoryEntries]
 * @param {number} [options.maxDiskEntries]
 * @param {number} [options.maxDiskBytes]
 * @param {() => number} [options.now]
 */
export function createBoundedCache({
  dir,
  ttlMs,
  maxMemoryEntries = 60,
  maxDiskEntries = 400,
  maxDiskBytes = 256 * 1024 * 1024,
  now = () => Date.now(),
}) {
  const memory = new Map();

  const fileFor = (key) =>
    path.join(dir, `${createHash('sha1').update(key).digest('hex')}.json`);

  function remember(key, entry) {
    memory.delete(key);
    memory.set(key, entry);
    while (memory.size > maxMemoryEntries)
      memory.delete(memory.keys().next().value);
  }

  const pruner = createDiskPruner({
    dir,
    ttlMs,
    maxEntries: maxDiskEntries,
    maxBytes: maxDiskBytes,
    now,
  });

  return {
    /** The cached value, or undefined. A disk hit is re-inserted into memory. */
    async get(key) {
      const held = memory.get(key);
      if (held && now() - held.cachedAt <= ttlMs) return held.value;
      if (held) memory.delete(key);
      if (!dir) return undefined;
      try {
        const entry = JSON.parse(await fsp.readFile(fileFor(key), 'utf8'));
        if (!Number.isFinite(entry?.cachedAt) || now() - entry.cachedAt > ttlMs)
          return undefined;
        remember(key, entry);
        return entry.value;
      } catch {
        return undefined;
      }
    },
    /** Store a value in memory and, when a directory is set, on disk. */
    async set(key, value) {
      const entry = { value, cachedAt: now() };
      remember(key, entry);
      if (!dir) return;
      try {
        await fsp.mkdir(dir, { recursive: true });
        await fsp.writeFile(fileFor(key), JSON.stringify(entry));
      } catch {
        return;
      }
      // In the background: an answer never waits on a 400-file directory scan.
      // `prune()` returns the pending pass for callers that need it done.
      pruner.schedule();
    },
    /** Run a prune and wait until no pass is running or queued. */
    prune: pruner.prune,
    get memorySize() {
      return memory.size;
    },
  };
}
