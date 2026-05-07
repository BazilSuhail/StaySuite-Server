import { LoginThrottle, loginThrottleKey } from './login-throttle';

describe('LoginThrottle', () => {
  const windowMs = 1000;
  let now: number;
  let throttle: LoginThrottle;

  beforeEach(() => {
    now = 0;
    throttle = new LoginThrottle({ maxAttempts: 3, windowMs, now: () => now });
  });

  it('allows up to maxAttempts failures, then blocks', () => {
    for (let i = 0; i < 3; i++) {
      expect(throttle.check('a')).toBe(true);
      throttle.recordFailure('a');
    }
    expect(throttle.check('a')).toBe(false);
  });

  it('tracks blocks per key', () => {
    for (let i = 0; i < 3; i++) throttle.recordFailure('a');
    expect(throttle.check('a')).toBe(false);
    expect(throttle.check('b')).toBe(true);
  });

  it('allows again once the window expires', () => {
    for (let i = 0; i < 3; i++) throttle.recordFailure('a');
    expect(throttle.check('a')).toBe(false);
    now = windowMs - 1;
    expect(throttle.check('a')).toBe(false);
    now = windowMs;
    expect(throttle.check('a')).toBe(true);
  });

  it('reset clears a key', () => {
    for (let i = 0; i < 3; i++) throttle.recordFailure('a');
    throttle.reset('a');
    expect(throttle.check('a')).toBe(true);
  });

  it('prunes expired entries so memory does not grow', () => {
    throttle.recordFailure('a');
    throttle.recordFailure('b');
    now = windowMs;
    throttle.check('c');
    // Internal state is inspected to confirm expired keys were dropped.
    expect(
      (throttle as unknown as { failures: Map<string, number[]> }).failures
        .size,
    ).toBe(0);
  });

  it('clear removes every key', () => {
    throttle.recordFailure('a');
    throttle.recordFailure('b');
    throttle.clear();
    expect(
      (throttle as unknown as { failures: Map<string, number[]> }).failures
        .size,
    ).toBe(0);
  });
});

describe('loginThrottleKey', () => {
  it('normalises email and combines it with the IP', () => {
    expect(loginThrottleKey('  User@Example.COM ', '1.2.3.4')).toBe(
      'user@example.com|1.2.3.4',
    );
    expect(loginThrottleKey(undefined, undefined)).toBe('|');
  });
});
