// Pure helper so the startup check can be unit tested. Returns the trimmed secret.
export function validateJwtSecret(value: string | undefined): string {
  const secret = typeof value === 'string' ? value.trim() : '';
  if (!secret) {
    throw new Error(
      'JWT_SECRET is missing or empty. Set it in the environment before starting the server.',
    );
  }
  return secret;
}
