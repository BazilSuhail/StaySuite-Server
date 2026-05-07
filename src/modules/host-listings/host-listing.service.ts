import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Error as MongooseError, Model } from 'mongoose';
import { Listing } from '../../database/schemas/listing.schema';
import { User } from '../../database/schemas/user.schema';
import { HostListing } from '../../database/schemas/host-listings.schema';
import { ListingBooking } from '../../database/schemas/listing-bookings.schema';
import { ListingReview } from '../../database/schemas/listing-reviews.schema';
import { Booking, BookingSchema } from '../../database/schemas/booking.schema';
import {
  FavouriteListings,
  FavouriteListingsSchema,
} from '../../database/schemas/favourite-listing.schema';
import { isObjectId, pick } from '../../common/utils/query';

// Fields a host may set. Server-owned fields (hostID, rating, favourite_count, bookingsMade) are never taken from the client.
const EDITABLE_FIELDS = [
  'name',
  'summary',
  'property_type',
  'bedrooms',
  'bathrooms',
  'price',
  'address',
  'amenities',
  'images',
  'maxGuests',
  'category',
] as const;

// Booking statuses that are still open when a listing is deleted.
const OPEN_BOOKING_STATUSES = ['pending', 'approved', 'confirmed'];

@Injectable()
export class HostListingsService {
  constructor(
    @InjectModel(Listing.name) private listingModel: Model<Listing>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(HostListing.name)
    private hostingListingsModel: Model<HostListing>,
    @InjectModel(ListingBooking.name)
    private listingBookingModel: Model<ListingBooking>,
    @InjectModel(ListingReview.name)
    private listingReviewModel: Model<ListingReview>,
  ) {}

  // Booking and favourites models are registered by other modules on the same connection.
  private get bookingModel(): Model<Booking> {
    return this.listingModel.db.model<Booking>(Booking.name, BookingSchema);
  }

  private get favouriteListingsModel(): Model<FavouriteListings> {
    return this.listingModel.db.model<FavouriteListings>(
      FavouriteListings.name,
      FavouriteListingsSchema,
    );
  }

  async addListing(createListingDto: any, userId: string): Promise<Listing> {
    const user = await this.userModel
      .findById(userId)
      .select('role hosted_listings')
      .exec();
    if (!user) throw new NotFoundException('User not found.');
    if (user.role !== 'Host')
      throw new ForbiddenException('Only hosts can add listings.');

    const newListing = await new this.listingModel({
      ...pick(createListingDto, [...EDITABLE_FIELDS]),
      hostID: userId,
      bookingsMade: 0,
      favourite_count: 0,
    }).save();

    const listingId = String(newListing._id);
    try {
      await this.listingBookingModel.create({ _id: listingId, bookings: [] });
      await this.listingReviewModel.create({ _id: listingId, reviews: [] });

      const hostListings = await this.ensureHostListings(user);
      await this.hostingListingsModel
        .updateOne(
          { _id: hostListings._id },
          { $push: { listings: listingId } },
        )
        .exec();
    } catch (error) {
      // Compensate: remove what this request created, then surface the original error.
      await Promise.allSettled([
        this.listingModel.findByIdAndDelete(listingId).exec(),
        this.listingBookingModel.findByIdAndDelete(listingId).exec(),
        this.listingReviewModel.findByIdAndDelete(listingId).exec(),
      ]);
      throw error;
    }

    return newListing;
  }

  async getHostedListings(userId: string): Promise<Listing[]> {
    const user = await this.userModel
      .findById(userId)
      .select('hosted_listings role')
      .exec();
    if (!user || user.role !== 'Host') {
      throw new ForbiddenException('Access denied. User is not a host.');
    }

    const hostListings = user.hosted_listings
      ? await this.hostingListingsModel.findById(user.hosted_listings).exec()
      : null;
    if (!hostListings || hostListings.listings.length === 0) return [];

    // One query, then keep the host's own ordering.
    const found = await this.listingModel
      .find({ _id: { $in: hostListings.listings } })
      .exec();
    const byId = new Map(
      found.map((listing) => [String(listing._id), listing]),
    );
    return hostListings.listings
      .map((id) => byId.get(id))
      .filter((listing) => listing !== undefined);
  }

  // Only the owning host can edit a listing.
  async updateListing(
    id: string,
    updateData: any,
    userId: string,
  ): Promise<Listing> {
    const listing = isObjectId(id)
      ? await this.listingModel.findById(id).exec()
      : null;
    if (!listing) throw new NotFoundException('Listing not found');
    if (String(listing.hostID) !== userId)
      throw new ForbiddenException('You can only edit your own listings.');

    const changes = pick<Listing>(updateData, [...EDITABLE_FIELDS]);
    // The schema has no min on price, so negative values are rejected here.
    if (
      'price' in changes &&
      (typeof changes.price !== 'number' ||
        !Number.isFinite(changes.price) ||
        changes.price < 0)
    ) {
      throw new BadRequestException('Price must be a non-negative number.');
    }

    try {
      return await this.listingModel
        .findByIdAndUpdate(id, changes, { new: true, runValidators: true })
        .exec();
    } catch (error) {
      if (
        error instanceof MongooseError.CastError ||
        error instanceof MongooseError.ValidationError
      ) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  // Only the owning host can delete a listing.
  async deleteListing(listingId: string, userId: string): Promise<any> {
    const listing = isObjectId(listingId)
      ? await this.listingModel.findById(listingId).exec()
      : null;
    if (!listing) throw new NotFoundException('Listing not found');
    if (String(listing.hostID) !== userId)
      throw new ForbiddenException('You can only delete your own listings.');

    // Open bookings become 'rejected' because the schema enum has no 'cancelled'. Documents are kept for history.
    await this.bookingModel
      .updateMany(
        { listingId: listing._id, status: { $in: OPEN_BOOKING_STATUSES } },
        { $set: { status: 'rejected' } },
      )
      .exec();
    await this.favouriteListingsModel
      .updateMany({}, { $pull: { favourites: listingId } })
      .exec();

    const user = await this.userModel
      .findById(userId)
      .select('hosted_listings')
      .exec();
    if (user?.hosted_listings) {
      await this.hostingListingsModel
        .updateOne(
          { _id: user.hosted_listings },
          { $pull: { listings: listingId } },
        )
        .exec();
    }

    await this.listingModel.findByIdAndDelete(listingId).exec();
    await this.listingReviewModel.findByIdAndDelete(listingId).exec();
    await this.listingBookingModel.findByIdAndDelete(listingId).exec();

    return { message: 'Listing deleted successfully' };
  }

  // Hosts who registered before this link existed have no HostListings doc; create it on first use.
  // Upsert keeps concurrent first requests from each creating a doc (needs a unique index on hostID to be airtight).
  private async ensureHostListings(
    user: User & { _id: any },
  ): Promise<HostListing> {
    if (user.hosted_listings) {
      const existing = await this.hostingListingsModel
        .findById(user.hosted_listings)
        .exec();
      if (existing) return existing;
    }
    const hostListings = await this.hostingListingsModel
      .findOneAndUpdate(
        { hostID: user._id },
        { $setOnInsert: { listings: [] } },
        { upsert: true, new: true },
      )
      .exec();
    await this.userModel
      .updateOne({ _id: user._id }, { hosted_listings: hostListings._id })
      .exec();
    return hostListings;
  }
}
