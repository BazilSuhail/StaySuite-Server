import { BadRequestException } from '@nestjs/common';
import { Error as MongooseError } from 'mongoose';
import { HostListingsService } from './hostListing.service';
import { Booking } from '../schemas/booking.schema';

const USER_ID = '65f000000000000000000002';
const LISTING_ID = '65f000000000000000000001';
const HOST_LISTINGS_ID = '65f000000000000000000003';

// Mongoose-style chainable query: model.method(...).exec() resolves to `value`.
const query = (value: unknown) => {
  const q: any = { exec: jest.fn().mockResolvedValue(value) };
  q.select = jest.fn(() => q);
  return q;
};

function buildService() {
  const listing: any = {
    _id: LISTING_ID,
    hostID: USER_ID,
  };

  const bookingModel = {
    updateMany: jest.fn(() => query({ modifiedCount: 2 })),
    deleteMany: jest.fn(),
    findByIdAndDelete: jest.fn(),
    deleteOne: jest.fn(),
  };
  const favouriteModel = { updateMany: jest.fn(() => query({})) };

  // The listing model is a constructor (used with `new`) plus query statics.
  const listingModel: any = jest.fn((doc: any) => ({
    ...doc,
    _id: LISTING_ID,
    save: jest.fn().mockResolvedValue({ ...doc, _id: LISTING_ID }),
  }));
  listingModel.findById = jest.fn(() => query(listing));
  listingModel.findByIdAndUpdate = jest.fn(() => query({ _id: LISTING_ID }));
  listingModel.findByIdAndDelete = jest.fn(() => query(null));
  listingModel.db = {
    model: jest.fn((name: string) =>
      name === Booking.name ? bookingModel : favouriteModel,
    ),
  };

  const userModel = {
    findById: jest.fn(() =>
      query({ _id: USER_ID, role: 'Host', hosted_listings: undefined }),
    ),
    updateOne: jest.fn(() => query({})),
  };
  const hostingListingsModel = {
    findById: jest.fn(() => query(null)),
    findOneAndUpdate: jest.fn(() =>
      query({ _id: HOST_LISTINGS_ID, listings: [] }),
    ),
    create: jest.fn(),
    updateOne: jest.fn(() => query({})),
  };
  const listingBookingModel = {
    create: jest.fn(() => Promise.resolve({})),
    findByIdAndDelete: jest.fn(() => query(null)),
  };
  const listingReviewModel = {
    create: jest.fn(() => Promise.resolve({})),
    findByIdAndDelete: jest.fn(() => query(null)),
  };

  const service = new HostListingsService(
    listingModel,
    userModel as any,
    hostingListingsModel as any,
    listingBookingModel as any,
    listingReviewModel as any,
  );

  return {
    service,
    listingModel,
    bookingModel,
    favouriteModel,
    userModel,
    hostingListingsModel,
    listingBookingModel,
    listingReviewModel,
  };
}

describe('HostListingsService safety (Phase 4)', () => {
  afterEach(() => jest.clearAllMocks());

  describe('updateListing (DB10)', () => {
    it('returns 400 for a non-numeric price without reaching the database write', async () => {
      const { service, listingModel } = buildService();

      await expect(
        service.updateListing(LISTING_ID, { price: 'abc' }, USER_ID),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(listingModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('returns 400 for a negative price', async () => {
      const { service } = buildService();

      await expect(
        service.updateListing(LISTING_ID, { price: -5 }, USER_ID),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('maps a CastError raised by the update to 400, not 500', async () => {
      const { service, listingModel } = buildService();
      const castError = new MongooseError.CastError('Number', 'abc', 'price');
      listingModel.findByIdAndUpdate = jest.fn(() => ({
        exec: jest.fn().mockRejectedValue(castError),
      }));

      await expect(
        service.updateListing(LISTING_ID, { price: 150 }, USER_ID),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('runs validators on the update', async () => {
      const { service, listingModel } = buildService();

      await service.updateListing(
        LISTING_ID,
        { price: 150, name: 'New' },
        USER_ID,
      );

      expect(listingModel.findByIdAndUpdate).toHaveBeenCalledWith(
        LISTING_ID,
        { price: 150, name: 'New' },
        { new: true, runValidators: true },
      );
    });
  });

  describe('deleteListing (DB9)', () => {
    it('sets open bookings to rejected with one updateMany and never hard-deletes bookings', async () => {
      const { service, bookingModel, listingModel } = buildService();

      await service.deleteListing(LISTING_ID, USER_ID);

      expect(bookingModel.updateMany).toHaveBeenCalledTimes(1);
      expect(bookingModel.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          status: { $in: ['pending', 'approved', 'confirmed'] },
        }),
        { $set: { status: 'rejected' } },
      );
      expect(bookingModel.deleteMany).not.toHaveBeenCalled();
      expect(bookingModel.deleteOne).not.toHaveBeenCalled();
      expect(bookingModel.findByIdAndDelete).not.toHaveBeenCalled();
      // The listing itself is still removed, as before.
      expect(listingModel.findByIdAndDelete).toHaveBeenCalledWith(LISTING_ID);
    });

    it('pulls the listing from favourites', async () => {
      const { service, favouriteModel } = buildService();

      await service.deleteListing(LISTING_ID, USER_ID);

      expect(favouriteModel.updateMany).toHaveBeenCalledWith(
        {},
        { $pull: { favourites: LISTING_ID } },
      );
    });
  });

  describe('ensureHostListings (DB5)', () => {
    it('creates the HostListings doc with an atomic upsert instead of find-then-create', async () => {
      const { service, hostingListingsModel, userModel } = buildService();

      await service.addListing({ name: 'Place', price: 100 }, USER_ID);

      expect(hostingListingsModel.findOneAndUpdate).toHaveBeenCalledWith(
        { hostID: USER_ID },
        expect.anything(),
        expect.objectContaining({ upsert: true, new: true }),
      );
      expect(hostingListingsModel.create).not.toHaveBeenCalled();
      expect(userModel.updateOne).toHaveBeenCalledWith(
        { _id: USER_ID },
        expect.objectContaining({ hosted_listings: HOST_LISTINGS_ID }),
      );
    });
  });

  describe('addListing compensation (DB6)', () => {
    it('deletes the listing when a later write rejects and rethrows the original error', async () => {
      const { service, listingBookingModel, listingModel } = buildService();
      const original = new Error('review insert failed');
      listingBookingModel.create.mockRejectedValueOnce(original);

      await expect(
        service.addListing({ name: 'Place', price: 100 }, USER_ID),
      ).rejects.toBe(original);

      expect(listingModel.findByIdAndDelete).toHaveBeenCalledWith(LISTING_ID);
    });

    it('still rethrows the original error if the compensating delete also fails', async () => {
      const { service, hostingListingsModel, listingModel } = buildService();
      const original = new Error('host list update failed');
      hostingListingsModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockRejectedValue(original),
      });
      listingModel.findByIdAndDelete = jest.fn(() => ({
        exec: jest.fn().mockRejectedValue(new Error('rollback failed')),
      }));

      await expect(
        service.addListing({ name: 'Place', price: 100 }, USER_ID),
      ).rejects.toBe(original);
    });
  });
});
