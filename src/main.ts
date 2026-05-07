import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as dotenv from 'dotenv';
import { validateJwtSecret } from './config/validate-env';

// Load environment variables
dotenv.config();
// Fail fast at startup if the JWT secret is missing (value is not logged).
validateJwtSecret(process.env.JWT_SECRET);

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Enable CORS
  app.enableCors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true, // Allow cookies and credentials
  });

  //app.use('/listing_images', express.static(path.join(__dirname, '..', 'listing_images')));

  const port = process.env.PORT || 3001; // Use environment variable or default to 3001
  await app.listen(port);
  console.log(`Server is running on http://localhost:${port}`);
}
bootstrap();
