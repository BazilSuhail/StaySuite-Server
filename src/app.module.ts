import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth/auth.module';
import { ProfileModule } from './modules/profile/profile.module';
import { ListingsModule } from './modules/listings/listings.module';
import { ListingRatingModule } from './modules/listing-ratings/listing-rating.module';
import { HostListingsModule } from './modules/host-listings/host-listing.module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { SocketModule } from './modules/realtime/socket.module';
import { GuestBookingsModule } from './modules/guest-bookings/guest-booking.module';
import { HostBookingsModule } from './modules/host-bookings/host-booking.module';

@Module({
  imports: [
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'listing_images'), // Serve files from 'listing_images' directory
      serveRoot: '/listing-images', // Optional: Prefix path for static assets
    }),
    ConfigModule.forRoot({ isGlobal: true }), // Load .env globally
    DatabaseModule, // Connect to MongoDB

    AuthModule,
    ProfileModule,
    ListingsModule,
    ListingRatingModule,
    HostListingsModule,
    GuestBookingsModule,
    HostBookingsModule,
    SocketModule,
  ],
})
export class AppModule {}
