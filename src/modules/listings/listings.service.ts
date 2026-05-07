import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Listing } from '../../database/schemas/listing.schema';
import { FavouriteListings } from '../../database/schemas/favourite-listing.schema';
import { User } from '../../database/schemas/user.schema';
import { escapeRegex, isObjectId } from '../../common/utils/query';

const MAX_FILTER_RESULTS = 200;

// Numeric filter values arrive as strings from the query/body. 'Any' or junk means "no filter".
function toNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '' || value === 'Any')
    return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Free-text filter: trimmed, length-capped, and escaped so it matches literally.
function toText(
  value: unknown,
): { $regex: string; $options: string } | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return { $regex: escapeRegex(value.trim().slice(0, 100)), $options: 'i' };
}

// Only the host's public name and join date are shown; the email is never exposed through listing routes.
function publicHost(host: User) {
  return { createdAt: host.createdAt, name: host.username };
}

@Injectable()
export class ListingsService {
  constructor(
    @InjectModel(Listing.name) private readonly listingModel: Model<Listing>,
    @InjectModel(FavouriteListings.name)
    private readonly favouriteListingsModel: Model<FavouriteListings>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  async getListings(
    page: number = 1,
    limit: number = 10,
    category: string = 'All',
  ) {
    const skip = (page - 1) * limit;
    const query = category === 'All' ? {} : { category };
    const listings = await this.listingModel
      .find(query)
      .skip(skip)
      .limit(limit)
      .exec();
    const totalListings = await this.listingModel.countDocuments(query).exec();

    return {
      listings,
      totalPages: Math.ceil(totalListings / limit),
      currentPage: page,
    };
  }

  async getListingsByFiltersFromClient(filters: any) {
    const {
      title,
      suburb,
      country,
      minPrice,
      maxPrice,
      category,
      beds,
      bathrooms,
    } = filters ?? {};
    const query: any = {};

    const titleQuery = toText(title);
    // The listing schema calls its title field `name`.
    if (titleQuery) query.name = titleQuery;

    const suburbQuery = toText(suburb);
    if (suburbQuery) query['address.suburb'] = suburbQuery;

    const countryQuery = toText(country);
    if (countryQuery) query['address.country'] = countryQuery;

    const min = toNumber(minPrice);
    const max = toNumber(maxPrice);
    if (min !== undefined || max !== undefined) {
      query.price = {};
      if (min !== undefined) query.price.$gte = min;
      if (max !== undefined) query.price.$lte = max;
    }

    if (typeof category === 'string' && category && category !== 'All')
      query.category = category;

    // The schema field is `bedrooms`; clients send it as `beds`.
    const bedCount = toNumber(beds);
    if (bedCount !== undefined) query.bedrooms = { $gte: bedCount };

    const bathCount = toNumber(bathrooms);
    if (bathCount !== undefined) query.bathrooms = { $gte: bathCount };

    return this.listingModel.find(query).limit(MAX_FILTER_RESULTS).exec();
  }

  async getListingById(listingId: string, userId: string) {
    if (!isObjectId(listingId))
      throw new BadRequestException('Invalid listing ID.');

    const listing = await this.listingModel.findById(listingId).exec();
    if (!listing) throw new NotFoundException('Listing not found.');

    const host = await this.userModel
      .findById(listing.hostID)
      .select('createdAt username')
      .exec();
    if (!host) throw new NotFoundException('Host not found.');

    const favouriteListings = await this.favouriteListingsModel
      .findById(userId)
      .exec();
    const isLiked = favouriteListings?.favourites.includes(listingId) || false;

    return {
      listing,
      isLiked,
      hostDetails: publicHost(host),
    };
  }

  async getListingByIdForUsers(listingId: string) {
    if (!isObjectId(listingId))
      throw new BadRequestException('Invalid listing ID.');

    const listing = await this.listingModel.findById(listingId).exec();
    if (!listing) throw new NotFoundException('Listing not found.');

    const host = await this.userModel
      .findById(listing.hostID)
      .select('createdAt username')
      .exec();
    if (!host) throw new NotFoundException('Host not found.');

    return {
      listing,
      hostDetails: publicHost(host),
    };
  }

  async toggleFavoriteListing(userId: string, listingId: string) {
    if (!isObjectId(listingId))
      throw new NotFoundException('Listing not found.');

    const listing = await this.listingModel.findById(listingId).exec();
    if (!listing) throw new NotFoundException('Listing not found.');

    // Atomic: the filter only matches when the listing is already a favourite, so the check and the removal cannot interleave.
    const removed = await this.favouriteListingsModel
      .findOneAndUpdate(
        { _id: userId, favourites: listingId },
        { $pull: { favourites: listingId } },
        { new: true },
      )
      .exec();
    const isFavorite = !!removed;
    let favorites: string[];
    let countDelta: number;
    if (removed) {
      favorites = removed.favourites;
      countDelta = -1;
    } else {
      const before = await this.addFavourite(userId, listingId);
      // Only the request whose pre-image lacked the listing really added it, so concurrent first adds count once.
      const alreadyThere = !!before?.favourites.includes(listingId);
      favorites = alreadyThere
        ? before.favourites
        : [...(before?.favourites ?? []), listingId];
      countDelta = alreadyThere ? 0 : 1;
    }

    // $inc keeps the count correct under concurrent toggles; a removal never takes it below 0.
    if (countDelta !== 0) {
      await this.listingModel
        .updateOne(
          isFavorite
            ? { _id: listingId, favourite_count: { $gt: 0 } }
            : { _id: listingId },
          { $inc: { favourite_count: countDelta } },
        )
        .exec();
    }

    return {
      message: isFavorite
        ? 'Listing removed from favorites.'
        : 'Listing added to favorites.',
      favorites,
    };
  }

  // Upsert creates the favourites document on a first favourite and returns the document as it was before (null when created). Two first-time requests can race to insert and one gets E11000; the retry then updates the existing document.
  private async addFavourite(userId: string, listingId: string) {
    const add = () =>
      this.favouriteListingsModel
        .findOneAndUpdate(
          { _id: userId },
          { $addToSet: { favourites: listingId } },
          { upsert: true, returnDocument: 'before' },
        )
        .exec();
    try {
      return await add();
    } catch (err: any) {
      if (err?.code !== 11000) throw err;
      return add();
    }
  }
}
