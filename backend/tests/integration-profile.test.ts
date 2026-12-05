import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Profil połączenia: hotel rozmawia z API grupy, która ma własne adresy, nazwy pól,
// sposób logowania i kopertę odpowiedzi. Serwer poniżej udaje taką grupę.
const directory = mkdtempSync(path.join(tmpdir(), 'aurora-profile-'));
process.env.DATABASE_PATH = path.join(directory, 'profile.sqlite');
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.CONFIG_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ALLOWED_PARTNER_HOSTS = 'localhost,127.0.0.1';
process.env.ALLOW_PRIVATE_PARTNER_HOSTS = 'localhost,127.0.0.1';
process.env.ADMIN_EMAIL = 'profile-admin@example.test';
process.env.ADMIN_PASSWORD = 'Test-profile-admin-2026';
process.env.LOGIN_RATE_LIMIT = '1000';
process.env.PUBLIC_RATE_LIMIT = '10000';

let app: any;
let admin: any;
let database: typeof import('../src/db.js');
let server: Server;
let port: number;
const seen: { method: string; url: string; headers: IncomingMessage['headers']; body: any }[] = [];
const warsawToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date());
const day = (offset: number) => {
  const d = new Date(`${warsawToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
async function write(method: 'post' | 'patch', route: string, body: unknown = {}, headers = {}) {
  const csrf = await admin.get('/api/v1/auth/csrf');
  let call = admin[method](`/api/v1${route}`).set('X-CSRF-Token', csrf.body.csrfToken);
  for (const [name, value] of Object.entries(headers)) call = call.set(name, value as string);
  return call.send(body);
}

// „Grupa A2”: usługi pod /api/v2, odpowiedzi w kopercie { data: … }, własne nazwy pól
// i stany, token w parametrze adresu, obowiązkowy nagłówek X-Group.
const bookings = new Map<string, any>();
function partnerApi(req: IncomingMessage, body: any) {
  const url = new URL(req.url!, 'http://x');
  if (url.searchParams.get('token') !== 'a2-secret' || req.headers['x-group'] !== 'C')
    return [401, { error: 'unauthorized' }] as const;
  if (url.pathname === '/api/v2/ping') return [200, { data: { alive: true } }] as const;
  if (url.pathname === '/api/v2/services')
    return [
      200,
      { data: { services: [{ serviceId: 'MAS-60', title: 'Masaż klasyczny', minutes: 60 }] } },
    ] as const;
  if (url.pathname === '/api/v2/slots')
    return [
      200,
      {
        data: {
          items: [
            {
              offerId: url.searchParams.get('service'),
              startsAt: url.searchParams.get('from'),
              endsAt: url.searchParams.get('to'),
              available: true,
            },
          ],
        },
      },
    ] as const;
  if (url.pathname === '/api/v2/reservations' && req.method === 'PUT') {
    const ref = `A2-${bookings.size + 1}`;
    const booking = {
      ref,
      state: 'BOOKED',
      period: { from: body.slot.from, to: body.slot.to },
      requestId: body.requestId,
    };
    bookings.set(ref, booking);
    return [200, { data: booking }] as const;
  }
  const cancel = url.pathname.match(/^\/api\/v2\/reservations\/([^/]+)$/);
  if (cancel && req.method === 'DELETE') {
    const booking = bookings.get(decodeURIComponent(cancel[1]!));
    if (!booking) return [404, {}] as const;
    booking.state = 'CANCELLED';
    return [200, { data: { ...booking, requestId: req.headers['idempotency-key'] } }] as const;
  }
  return [404, {}] as const;
}
const profile = {
  auth: { type: 'query', name: 'token' },
  headers: { 'X-Group': 'C' },
  idempotencyHeader: 'Idempotency-Key',
  responseEnvelope: 'data',
  endpoints: {
    health: { path: '/v2/ping' },
    offers: { path: '/v2/services' },
    availability: { path: '/v2/slots?service={offerId}&from={startsAt}&to={endsAt}' },
    createBooking: { method: 'PUT', path: '/v2/reservations' },
    cancelBooking: { method: 'DELETE', path: '/v2/reservations/{externalId}' },
  },
  requestFields: {
    createBooking: {
      operationId: 'requestId',
      reservationId: 'hotel.reservation',
      offerId: 'service.id',
      guestName: 'client.name',
      startsAt: 'slot.from',
      endsAt: 'slot.to',
    },
  },
  requestExtras: { createBooking: { source: 'aurora-hotel' } },
  responseFields: {
    health: { ok: 'alive' },
    offers: {
      items: 'services',
      'item.id': 'serviceId',
      'item.name': 'title',
      'item.durationMinutes': 'minutes',
    },
    createBooking: {
      id: 'ref',
      status: 'state',
      startsAt: 'period.from',
      endsAt: 'period.to',
      operationId: 'requestId',
    },
    cancelBooking: {
      id: 'ref',
      status: 'state',
      startsAt: 'period.from',
      endsAt: 'period.to',
      operationId: 'requestId',
    },
  },
  statusMap: {
    BOOKED: 'confirmed',
    DONE: 'completed',
    CANCELLED: 'cancelled',
    REFUSED: 'rejected',
  },
};

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const [status, json] = partnerApi(req, body);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
  const { createApp } = await import('../src/app.js');
  database = await import('../src/db.js');
  const { seed } = await import('../src/seed.js');
  await seed();
  app = createApp();
  admin = request.agent(app);
  const csrf = await admin.get('/api/v1/auth/csrf');
  const login = await admin
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf.body.csrfToken)
    .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  expect(login.status).toBe(200);
});
afterAll(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  database?.db.close();
  rmSync(directory, { recursive: true, force: true });
});

describe('Profil połączenia z API innej grupy', () => {
  it('Bez profilu panel pokazuje domyślny kontrakt i listę operacji do ustawienia', async () => {
    const result = await admin.get('/api/v1/admin/integrations/A');
    expect(result.status).toBe(200);
    expect(result.body.profile).toEqual({});
    expect(result.body.effectiveProfile.endpoints.createBooking).toEqual({
      method: 'POST',
      path: '/bookings',
    });
    expect(result.body.effectiveProfile.auth).toEqual({
      type: 'header',
      name: 'X-API-Key',
      username: '',
    });
    expect(result.body.operations.map((x: any) => x.id)).toEqual([
      'health',
      'offers',
      'availability',
      'createBooking',
      'bookingStatus',
      'operationStatus',
      'cancelBooking',
    ]);
  });

  it('Odrzuca profil z nieznaną operacją, złą zmienną w ścieżce i zastrzeżonym nagłówkiem', async () => {
    const cases: [unknown, string][] = [
      [{ endpoints: { voucherCheck: { path: '/x' } } }, 'UNKNOWN_PARTNER_OPERATION'],
      [
        { endpoints: { bookingStatus: { path: '/b/{reservationId}' } } },
        'INVALID_ENDPOINT_TEMPLATE',
      ],
      [{ headers: { Host: 'evil.example' } }, 'VALIDATION_ERROR'],
      [{ endpoints: { offers: { path: '//evil.example/x' } } }, 'VALIDATION_ERROR'],
      [{ endpoints: { offers: { path: '/../admin' } } }, 'VALIDATION_ERROR'],
      [{ auth: { type: 'basic' } }, 'VALIDATION_ERROR'],
      [{ statusMap: { OK: 'paid' } }, 'VALIDATION_ERROR'],
    ];
    for (const [value, code] of cases) {
      const result = await write('patch', '/admin/integrations/A', { profile: value });
      expect(result.status, JSON.stringify(value)).toBe(400);
      expect(result.body.error.code, JSON.stringify(value)).toBe(code);
    }
  });

  it('Podgląd pokazuje żądanie bez sekretu i sprawdza mapowanie przykładowej odpowiedzi', async () => {
    await write('patch', '/admin/integrations/A', {
      mode: 'demo',
      baseUrl: `http://127.0.0.1:${port}/api`,
      secret: 'a2-secret',
    });
    const result = await write('post', '/admin/integrations/A/preview', {
      operation: 'createBooking',
      profile,
      response: {
        data: {
          ref: 'A2-77',
          state: 'BOOKED',
          period: { from: '2027-06-16T09:00:00Z', to: '2027-06-16T10:00:00Z' },
          requestId: 'op-1',
        },
      },
    });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    const sent = result.body.request;
    expect(sent.method).toBe('PUT');
    expect(sent.url).toBe(
      `http://127.0.0.1:${port}/api/v2/reservations?token=%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2`,
    );
    expect(JSON.stringify(result.body)).not.toContain('a2-secret');
    expect(sent.headers['X-Group']).toBe('C');
    expect(sent.headers['Idempotency-Key']).toBeTruthy();
    expect(sent.body).toMatchObject({
      requestId: expect.any(String),
      service: { id: 'A-MASSAGE' },
      client: { name: 'Anna Testowa' },
      slot: { from: '2027-06-16T09:00:00Z' },
      hotel: { reservation: expect.any(String) },
      source: 'aurora-hotel',
    });
    expect(result.body.response).toMatchObject({
      valid: true,
      problems: [],
      mapped: { id: 'A2-77', status: 'confirmed', operationId: 'op-1' },
    });
    const broken = await write('post', '/admin/integrations/A/preview', {
      operation: 'createBooking',
      profile,
      response: { data: { ref: 'A2-78', state: 'WHATEVER' } },
    });
    expect(broken.body.response.valid).toBe(false);
    expect(broken.body.response.problems.join(' ')).toContain('status');
  });

  it('Rozmawia z API grupy: test, katalog, zamówienie przez PUT i anulowanie przez DELETE', async () => {
    const saved = await write('patch', '/admin/integrations/A', { mode: 'real', profile });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.profile).toEqual(profile);
    expect(saved.body.secret).toBe('••••••••');

    const test = await write('post', '/admin/integrations/A/test');
    expect(test.status, JSON.stringify(test.body)).toBe(200);
    const catalog = await admin.get('/api/v1/admin/integrations/A/catalog');
    expect(catalog.status, JSON.stringify(catalog.body)).toBe(200);
    expect(catalog.body.items).toEqual([
      expect.objectContaining({ id: 'MAS-60', name: 'Masaż klasyczny', durationMinutes: 60 }),
    ]);

    const room = await write('post', '/admin/rooms', {
      number: `P-${randomUUID().slice(0, 6)}`,
      type: 'Profil',
      description: '',
      capacity: 2,
      nightlyRateMinor: 20000,
      equipment: [],
      active: true,
    });
    const pack = await write('post', '/admin/packages', {
      name: `A2 ${randomUUID().slice(0, 6)}`,
      description: 'Masaż u grupy z innym API',
      priceMinor: 10000,
      active: true,
      items: [{ name: 'Masaż', partner: 'A', offerId: 'MAS-60', quantity: 1 }],
    });
    expect(pack.status, JSON.stringify(pack.body)).toBe(201);
    const reservation = await write(
      'post',
      '/reservations',
      {
        roomId: room.body.id,
        packageId: pack.body.id,
        checkIn: day(0),
        checkOut: day(2),
        guestNames: ['Jan Profilowy'],
      },
      { 'Idempotency-Key': randomUUID() },
    );
    expect(reservation.status, JSON.stringify(reservation.body)).toBe(201);
    const item = reservation.body.items[0];
    const startsAt = `${day(1)}T10:00:00Z`;
    const endsAt = `${day(1)}T11:00:00Z`;
    const booked = await write('post', `/reservations/${reservation.body.id}/partner-bookings`, {
      itemId: item.id,
      guestIndex: 0,
      startsAt,
      endsAt,
    });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    expect(booked.body).toMatchObject({ status: 'confirmed', externalId: 'A2-1' });
    const put = seen.find((x) => x.method === 'PUT')!;
    expect(put.url).toBe('/api/v2/reservations?token=a2-secret');
    expect(put.headers['x-group']).toBe('C');
    expect(put.headers['idempotency-key']).toBe(put.body.requestId);
    expect(put.body).toMatchObject({
      service: { id: 'MAS-60' },
      client: { name: 'Jan Profilowy' },
      slot: { from: new Date(startsAt).toISOString(), to: new Date(endsAt).toISOString() },
      source: 'aurora-hotel',
    });
    expect(put.body).not.toHaveProperty('offerId');
    const slots = await admin
      .get(`/api/v1/reservations/${reservation.body.id}/partner-availability`)
      .query({ itemId: item.id, startsAt, endsAt });
    expect(slots.status, JSON.stringify(slots.body)).toBe(200);
    expect(seen.some((x) => x.url.startsWith('/api/v2/slots?service=MAS-60&from='))).toBe(true);

    const cancelled = await write(
      'post',
      `/reservations/${reservation.body.id}/partner-bookings/${booked.body.id}/cancel`,
    );
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.status).toBe('cancelled');
    const del = seen.find((x) => x.method === 'DELETE')!;
    expect(del.url).toBe('/api/v2/reservations/A2-1?token=a2-secret');
    expect(del.body).toBeNull();
  });

  it('Eksport nie zawiera sekretu, a wczytanie pliku odtwarza ustawienia', async () => {
    const exported = await admin.get('/api/v1/admin/integrations/A/profile');
    expect(exported.status).toBe(200);
    expect(exported.headers['content-disposition']).toContain('aurora-integracja-A.json');
    expect(exported.body).toMatchObject({
      format: 'aurora-integration-profile/1',
      partner: 'A',
      mode: 'real',
      profile,
    });
    expect(JSON.stringify(exported.body)).not.toContain('a2-secret');
    expect(exported.body).not.toHaveProperty('secret');

    const reset = await write('patch', '/admin/integrations/A', { mode: 'demo', profile: null });
    expect(reset.body.profile).toEqual({});
    expect(reset.body.effectiveProfile.endpoints.offers.path).toBe('/offers');
    const { format: _format, partner: _partner, ...settings } = exported.body;
    const imported = await write('patch', '/admin/integrations/A', settings);
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
    expect(imported.body.profile).toEqual(profile);
    expect(imported.body.hasSecret).toBe(true);
  });

  it('Logowanie Basic i Bearer w podglądzie', async () => {
    const basic = await write('post', '/admin/integrations/B/preview', {
      operation: 'health',
      profile: { auth: { type: 'basic', username: 'hotel-c' } },
    });
    expect(basic.status, JSON.stringify(basic.body)).toBe(200);
    const bearer = await write('post', '/admin/integrations/D/preview', {
      operation: 'voucherCheck',
      profile: {
        auth: { type: 'bearer' },
        endpoints: { voucherCheck: { path: '/v/{reference}' } },
      },
    });
    expect(bearer.body.request.url).toBe('https://partner.example/v/DEMO-HOTEL-001');
    expect(bearer.body.request.body).toMatchObject({ reference: 'DEMO-HOTEL-001', provider: 'C' });
    const secretSaved = await write('patch', '/admin/integrations/B', { secret: 'b-secret' });
    expect(secretSaved.status).toBe(200);
    const withSecret = await write('post', '/admin/integrations/B/preview', {
      operation: 'health',
      profile: { auth: { type: 'basic', username: 'hotel-c' } },
    });
    expect(withSecret.body.request.headers.Authorization).toBe('Basic ••••••••');
  });
});
