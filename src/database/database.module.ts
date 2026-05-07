import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { getDatabaseUri } from './database.config';

@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      useFactory: () => ({ uri: getDatabaseUri() }),
    }),
  ],
  exports: [MongooseModule],
})
export class DatabaseModule {}
