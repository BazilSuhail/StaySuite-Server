import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Booking } from '../../database/schemas/booking.schema';
import { Listing } from '../../database/schemas/listing.schema';
import { HostBookings } from '../../database/schemas/host-bookings.schema';
import { Notification } from '../../database/schemas/notifications.schema';
import { User } from '../../database/schemas/user.schema';
import { SocketGateway } from '../realtime/socket-gateway';
import { isObjectId } from '../../common/utils/query';

const UPSERT = { upsert: true, setDefaultsOnInsert: true };
const BOOKING_STATUSES = [
  'pending',
  'confirmed',
  'approved',
  'rejected',
  'completed',
];
// State machine for host status changes. Product decision (AUDIT.md section 7, decision 13): confirm before shipping.
const ALLOWED_STATUS_CHANGES: Record<string, string[]> = {
  pending: ['confirmed', 'approved', 'rejected'],
  confirmed: ['completed'],
  approved: ['completed'],
  rejected: [],
  completed: [],
};

@Injectable()
export class HostBookingsService {
  constructor(
    @InjectModel(Booking.name) private readonly bookingModel: Model<Booking>,
    @InjectModel(Listing.name) private readonly listingModel: Model<Listing>,
    @InjectModel(HostBookings.name)
    private readonly hostBookingModel: Model<HostBookings>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<Notification>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly socketGateway: SocketGateway,
  ) {}

  // Bookings on this host's listings (keyed by the host's user id).
  async getHostBookings(hostId: string) {
    const hostedBookings = await this.hostBookingModel.findById(hostId).exec();
    if (!hostedBookings) return [];

    // One query per collection instead of two per booking; the list order is kept.
    const ids = hostedBookings.bookings.filter(isObjectId);
    const bookings = await this.bookingModel.find({ _id: { $in: ids } }).exec();
    const bookingById = new Map(bookings.map((b) => [String(b._id), b]));
    const listings = await this.listingModel
      .find({ _id: { $in: bookings.map((b) => b.listingId) } })
      .select('name property_type')
      .exec();
    const listingById = new Map(listings.map((l) => [String(l._id), l]));

    return ids
      .map((bookingId) => bookingById.get(String(bookingId)))
      .filter((booking) => booking !== undefined)
      .map((booking) => ({
        ...booking.toObject(),
        listingDetails: listingById.get(String(booking.listingId)) ?? null,
      }));
  }

  // Only the host who owns the booking's listing can change its status.
  async updateBookingStatus(bookingID: string, status: string, hostId: string) {
    if (!BOOKING_STATUSES.includes(status))
      throw new BadRequestException('Invalid booking status.');

    const existing = isObjectId(bookingID)
      ? await this.bookingModel.findById(bookingID).exec()
      : null;
    if (!existing) throw new NotFoundException('Booking not found.');

    const listing = await this.listingModel
      .findById(existing.listingId)
      .select('hostID address')
      .exec();
    if (!listing) throw new NotFoundException('Listing not found.');
    if (String(listing.hostID) !== hostId)
      throw new ForbiddenException(
        'You can only update bookings on your own listings.',
      );
    if (!ALLOWED_STATUS_CHANGES[existing.status]?.includes(status))
      throw new BadRequestException('Invalid status change.');

    // Conditional write: fails (null) if another request changed the status since we read it.
    const updatedBooking = await this.bookingModel
      .findOneAndUpdate(
        { _id: bookingID, status: existing.status },
        { status },
        { new: true },
      )
      .exec();
    if (!updatedBooking)
      throw new ConflictException('Booking status changed, please refresh.');

    const host = await this.userModel
      .findById(hostId)
      .select('username')
      .exec();
    const newCheckIn = new Date(updatedBooking.checkIn).toDateString();
    const newCheckOut = new Date(updatedBooking.checkOut).toDateString();

    const message = {
      message: 'Your reservation is updated',
      title: `Reservation Status Updated to ${status}`,
      details: `Your reservation for "${listing.address.suburb}" between "${newCheckIn}" and "${newCheckOut}" has been updated to "${status}" by Host "${host?.username}".`,
      address: `${listing.address.suburb}, ${listing.address.country}`,
      checkInOut: `"${newCheckIn}" and "${newCheckOut}"`,
      UpdatedStatus: status,
      host: host?.username,
      listingId: updatedBooking.listingId,
    };

    const guestId = String(updatedBooking.userID);
    await this.notificationModel.updateOne(
      { _id: guestId },
      { $push: { notifications: message } },
      UPSERT,
    );
    this.socketGateway.sendMessageToUser(guestId, message);

    return updatedBooking;
  }

  // Guest details: visible to the guest themself, or to a host who has a booking from that guest.
  async getUserDetailsById(userId: string, requesterId: string) {
    if (!isObjectId(userId)) throw new NotFoundException('User not found.');

    if (userId !== requesterId) {
      const hostListingIds = await this.listingModel
        .find({ hostID: requesterId })
        .distinct('_id')
        .exec();
      const related = await this.bookingModel.exists({
        userID: userId,
        listingId: { $in: hostListingIds },
      });
      if (!related)
        throw new ForbiddenException(
          'You can only view guests who booked your listings.',
        );
    }

    const user = await this.userModel
      .findById(userId)
      .select('location username email bio socialLinks')
      .exec();
    if (!user) throw new NotFoundException('User not found.');

    return {
      location: user.location,
      username: user.username,
      email: user.email,
      bio: user.bio,
      socialLinks: user.socialLinks,
    };
  }

  // Booking + listing summary: visible to the guest who made it or the host of the listing.
  async getBookingDetailsForNotification(
    bookingId: string,
    requesterId: string,
  ) {
    const booking = isObjectId(bookingId)
      ? await this.bookingModel.findById(bookingId).exec()
      : null;
    if (!booking) throw new NotFoundException('Booking not found.');

    const listing = await this.listingModel
      .findById(booking.listingId)
      .select('name property_type hostID')
      .exec();
    const isGuest = String(booking.userID) === requesterId;
    const isHost = listing && String(listing.hostID) === requesterId;
    if (!isGuest && !isHost)
      throw new ForbiddenException('You do not have access to this booking.');

    return {
      booking,
      listing: listing
        ? {
            name: listing.name,
            property_type: listing.property_type,
            _id: listing._id,
          }
        : null,
    };
  }
}
