import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  ListingRatingService,
  MAX_REVIEWS_PER_LISTING,
  MAX_REVIEW_LENGTH,
} from './listing-rating.service';

const LISTING_ID = '64b000000000000000000001';
const USER_ID = '64b000000000000000000002';

const query = (value: unknown) => ({
  exec: jest.fn().mockResolvedValue(value),
});

// `existingReviews` null means no review document exists. A full list makes the conditional push match nothing.
function setup(existingReviews: any[] | null = []) {
  const doc: any = existingReviews
    ? {
        reviews: existingReviews,
        averageRating: 0,
        save: jest.fn().mockResolvedValue(undefined),
      }
    : null;
  const isFull = !!doc && doc.reviews.length >= MAX_REVIEWS_PER_LISTING;
  let created = !!doc;

  const listingModel: any = {
    findById: jest.fn(() => query({ _id: LISTING_ID, rating: 0 })),
    updateOne: jest.fn(() => query({ acknowledged: true })),
  };
  const reviewModel: any = jest.fn();
  reviewModel.findById = jest.fn(() => query(doc));
  // Mimics the server: pushes only when the document exists and is below the cap.
  reviewModel.findOneAndUpdate = jest.fn((_filter, update) => {
    if (!created || isFull) return query(null);
    doc.reviews.push(update.$push.reviews);
    return query(doc);
  });
  reviewModel.exists = jest.fn(() =>
    query(created ? { _id: LISTING_ID } : null),
  );
  reviewModel.updateOne = jest.fn(() => {
    created = true;
    return query({});
  });
  const userModel: any = { findById: jest.fn(() => query(null)) };

  const service = new ListingRatingService(
    listingModel,
    reviewModel,
    userModel,
  );
  return { service, listingModel, reviewModel, userModel, existing: doc };
}

const validReview = { listingId: LISTING_ID, rating: 4, review: 'Nice stay' };

describe('ListingRatingService safety rules', () => {
  it('(a) invalid listing id gives 404 and makes no database call', async () => {
    const { service, listingModel, reviewModel, userModel } = setup();

    await expect(
      service.addRating(USER_ID, { ...validReview, listingId: 'not-an-id' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getPaginatedReviews('not-an-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getRatingAndReviewCount('not-an-id'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(listingModel.findById).not.toHaveBeenCalled();
    expect(listingModel.updateOne).not.toHaveBeenCalled();
    expect(reviewModel.findById).not.toHaveBeenCalled();
    expect(reviewModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(userModel.findById).not.toHaveBeenCalled();
  });

  it('(b) review text over MAX_REVIEW_LENGTH gives 400', async () => {
    const { service, listingModel, reviewModel } = setup();
    const review = 'x'.repeat(MAX_REVIEW_LENGTH + 1);

    await expect(
      service.addRating(USER_ID, { ...validReview, review }),
    ).rejects.toThrow(new BadRequestException('Review is too long.'));
    expect(listingModel.findById).not.toHaveBeenCalled();
    expect(reviewModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('(c) empty or whitespace-only review text gives 400', async () => {
    const { service } = setup();

    await expect(
      service.addRating(USER_ID, { ...validReview, review: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.addRating(USER_ID, { ...validReview, review: '   ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('(d) rating outside 1 to 5 gives 400', async () => {
    const { service, reviewModel } = setup();

    for (const rating of [0, 6, -1, NaN, 'abc']) {
      await expect(
        service.addRating(USER_ID, { ...validReview, rating: rating as any }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(reviewModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('(e) review count at MAX_REVIEWS_PER_LISTING gives 409 and writes nothing', async () => {
    const full = Array.from({ length: MAX_REVIEWS_PER_LISTING }, () => ({
      rating: 3,
    }));
    const { service, listingModel, existing } = setup(full);

    await expect(service.addRating(USER_ID, validReview)).rejects.toThrow(
      new ConflictException('This listing has reached its review limit.'),
    );
    expect(existing!.save).not.toHaveBeenCalled();
    expect(listingModel.updateOne).not.toHaveBeenCalled();
  });

  it('(e2) uses one conditional $expr/$size push, with no read-then-write', async () => {
    const { service, reviewModel } = setup([{ rating: 2 }]);

    await service.addRating(USER_ID, validReview);

    expect(reviewModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [filter, update, options] =
      reviewModel.findOneAndUpdate.mock.calls[0];
    expect(filter._id).toBe(LISTING_ID);
    expect(filter.$expr.$lt[1]).toBe(MAX_REVIEWS_PER_LISTING);
    expect(JSON.stringify(filter.$expr.$lt[0])).toContain('$size');
    expect(update.$push.reviews).toEqual(
      expect.objectContaining({ rating: 4, review: 'Nice stay' }),
    );
    expect(options).toEqual({ new: true });
    expect(reviewModel.findById).not.toHaveBeenCalled();
  });

  it('(e3) creates a missing review document, then pushes', async () => {
    const { service, reviewModel } = setup(null);
    // First push finds no document; after the upsert the second push returns one.
    const doc: any = {
      reviews: [{ rating: 4 }],
      averageRating: 0,
      save: jest.fn(),
    };
    reviewModel.findOneAndUpdate
      .mockReturnValueOnce(query(null))
      .mockReturnValueOnce(query(doc));

    const result = await service.addRating(USER_ID, validReview);

    expect(reviewModel.updateOne).toHaveBeenCalledWith(
      { _id: LISTING_ID },
      { $setOnInsert: { reviews: [], averageRating: 0 } },
      { upsert: true },
    );
    expect(reviewModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(result.message).toBe('Review added successfully.');
  });

  it('(f) when the review write fails, the listing is not updated', async () => {
    const { service, listingModel, reviewModel } = setup([]);
    reviewModel.findOneAndUpdate.mockReturnValueOnce({
      exec: jest.fn().mockRejectedValue(new Error('write failed')),
    });

    await expect(service.addRating(USER_ID, validReview)).rejects.toThrow(
      'write failed',
    );
    expect(listingModel.updateOne).not.toHaveBeenCalled();
  });

  it('writes the review before updating the listing rating once', async () => {
    const { service, listingModel, reviewModel, existing } = setup([
      { rating: 2 },
    ]);

    const result = await service.addRating(USER_ID, validReview);

    expect(result.message).toBe('Review added successfully.');
    expect(existing!.averageRating).toBe(3);
    expect(listingModel.updateOne).toHaveBeenCalledTimes(1);
    expect(listingModel.updateOne).toHaveBeenCalledWith(
      { _id: LISTING_ID },
      { $set: { rating: 3 } },
    );
    const firstWrite = reviewModel.findOneAndUpdate.mock.invocationCallOrder[0];
    expect(firstWrite).toBeLessThan(
      listingModel.updateOne.mock.invocationCallOrder[0],
    );
  });
});
