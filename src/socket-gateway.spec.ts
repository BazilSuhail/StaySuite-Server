import { JwtService } from '@nestjs/jwt';
import { SocketGateway } from './socket-gateway';

describe('SocketGateway auth', () => {
  const secret = 'unit-secret';
  let gateway: SocketGateway;
  let emit: jest.Mock;

  beforeEach(() => {
    process.env.JWT_SECRET = secret;
    gateway = new SocketGateway(new JwtService({}));
    emit = jest.fn();
    gateway.server = { to: jest.fn(() => ({ emit })) } as any;
  });

  const client = (auth: any) => ({ id: 'sock-1', handshake: { auth }, disconnect: jest.fn() }) as any;

  it('disconnects a client with no token, so it cannot claim a user id', () => {
    const c = client({ userId: 'victim' });
    gateway.handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true);
    gateway.sendMessageToUser('victim', { message: 'secret' });
    expect(emit).not.toHaveBeenCalled();
  });

  it('disconnects a client with a forged token', () => {
    const forged = new JwtService({}).sign({ id: 'victim' }, { secret: 'wrong' });
    const c = client({ token: forged });
    gateway.handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true);
  });

  it('routes notifications to the user id inside a valid token', () => {
    const token = new JwtService({}).sign({ id: 'host-42', role: 'Host' }, { secret });
    const c = client({ token });
    gateway.handleConnection(c);
    expect(c.disconnect).not.toHaveBeenCalled();
    gateway.sendMessageToUser('host-42', { message: 'hi' });
    expect(emit).toHaveBeenCalledWith('notification', { message: 'hi' });
  });
});
