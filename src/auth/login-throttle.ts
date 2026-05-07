export interface LoginThrottleOptions {
  maxAttempts?: number;
  windowMs?: number;
  now?: () => number;
}

// Env is read here, not at module load, because dotenv runs after imports.
function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Keyed by normalised email plus client IP, so one IP cannot lock out other IPs for the same account.
export function loginThrottleKey(
  email: unknown,
  ip: string | undefined,
): string {
  const normalised =
    typeof email === 'string' ? email.trim().toLowerCase() : '';
  return `${normalised}|${ip ?? ''}`;
}

// In-memory only: counts reset on restart and are not shared between instances.
export class LoginThrottle {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly failures = new Map<string, number[]>();

  constructor(options: LoginThrottleOptions = {}) {
    this.maxAttempts =
      options.maxAttempts ?? positiveInt(process.env.LOGIN_MAX_ATTEMPTS, 5);
    this.windowMs =
      options.windowMs ??
      positiveInt(process.env.LOGIN_WINDOW_MS, 15 * 60 * 1000);
    this.now = options.now ?? Date.now;
  }

  // True if the key may still attempt a login.
  check(key: string): boolean {
    this.prune();
    return (this.failures.get(key)?.length ?? 0) < this.maxAttempts;
  }

  recordFailure(key: string): void {
    this.prune();
    const times = this.failures.get(key) ?? [];
    times.push(this.now());
    this.failures.set(key, times);
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  clear(): void {
    this.failures.clear();
  }

  // Drops expired failure times and empty keys so memory stays bounded by active windows.
  private prune(): void {
    const cutoff = this.now() - this.windowMs;
    for (const [key, times] of this.failures) {
      const fresh = times.filter((t) => t > cutoff);
      if (fresh.length) this.failures.set(key, fresh);
      else this.failures.delete(key);
    }
  }
}
