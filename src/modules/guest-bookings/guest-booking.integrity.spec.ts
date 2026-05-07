import { BadRequestException } from '@nestjs/common';
import { GuestBookingsService } from './guest-booking.service';

// Mock-based checks for booking integrity: createBooking compensation and finalize status rules.
const LISTING_ID = '65a000000000000000000001';
const BOOKING_ID = 'b1';
// finalize validates the id as a 24-char ObjectId, so its tests need a real-shaped one.
const FINAL_ID = '65c000000000000000000001';

const query = (value: unknown): any => ({
  exec: jest.fn().mockResolvedValue(value),
  select: jest.fn(() => query(value)),
});

function build() {
  const savedDoc: any = {
    _id: BOOKING_ID,
    deleteOne: jest.fn(() => query({})),
  };
  const bookingModel: any = jest.fn().mockImplementation((data) => ({
    ...data,
    _id: BOOKING_ID,
    save: jest.fn().mockResolvedValue({ ...savedDoc, ...data }),
  }));
  bookingModel.exists = jest.fn().mockResolvedValue(null);
  bookingModel.findById = jest.fn();
  bookingModel.deleteOne = jest.fn(() => query({}));
  bookingModel.findByIdAndDelete = jest.fn(() => query({}));
  bookingModel.findOneAndDelete = jest.fn(() => query({}));
  bookingModel.deleteMany = jest.fn(() => query({}));

  const listingModel: any = {
    findById: jest.fn(() =>
      query({
        _id: LISTING_ID,
        hostID: 'h1',
        address: { suburb: 'Lakeside', country: 'Pakistan' },
        images: {},
      }),
    ),
    updateOne: jest.fn(() => query({})),
  };
  const guestBookingModel: any = {
    updateOne: jest.fn().mockResolvedValue({}),
    findById: jest.fn(() => query(null)),
  };
  const hostBookingModel: any = { updateOne: jest.fn(() => query({})) };
  const listingBookingModel: any = {
    updateOne: jest.fn().mockResolvedValue({}),
  };
  const notificationModel: any = { updateOne: jest.fn().mockResolvedValue({}) };
  const socketGateway: any = { sendMessageToUser: jest.fn() };

  const service = new GuestBookingsService(
    bookingModel,
    listingModel,
    guestBookingModel,
    hostBookingModel,
    listingBookingModel,
    notificationModel,
    socketGateway,
  );
  return {
    service,
    bookingModel,
    listingModel,
    guestBookingModel,
    hostBookingModel,
    listingBookingModel,
    notificationModel,
    socketGateway,
    savedDoc,
  };
}

const createDto = {
  listingId: LISTING_ID,
  checkIn: '2027-03-10',
  checkOut: '2027-03-12',
  guests: { adults: 1, children: 0, infants: 0 },
  totalAmount: 1500,
  specialRequests: '',
};

describe('createBooking compensation (DB7)', () => {
  it('rethrows and deletes the booking when one of the upserts fails', async () => {
    const m = build();
    m.listingBookingModel.updateOne.mockRejectedValue(new Error('boom'));

    await expect(
      m.service.createBooking(createDto as any, 'g1'),
    ).rejects.toThrow('boom');

    const deleteMethods = [
      m.savedDoc.deleteOne,
      m.bookingModel.deleteOne,
      m.bookingModel.findByIdAndDelete,
      m.bookingModel.findOneAndDelete,
      m.bookingModel.deleteMany,
    ];
    expect(deleteMethods.some((fn) => fn.mock.calls.length > 0)).toBe(true);
  });

  it('pulls the dead booking id from guest, host and listing lists and undoes the host count', async () => {
    const m = build();
    m.guestBookingModel.updateOne
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue({});

    await expect(
      m.service.createBooking(createDto as any, 'g1'),
    ).rejects.toThrow('boom');

    const pull = { $pull: { bookings: BOOKING_ID } };
    expect(m.listingBookingModel.updateOne).toHaveBeenCalledWith(
      { _id: LISTING_ID },
      pull,
    );
    expect(m.guestBookingModel.updateOne).toHaveBeenCalledWith(
      { _id: 'g1' },
      pull,
    );
    // The host write succeeded, so its counter is rolled back too.
    expect(m.hostBookingModel.updateOne).toHaveBeenCalledWith(
      { _id: 'h1' },
      { $pull: { bookings: BOOKING_ID }, $inc: { bookingsMade: -1 } },
    );
  });

  it('does not decrement the host counter when the host write itself failed', async () => {
    const m = build();
    m.hostBookingModel.updateOne
      .mockImplementationOnce(() => Promise.reject(new Error('boom')))
      .mockImplementation(() => query({}));

    await expect(
      m.service.createBooking(createDto as any, 'g1'),
    ).rejects.toThrow('boom');

    expect(m.hostBookingModel.updateOne).toHaveBeenLastCalledWith(
      { _id: 'h1' },
      { $pull: { bookings: BOOKING_ID } },
    );
  });

  it('does not send the host notification when an upsert fails', async () => {
    const m = build();
    m.guestBookingModel.updateOne.mockRejectedValue(new Error('boom'));

    await expect(
      m.service.createBooking(createDto as any, 'g1'),
    ).rejects.toThrow('boom');

    expect(m.notificationModel.updateOne).not.toHaveBeenCalled();
    expect(m.socketGateway.sendMessageToUser).not.toHaveBeenCalled();
  });
});

describe('finalizeBooking status rule (DB4)', () => {
  for (const status of ['pending', 'rejected', 'completed']) {
    it(`rejects a ${status} booking with 400 and writes nothing`, async () => {
      const m = build();
      m.bookingModel.findById.mockReturnValue(
        query({ _id: FINAL_ID, userID: 'g1', listingId: LISTING_ID, status }),
      );

      await expect(
        m.service.finalizeBooking({ bookingId: FINAL_ID } as any, 'g1'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(m.guestBookingModel.updateOne).not.toHaveBeenCalled();
      expect(m.listingBookingModel.updateOne).not.toHaveBeenCalled();
      expect(m.listingModel.updateOne).not.toHaveBeenCalled();
      expect(m.hostBookingModel.updateOne).not.toHaveBeenCalled();
    });
  }
});
