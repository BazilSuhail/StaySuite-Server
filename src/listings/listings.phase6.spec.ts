import { BadRequestException } from '@nestjs/common';
import { ListingsController } from './listings.controller';
import { ListingsService } from './listings.service';

const LISTING_ID = '650000000000000000000001';
const USER_ID = '650000000000000000000002';

// Chainable query stub: every builder method returns the same object, and exec() resolves to `result`.
function query(result: unknown) {
  const q: any = {};
  for (const m of ['skip', 'limit', 'sort', 'select']) q[m] = jest.fn(() => q);
  q.exec = jest.fn(async () => result);
  return q;
}

function makeService() {
  const listingModel: any = {
    find: jest.fn(() => query([])),
    countDocuments: jest.fn(() => query(0)),
    findById: jest.fn(() => query({ _id: LISTING_ID, favourite_count: 3 })),
    updateOne: jest.fn(() => query({})),
  };
  const favouriteListingsModel: any = {
    findOneAndUpdate: jest.fn(() => query(null)),
  };
  const userModel: any = { findById: jest.fn() };
  const service = new ListingsService(
    listingModel,
    favouriteListingsModel,
    userModel,
  );
  return { service, listingModel, favouriteListingsModel };
}

describe('ListingsController category typing (Phase 6)', () => {
  it('rejects an object category with 400 and never queries the model', async () => {
    const { service, listingModel } = makeService();
    const controller = new ListingsController(service);
    const spy = jest.spyOn(service, 'getListings');

    await expect(
      controller.getListings('1', '10', { $ne: 'x' } as unknown as string),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.getListings('1', '10', { $ne: 'x' } as unknown as string),
    ).rejects.toThrow('Invalid category.');

    expect(spy).not.toHaveBeenCalled();
    expect(listingModel.find).not.toHaveBeenCalled();
  });

  it('still filters by a string category', async () => {
    const { service, listingModel } = makeService();
    const controller = new ListingsController(service);

    await controller.getListings('1', '10', 'Beach');

    expect(listingModel.find).toHaveBeenCalledWith({ category: 'Beach' });
  });

  it('treats a missing category as no filter', async () => {
    const { service, listingModel } = makeService();
    const controller = new ListingsController(service);

    await controller.getListings('1', '10', undefined as unknown as string);

    expect(listingModel.find).toHaveBeenCalledWith({});
  });
});

describe('ListingsService.toggleFavoriteListing atomic toggle (Phase 6)', () => {
  it('adds with a $addToSet upsert when the listing is not yet a favourite', async () => {
    const { service, favouriteListingsModel, listingModel } = makeService();
    favouriteListingsModel.findOneAndUpdate
      .mockReturnValueOnce(query(null)) // $pull filter did not match
      .mockReturnValueOnce(query(null)); // upsert created the document: no pre-image

    const res = await service.toggleFavoriteListing(USER_ID, LISTING_ID);

    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { _id: USER_ID, favourites: LISTING_ID },
      { $pull: { favourites: LISTING_ID } },
      { new: true },
    );
    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: USER_ID },
      { $addToSet: { favourites: LISTING_ID } },
      { upsert: true, returnDocument: 'before' },
    );
    expect(listingModel.updateOne).toHaveBeenCalledWith(
      { _id: LISTING_ID },
      { $inc: { favourite_count: 1 } },
    );
    expect(res).toEqual({
      message: 'Listing added to favorites.',
      favorites: [LISTING_ID],
    });
  });

  it('removes with the $pull path when the listing is already a favourite', async () => {
    const { service, favouriteListingsModel, listingModel } = makeService();
    favouriteListingsModel.findOneAndUpdate.mockReturnValueOnce(
      query({ favourites: [] }),
    );

    const res = await service.toggleFavoriteListing(USER_ID, LISTING_ID);

    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: USER_ID, favourites: LISTING_ID },
      { $pull: { favourites: LISTING_ID } },
      { new: true },
    );
    expect(listingModel.updateOne).toHaveBeenCalledWith(
      { _id: LISTING_ID, favourite_count: { $gt: 0 } },
      { $inc: { favourite_count: -1 } },
    );
    expect(res).toEqual({
      message: 'Listing removed from favorites.',
      favorites: [],
    });
  });

  it('does not increment the count when the pre-image already holds the listing (concurrent add)', async () => {
    const { service, favouriteListingsModel, listingModel } = makeService();
    favouriteListingsModel.findOneAndUpdate
      .mockReturnValueOnce(query(null)) // $pull filter did not match
      .mockReturnValueOnce(query({ favourites: ['x', LISTING_ID] })); // another request added it first

    const res = await service.toggleFavoriteListing(USER_ID, LISTING_ID);

    expect(listingModel.updateOne).not.toHaveBeenCalled();
    expect(res).toEqual({
      message: 'Listing added to favorites.',
      favorites: ['x', LISTING_ID],
    });
  });

  it('appends the listing to the pre-image favourites and increments once', async () => {
    const { service, favouriteListingsModel, listingModel } = makeService();
    favouriteListingsModel.findOneAndUpdate
      .mockReturnValueOnce(query(null))
      .mockReturnValueOnce(query({ favourites: ['x'] }));

    const res = await service.toggleFavoriteListing(USER_ID, LISTING_ID);

    expect(listingModel.updateOne).toHaveBeenCalledTimes(1);
    expect(res.favorites).toEqual(['x', LISTING_ID]);
  });

  it('retries the $addToSet once on E11000 and does not throw', async () => {
    const { service, favouriteListingsModel } = makeService();
    const dup = Object.assign(new Error('E11000 duplicate key error'), {
      code: 11000,
    });
    favouriteListingsModel.findOneAndUpdate
      .mockReturnValueOnce(query(null)) // $pull filter did not match
      .mockReturnValueOnce({
        exec: jest.fn(async () => {
          throw dup;
        }),
      }) // first insert races
      .mockReturnValueOnce(query({ favourites: [] })); // retry succeeds, pre-image empty

    const res = await service.toggleFavoriteListing(USER_ID, LISTING_ID);

    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenCalledTimes(3);
    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      3,
      { _id: USER_ID },
      { $addToSet: { favourites: LISTING_ID } },
      { upsert: true, returnDocument: 'before' },
    );
    expect(res.favorites).toEqual([LISTING_ID]);
  });

  it('rethrows a non-duplicate error from the upsert', async () => {
    const { service, favouriteListingsModel } = makeService();
    const boom = new Error('connection lost');
    favouriteListingsModel.findOneAndUpdate
      .mockReturnValueOnce(query(null))
      .mockReturnValueOnce({
        exec: jest.fn(async () => {
          throw boom;
        }),
      });

    await expect(
      service.toggleFavoriteListing(USER_ID, LISTING_ID),
    ).rejects.toBe(boom);
    expect(favouriteListingsModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});
