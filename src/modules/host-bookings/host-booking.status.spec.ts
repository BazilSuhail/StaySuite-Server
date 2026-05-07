import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { HostBookingsService } from './host-booking.service';

// Mock-based checks for host booking status transitions (DB14).
const BOOKING_ID = '65b000000000000000000001';
const LISTING_ID = '65a000000000000000000001';

const query = (value: unknown): any => ({
  exec: jest.fn().mockResolvedValue(value),
  select: jest.fn(() => query(value)),
});

function build(existingStatus: string, writeResult: unknown) {
  const existing = {
    _id: BOOKING_ID,
    listingId: LISTING_ID,
    userID: 'g1',
    status: existingStatus,
    checkIn: new Date('2027-07-01T00:00:00Z'),
    checkOut: new Date('2027-07-03T00:00:00Z'),
  };
  const bookingModel: any = {
    findById: jest.fn(() => query(existing)),
    findByIdAndUpdate: jest.fn(() => query(writeResult)),
    findOneAndUpdate: jest.fn(() => query(writeResult)),
  };
  const listingModel: any = {
    findById: jest.fn(() =>
      query({
        _id: LISTING_ID,
        hostID: 'h1',
        address: { suburb: 'Lakeside', country: 'Pakistan' },
      }),
    ),
  };
  const hostBookingModel: any = { updateOne: jest.fn(() => query({})) };
  const notificationModel: any = { updateOne: jest.fn(() => query({})) };
  const userModel: any = {
    findById: jest.fn(() => query({ username: 'host' })),
  };
  const socketGateway: any = { sendMessageToUser: jest.fn() };

  const service = new HostBookingsService(
    bookingModel,
    listingModel,
    hostBookingModel,
    notificationModel,
    userModel,
    socketGateway,
  );
  return { service, bookingModel, notificationModel, socketGateway };
}

const updated = (status: string) => ({
  _id: BOOKING_ID,
  listingId: LISTING_ID,
  userID: 'g1',
  status,
  checkIn: new Date('2027-07-01T00:00:00Z'),
  checkOut: new Date('2027-07-03T00:00:00Z'),
});

// Every write method a fix might use; the test does not depend on which one is called.
function writeCalls(m: { bookingModel: any }) {
  return [
    m.bookingModel.findByIdAndUpdate,
    m.bookingModel.findOneAndUpdate,
  ].flatMap((fn) => fn.mock.calls);
}

describe('host booking status transitions (DB14)', () => {
  it('rejects completed -> pending with 400 and does not write', async () => {
    const m = build('completed', updated('pending'));
    await expect(
      m.service.updateBookingStatus(BOOKING_ID, 'pending', 'h1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(writeCalls(m)).toHaveLength(0);
  });

  it('rejects rejected -> confirmed with 400 and does not write', async () => {
    const m = build('rejected', updated('confirmed'));
    await expect(
      m.service.updateBookingStatus(BOOKING_ID, 'confirmed', 'h1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(writeCalls(m)).toHaveLength(0);
  });

  for (const next of ['confirmed', 'rejected']) {
    it(`allows pending -> ${next}, saves the guest notification before the socket message`, async () => {
      const m = build('pending', updated(next));
      const order: string[] = [];
      m.notificationModel.updateOne.mockImplementation(() => {
        order.push('notify');
        return query({});
      });
      m.socketGateway.sendMessageToUser.mockImplementation(() => {
        order.push('socket');
      });

      const result: any = await m.service.updateBookingStatus(
        BOOKING_ID,
        next,
        'h1',
      );

      expect(result.status).toBe(next);
      expect(m.notificationModel.updateOne).toHaveBeenCalledTimes(1);
      expect(m.socketGateway.sendMessageToUser).toHaveBeenCalledTimes(1);
      expect(order).toEqual(['notify', 'socket']);
    });
  }

  it('returns 409 when a concurrent update wins (write returns null)', async () => {
    const m = build('pending', null);
    const err = await m.service
      .updateBookingStatus(BOOKING_ID, 'confirmed', 'h1')
      .catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(m.socketGateway.sendMessageToUser).not.toHaveBeenCalled();
    expect(m.notificationModel.updateOne).not.toHaveBeenCalled();
  });

  it('a booking missing after the write gives an HTTP error below 500, not a TypeError', async () => {
    const m = build('pending', null);
    const err = await m.service
      .updateBookingStatus(BOOKING_ID, 'rejected', 'h1')
      .catch((e) => e);
    expect(err).not.toBeInstanceOf(TypeError);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBeLessThan(500);
  });
});
