import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HostBookingsController } from './host-booking.controller';
import { HostBookingsService } from './host-booking.service';
import { Booking, BookingSchema } from '../../database/schemas/booking.schema';
import { Listing, ListingSchema } from '../../database/schemas/listing.schema';
import {
  HostBookings,
  HostBookingSchema,
} from '../../database/schemas/host-bookings.schema';
import {
  Notification,
  NotificationSchema,
} from '../../database/schemas/notifications.schema';
import { User, UserSchema } from '../../database/schemas/user.schema';
import { SocketModule } from '../realtime/socket.module';
import { JwtModule } from '@nestjs/jwt';

@Module({
  imports: [
    JwtModule.register({
      signOptions: { expiresIn: '6h' },
    }),
    SocketModule,
    MongooseModule.forFeature([
      { name: Booking.name, schema: BookingSchema },
      { name: Listing.name, schema: ListingSchema },
      { name: HostBookings.name, schema: HostBookingSchema },
      { name: Notification.name, schema: NotificationSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [HostBookingsController],
  providers: [HostBookingsService],
})
export class HostBookingsModule {}
