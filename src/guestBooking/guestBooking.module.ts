import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GuestBookingsController } from './guestBooking.controller';
import { GuestBookingsService } from './guestBooking.service';

import { Booking, BookingSchema } from '../schemas/booking.schema';
import { Listing, ListingSchema } from '../schemas/listing.schema';
import { GuestBookings, GuestBookingSchema } from '../schemas/guestBookings.schema';
import { HostBookings, HostBookingSchema } from '../schemas/hostBookings.schema';
import { ListingBooking, ListingBookingSchema } from '../schemas/listingBookings.schema';

import { JwtModule } from '@nestjs/jwt';
import { SocketModule } from '../socket.module';
import { Notification, NotificationSchema } from '../schemas/notifications.schema';

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_SECRET,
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
export class GuestBookingsModule { }
