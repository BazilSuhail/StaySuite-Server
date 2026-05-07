// Read at call time, never at module load, so dotenv and ConfigModule have run first.
export function getDatabaseUri(env: NodeJS.ProcessEnv = process.env): string {
  const uri = (env.MONGODB_URI ?? '').trim();
  if (!uri) {
    throw new Error(
      'MONGODB_URI is not set. Copy .env.example to .env and set it.',
    );
  }
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }
  return uri;
}
