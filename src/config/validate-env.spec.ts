import { validateJwtSecret } from './validate-env';

describe('validateJwtSecret', () => {
  it('throws when the secret is missing', () => {
    expect(() => validateJwtSecret(undefined)).toThrow(
      'JWT_SECRET is missing or empty',
    );
  });

  it('throws when the secret is empty or whitespace only', () => {
    expect(() => validateJwtSecret('')).toThrow(
      'JWT_SECRET is missing or empty',
    );
    expect(() => validateJwtSecret('   ')).toThrow(
      'JWT_SECRET is missing or empty',
    );
  });

  it('returns the trimmed secret when set', () => {
    expect(validateJwtSecret('  abc123  ')).toBe('abc123');
    expect(validateJwtSecret('x')).toBe('x');
  });
});
