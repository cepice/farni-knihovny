const WINDOW_KEY = 'login-failures';
const MAX_FAILURES = 8;
const WINDOW_MS = 10 * 60 * 1000;

export class IntakeLoginRateLimiter {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    const passwordMatches = (await request.text()) === '1';
    const retryAfter = await this.storage.transaction(async storage => {
      const now = Date.now();
      const saved = await storage.get(WINDOW_KEY);
      const window = saved?.expiresAt > now ? saved : { failures: 0, expiresAt: now + WINDOW_MS };

      if (window.failures >= MAX_FAILURES) return Math.ceil((window.expiresAt - now) / 1000);
      if (passwordMatches) {
        if (saved) await storage.delete(WINDOW_KEY);
      } else {
        await storage.put(WINDOW_KEY, { ...window, failures: window.failures + 1 });
        if (window.failures === 0) await storage.setAlarm(window.expiresAt);
      }
      return 0;
    });

    return retryAfter
      ? new Response(null, { status: 429, headers: { 'Retry-After': String(retryAfter) } })
      : new Response(null, { status: 204 });
  }

  async alarm() {
    await this.storage.transaction(async storage => {
      const window = await storage.get(WINDOW_KEY);
      if (window?.expiresAt > Date.now()) await storage.setAlarm(window.expiresAt);
      else if (window) await storage.delete(WINDOW_KEY);
    });
  }
}
