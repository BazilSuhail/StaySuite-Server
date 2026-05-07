import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GuestBookingsController } from './guest-booking.controller';
import { GuestBookingsService } from './guest-booking.service';

import { Booking, BookingSchema } from '../../database/schemas/booking.schema';
import { Listing, ListingSchema } from '../../database/schemas/listing.schema';
import {
  GuestBookings,
  GuestBookingSchema,
} from '../../database/schemas/guest-bookings.schema';
import {
  HostBookings,
  HostBookingSchema,
} from '../../database/schemas/host-bookings.schema';
import {
  ListingBooking,
  ListingBookingSchema,
} from '../../database/schemas/listing-bookings.schema';

import { JwtModule } from '@nestjs/jwt';
import { SocketModule } from '../realtime/socket.module';
import {
  Notification,
  NotificationSchema,
} from '../../database/schemas/notifications.schema';

@Module({
  imports: [
    JwtModule.register({
      signOptions: { expiresIn: '6h' },
    }),
    SocketModule,
    MongooseModule.forFeature([
      { name: Listing.name, schema: ListingSchema },
      { name: Booking.name, schema: BookingSchema },
      { name: GuestBookings.name, schema: GuestBookingSchema },
      { name: ListingBooking.name, schema: ListingBookingSchema },
      { name: HostBookings.name, schema: HostBookingSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [GuestBookingsController],
  providers: [GuestBookingsService],
})
export class GuestBookingsModule {}
