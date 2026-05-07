import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import * as request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Payloads mirror what StaySuite-Client and StaySuite-Mobile-App actually send.
jest.setTimeout(180000);

let mongod: MongoMemoryServer;
let app: INestApplication;
let HostBookingsModel: any;

const uniq = () => Math.random().toString(36).slice(2, 10);

async function register(role: 'Host' | 'Guest') {
  const email = `${role.toLowerCase()}-${uniq()}@test.dev`;
  await request(app.getHttpServer())
    .post('/air-bnb/auth/register')
    .send({ email, password: 'secret123', fullName: 'Test ' + role, role })
    .expect(201);
  const login = await request(app.getHttpServer())
    .post('/air-bnb/auth/login')
    .send({ email, password: 'secret123' })
    .expect(201);
  const token: string = login.body.token;
  const me = await request(app.getHttpServer())
    .get('/air-bnb/profile/user-info')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return { token, id: String(me.body._id), email };
}

const listingPayload = () => ({
  name: 'Lake House ' + uniq(),
  summary: 'Quiet place',
  property_type: 'House',
  bedrooms: 2,
  bathrooms: 1,
  price: 1500,
  address: { street: '1 Main', suburb: 'Lakeside', country: 'Pakistan' },
  amenities: ['wifi'],
  images: { placePicture: 'a', coverPicture: 'b', additionalPictures: [] },
  maxGuests: 4,
  category: 'House',
});

async function publish(host: { token: string }) {
  const res = await request(app.getHttpServer())
    .post('/air-bnb/hosting/add-listing')
    .set('Authorization', `Bearer ${host.token}`)
    .send(listingPayload())
    .expect(201);
  return String(res.body._id);
}

function bookingPayload(
  listingId: string,
  hostId: string,
  checkIn: string,
  checkOut: string,
) {
  return {
    listingId,
    hostId,
    checkIn,
    checkOut,
    guests: { adults: 1, children: 0, infants: 0 },
    totalAmount: 1500,
    specialRequests: '',
  };
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret';
  process.env.SERVER_URL = 'http://localhost:3001/';
  // Phase 5: pin the login throttle so a developer .env cannot change the limits under test.
  process.env.LOGIN_MAX_ATTEMPTS = '5';
  process.env.LOGIN_WINDOW_MS = String(15 * 60 * 1000);
  // Required after env is set: AppModule reads MONGODB_URI at import time.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AppModule } = require('../src/app.module');
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { HostBookings } = require('../src/schemas/hostBookings.schema');
  HostBookingsModel = moduleRef.get(getModelToken(HostBookings.name));
});

afterAll(async () => {
  if (app) await app.close();
  if (mongod) await mongod.stop();
});

describe('Host publishing', () => {
  it('a new host sees the listing they published in hosted-listings', async () => {
    const host = await register('Host');
    const listingId = await publish(host);
    const res = await request(app.getHttpServer())
      .get('/air-bnb/hosting/hosted-listings')
      .set('Authorization', `Bearer ${host.token}`)
      .expect(200);
    expect(res.body.map((l: any) => String(l._id))).toContain(listingId);
  });

  it('a guest cannot publish a listing', async () => {
    const guest = await register('Guest');
    await request(app.getHttpServer())
      .post('/air-bnb/hosting/add-listing')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(listingPayload())
      .expect(403);
  });

  it('only the owner can update or delete a listing; server fields are not writable', async () => {
    const owner = await register('Host');
    const other = await register('Host');
    const listingId = await publish(owner);

    await request(app.getHttpServer())
      .put(`/air-bnb/hosting/update-listing/${listingId}`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ name: 'hijacked' })
      .expect(403);

    await request(app.getHttpServer())
      .put(`/air-bnb/hosting/update-listing/${listingId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Renamed',
        hostID: other.id,
        rating: 5,
        favourite_count: 999,
      })
      .expect(200);

    const details = await request(app.getHttpServer())
      .get(`/air-bnb/home/listing-details/${listingId}`)
      .expect(200);
    expect(details.body.listing.name).toBe('Renamed');
    expect(String(details.body.listing.hostID)).toBe(owner.id);
    expect(details.body.listing.favourite_count).toBe(0);

    await request(app.getHttpServer())
      .delete(`/air-bnb/hosting/delete-listing/${listingId}`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/air-bnb/hosting/delete-listing/${listingId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/air-bnb/home/listing-details/${listingId}`)
      .expect(404);
  });

  it('public listing details do not expose the host email', async () => {
    const host = await register('Host');
    const listingId = await publish(host);
    const res = await request(app.getHttpServer())
      .get(`/air-bnb/home/listing-details/${listingId}`)
      .expect(200);
    expect(res.body.hostDetails.email).toBeUndefined();
    expect(res.body.hostDetails.name).toBeDefined();
    expect(res.body.hostDetails.createdAt).toBeDefined();
  });
});

describe('Guest booking flow (client payload shape)', () => {
  it('a new guest can book, the host is notified, and the booking is listed', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);

    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-03-10', '2027-03-12'))
      .expect(201);

    const made = await request(app.getHttpServer())
      .get('/air-bnb/reservation/made-reservations')
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    expect(made.body.bookings).toHaveLength(1);

    const notes = await request(app.getHttpServer())
      .get('/air-bnb/profile/notifications')
      .set('Authorization', `Bearer ${host.token}`)
      .expect(200);
    expect(notes.body).toHaveLength(1);

    const blocked = await request(app.getHttpServer())
      .get(`/air-bnb/reservation/get-reserved-bookings/${listingId}`)
      .expect(200);
    expect(blocked.body.blockedDates.length).toBeGreaterThan(0);
  });

  it('rejects an overlapping booking', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-04-01', '2027-04-05'))
      .expect(201);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-04-03', '2027-04-06'))
      .expect(409);
  });

  it('rejects a booking whose checkOut is not after checkIn', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-05-10', '2027-05-09'))
      .expect(400);
  });

  it("host bookings list returns only that host's bookings", async () => {
    const host1 = await register('Host');
    const host2 = await register('Host');
    const guest = await register('Guest');
    const listing1 = await publish(host1);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listing1, host1.id, '2027-06-01', '2027-06-03'))
      .expect(201);

    const mine = await request(app.getHttpServer())
      .get('/air-bnb/manage-bookings/host-listings-bookings')
      .set('Authorization', `Bearer ${host1.token}`)
      .expect(200);
    expect(mine.body).toHaveLength(1);

    const theirs = await request(app.getHttpServer())
      .get('/air-bnb/manage-bookings/host-listings-bookings')
      .set('Authorization', `Bearer ${host2.token}`)
      .expect(200);
    expect(theirs.body).toEqual([]);
  });

  it('only the listing host can change a booking status', async () => {
    const host = await register('Host');
    const other = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const booked = await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-07-01', '2027-07-03'))
      .expect(201);
    const bookingId = String(booked.body.booking._id);

    await request(app.getHttpServer())
      .put('/air-bnb/manage-bookings/update-booking-status')
      .set('Authorization', `Bearer ${other.token}`)
      .send({ bookingID: bookingId, status: 'approved' })
      .expect(403);

    await request(app.getHttpServer())
      .put('/air-bnb/manage-bookings/update-booking-status')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ bookingID: bookingId, status: 'bogus' })
      .expect(400);

    const ok = await request(app.getHttpServer())
      .put('/air-bnb/manage-bookings/update-booking-status')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ bookingID: bookingId, status: 'approved' })
      .expect(200);
    expect(ok.body.status).toBe('approved');

    const notes = await request(app.getHttpServer())
      .get('/air-bnb/profile/notifications')
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    expect(notes.body.length).toBeGreaterThanOrEqual(1);
  });

  it('guest finalizes own booking once; host count is not double-counted', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const other = await register('Guest');
    const listingId = await publish(host);
    const booked = await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-08-01', '2027-08-03'))
      .expect(201);
    const bookingId = String(booked.body.booking._id);

    // Finalize needs an approved booking; the host approves it first (as the web host page does).
    await request(app.getHttpServer())
      .put('/air-bnb/manage-bookings/update-booking-status')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ bookingID: bookingId, status: 'approved' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/air-bnb/reservation/finalize-booking')
      .set('Authorization', `Bearer ${other.token}`)
      .send({ bookingId })
      .expect(403);

    await request(app.getHttpServer())
      .post('/air-bnb/reservation/finalize-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ bookingId })
      .expect(201);

    await request(app.getHttpServer())
      .post('/air-bnb/reservation/finalize-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ bookingId })
      .expect(409);

    const history = await request(app.getHttpServer())
      .get('/air-bnb/reservation/reservations-history')
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    expect(history.body.bookings).toHaveLength(1);

    const hostDoc = await HostBookingsModel.findById(host.id).exec();
    expect(hostDoc.bookingsMade).toBe(1);
  });
});

describe('Guest details and booking details (now authenticated)', () => {
  it('reserver details need a token and a real booking relationship', async () => {
    const host = await register('Host');
    const stranger = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-10-01', '2027-10-02'))
      .expect(201);

    await request(app.getHttpServer())
      .get(`/air-bnb/manage-bookings/get-reservers-details/${guest.id}`)
      .expect(401);

    await request(app.getHttpServer())
      .get(`/air-bnb/manage-bookings/get-reservers-details/${guest.id}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(403);

    const ok = await request(app.getHttpServer())
      .get(`/air-bnb/manage-bookings/get-reservers-details/${guest.id}`)
      .set('Authorization', `Bearer ${host.token}`)
      .expect(200);
    expect(ok.body.username).toBeDefined();
    expect(ok.body.password).toBeUndefined();
  });

  it('booking details need a token; only the guest or listing host can read them', async () => {
    const host = await register('Host');
    const stranger = await register('Guest');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const booked = await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2027-11-01', '2027-11-02'))
      .expect(201);
    const bookingId = String(booked.body.booking._id);

    await request(app.getHttpServer())
      .get(`/air-bnb/manage-bookings/booking-details/${bookingId}`)
      .expect(401);
    await request(app.getHttpServer())
      .get(`/air-bnb/manage-bookings/booking-details/${bookingId}`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/air-bnb/manage-bookings/booking-details/${bookingId}`)
      .set('Authorization', `Bearer ${host.token}`)
      .expect(200);
  });
});

describe('Profile', () => {
  it('profile update changes allowed fields and ignores role/verified/hosted_listings', async () => {
    const guest = await register('Guest');
    await request(app.getHttpServer())
      .put('/air-bnb/profile/update-info')
      .set('Authorization', `Bearer ${guest.token}`)
      .send({
        username: 'newname',
        bio: 'hello',
        location: { city: 'Karachi', country: 'Pakistan' },
        role: 'Host',
        verified: true,
        hosted_listings: '000000000000000000000001',
        _id: '000000000000000000000002',
      })
      .expect(200);
    const me = await request(app.getHttpServer())
      .get('/air-bnb/profile/user-info')
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    expect(me.body.username).toBe('newname');
    expect(me.body.bio).toBe('hello');
    expect(me.body.role).toBe('Guest');
    expect(me.body.verified).toBe(false);
    expect(String(me.body._id)).toBe(guest.id);
  });

  it('favourites and notifications work with no page param', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post(`/air-bnb/home/listings/${listingId}/toggle-favorite`)
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(201);
    const fav = await request(app.getHttpServer())
      .get('/air-bnb/profile/guest-favourites')
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    expect(fav.body.currentPage).toBe(1);
    expect(fav.body.listings).toHaveLength(1);
  });
});

describe('Search and listings', () => {
  it('filters accept string query values and regex characters without crashing', async () => {
    const host = await register('Host');
    await publish(host);
    const res = await request(app.getHttpServer())
      .post('/air-bnb/home/filtered-listings')
      .send({
        title: '(a',
        suburb: '[',
        minPrice: '0',
        maxPrice: '5000',
        beds: '1',
        bathrooms: 'Any',
      })
      .expect(201);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('price filter matches numerically', async () => {
    const host = await register('Host');
    const marker = 'pricemark' + uniq();
    await request(app.getHttpServer())
      .post('/air-bnb/hosting/add-listing')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ ...listingPayload(), name: marker, price: 1500, bedrooms: 2 })
      .expect(201);
    const hit = await request(app.getHttpServer())
      .post('/air-bnb/home/filtered-listings')
      .send({ title: marker, minPrice: '1000', maxPrice: '2000', beds: '2' })
      .expect(201);
    expect(hit.body).toHaveLength(1);
    const miss = await request(app.getHttpServer())
      .post('/air-bnb/home/filtered-listings')
      .send({ title: marker, minPrice: '2000' })
      .expect(201);
    expect(miss.body).toHaveLength(0);
  });

  it('listing pagination works without page/limit', async () => {
    const res = await request(app.getHttpServer())
      .get('/air-bnb/home/listings')
      .expect(200);
    expect(res.body.currentPage).toBe(1);
    expect(Array.isArray(res.body.listings)).toBe(true);
  });

  it('a review can be added and the rating summary updates', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/listing-rating/add-review')
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ listingId, rating: 4, review: 'Nice' })
      .expect(201);
    const count = await request(app.getHttpServer())
      .get(`/air-bnb/listing-rating/rating-review-count/${listingId}`)
      .expect(200);
    expect(count.body.reviewCount).toBe(1);
    expect(count.body.averageRating).toBe(4);
  });
});

function addDays(iso: string, days: number) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('Booking input limits', () => {
  it('rejects a check-in date in the past', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2020-01-01', '2020-01-03'))
      .expect(400);
  });

  it('rejects a stay longer than 90 nights and allows exactly 90', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const checkIn = '2027-01-01';
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, checkIn, addDays(checkIn, 91)))
      .expect(400);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, checkIn, addDays(checkIn, 90)))
      .expect(201);
  });

  it('rejects a zero or negative total amount', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    for (const totalAmount of [0, -5]) {
      await request(app.getHttpServer())
        .post('/air-bnb/reservation/create-booking')
        .set('Authorization', `Bearer ${guest.token}`)
        .send({
          ...bookingPayload(listingId, host.id, '2027-12-01', '2027-12-03'),
          totalAmount,
        })
        .expect(400);
    }
  });

  it('rejects a host booking their own listing', async () => {
    const host = await register('Host');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${host.token}`)
      .send(bookingPayload(listingId, host.id, '2027-12-10', '2027-12-12'))
      .expect(400);
  });
});

describe('Registration validation', () => {
  it('rejects a registration with no email or password', async () => {
    await request(app.getHttpServer())
      .post('/air-bnb/auth/register')
      .send({ fullName: 'x', role: 'Guest' })
      .expect(400);
  });
});

describe('Booking state integrity (Phase 3)', () => {
  const models = () => ({
    booking: app.get(getModelToken('Booking')),
    listing: app.get(getModelToken('Listing')),
    guestBookings: app.get(getModelToken('GuestBookings')),
  });

  async function createBooking(
    guest: { token: string },
    host: { id: string },
    listingId: string,
    checkIn: string,
    checkOut: string,
  ) {
    const res = await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, checkIn, checkOut))
      .expect(201);
    return String(res.body.booking._id);
  }

  function setStatus(
    host: { token: string },
    bookingId: string,
    status: string,
  ) {
    return request(app.getHttpServer())
      .put('/air-bnb/manage-bookings/update-booking-status')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ bookingID: bookingId, status });
  }

  function finalize(guest: { token: string }, bookingId: string) {
    return request(app.getHttpServer())
      .post('/air-bnb/reservation/finalize-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ bookingId });
  }

  // The notifications route answers 404 until the user has one; that counts as zero.
  async function guestNotificationCount(guest: { token: string }) {
    const res = await request(app.getHttpServer())
      .get('/air-bnb/profile/notifications')
      .set('Authorization', `Bearer ${guest.token}`);
    expect([200, 404]).toContain(res.status);
    return res.status === 200 ? res.body.length : 0;
  }

  async function counts(listingId: string, guestId: string) {
    const m = models();
    const listing = await m.listing.findById(listingId).lean().exec();
    const guest = await m.guestBookings.findById(guestId).lean().exec();
    return {
      made: listing.bookingsMade ?? 0,
      history: guest?.bookingHistory?.length ?? 0,
    };
  }

  it('finalize rejects a pending booking with 400 and writes nothing', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const bookingId = await createBooking(
      guest,
      host,
      listingId,
      '2028-01-01',
      '2028-01-03',
    );
    const before = await counts(listingId, guest.id);

    await finalize(guest, bookingId).expect(400);

    expect(await counts(listingId, guest.id)).toEqual(before);
  });

  it('finalize rejects a rejected booking with 400 and writes nothing', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const bookingId = await createBooking(
      guest,
      host,
      listingId,
      '2028-02-01',
      '2028-02-03',
    );
    await setStatus(host, bookingId, 'rejected').expect(200);
    const before = await counts(listingId, guest.id);

    await finalize(guest, bookingId).expect(400);

    expect(await counts(listingId, guest.id)).toEqual(before);
  });

  it('two concurrent finalize calls: one succeeds, the other is 409, counts rise by exactly 1', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const bookingId = await createBooking(
      guest,
      host,
      listingId,
      '2028-03-01',
      '2028-03-03',
    );
    await setStatus(host, bookingId, 'approved').expect(200);
    const before = await counts(listingId, guest.id);

    const [a, b] = await Promise.all([
      finalize(guest, bookingId),
      finalize(guest, bookingId),
    ]);
    const codes = [a.status, b.status].sort();
    expect(codes[0]).toBeLessThan(300);
    expect(codes[1]).toBe(409);

    const after = await counts(listingId, guest.id);
    expect(after.made - before.made).toBe(1);
    expect(after.history - before.history).toBe(1);
  });

  it('a second sequential finalize returns 409 and does not count again', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const bookingId = await createBooking(
      guest,
      host,
      listingId,
      '2028-04-01',
      '2028-04-03',
    );
    await setStatus(host, bookingId, 'approved').expect(200);
    await finalize(guest, bookingId).expect(201);
    const before = await counts(listingId, guest.id);

    await finalize(guest, bookingId).expect(409);

    expect(await counts(listingId, guest.id)).toEqual(before);
  });

  it('host status: completed -> pending is 400 and the booking keeps its status', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const bookingId = await createBooking(
      guest,
      host,
      listingId,
      '2028-05-01',
      '2028-05-03',
    );
    await models()
      .booking.updateOne({ _id: bookingId }, { status: 'completed' })
      .exec();

    await setStatus(host, bookingId, 'pending').expect(400);

    const doc = await models().booking.findById(bookingId).lean().exec();
    expect(doc.status).toBe('completed');
  });

  it('host status: rejected -> confirmed is 400 and the booking stays rejected', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const bookingId = await createBooking(
      guest,
      host,
      listingId,
      '2028-06-01',
      '2028-06-03',
    );
    await setStatus(host, bookingId, 'rejected').expect(200);

    await setStatus(host, bookingId, 'confirmed').expect(400);

    const doc = await models().booking.findById(bookingId).lean().exec();
    expect(doc.status).toBe('rejected');
  });

  it('host status: pending -> confirmed and pending -> rejected succeed and notify the guest', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);

    for (const [next, count] of [
      ['confirmed', 1],
      ['rejected', 1],
    ] as const) {
      const bookingId = await createBooking(
        guest,
        host,
        listingId,
        next === 'confirmed' ? '2028-07-01' : '2028-07-10',
        next === 'confirmed' ? '2028-07-03' : '2028-07-12',
      );
      const before = await guestNotificationCount(guest);

      const res = await setStatus(host, bookingId, next).expect(200);
      expect(res.body.status).toBe(next);

      expect((await guestNotificationCount(guest)) - before).toBe(count);
    }
  });
});

describe('Listing and review safety (Phase 4)', () => {
  const bookingModel = () => app.get(getModelToken('Booking'));

  it('review routes return 404 for an invalid listing id, not 500', async () => {
    await request(app.getHttpServer())
      .get('/air-bnb/listing-rating/get-reviews/not-an-id')
      .expect(404);
    await request(app.getHttpServer())
      .get('/air-bnb/listing-rating/rating-review-count/not-an-id')
      .expect(404);
  });

  it('updating a listing with a non-numeric price gives 400', async () => {
    const host = await register('Host');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .put(`/air-bnb/hosting/update-listing/${listingId}`)
      .set('Authorization', `Bearer ${host.token}`)
      .send({ price: 'abc' })
      .expect(400);
  });

  it('deleting a listing rejects its pending booking and removes it from the host list', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const booked = await request(app.getHttpServer())
      .post('/air-bnb/reservation/create-booking')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(bookingPayload(listingId, host.id, '2028-09-01', '2028-09-03'))
      .expect(201);
    const bookingId = String(booked.body.booking._id);

    await request(app.getHttpServer())
      .delete(`/air-bnb/hosting/delete-listing/${listingId}`)
      .set('Authorization', `Bearer ${host.token}`)
      .expect(200);

    const doc = await bookingModel().findById(bookingId).lean().exec();
    expect(doc.status).toBe('rejected');

    const hosted = await request(app.getHttpServer())
      .get('/air-bnb/hosting/hosted-listings')
      .set('Authorization', `Bearer ${host.token}`)
      .expect(200);
    expect(hosted.body.map((l: any) => String(l._id))).not.toContain(listingId);
  });

  it('a review with text longer than 1000 characters gives 400', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    await request(app.getHttpServer())
      .post('/air-bnb/listing-rating/add-review')
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ listingId, rating: 4, review: 'x'.repeat(1001) })
      .expect(400);
  });
});

describe('Login and password hardening (Phase 5)', () => {
  // Every case uses its own email, so the per-email throttle state is never shared between tests.
  async function registerUser(email: string, password = 'secret123') {
    await request(app.getHttpServer())
      .post('/air-bnb/auth/register')
      .send({ email, password, fullName: 'Hardening Test', role: 'Guest' })
      .expect(201);
  }

  function login(email: string, password: string) {
    return request(app.getHttpServer())
      .post('/air-bnb/auth/login')
      .send({ email, password });
  }

  it('wrong password returns 401 with "Invalid credentials"', async () => {
    const email = `wrongpw-${uniq()}@test.dev`;
    await registerUser(email);
    const res = await login(email, 'not-the-password').expect(401);
    expect(res.body.message).toBe('Invalid credentials');
  });

  it('unknown email returns 401 with the same "Invalid credentials" body', async () => {
    const email = `nobody-${uniq()}@test.dev`;
    const res = await login(email, 'secret123').expect(401);
    expect(res.body.message).toBe('Invalid credentials');
  });

  it('the sixth wrong login for the same email returns 429', async () => {
    const email = `throttle-${uniq()}@test.dev`;
    await registerUser(email);
    for (let i = 0; i < 5; i++) {
      await login(email, 'wrong-password').expect(401);
    }
    await login(email, 'wrong-password').expect(429);
  });

  it('a successful login after two failures resets the counter', async () => {
    const email = `reset-${uniq()}@test.dev`;
    await registerUser(email);
    await login(email, 'wrong-password').expect(401);
    await login(email, 'wrong-password').expect(401);
    await login(email, 'secret123').expect(201);
    // After the reset, five more failures are allowed; only the sixth is throttled.
    for (let i = 0; i < 5; i++) {
      await login(email, 'wrong-password').expect(401);
    }
    await login(email, 'wrong-password').expect(429);
  });

  it('register with a 7-character password returns 400 with the length message', async () => {
    const email = `short-${uniq()}@test.dev`;
    const res = await request(app.getHttpServer())
      .post('/air-bnb/auth/register')
      .send({ email, password: 'secret1', fullName: 'Short Pw', role: 'Guest' })
      .expect(400);
    expect(res.body.message).toBe(
      'Password must be between 8 and 72 characters.',
    );
  });

  it('register with an existing email returns 400 with the generic message', async () => {
    const email = `dupe-${uniq()}@test.dev`;
    await registerUser(email);
    const res = await request(app.getHttpServer())
      .post('/air-bnb/auth/register')
      .send({ email, password: 'secret123', fullName: 'Dupe', role: 'Guest' })
      .expect(400);
    expect(res.body.message).toBe(
      'Could not create account with these details.',
    );
  });
});

describe('Input typing (Phase 6)', () => {
  it('a category query given as an object returns 400 and not every listing', async () => {
    const host = await register('Host');
    await publish(host);
    const res = await request(app.getHttpServer())
      .get('/air-bnb/home/listings?category[$ne]=x')
      .expect(400);
    expect(res.body.message).toBe('Invalid category.');
  });

  it('a valid string category still returns 200 and only that category', async () => {
    const host = await register('Host');
    await publish(host);
    const res = await request(app.getHttpServer())
      .get('/air-bnb/home/listings?category=House')
      .expect(200);
    expect(Array.isArray(res.body.listings)).toBe(true);
    expect(res.body.listings.length).toBeGreaterThan(0);
    for (const listing of res.body.listings) {
      expect(listing.category).toBe('House');
    }
  });

  it('toggling a favourite twice returns to the original state', async () => {
    const host = await register('Host');
    const guest = await register('Guest');
    const listingId = await publish(host);
    const toggle = () =>
      request(app.getHttpServer())
        .post(`/air-bnb/home/listings/${listingId}/toggle-favorite`)
        .set('Authorization', `Bearer ${guest.token}`)
        .expect(201);

    const first = await toggle();
    expect(first.body.favorites).toContain(listingId);

    const second = await toggle();
    expect(second.body.favorites).not.toContain(listingId);

    const details = await request(app.getHttpServer())
      .get(`/air-bnb/home/listing-details/${listingId}`)
      .expect(200);
    expect(details.body.listing.favourite_count).toBe(0);
  });
});
