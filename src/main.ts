import 'dotenv/config'; // must stay the first import: AppModule reads process.env at import time
import { mkdirSync } from 'fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { validateJwtSecret } from './config/env';
import { allowedOrigins } from './config/cors-origins';

// Fail fast at startup if the JWT secret is missing (value is not logged).
validateJwtSecret(process.env.JWT_SECRET);
// Multer writes uploads to ./listing_images; create it so a fresh checkout works.
mkdirSync('listing_images', { recursive: true });

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Enable CORS
  app.enableCors({
    origin: allowedOrigins(), // same list as the socket gateway
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true, // Allow cookies and credentials
  });

  app.enableShutdownHooks();

  const port = process.env.PORT || 3001; // Use environment variable or default to 3001
  await app.listen(port);
  console.log(`Server is running on http://localhost:${port}`);
}
bootstrap();
