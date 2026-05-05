import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Listing } from '../schemas/listing.schema';
import { User } from '../schemas/user.schema';
import { HostListing } from '../schemas/hostListings.schema';
import { ListingBooking } from '../schemas/listingBookings.schema';
import { ListingReview } from '../schemas/listingReviews.schema';
import { isObjectId, pick } from '../common/query';

// Fields a host may set. Server-owned fields (hostID, rating, favourite_count, bookingsMade) are never taken from the client.
const EDITABLE_FIELDS = [
  'name', 'summary', 'property_type', 'bedrooms', 'bathrooms', 'price',
  'address', 'amenities', 'images', 'maxGuests', 'category',
] as const;

@Injectable()
export class HostListingsService {
  constructor(
    @InjectModel(Listing.name) private listingModel: Model<Listing>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(HostListing.name) private hostingListingsModel: Model<HostListing>,
    @InjectModel(ListingBooking.name) private listingBookingModel: Model<ListingBooking>,
    @InjectModel(ListingReview.name) private listingReviewModel: Model<ListingReview>,
  ) {}

  async addListing(createListingDto: any, userId: string): Promise<Listing> {
    const user = await this.userModel.findById(userId).select('role hosted_listings').exec();
    if (!user) throw new NotFoundException('User not found.');
    if (user.role !== 'Host') throw new ForbiddenException('Only hosts can add listings.');

    const newListing = await new this.listingModel({
      ...pick(createListingDto, [...EDITABLE_FIELDS]),
      hostID: userId,
      bookingsMade: 0,
      favourite_count: 0,
    }).save();

    const listingId = String(newListing._id);
    await this.listingBookingModel.create({ _id: listingId, bookings: [] });
    await this.listingReviewModel.create({ _id: listingId, reviews: [] });

    const hostListings = await this.ensureHostListings(user);
    await this.hostingListingsModel.updateOne({ _id: hostListings._id }, { $push: { listings: listingId } }).exec();

    return newListing;
  }

  async getHostedListings(userId: string): Promise<Listing[]> {
    const user = await this.userModel.findById(userId).select('hosted_listings role').exec();
    if (!user || user.role !== 'Host') {
      throw new ForbiddenException('Access denied. User is not a host.');
    }

    const hostListings = user.hosted_listings
      ? await this.hostingListingsModel.findById(user.hosted_listings).exec()
      : null;
    if (!hostListings || hostListings.listings.length === 0) return [];

    // One query, then keep the host's own ordering.
    const found = await this.listingModel.find({ _id: { $in: hostListings.listings } }).exec();
    const byId = new Map(found.map((listing) => [String(listing._id), listing]));
    return hostListings.listings.map((id) => byId.get(id)).filter((listing) => listing !== undefined);
  }

  // Only the owning host can edit a listing.
  async updateListing(id: string, updateData: any, userId: string): Promise<Listing> {
    const listing = isObjectId(id) ? await this.listingModel.findById(id).exec() : null;
    if (!listing) throw new NotFoundException('Listing not found');
    if (String(listing.hostID) !== userId) throw new ForbiddenException('You can only edit your own listings.');

    const updated = await this.listingModel
      .findByIdAndUpdate(id, pick(updateData, [...EDITABLE_FIELDS]), { new: true })
      .exec();
    return updated;
  }

  // Only the owning host can delete a listing.
  async deleteListing(listingId: string, userId: string): Promise<any> {
    const listing = isObjectId(listingId) ? await this.listingModel.findById(listingId).exec() : null;
    if (!listing) throw new NotFoundException('Listing not found');
    if (String(listing.hostID) !== userId) throw new ForbiddenException('You can only delete your own listings.');

    const user = await this.userModel.findById(userId).select('hosted_listings').exec();
    if (user?.hosted_listings) {
      await this.hostingListingsModel.updateOne({ _id: user.hosted_listings }, { $pull: { listings: listingId } }).exec();
    }

    await this.listingModel.findByIdAndDelete(listingId).exec();
    await this.listingReviewModel.findByIdAndDelete(listingId).exec();
    await this.listingBookingModel.findByIdAndDelete(listingId).exec();

    return { message: 'Listing deleted successfully' };
  }

  // Hosts who registered before this link existed have no HostListings doc; create it on first use.
  private async ensureHostListings(user: User & { _id: any }): Promise<HostListing> {
    if (user.hosted_listings) {
      const existing = await this.hostingListingsModel.findById(user.hosted_listings).exec();
      if (existing) return existing;
    }
    const created = await this.hostingListingsModel.create({ hostID: user._id, listings: [] });
    await this.userModel.updateOne({ _id: user._id }, { hosted_listings: created._id }).exec();
    return created;
  }
}
