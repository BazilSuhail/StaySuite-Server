import { JwtService } from '@nestjs/jwt';
import {
  SocketGateway,
  allowedSocketOrigins,
  isAllowedSocketOrigin,
} from './socket-gateway';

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

  const client = (id: string, auth: any) =>
    ({ id, handshake: { auth }, disconnect: jest.fn() }) as any;
  const tokenFor = (id: string, expiresIn: string | number = '1h') =>
    new JwtService({}).sign({ id, role: 'Host' }, { secret, expiresIn });

  it('disconnects a client with no token, so it cannot claim a user id', () => {
    const c = client('sock-1', { userId: 'victim' });
    gateway.handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true);
    gateway.sendMessageToUser('victim', { message: 'secret' });
    expect(emit).not.toHaveBeenCalled();
  });

  it('disconnects a client with a forged token', () => {
    const forged = new JwtService({}).sign(
      { id: 'victim' },
      { secret: 'wrong' },
    );
    const c = client('sock-1', { token: forged });
    gateway.handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true);
  });

  it('disconnects a token with no expiry', () => {
    const noExp = new JwtService({}).sign({ id: 'host-42' }, { secret });
    const c = client('sock-1', { token: noExp });
    gateway.handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true);
  });

  it('routes notifications to the user id inside a valid token', () => {
    const c = client('sock-1', { token: tokenFor('host-42') });
    gateway.handleConnection(c);
    expect(c.disconnect).not.toHaveBeenCalled();
    gateway.sendMessageToUser('host-42', { message: 'hi' });
    expect(emit).toHaveBeenCalledWith('notification', { message: 'hi' });
  });

  it('sends to both tabs of one user and keeps the other tab after one closes', () => {
    const tabA = client('sock-a', { token: tokenFor('host-42') });
    const tabB = client('sock-b', { token: tokenFor('host-42') });
    gateway.handleConnection(tabA);
    gateway.handleConnection(tabB);

    gateway.handleDisconnect(tabA);
    gateway.sendMessageToUser('host-42', { message: 'after close' });

    expect(emit).toHaveBeenCalledTimes(1);
    expect((gateway.server.to as jest.Mock).mock.calls).toEqual([['sock-b']]);
  });

  it('does not send to a socket whose token has expired, and disconnects it', () => {
    const realNow = Date.now();
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(realNow);
    try {
      const c = client('sock-old', { token: tokenFor('host-42', '1h') });
      gateway.handleConnection(c);
      expect(c.disconnect).not.toHaveBeenCalled(); // valid when it connected

      nowSpy.mockReturnValue(realNow + 2 * 60 * 60 * 1000); // two hours later, token expired
      gateway.sendMessageToUser('host-42', { message: 'private' });

      expect(emit).not.toHaveBeenCalled();
      expect(c.disconnect).toHaveBeenCalledWith(true);
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe('SocketGateway allowed origins', () => {
  it('uses FRONTEND_URL and LOCAL_FRONTEND_URL when set', () => {
    const env = {
      FRONTEND_URL: 'https://app.example.com',
      LOCAL_FRONTEND_URL: 'http://localhost:3000',
    };
    expect(allowedSocketOrigins(env)).toEqual([
      'https://app.example.com',
      'http://localhost:3000',
    ]);
  });

  it('allows a listed origin', () => {
    const env = { FRONTEND_URL: 'https://app.example.com' };
    expect(isAllowedSocketOrigin('https://app.example.com', env)).toBe(true);
  });

  it('refuses an unlisted browser origin', () => {
    const env = { FRONTEND_URL: 'https://app.example.com' };
    expect(isAllowedSocketOrigin('https://evil.example.net', env)).toBe(false);
  });

  it('allows a request with no Origin header (mobile app, server-to-server)', () => {
    const env = { FRONTEND_URL: 'https://app.example.com' };
    expect(isAllowedSocketOrigin(undefined, env)).toBe(true);
  });

  it('falls back to localhost:5173 when both env values are empty', () => {
    const env = { FRONTEND_URL: '', LOCAL_FRONTEND_URL: '' };
    expect(allowedSocketOrigins(env)).toEqual(['http://localhost:5173']);
    expect(isAllowedSocketOrigin('http://localhost:5173', env)).toBe(true);
    expect(isAllowedSocketOrigin('https://evil.example.net', env)).toBe(false);
  });
});
