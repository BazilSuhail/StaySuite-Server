import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from '../../database/schemas/user.schema';
import { FavouriteListings } from '../../database/schemas/favourite-listing.schema';
import { Listing } from '../../database/schemas/listing.schema';
import { Notification } from '../../database/schemas/notifications.schema';
import { pick, toPositiveInt } from '../../common/utils/query';

const PROFILE_FIELDS = [
  'username',
  'fullName',
  'email',
  'phoneNumber',
  'dob',
  'profilePicture',
  'bio',
  'interests',
  'languages',
  'location',
  'occupation',
  'about',
  'socialLinks',
];

@Injectable()
export class ProfileService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(FavouriteListings.name)
    private readonly favouriteListingsModel: Model<FavouriteListings>,
    @InjectModel(Listing.name) private readonly listingModel: Model<Listing>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<Notification>,
  ) {}

  async getProfile(userId: string): Promise<User> {
    //console.log(`Fetching profile for userId: ${userId}`);
    const user = await this.userModel
      .findById(userId)
      .select('-password')
      .exec();
    //console.log('User found:', user);

    if (!user) {
      console.error('User not found');
      throw new NotFoundException('User not found');
    }

    //console.log('Returning user profile:', user);
    return user;
  }

  // Only profile fields can be changed here. role, verified, hosted_listings, password and _id are ignored.
  async updateProfile(userId: string, updateData: any): Promise<User> {
    const changes = pick<User>(updateData, PROFILE_FIELDS);
    let updatedUser: User;
    try {
      updatedUser = await this.userModel
        .findByIdAndUpdate(
          userId,
          { $set: changes },
          { new: true, runValidators: true },
        )
        .select('-password')
        .exec();
    } catch (err) {
      if (err?.code === 11000)
        throw new BadRequestException('That email is already in use.');
      if (err?.name === 'CastError' || err?.name === 'ValidationError') {
        // Cast errors name the field in `path`; validation errors key `errors` by field.
        const fields =
          err.name === 'CastError' ? [err.path] : Object.keys(err.errors ?? {});
        throw new BadRequestException(
          fields.includes('dob')
            ? 'Invalid date of birth.'
            : 'Invalid profile data.',
        );
      }
      throw err;
    }

    if (!updatedUser) {
      throw new NotFoundException('User not found');
    }
    return updatedUser;
  }

  async getFavoriteListings(userId: string, page: number = 1) {
    const pageSize = 5;
    page = toPositiveInt(page, 1);
    const userFavorites = await this.favouriteListingsModel
      .findById(userId)
      .exec();

    // Drop favourites whose listing was deleted, so paging and totalPages only count live listings.
    const liveIds = new Set(
      (
        await this.listingModel
          .find({ _id: { $in: userFavorites?.favourites ?? [] } }, '_id')
          .lean()
          .exec()
      ).map((l) => String(l._id)),
    );
    const liveFavourites = (userFavorites?.favourites ?? []).filter((id) =>
      liveIds.has(String(id)),
    );

    if (liveFavourites.length === 0) {
      throw new NotFoundException('No favorite listings found');
    }

    const startIndex = (page - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    const favoriteListingIds = liveFavourites.slice(startIndex, endIndex);

    const favoriteListings = await Promise.all(
      favoriteListingIds.map((id) => this.listingModel.findById(id).exec()),
    );

    const validListings = favoriteListings.filter(
      (listing) => listing !== null,
    );

    return {
      listings: validListings,
      currentPage: page,
      totalPages: Math.ceil(liveFavourites.length / pageSize),
    };
  }

  async getUserNotifications(userId: string) {
    const userNotifications = await this.notificationModel
      .findById(userId)
      .select('notifications')
      .exec();

    if (!userNotifications || !userNotifications.notifications) {
      throw new NotFoundException('No notifications found');
    }

    return userNotifications.notifications;
  }
}
