import { GuestBookingsService } from '../modules/guest-bookings/guest-booking.service';
import { HostBookingsService } from '../modules/host-bookings/host-booking.service';
import { ListingRatingService } from '../modules/listing-ratings/listing-rating.service';

// Chainable query stub: find(...).select(...).exec() resolves to `value`.
const query = (value: unknown): any => {
  const q: any = { exec: jest.fn().mockResolvedValue(value) };
  q.select = jest.fn(() => q);
  return q;
};
const id = (n: number) => `65d00000000000000000000${n}`;
const doc = (data: any) => ({ ...data, toObject: () => ({ ...data }) });

describe('N+1 query removal', () => {
  const bookings = [
    doc({ _id: id(1), listingId: id(7) }),
    doc({ _id: id(2), listingId: id(8) }),
    doc({ _id: id(3), listingId: id(7) }),
  ];
  const listings = [
    doc({ _id: id(7), name: 'A' }),
    doc({ _id: id(8), name: 'B' }),
  ];

  it('getGuestBookings uses one find per collection, keeps order, skips missing ids', async () => {
    const bookingModel: any = {
      // The store returns rows in a different order and lacks id(4).
      find: jest.fn(() => query([bookings[2], bookings[0], bookings[1]])),
      findById: jest.fn(),
    };
    const listingModel: any = {
      find: jest.fn(() => query(listings)),
      findById: jest.fn(),
    };
    const guestBookingModel: any = {
      findById: jest.fn(() =>
        query({ bookings: [id(1), id(4), id(2), id(3), 'junk'] }),
      ),
    };
    const service = new GuestBookingsService(
      bookingModel,
      listingModel,
      guestBookingModel,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const res = await service.getGuestBookings('u1');

    expect(bookingModel.find).toHaveBeenCalledTimes(1);
    expect(listingModel.find).toHaveBeenCalledTimes(1);
    expect(bookingModel.findById).not.toHaveBeenCalled();
    expect(listingModel.findById).not.toHaveBeenCalled();
    expect(res.bookings.map((b: any) => b._id)).toEqual([id(1), id(2), id(3)]);
    expect(res.bookings.map((b: any) => b.listing.name)).toEqual([
      'A',
      'B',
      'A',
    ]);
  });

  it('getHostBookings uses one find per collection and null listingDetails when the listing is gone', async () => {
    const bookingModel: any = {
      find: jest.fn(() => query([bookings[1], bookings[0]])),
      findById: jest.fn(),
    };
    const listingModel: any = {
      find: jest.fn(() => query([listings[0]])), // listing id(8) was deleted
      findById: jest.fn(),
    };
    const hostBookingModel: any = {
      findById: jest.fn(() => query({ bookings: [id(1), id(2)] })),
    };
    const service = new HostBookingsService(
      bookingModel,
      listingModel,
      hostBookingModel,
      {} as any,
      {} as any,
      {} as any,
    );

    const res: any[] = await service.getHostBookings('h1');

    expect(bookingModel.find).toHaveBeenCalledTimes(1);
    expect(listingModel.find).toHaveBeenCalledTimes(1);
    expect(bookingModel.findById).not.toHaveBeenCalled();
    expect(res.map((b) => b._id)).toEqual([id(1), id(2)]);
    expect(res[0].listingDetails.name).toBe('A');
    expect(res[1].listingDetails).toBeNull();
  });

  it('getPaginatedReviews loads all reviewers with one user query', async () => {
    const reviews = [
      { rating: 5, review: 'a', date: 1, userID: id(1) },
      { rating: 4, review: 'b', date: 2, userID: id(2) },
      { rating: 3, review: 'c', date: 3, userID: id(1) },
    ];
    const reviewModel: any = {
      findById: jest.fn(() => query({ reviews })),
    };
    const userModel: any = {
      find: jest.fn(() =>
        query([
          { _id: id(1), username: 'ann', profilePicture: 'p', location: 'L' },
        ]),
      ),
      findById: jest.fn(),
    };
    const service = new ListingRatingService({} as any, reviewModel, userModel);

    const res = await service.getPaginatedReviews(id(9), 1, 5);

    expect(userModel.find).toHaveBeenCalledTimes(1);
    expect(userModel.findById).not.toHaveBeenCalled();
    expect(res.reviews.map((r) => r.review)).toEqual(['a', 'b', 'c']);
    expect(res.reviews[0].user).toEqual({
      username: 'ann',
      profilePicture: 'p',
      location: 'L',
    });
    expect(res.reviews[1].user).toBeNull(); // unknown user yields null
    expect(res.totalPages).toBe(1);
  });
});
