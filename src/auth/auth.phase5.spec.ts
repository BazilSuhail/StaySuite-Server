import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';

// Wrap bcryptjs so calls to compare/hash can be counted while keeping real behaviour.
jest.mock('bcryptjs', () => {
  const actual = jest.requireActual('bcryptjs');
  return {
    ...actual,
    compare: jest.fn(actual.compare),
    hash: jest.fn(actual.hash),
  };
});

// findOne() resolves to the given user (or null). The constructor returns a document with save().
function makeService(existingUser: any) {
  const save = jest.fn(() => Promise.resolve());
  const userModel: any = jest.fn(function (this: any, doc: any) {
    Object.assign(this, doc);
    this.save = save;
  });
  userModel.findOne = jest.fn(() => ({
    exec: () => Promise.resolve(existingUser),
  }));
  const jwtService: any = { sign: jest.fn(() => 'token') };
  return {
    service: new AuthService(userModel, jwtService),
    userModel,
    save,
  };
}

describe('AuthService login (Phase 5)', () => {
  beforeEach(() => {
    (bcrypt.compare as unknown as jest.Mock).mockClear();
  });

  it('rejects a 73-byte password with 401 and never compares it to the stored hash', async () => {
    const storedHash = bcrypt.hashSync('right-password', 4);
    const { service } = makeService({
      _id: 'u1',
      role: 'Guest',
      password: storedHash,
    });
    const longPassword = 'a'.repeat(73);

    await expect(
      service.login({ email: 'a@example.com', password: longPassword }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const comparedHashes = (
      bcrypt.compare as unknown as jest.Mock
    ).mock.calls.map((call) => call[1]);
    expect(comparedHashes).not.toContain(storedHash);
  });

  it('returns 401 with "Invalid credentials" for a 73-byte password', async () => {
    const { service } = makeService({
      _id: 'u1',
      role: 'Guest',
      password: bcrypt.hashSync('right-password', 4),
    });
    await expect(
      service.login({ email: 'a@example.com', password: 'a'.repeat(73) }),
    ).rejects.toThrow(new UnauthorizedException('Invalid credentials'));
  });
});

describe('AuthService register (Phase 5)', () => {
  it('accepts an 8-byte password and passes the password rule', async () => {
    const { service, save } = makeService(null);

    await expect(
      service.register({
        email: 'eight@example.com',
        password: 'abcdefgh',
        fullName: 'Eight Bytes',
        role: 'Guest',
      }),
    ).resolves.toEqual({ message: 'User registered successfully' });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('returns a generic 400 when the email already exists', async () => {
    const { service, save } = makeService({ _id: 'existing' });

    const err = await service
      .register({
        email: 'taken@example.com',
        password: 'secret123',
        fullName: 'Taken',
        role: 'Guest',
      })
      .catch((e) => e);

    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse()).toMatchObject({
      message: 'Could not create account with these details.',
    });
    expect(JSON.stringify(err.getResponse())).not.toMatch(/already exists/i);
    expect(save).not.toHaveBeenCalled();
  });
});
