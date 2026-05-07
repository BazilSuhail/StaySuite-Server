import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CreateBookingDto } from './dto/create-booking.dto';
import { FinalizeBookingDto } from './dto/finalize-booking.dto';
import { Booking } from '../../database/schemas/booking.schema';
import { Listing } from '../../database/schemas/listing.schema';
import { GuestBookings } from '../../database/schemas/guest-bookings.schema';
import { HostBookings } from '../../database/schemas/host-bookings.schema';
import { ListingBooking } from '../../database/schemas/listing-bookings.schema';
import { Notification } from '../../database/schemas/notifications.schema';
import { SocketGateway } from '../realtime/socket-gateway';
import { isObjectId } from '../../common/utils/query';
import { clampBlockedRange, enumerateDays } from './blocked-dates.util';

// Upserts create the per-user / per-listing documents on first use, so new accounts can book.
const UPSERT = { upsert: true, setDefaultsOnInsert: true };

// Longest allowed stay. Keeps getBlockedDates from expanding one booking into millions of dates.
export const MAX_STAY_NIGHTS = 90;

@Injectable()
export class GuestBookingsService {
  constructor(
    @InjectModel(Booking.name) private readonly bookingModel: Model<Booking>,
    @InjectModel(Listing.name) private readonly listingModel: Model<Listing>,
    @InjectModel(GuestBookings.name)
    private readonly guestBookingModel: Model<GuestBookings>,
    @InjectModel(HostBookings.name)
    private readonly hostBookingModel: Model<HostBookings>,
    @InjectModel(ListingBooking.name)
    private readonly listingBookingModel: Model<ListingBooking>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<Notification>,
    private readonly socketGateway: SocketGateway,
  ) {}

  // Create a new booking. The host and price-relevant data come from the server, not the client.
  async createBooking(createBookingDto: CreateBookingDto, userId: string) {
    const {
      listingId,
      checkIn,
      checkOut,
      guests,
      totalAmount,
      specialRequests,
    } = createBookingDto;

    const listing = isObjectId(listingId)
      ? await this.listingModel.findById(listingId).exec()
      : null;
    if (!listing) throw new NotFoundException('Listing not found');

    const start = new Date(checkIn);
    const end = new Date(checkOut);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid check-in or check-out date.');
    }
    if (end <= start)
      throw new BadRequestException('Check-out must be after check-in.');

    // Compared against UTC midnight, the same UTC day basis as the stored ISO dates.
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    if (start < todayUtc)
      throw new BadRequestException('Check-in cannot be in the past.');

    const nights = Math.ceil(
      (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000),
    );
    if (nights > MAX_STAY_NIGHTS)
      throw new BadRequestException(
        `Stays cannot be longer than ${MAX_STAY_NIGHTS} nights.`,
      );

    const amount = Number(totalAmount);
    if (!Number.isFinite(amount) || amount <= 0)
      throw new BadRequestException('Invalid total amount.');

    if (String(listing.hostID) === userId)
      throw new BadRequestException('You cannot book your own listing.');

    // Same-day turnover is allowed (a stay may end on the day another begins).
    // shortcut: check-then-insert is not atomic, two simultaneous requests can both pass; add a unique index or transaction to close it.
    const overlap = await this.bookingModel.exists({
      listingId,
      status: { $ne: 'rejected' },
      checkIn: { $lt: end },
      checkOut: { $gt: start },
    });
    if (overlap) throw new ConflictException('These dates are already booked.');

    const guestCounts =
      typeof guests === 'number'
        ? { adults: guests, children: 0, infants: 0 }
        : guests;

    const booking = await new this.bookingModel({
      listingId,
      userID: userId,
      checkIn: start,
      checkOut: end,
      guests: guestCounts,
      totalAmount: amount,
      specialRequests: specialRequests ?? '',
    }).save();
    const bookingId = String(booking._id);
    const hostId = String(listing.hostID);

    // allSettled: every write has finished before compensating, so no late push can follow the pull.
    const writes = await Promise.allSettled([
      this.listingBookingModel.updateOne(
        { _id: listingId },
        { $push: { bookings: bookingId } },
        UPSERT,
      ),
      this.guestBookingModel.updateOne(
        { _id: userId },
        { $push: { bookings: bookingId } },
        UPSERT,
      ),
      this.hostBookingModel.updateOne(
        { _id: hostId },
        { $push: { bookings: bookingId }, $inc: { bookingsMade: 1 } },
        UPSERT,
      ),
    ]);
    const failure = writes.find((write) => write.status === 'rejected');
    if (failure) {
      // Without this, the saved booking would block its dates, or user lists would keep a dead id.
      const hostCounted = writes[2].status === 'fulfilled';
      await Promise.allSettled([
        this.bookingModel.deleteOne({ _id: booking._id }).exec(),
        this.listingBookingModel.updateOne(
          { _id: listingId },
          { $pull: { bookings: bookingId } },
        ),
        this.guestBookingModel.updateOne(
          { _id: userId },
          { $pull: { bookings: bookingId } },
        ),
        this.hostBookingModel.updateOne(
          { _id: hostId },
          {
            $pull: { bookings: bookingId },
            ...(hostCounted ? { $inc: { bookingsMade: -1 } } : {}),
          },
        ),
      ]);
      throw (failure as PromiseRejectedResult).reason;
    }

    const message = {
      message: 'Your Listing has a new reservation',
      location: listing.address.suburb + ', ' + listing.address.country,
      details: specialRequests,
      listing_Id: listingId,
      bookingId: booking._id,
    };
    await this.notificationModel.updateOne(
      { _id: hostId },
      { $push: { notifications: message } },
      UPSERT,
    );
    this.socketGateway.sendMessageToUser(hostId, message);

    return { message: 'Booking created successfully!', booking };
  }

  // Blocked dates for a listing, derived from its bookings (rejected ones do not block).
  async getBlockedDates(listingId: string) {
    if (!isObjectId(listingId))
      throw new NotFoundException('Listing not found');

    const bookings = await this.bookingModel
      .find({ listingId, status: { $ne: 'rejected' } })
      .exec();

    // Clamped to a window from today, so a far-future or far-past booking cannot expand into millions of dates.
    const blockedDates = bookings.flatMap((booking) => {
      const { start, end } = clampBlockedRange(
        new Date(booking.checkIn),
        new Date(booking.checkOut),
      );
      return enumerateDays(start, end);
    });

    return { blockedDates };
  }

  // Get all bookings for a guest
  async getGuestBookings(userId: string) {
    const guestBookings = await this.guestBookingModel.findById(userId).exec();
    const ids = guestBookings?.bookings ?? [];

    // One query per collection instead of two per booking; the list order is kept.
    const validIds = ids.filter(isObjectId);
    const bookings = await this.bookingModel
      .find({ _id: { $in: validIds } })
      .exec();
    const bookingById = new Map(bookings.map((b) => [String(b._id), b]));
    const listings = await this.listingModel
      .find({ _id: { $in: bookings.map((b) => b.listingId) } })
      .select('name property_type bedrooms bathrooms')
      .exec();
    const listingById = new Map(listings.map((l) => [String(l._id), l]));

    return {
      bookings: validIds
        .map((bookingId) => bookingById.get(String(bookingId)))
        .filter((booking) => booking !== undefined)
        .map((booking) => {
          const listing = listingById.get(String(booking.listingId));
          return {
            ...booking.toObject(),
            listing: listing ? listing.toObject() : null,
          };
        }),
    };
  }

  // Get booking history for a guest
  async getGuestBookingsHistory(userId: string) {
    const guestBookings = await this.guestBookingModel.findById(userId).exec();
    if (!guestBookings || !guestBookings.bookingHistory.length) {
      throw new NotFoundException('No bookings history found for this user');
    }

    return { bookings: guestBookings.bookingHistory };
  }

  // Finalize a booking: only the guest who made it can do this, and only once.
  async finalizeBooking(
    finalizeBookingDto: FinalizeBookingDto,
    userId: string,
  ) {
    const { bookingId } = finalizeBookingDto;

    const booking = isObjectId(bookingId)
      ? await this.bookingModel.findById(bookingId).exec()
      : null;
    if (!booking) throw new NotFoundException('Booking not found');
    if (String(booking.userID) !== userId) {
      throw new ForbiddenException(
        'Only the guest who made this booking can finalize it.',
      );
    }

    // The web host page sets 'approved' and the guest page offers finalize only for it; 'confirmed' is also accepted.
    const FINALIZABLE_STATUSES = ['approved', 'confirmed'];
    if (!FINALIZABLE_STATUSES.includes(booking.status)) {
      throw new BadRequestException('Only approved bookings can be finalized.');
    }

    const listing = await this.listingModel.findById(booking.listingId).exec();
    if (!listing) throw new NotFoundException('Listing not found');

    // Guarded claim: only one concurrent caller can set finalized, so the writes below run once.
    const claimed = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: booking._id,
          status: { $in: FINALIZABLE_STATUSES },
          finalized: { $ne: true },
        },
        { $set: { finalized: true } },
      )
      .exec();
    if (!claimed) throw new ConflictException('Booking was already finalized.');

    const bookingObject = {
      listingId: booking.listingId,
      listingImage: listing.images?.placePicture,
      listingSuburb: listing.address.suburb,
      listingCountry: listing.address.country,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      guests: booking.guests,
      totalAmount: booking.totalAmount,
    };

    await this.guestBookingModel.updateOne(
      { _id: userId },
      {
        $pull: { bookings: bookingId },
        $push: { bookingHistory: bookingObject },
      },
      UPSERT,
    );
    await this.listingBookingModel.updateOne(
      { _id: booking.listingId },
      { $push: { previousBookings: bookingObject } },
      UPSERT,
    );
    // The host's bookingsMade was already counted when the booking was created, so it is not incremented here.
    await this.listingModel
      .updateOne({ _id: listing._id }, { $inc: { bookingsMade: 1 } })
      .exec();
    await this.hostBookingModel
      .updateOne({ _id: listing.hostID }, { $pull: { bookings: bookingId } })
      .exec();

    return { message: 'Booking finalized successfully.' };
  }
}
