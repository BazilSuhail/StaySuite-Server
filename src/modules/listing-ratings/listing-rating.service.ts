import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Listing } from '../../database/schemas/listing.schema';
import { ListingReview } from '../../database/schemas/listing-reviews.schema';
import { User } from '../../database/schemas/user.schema';
import { CreateReviewDto } from './dto/listing-review.dto';
import { isObjectId } from '../../common/utils/query';

export const MAX_REVIEW_LENGTH = 1000;
// Reviews live in one document (16 MB BSON limit), so the count is capped.
export const MAX_REVIEWS_PER_LISTING = 1000;

@Injectable()
export class ListingRatingService {
  constructor(
    @InjectModel(Listing.name) private readonly listingModel: Model<Listing>,
    @InjectModel(ListingReview.name)
    private readonly listingReviewModel: Model<ListingReview>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  async addRating(userId: string, reviewData: CreateReviewDto) {
    const { listingId, review } = reviewData;
    if (!isObjectId(listingId))
      throw new NotFoundException('Listing not found');
    // Clients may send the rating as a string; coerce before validating.
    const rating = Number(reviewData.rating);

    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new BadRequestException(
        'Invalid data. Rating must be between 1 and 5.',
      );
    }
    if (typeof review !== 'string' || !review.trim()) {
      throw new BadRequestException('A review text is required.');
    }
    if (review.length > MAX_REVIEW_LENGTH) {
      throw new BadRequestException('Review is too long.');
    }

    const listing = await this.listingModel.findById(listingId).exec();
    if (!listing) throw new NotFoundException('Listing not found.');

    const entry = {
      rating: parseFloat(rating.toFixed(2)),
      review,
      userID: new Types.ObjectId(userId),
      date: new Date(),
    };
    // One conditional update: the size check and the push cannot interleave, so the cap holds under concurrency.
    const push = () =>
      this.listingReviewModel
        .findOneAndUpdate(
          {
            _id: listingId,
            $expr: {
              $lt: [
                { $size: { $ifNull: ['$reviews', []] } },
                MAX_REVIEWS_PER_LISTING,
              ],
            },
          },
          { $push: { reviews: entry } },
          { new: true },
        )
        .exec();
    let listingReview = await push();
    if (
      !listingReview &&
      !(await this.listingReviewModel.exists({ _id: listingId }).exec())
    ) {
      // Listings created before review documents existed have none; create it, then push again.
      await this.listingReviewModel
        .updateOne(
          { _id: listingId },
          { $setOnInsert: { reviews: [], averageRating: 0 } },
          { upsert: true },
        )
        .exec()
        .catch((err) => {
          if (err?.code !== 11000) throw err; // a concurrent request created it first
        });
      listingReview = await push();
    }
    if (!listingReview) {
      throw new ConflictException('This listing has reached its review limit.');
    }

    // Average over the stored reviews (the review itself is already written), then persist it and the listing rating.
    const storedReviews = listingReview.reviews;
    const totalScore = storedReviews.reduce((sum, rev) => sum + rev.rating, 0);
    listingReview.averageRating = parseFloat(
      (totalScore / storedReviews.length).toFixed(2),
    );
    await listingReview.save();
    await this.listingModel
      .updateOne(
        { _id: listingId },
        { $set: { rating: listingReview.averageRating } },
      )
      .exec();

    return {
      message: 'Review added successfully.',
      listingReview,
    };
  }

  async getRatingAndReviewCount(listingId: string) {
    if (!isObjectId(listingId))
      throw new NotFoundException('Listing not found');
    const listingReview = await this.listingReviewModel
      .findById(listingId)
      .select('averageRating reviews')
      .exec();

    if (!listingReview) {
      throw new NotFoundException('Listing Reviews not found.');
    }

    return {
      averageRating: listingReview.averageRating,
      reviewCount: listingReview.reviews.length,
    };
  }

  async getPaginatedReviews(
    listingId: string,
    page: number = 1,
    limit: number = 5,
  ) {
    if (!isObjectId(listingId))
      throw new NotFoundException('Listing not found');
    const listingReview = await this.listingReviewModel
      .findById(listingId)
      .exec();

    if (!listingReview) {
      throw new NotFoundException('Listing reviews not found.');
    }

    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const paginatedReviews = listingReview.reviews.slice(startIndex, endIndex);

    // One user query for the whole page instead of one per review.
    const users = await this.userModel
      .find({ _id: { $in: paginatedReviews.map((r) => r.userID) } })
      .select('username profilePicture location')
      .exec();
    const userById = new Map(users.map((u) => [String(u._id), u]));

    const reviewsWithUserDetails = paginatedReviews.map((review) => {
      const user = userById.get(String(review.userID));
      return {
        rating: review.rating,
        review: review.review,
        date: review.date,
        userID: review.userID,
        user: user
          ? {
              username: user.username,
              profilePicture: user.profilePicture,
              location: user.location,
            }
          : null,
      };
    });

    return {
      reviews: reviewsWithUserDetails,
      currentPage: page,
      totalPages: Math.ceil(listingReview.reviews.length / limit),
    };
  }
}
