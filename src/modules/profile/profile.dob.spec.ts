import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ProfileService } from './profile.service';
import { User } from '../../database/schemas/user.schema';
import { FavouriteListings } from '../../database/schemas/favourite-listing.schema';
import { Listing } from '../../database/schemas/listing.schema';
import { Notification } from '../../database/schemas/notifications.schema';

describe('ProfileService.updateProfile error mapping', () => {
  let service: ProfileService;
  let userModel: { findByIdAndUpdate: jest.Mock };

  // Mirrors Mongoose's chain: findByIdAndUpdate(...).select(...).exec()
  function mockUpdateRejects(err: unknown) {
    userModel.findByIdAndUpdate.mockReturnValue({
      select: () => ({ exec: () => Promise.reject(err) }),
    });
  }

  beforeEach(async () => {
    userModel = { findByIdAndUpdate: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ProfileService,
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getModelToken(FavouriteListings.name), useValue: {} },
        { provide: getModelToken(Listing.name), useValue: {} },
        { provide: getModelToken(Notification.name), useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(ProfileService);
  });

  it('(a) an invalid dob gives 400 with a date message, not 500', async () => {
    const castErr = Object.assign(
      new Error('Cast to Date failed for value "not-a-date"'),
      {
        name: 'CastError',
        path: 'dob',
      },
    );
    mockUpdateRejects(castErr);

    const promise = service.updateProfile('user-id', { dob: 'not-a-date' });
    await expect(promise).rejects.toBeInstanceOf(BadRequestException);
    await expect(promise).rejects.toThrow('Invalid date of birth.');
  });

  it('(a) a validation error on dob also gives 400 with a date message', async () => {
    const validationErr = Object.assign(new Error('Validation failed'), {
      name: 'ValidationError',
      errors: { dob: new Error('Cast to Date failed') },
    });
    mockUpdateRejects(validationErr);

    await expect(
      service.updateProfile('user-id', { dob: 'x' }),
    ).rejects.toThrow('Invalid date of birth.');
  });

  it('a cast or validation error on another field gives 400 with a generic message', async () => {
    const castErr = Object.assign(new Error('Cast to Number failed'), {
      name: 'CastError',
      path: 'bio',
    });
    mockUpdateRejects(castErr);

    const promise = service.updateProfile('user-id', { bio: {} });
    await expect(promise).rejects.toBeInstanceOf(BadRequestException);
    await expect(promise).rejects.toThrow('Invalid profile data.');
  });

  it('(b) a duplicate email still gives 400', async () => {
    mockUpdateRejects(
      Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
    );

    const promise = service.updateProfile('user-id', {
      email: 'taken@test.dev',
    });
    await expect(promise).rejects.toBeInstanceOf(BadRequestException);
    await expect(promise).rejects.toThrow('That email is already in use.');
  });

  it('(c) an unknown error is rethrown unchanged', async () => {
    const boom = new Error('connection lost');
    mockUpdateRejects(boom);

    await expect(service.updateProfile('user-id', { bio: 'hi' })).rejects.toBe(
      boom,
    );
  });
});
