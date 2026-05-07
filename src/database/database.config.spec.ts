import { getDatabaseUri } from './database.config';

describe('getDatabaseUri', () => {
  it('returns the trimmed mongodb:// URI', () => {
    expect(
      getDatabaseUri({
        MONGODB_URI: '  mongodb://127.0.0.1:27017/staysuite  ',
      }),
    ).toBe('mongodb://127.0.0.1:27017/staysuite');
  });

  it('accepts mongodb+srv:// URIs', () => {
    const uri = 'mongodb+srv://user:pass@cluster0.example.net/staysuite';
    expect(getDatabaseUri({ MONGODB_URI: uri })).toBe(uri);
  });

  it('throws when MONGODB_URI is missing', () => {
    expect(() => getDatabaseUri({})).toThrow(
      'MONGODB_URI is not set. Copy .env.example to .env and set it.',
    );
  });

  it('throws when MONGODB_URI is blank', () => {
    expect(() => getDatabaseUri({ MONGODB_URI: '   ' })).toThrow(
      'MONGODB_URI is not set',
    );
  });

  it('throws when the scheme is wrong', () => {
    expect(() =>
      getDatabaseUri({ MONGODB_URI: 'postgres://localhost/staysuite' }),
    ).toThrow('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  });
});
