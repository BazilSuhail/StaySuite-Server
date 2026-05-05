import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { SocketGateway } from './socket-gateway';

// One gateway instance for the whole app: feature modules import this instead of listing the gateway as a provider.
@Module({
  imports: [JwtModule.register({})],
  providers: [SocketGateway],
  exports: [SocketGateway],
})
export class SocketModule {}
