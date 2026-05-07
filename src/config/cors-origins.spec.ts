import { allowedOrigins } from './cors-origins';

describe('allowedOrigins', () => {
  it('lists FRONTEND_URL and LOCAL_FRONTEND_URL', () => {
    expect(
      allowedOrigins({
        FRONTEND_URL: 'https://app.example.com',
        LOCAL_FRONTEND_URL: 'http://localhost:3000',
      }),
    ).toEqual(['https://app.example.com', 'http://localhost:3000']);
  });

  it('skips unset values', () => {
    expect(allowedOrigins({ FRONTEND_URL: 'https://app.example.com' })).toEqual(
      ['https://app.example.com'],
    );
  });

  it('falls back to localhost:5173 when nothing is set', () => {
    expect(allowedOrigins({})).toEqual(['http://localhost:5173']);
  });

  it('reads process.env when called without an argument', () => {
    const saved = { ...process.env };
    process.env.FRONTEND_URL = 'https://late.example.com';
    delete process.env.LOCAL_FRONTEND_URL;
    try {
      expect(allowedOrigins()).toEqual(['https://late.example.com']);
    } finally {
      process.env.FRONTEND_URL = saved.FRONTEND_URL;
      if (saved.FRONTEND_URL === undefined) delete process.env.FRONTEND_URL;
      if (saved.LOCAL_FRONTEND_URL !== undefined)
        process.env.LOCAL_FRONTEND_URL = saved.LOCAL_FRONTEND_URL;
    }
  });
});
