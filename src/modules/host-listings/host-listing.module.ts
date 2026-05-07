import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HostListingsController } from './host-listing.controller';
import { HostListingsService } from './host-listing.service';
import {
  HostListing,
  HostListingSchema,
} from '../../database/schemas/host-listings.schema';
import { Listing, ListingSchema } from '../../database/schemas/listing.schema'; // Import Listing schema
import { User, UserSchema } from '../../database/schemas/user.schema'; // Import User schema
import {
  ListingBooking,
  ListingBookingSchema,
} from '../../database/schemas/listing-bookings.schema';
import {
  ListingReview,
  ListingReviewSchema,
} from '../../database/schemas/listing-reviews.schema';
import { JwtModule } from '@nestjs/jwt';

@Module({
  imports: [
    JwtModule.register({
      signOptions: { expiresIn: '6h' },
    }),
    MongooseModule.forFeature([
      { name: Listing.name, schema: ListingSchema },
      { name: User.name, schema: UserSchema },
      { name: HostListing.name, schema: HostListingSchema },
      { name: ListingBooking.name, schema: ListingBookingSchema },
      { name: ListingReview.name, schema: ListingReviewSchema },
    ]),
  ],
  controllers: [HostListingsController],
  providers: [HostListingsService],
})
export class HostListingsModule {}
