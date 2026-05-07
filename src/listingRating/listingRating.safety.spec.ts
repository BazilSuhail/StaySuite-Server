import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  ListingRatingService,
  MAX_REVIEWS_PER_LISTING,
  MAX_REVIEW_LENGTH,
} from './listingRating.service';

const LISTING_ID = '64b000000000000000000001';
const USER_ID = '64b000000000000000000002';

const query = (value: unknown) => ({
  exec: jest.fn().mockResolvedValue(value),
});

function setup(existingReviews: any[] | null = []) {
  const existing = existingReviews
    ? {
        reviews: existingReviews,
        averageRating: 0,
        save: jest.fn().mockResolvedValue(undefined),
      }
    : null;

  const listingModel: any = {
    findById: jest.fn(() => query({ _id: LISTING_ID, rating: 0 })),
    updateOne: jest.fn(() => query({ acknowledged: true })),
  };
  const reviewModel: any = jest.fn();
  reviewModel.findById = jest.fn(() => query(existing));
  const userModel: any = { findById: jest.fn(() => query(null)) };

  const service = new ListingRatingService(
    listingModel,
    reviewModel,
    userModel,
  );
  return { service, listingModel, reviewModel, userModel, existing };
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
    expect(userModel.findById).not.toHaveBeenCalled();
  });

  it('(b) review text over MAX_REVIEW_LENGTH gives 400', async () => {
    const { service, listingModel, reviewModel } = setup();
    const review = 'x'.repeat(MAX_REVIEW_LENGTH + 1);

    await expect(
      service.addRating(USER_ID, { ...validReview, review }),
    ).rejects.toThrow(new BadRequestException('Review is too long.'));
    expect(listingModel.findById).not.toHaveBeenCalled();
    expect(reviewModel.findById).not.toHaveBeenCalled();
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
    expect(reviewModel.findById).not.toHaveBeenCalled();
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

  it('(f) when the review write fails, the listing is not updated', async () => {
    const { service, listingModel, existing } = setup([]);
    existing!.save.mockRejectedValueOnce(new Error('write failed'));

    await expect(service.addRating(USER_ID, validReview)).rejects.toThrow(
      'write failed',
    );
    expect(listingModel.updateOne).not.toHaveBeenCalled();
  });

  it('writes the review before updating the listing rating once', async () => {
    const { service, listingModel, existing } = setup([{ rating: 2 }]);

    const result = await service.addRating(USER_ID, validReview);

    expect(result.message).toBe('Review added successfully.');
    expect(existing!.averageRating).toBe(3);
    expect(listingModel.updateOne).toHaveBeenCalledTimes(1);
    expect(listingModel.updateOne).toHaveBeenCalledWith(
      { _id: LISTING_ID },
      { $set: { rating: 3 } },
    );
    const firstSave = existing!.save.mock.invocationCallOrder[0];
    expect(firstSave).toBeLessThan(
      listingModel.updateOne.mock.invocationCallOrder[0],
    );
  });
});
