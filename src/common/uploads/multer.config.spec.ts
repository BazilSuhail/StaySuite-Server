import { multerConfig } from './multer.config';

describe('upload filter', () => {
  const run = (mimetype: string) =>
    new Promise<{ err: any; ok: boolean }>((resolve) =>
      (multerConfig as any).fileFilter(
        {},
        { mimetype },
        (err: any, ok: boolean) => resolve({ err, ok }),
      ),
    );

  it('accepts image MIME types', async () => {
    expect((await run('image/png')).ok).toBe(true);
  });

  it('rejects anything else, such as HTML that could be served as a page', async () => {
    const res = await run('text/html');
    expect(res.ok).toBe(false);
    expect(res.err).toBeDefined();
  });

  it('rejects Object.prototype keys, which a plain-object lookup would wrongly accept', async () => {
    for (const key of [
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
    ]) {
      const res = await run(key);
      expect(res.ok).toBe(false);
      expect(res.err).toBeDefined();
    }
  });
});
