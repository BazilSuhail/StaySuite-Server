import {
  Controller,
  Get,
  Put,
  Param,
  Body,
  UseGuards,
  Req,
} from '@nestjs/common';
import { HostBookingsService } from './host-booking.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('air-bnb/manage-bookings')
export class HostBookingsController {
  constructor(private readonly hostBookingsService: HostBookingsService) {}

  // Get Host's Bookings (the host is the logged-in user)
  @Get('/host-listings-bookings')
  @UseGuards(JwtAuthGuard)
  async getHostBookings(@Req() req: any) {
    return await this.hostBookingsService.getHostBookings(req.user.id);
  }

  // Update Booking Status
  @Put('/update-booking-status')
  @UseGuards(JwtAuthGuard)
  async updateBookingStatus(
    @Body() body: { bookingID: string; status: string },
    @Req() req: any,
  ) {
    return await this.hostBookingsService.updateBookingStatus(
      body?.bookingID,
      body?.status,
      req.user.id,
    );
  }

  // Get User Details by ID
  @Get('/get-reservers-details/:userId')
  @UseGuards(JwtAuthGuard)
  async getUserDetailsById(@Param('userId') userId: string, @Req() req: any) {
    return await this.hostBookingsService.getUserDetailsById(
      userId,
      req.user.id,
    );
  }

  // Get Booking Details for Notification
  @Get('/booking-details/:bookingId')
  @UseGuards(JwtAuthGuard)
  async getBookingDetailsForNotification(
    @Param('bookingId') bookingId: string,
    @Req() req: any,
  ) {
    return await this.hostBookingsService.getBookingDetailsForNotification(
      bookingId,
      req.user.id,
    );
  }
}
