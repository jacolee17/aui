/**
 * Lightweight bounded in-memory TTL cache with concurrent in-flight promise deduplication.
 * Prevents redundant external API & image search calls when 5 hardware platforms
 * run concurrently on the same prompt or user iterates rapidly.
 */
export class TtlDedupeCache<T> {
  private readonly store = new Map<string, { expiresAt: number; value: T }>();
  private readonly inFlight = new Map<string, Promise<T>>();

  constructor(
    private readonly defaultTtlMs: number,
    private readonly maxEntries = 256,
  ) {}

  get(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      expiresAt: Date.now() + ttlMs,
      value,
    });
  }

  async getOrCompute(
    key: string,
    compute: () => Promise<T>,
    options?: {
      ttlMs?: number;
      bypass?: boolean;
      shouldCache?: (value: T) => boolean;
    },
  ): Promise<T> {
    if (options?.bypass) {
      return compute();
    }

    const cached = this.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const promise = compute()
      .then((value) => {
        if (!options?.shouldCache || options.shouldCache(value)) {
          this.set(key, value, options?.ttlMs);
        }
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  clear(): void {
    this.store.clear();
    this.inFlight.clear();
  }
}
