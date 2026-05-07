import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ListingRatingController } from './listing-rating.controller';
import { ListingRatingService } from './listing-rating.service';
import { Listing, ListingSchema } from '../../database/schemas/listing.schema';
import {
  ListingReview,
  ListingReviewSchema,
} from '../../database/schemas/listing-reviews.schema';
import { User, UserSchema } from '../../database/schemas/user.schema';
import { JwtModule } from '@nestjs/jwt';

@Module({
  imports: [
    JwtModule.register({
      signOptions: { expiresIn: '6h' },
    }),
    MongooseModule.forFeature([
      { name: Listing.name, schema: ListingSchema },
      { name: ListingReview.name, schema: ListingReviewSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [ListingRatingController],
  providers: [ListingRatingService],
})
export class ListingRatingModule {}
