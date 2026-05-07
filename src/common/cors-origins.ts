type OriginEnv = { FRONTEND_URL?: string; LOCAL_FRONTEND_URL?: string };

// Shared by HTTP CORS (main.ts) and the socket gateway. Call after dotenv has loaded, never at import time.
export function allowedOrigins(env: OriginEnv = process.env): string[] {
  const origins = [env.FRONTEND_URL, env.LOCAL_FRONTEND_URL].filter(
    (o): o is string => !!o,
  );
  return origins.length ? origins : ['http://localhost:5173'];
}
