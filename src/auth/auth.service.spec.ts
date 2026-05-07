import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';

// Mongoose model stub: findOne().exec() resolves to the given user (or null).
function makeService(user: any) {
  const userModel: any = {
    findOne: jest.fn(() => ({ exec: () => Promise.resolve(user) })),
  };
  const jwtService: any = { sign: jest.fn(() => 'token') };
  return {
    service: new AuthService(userModel, jwtService),
    userModel,
    jwtService,
  };
}

describe('AuthService.login', () => {
  it('treats a user with no password hash as invalid credentials, not a TypeError', async () => {
    const { service } = makeService({ _id: 'u1', role: 'Guest' });
    await expect(
      service.login({ email: 'legacy@example.com', password: 'whatever' }),
    ).rejects.toThrow(new UnauthorizedException('Invalid credentials'));
  });

  it('returns the same error for an unknown email as for a wrong password', async () => {
    const hash = bcrypt.hashSync('right-password', 4);
    const wrongPassword = makeService({
      _id: 'u1',
      role: 'Guest',
      password: hash,
    });
    const unknownEmail = makeService(null);

    const wrong = await wrongPassword.service
      .login({ email: 'a@example.com', password: 'bad-password' })
      .catch((e) => e);
    const unknown = await unknownEmail.service
      .login({ email: 'nobody@example.com', password: 'bad-password' })
      .catch((e) => e);

    expect(wrong).toBeInstanceOf(UnauthorizedException);
    expect(unknown).toBeInstanceOf(UnauthorizedException);
    expect(unknown.getResponse()).toEqual(wrong.getResponse());
    expect(unknown.getStatus()).toBe(wrong.getStatus());
  });

  it('signs a token for the correct password', async () => {
    const hash = bcrypt.hashSync('right-password', 4);
    const { service, jwtService } = makeService({
      _id: 'u1',
      role: 'Host',
      password: hash,
    });
    await expect(
      service.login({ email: 'a@example.com', password: 'right-password' }),
    ).resolves.toEqual({
      token: 'token',
    });
    expect(jwtService.sign).toHaveBeenCalled();
  });
});

describe('AuthService.register', () => {
  it('returns 400 when fullName is missing or blank', async () => {
    const { service, userModel } = makeService(null);
    const base = { email: 'new@example.com', password: 'secret123' };

    await expect(service.register(base)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.register({ ...base, fullName: '   ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(userModel.findOne).not.toHaveBeenCalled();
  });
});
