import { z } from 'zod';
import { reveal } from './store.js';
import { IntegrationError, type Integration, type Partner } from './types.js';

// ---------------------------------------------------------------------------
// Profil połączenia: jak rozmawiać z API konkretnej grupy, która ma własne adresy,
// nazwy pól i sposób logowania. Bez profilu obowiązuje kontrakt z docs/api/integracje.md.
// ---------------------------------------------------------------------------

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface OperationDefinition {
  id: string;
  label: string;
  partners: Partner[];
  method: Method;
  path: string;
  /** Zmienne, które można wstawić do ścieżki w nawiasach klamrowych, np. {offerId}. */
  variables: string[];
  /** Czy operacja zmienia dane u partnera. Takich nie powtarzamy automatycznie. */
  write: boolean;
  /** Przykładowe dane do podglądu żądania. */
  sample: { vars: Record<string, string>; body?: Record<string, unknown> };
}

const SAMPLE_OPERATION = '6f1c2a4e-5b7d-4e2f-9a31-0c8d7e6b5a42';
export const OPERATIONS: OperationDefinition[] = [
  {
    id: 'health',
    label: 'Sprawdzenie połączenia',
    partners: ['A', 'B', 'D'],
    method: 'GET',
    path: '/health',
    variables: [],
    write: false,
    sample: { vars: {} },
  },
  {
    id: 'offers',
    label: 'Katalog usług',
    partners: ['A', 'B'],
    method: 'GET',
    path: '/offers',
    variables: [],
    write: false,
    sample: { vars: {} },
  },
  {
    id: 'availability',
    label: 'Wolne terminy usługi',
    partners: ['A', 'B'],
    method: 'GET',
    path: '/availability?offerId={offerId}&startsAt={startsAt}&endsAt={endsAt}',
    variables: ['offerId', 'startsAt', 'endsAt'],
    write: false,
    sample: {
      vars: {
        offerId: 'A-MASSAGE',
        startsAt: '2027-06-16T09:00:00Z',
        endsAt: '2027-06-16T10:00:00Z',
      },
    },
  },
  {
    id: 'createBooking',
    label: 'Zamówienie usługi',
    partners: ['A', 'B'],
    method: 'POST',
    path: '/bookings',
    variables: ['operationId'],
    write: true,
    sample: {
      vars: { operationId: SAMPLE_OPERATION },
      body: {
        operationId: SAMPLE_OPERATION,
        reservationId: 'f0e5c3a1-2b4d-4c6e-8f10-1a2b3c4d5e6f',
        offerId: 'A-MASSAGE',
        guestName: 'Anna Testowa',
        startsAt: '2027-06-16T09:00:00Z',
        endsAt: '2027-06-16T10:00:00Z',
      },
    },
  },
  {
    id: 'bookingStatus',
    label: 'Stan zamówienia po jego ID',
    partners: ['A', 'B'],
    method: 'GET',
    path: '/bookings/{externalId}',
    variables: ['externalId', 'operationId'],
    write: false,
    sample: { vars: { externalId: 'bk-1001', operationId: SAMPLE_OPERATION } },
  },
  {
    id: 'operationStatus',
    label: 'Stan operacji po ID operacji',
    partners: ['A', 'B', 'D'],
    method: 'GET',
    path: '/operations/{operationId}',
    variables: ['operationId'],
    write: false,
    sample: { vars: { operationId: SAMPLE_OPERATION } },
  },
  {
    id: 'cancelBooking',
    label: 'Anulowanie usługi',
    partners: ['A', 'B'],
    method: 'POST',
    path: '/bookings/{externalId}/cancel',
    variables: ['externalId', 'operationId'],
    write: true,
    sample: {
      vars: { externalId: 'bk-1001', operationId: SAMPLE_OPERATION },
      body: { operationId: SAMPLE_OPERATION },
    },
  },
  {
    id: 'voucherCheck',
    label: 'Sprawdzenie vouchera',
    partners: ['D'],
    method: 'POST',
    path: '/vouchers/check',
    variables: ['reference'],
    write: false,
    sample: {
      vars: { reference: 'DEMO-HOTEL-001' },
      body: {
        reference: 'DEMO-HOTEL-001',
        componentId: 'hotel-demo-001',
        provider: 'C',
        checkIn: '2027-06-15',
        checkOut: '2027-06-17',
      },
    },
  },
  {
    id: 'voucherComplete',
    label: 'Rozliczenie vouchera',
    partners: ['D'],
    method: 'POST',
    path: '/vouchers/complete',
    variables: ['reference', 'operationId'],
    write: true,
    sample: {
      vars: { reference: 'DEMO-HOTEL-001', operationId: SAMPLE_OPERATION },
      body: {
        reference: 'DEMO-HOTEL-001',
        componentId: 'hotel-demo-001',
        provider: 'C',
        reservationId: 'f0e5c3a1-2b4d-4c6e-8f10-1a2b3c4d5e6f',
        operationId: SAMPLE_OPERATION,
      },
    },
  },
];
export const operationsFor = (partner: Partner) =>
  OPERATIONS.filter((op) => op.partners.includes(partner));
function definition(partner: Partner, id: string) {
  const op = OPERATIONS.find((x) => x.id === id && x.partners.includes(partner));
  if (!op)
    throw new IntegrationError(
      400,
      'UNKNOWN_PARTNER_OPERATION',
      `Partner ${partner} nie ma operacji ${id}.`,
    );
  return op;
}

// ---------------------------------------------------------------------------
// Schemat profilu
// ---------------------------------------------------------------------------
const pathKey = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_$-]+(\.[A-Za-z0-9_$-]+)*$/, 'Ścieżka pola: nazwy oddzielone kropkami.');
const fieldName = z
  .string()
  .min(1)
  .max(100)
  .regex(/^(item\.)?[A-Za-z][A-Za-z0-9_]*$/, 'Nazwa pola hotelu, np. status lub item.id.');
const headerName = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/, 'Nazwa nagłówka może mieć tylko litery, cyfry i - _ .');
const headerValue = z
  .string()
  .max(1000)
  .refine((x) => !/[\r\n]/.test(x), 'Wartość nagłówka nie może mieć nowej linii.');
// Nagłówki, które ustala serwer: ich nadpisanie zepsułoby żądanie albo ominęło zabezpieczenia.
const RESERVED_HEADERS = [
  'host',
  'content-length',
  'content-type',
  'transfer-encoding',
  'connection',
  'cookie',
  'proxy-authorization',
];
const endpointSchema = z
  .object({
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
    path: z
      .string()
      .max(500)
      .refine((x) => x.startsWith('/') && !x.startsWith('//'), 'Ścieżka zaczyna się od jednego /.')
      .refine((x) => !/(^|\/)\.\.(\/|$)|#|\s/.test(x), 'Ścieżka bez .., # i spacji.')
      .optional(),
  })
  .strict();
const fieldMap = z
  .record(fieldName, pathKey.or(z.literal('')))
  .refine((x) => Object.keys(x).length <= 50);
export const profileSchema = z
  .object({
    auth: z
      .object({
        type: z.enum(['header', 'bearer', 'basic', 'query', 'none']),
        name: headerName.optional(),
        username: z.string().max(200).optional(),
      })
      .strict()
      .optional(),
    headers: z
      .record(headerName, headerValue)
      .refine((x) => Object.keys(x).length <= 20, 'Najwyżej 20 dodatkowych nagłówków.')
      .refine(
        (x) => Object.keys(x).every((h) => !RESERVED_HEADERS.includes(h.toLowerCase())),
        'Tego nagłówka nie można ustawić ręcznie.',
      )
      .optional(),
    idempotencyHeader: headerName.or(z.literal('')).optional(),
    retries: z.number().int().min(0).max(3).optional(),
    retryDelayMs: z.number().int().min(0).max(5000).optional(),
    endpoints: z.record(z.string(), endpointSchema).optional(),
    responseEnvelope: pathKey.or(z.literal('')).optional(),
    requestFields: z.record(z.string(), fieldMap).optional(),
    requestExtras: z
      .record(
        z.string(),
        z.record(z.string().max(100), z.union([z.string().max(500), z.number(), z.boolean()])),
      )
      .optional(),
    responseFields: z.record(z.string(), fieldMap).optional(),
    statusMap: z
      .record(z.string().max(100), z.enum(['confirmed', 'completed', 'cancelled', 'rejected']))
      .optional(),
  })
  .strict();
export type Profile = z.infer<typeof profileSchema>;

export interface EffectiveProfile {
  auth: { type: 'header' | 'bearer' | 'basic' | 'query' | 'none'; name: string; username: string };
  headers: Record<string, string>;
  idempotencyHeader: string;
  retries: number;
  retryDelayMs: number;
  endpoints: Record<string, { method: Method; path: string }>;
  responseEnvelope: string;
  requestFields: Record<string, Record<string, string>>;
  requestExtras: Record<string, Record<string, string | number | boolean>>;
  responseFields: Record<string, Record<string, string>>;
  statusMap: Record<string, string>;
}

/** Profil zapisany przy partnerze z uzupełnionymi wartościami domyślnymi kontraktu. */
export function effectiveProfile(
  partner: Partner,
  row: Pick<Integration, 'authHeader'> & { profile?: string },
): EffectiveProfile {
  const saved = parseProfile(row.profile);
  const legacy =
    row.authHeader === 'Authorization'
      ? { type: 'bearer' as const, name: 'Authorization', username: '' }
      : { type: 'header' as const, name: row.authHeader || 'X-API-Key', username: '' };
  const endpoints: EffectiveProfile['endpoints'] = {};
  for (const op of operationsFor(partner)) {
    const own = saved.endpoints?.[op.id];
    endpoints[op.id] = { method: own?.method ?? op.method, path: own?.path || op.path };
  }
  const auth = saved.auth
    ? {
        type: saved.auth.type,
        name:
          saved.auth.name ??
          (saved.auth.type === 'query'
            ? 'api_key'
            : saved.auth.type === 'header'
              ? 'X-API-Key'
              : 'Authorization'),
        username: saved.auth.username ?? '',
      }
    : legacy;
  return {
    auth,
    headers: saved.headers ?? {},
    idempotencyHeader: saved.idempotencyHeader ?? '',
    retries: saved.retries ?? 1,
    retryDelayMs: saved.retryDelayMs ?? 0,
    endpoints,
    responseEnvelope: saved.responseEnvelope ?? '',
    requestFields: saved.requestFields ?? {},
    requestExtras: saved.requestExtras ?? {},
    responseFields: saved.responseFields ?? {},
    statusMap: saved.statusMap ?? {},
  };
}
export function parseProfile(value: string | undefined | null): Profile {
  if (!value) return {};
  try {
    const parsed = profileSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}
/** Sprawdza, czy profil pasuje do operacji partnera i zmiennych w ścieżkach. */
export function validateProfile(partner: Partner, profile: Profile) {
  const known = new Set(operationsFor(partner).map((op) => op.id));
  const sections = ['endpoints', 'requestFields', 'requestExtras', 'responseFields'] as const;
  for (const section of sections)
    for (const id of Object.keys(profile[section] ?? {}))
      if (!known.has(id))
        throw new IntegrationError(
          400,
          'UNKNOWN_PARTNER_OPERATION',
          `Partner ${partner} nie ma operacji ${id} (sekcja ${section}). Dostępne: ${[...known].join(', ')}.`,
        );
  for (const [id, endpoint] of Object.entries(profile.endpoints ?? {})) {
    const op = definition(partner, id);
    for (const [, name] of (endpoint.path ?? '').matchAll(/\{([^}]*)\}/g))
      if (!op.variables.includes(name!))
        throw new IntegrationError(
          400,
          'INVALID_ENDPOINT_TEMPLATE',
          `W ścieżce operacji ${id} nie ma zmiennej {${name}}. Dostępne: ${op.variables.map((v) => `{${v}}`).join(', ') || 'brak'}.`,
        );
  }
  if (profile.auth?.type === 'basic' && !profile.auth.username)
    throw new IntegrationError(
      400,
      'VALIDATION_ERROR',
      'Logowanie Basic wymaga nazwy użytkownika.',
    );
}

// ---------------------------------------------------------------------------
// Budowa żądania i odczyt odpowiedzi
// ---------------------------------------------------------------------------
export function getPath(value: unknown, path: string): unknown {
  if (!path) return value;
  let current: unknown = value;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}
function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split('.');
  let current = target;
  for (const part of parts.slice(0, -1)) {
    if (['__proto__', 'constructor', 'prototype'].includes(part)) return;
    if (typeof current[part] !== 'object' || current[part] === null) current[part] = {};
    current = current[part] as Record<string, unknown>;
  }
  const last = parts.at(-1)!;
  if (!['__proto__', 'constructor', 'prototype'].includes(last)) current[last] = value;
}
export interface PreparedRequest {
  method: Method;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
  write: boolean;
}
/** Przygotowuje żądanie do partnera według profilu: metoda, ścieżka, nagłówki i treść. */
export function prepareRequest(
  partner: Partner,
  connection: Pick<Integration, 'secret' | 'authHeader'> & { profile?: string },
  operation: string,
  vars: Record<string, string>,
  body?: Record<string, unknown>,
  options: { maskSecret?: boolean; profile?: EffectiveProfile } = {},
): PreparedRequest {
  const op = definition(partner, operation);
  const profile = options.profile ?? effectiveProfile(partner, connection);
  const endpoint = profile.endpoints[operation]!;
  let path = endpoint.path.replace(/\{([^}]+)\}/g, (_m, name: string) =>
    encodeURIComponent(vars[name] ?? ''),
  );
  const headers: Record<string, string> = { ...profile.headers };
  path = authorize(connection, profile, path, headers, options.maskSecret);
  if (op.write && profile.idempotencyHeader && vars.operationId)
    headers[profile.idempotencyHeader] = vars.operationId;
  let outgoing: Record<string, unknown> | undefined;
  const sendsBody = endpoint.method !== 'GET' && endpoint.method !== 'DELETE';
  if (body && sendsBody) {
    const map = profile.requestFields[operation] ?? {};
    outgoing = {};
    for (const [key, value] of Object.entries(body)) {
      const target = map[key] ?? key;
      if (target) setPath(outgoing, target, value);
    }
    for (const [key, value] of Object.entries(profile.requestExtras[operation] ?? {}))
      setPath(outgoing, key, value);
  }
  return { method: endpoint.method, path, headers, body: outgoing, write: op.write };
}
/** Dodaje dane logowania do nagłówków albo do adresu; zwraca ścieżkę (dla logowania w adresie). */
function authorize(
  connection: Pick<Integration, 'secret'>,
  profile: EffectiveProfile,
  path: string,
  headers: Record<string, string>,
  maskSecret = false,
) {
  // W podglądzie pokazujemy miejsce klucza także wtedy, gdy jeszcze go nie zapisano.
  const secret = connection.secret
    ? maskSecret
      ? '••••••••'
      : reveal(connection.secret)
    : maskSecret
      ? '<brak klucza>'
      : '';
  if (secret)
    switch (profile.auth.type) {
      case 'header':
        headers[profile.auth.name] = secret;
        break;
      case 'bearer':
        headers[profile.auth.name || 'Authorization'] = secret.startsWith('Bearer ')
          ? secret
          : `Bearer ${secret}`;
        break;
      case 'basic':
        headers.Authorization = `Basic ${
          maskSecret
            ? '••••••••'
            : Buffer.from(`${profile.auth.username}:${secret}`).toString('base64')
        }`;
        break;
      case 'query':
        path += `${path.includes('?') ? '&' : '?'}${encodeURIComponent(profile.auth.name)}=${encodeURIComponent(secret)}`;
        break;
    }
  return path;
}
/** Żądanie pod dowolną ścieżkę z logowaniem z profilu; używają go testy transportu. */
export function requestForPath(
  connection: Pick<Integration, 'partner' | 'secret' | 'authHeader'> & { profile?: string },
  method: Method,
  path: string,
  body?: unknown,
): PreparedRequest {
  const profile = effectiveProfile(connection.partner, connection);
  const headers: Record<string, string> = { ...profile.headers };
  const finalPath = authorize(connection, profile, path, headers);
  return { method, path: finalPath, headers, body, write: method !== 'GET' };
}
/** Przekłada odpowiedź partnera na pola, których oczekuje hotel. */
export function readResponse(
  partner: Partner,
  connection: Pick<Integration, 'authHeader'> & { profile?: string },
  operation: string,
  raw: unknown,
  profile = effectiveProfile(partner, connection),
): unknown {
  definition(partner, operation);
  const data = profile.responseEnvelope ? getPath(raw, profile.responseEnvelope) : raw;
  const map = profile.responseFields[operation] ?? {};
  const entries = Object.entries(map);
  let result: unknown = data;
  if (entries.length && data && typeof data === 'object' && !Array.isArray(data)) {
    const out: Record<string, unknown> = { ...(data as Record<string, unknown>) };
    for (const [key, path] of entries)
      if (!key.startsWith('item.') && path) out[key] = getPath(data, path);
    const itemMap = entries.filter(([key, path]) => key.startsWith('item.') && path);
    if (itemMap.length && Array.isArray(out.items))
      out.items = out.items.map((item) => {
        const mapped: Record<string, unknown> =
          item && typeof item === 'object' ? { ...(item as Record<string, unknown>) } : {};
        for (const [key, path] of itemMap) mapped[key.slice(5)] = getPath(item, path);
        return mapped;
      });
    result = out;
  }
  if (result && typeof result === 'object' && 'status' in result) {
    const status = String((result as { status: unknown }).status);
    if (profile.statusMap[status])
      result = { ...(result as Record<string, unknown>), status: profile.statusMap[status] };
  }
  return result;
}
