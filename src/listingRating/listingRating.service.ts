import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Listing } from '../schemas/listing.schema';
import { ListingReview } from '../schemas/listingReviews.schema';
import { User } from '../schemas/user.schema';
import { CreateReviewDto } from './dto/listingReview.dto';
import { isObjectId } from '../common/query';

@Injectable()
export class ListingRatingService {
  constructor(
    @InjectModel(Listing.name) private readonly listingModel: Model<Listing>,
    @InjectModel(ListingReview.name) private readonly listingReviewModel: Model<ListingReview>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  async addRating(userId: string, reviewData: CreateReviewDto) {
    const { listingId, review } = reviewData;
    // Clients may send the rating as a string; coerce before validating.
    const rating = Number(reviewData.rating);

    if (!isObjectId(listingId) || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new BadRequestException('Invalid data. Rating must be between 1 and 5.');
    }
    if (typeof review !== 'string' || !review.trim()) {
      throw new BadRequestException('A review text is required.');
    }

    const listing = await this.listingModel.findById(listingId).exec();
    if (!listing) throw new NotFoundException('Listing not found.');

    let listingReview = await this.listingReviewModel.findById(listingId).exec();
    if (!listingReview) {
      listingReview = new this.listingReviewModel({ _id: listingId, reviews: [], averageRating: 0 });
    }

    listingReview.reviews.push({
      rating: parseFloat(rating.toFixed(2)),
      review,
      userID: new Types.ObjectId(userId),
      date: new Date(),
    });

    // Average over all reviews, stored on both the review doc and the listing.
    const totalRatings = listingReview.reviews.length;
    const totalScore = listingReview.reviews.reduce((sum, rev) => sum + rev.rating, 0);
    listingReview.averageRating = parseFloat((totalScore / totalRatings).toFixed(2));

    listing.rating = listingReview.averageRating;
    await listing.save();
    await listingReview.save();

    return {
      message: 'Review added successfully.',
      listingReview,
    };
  }

  async getRatingAndReviewCount(listingId: string) {
    const listingReview = await this.listingReviewModel.findById(listingId).select('averageRating reviews').exec();

    if (!listingReview) {
      throw new NotFoundException('Listing Reviews not found.');
    }

    return {
      averageRating: listingReview.averageRating,
      reviewCount: listingReview.reviews.length,
    };
  }

  async getPaginatedReviews(listingId: string, page: number = 1, limit: number = 5) {
    const listingReview = await this.listingReviewModel.findById(listingId).exec();

    if (!listingReview) {
      throw new NotFoundException('Listing reviews not found.');
    }

    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const paginatedReviews = listingReview.reviews.slice(startIndex, endIndex);

    const reviewsWithUserDetails = await Promise.all(
      paginatedReviews.map(async (review) => {
        const user = await this.userModel.findById(review.userID).select('username profilePicture location').exec();
        return {
          rating: review.rating,
          review: review.review,
          date: review.date,
          userID: review.userID,
          user: user ? { username: user.username, profilePicture: user.profilePicture, location: user.location } : null,
        };
      }),
    );

    return {
      reviews: reviewsWithUserDetails,
      currentPage: page,
      totalPages: Math.ceil(listingReview.reviews.length / limit),
    };
  }
}
