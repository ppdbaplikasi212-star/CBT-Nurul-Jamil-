// Pure Web Crypto API utilities (compatible with Cloudflare Workers & Node 22+)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

let ephemeralFallbackSecret: string | null = null;

export function resolveJwtSecret(envSecret?: string): string {
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (!ephemeralFallbackSecret) {
    const buf = new Uint8Array(32);
    crypto.getRandomValues(buf);
    ephemeralFallbackSecret = toBase64Url(buf);
  }
  return ephemeralFallbackSecret;
}

export async function signJwt(
  payload: Record<string, unknown>,
  secret: string,
  expiresInSec = 60 * 60 * 8
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = { ...payload, iat: now, exp: now + expiresInSec };

  const encodedHeader = toBase64Url(encoder.encode(JSON.stringify(header)));
  const encodedBody = toBase64Url(encoder.encode(JSON.stringify(body)));
  const signingInput = `${encodedHeader}.${encodedBody}`;

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  const signature = toBase64Url(new Uint8Array(sigBuf));
  return `${signingInput}.${signature}`;
}

export async function verifyJwt<T = Record<string, unknown>>(
  token: string,
  secret: string
): Promise<T | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    const signingInput = `${h}.${p}`;

    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );

    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput))
    );
    const actualSig = fromBase64Url(s);
    if (!timingSafeEqual(expectedSig, actualSig)) return null;

    const payload = JSON.parse(decoder.decode(fromBase64Url(p))) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp < now) {
      return null;
    }
    return payload as T;
  } catch {
    return null;
  }
}

export async function hashPasscode(plain: string, existingSalt?: string): Promise<string> {
  const saltBytes = existingSalt
    ? fromBase64Url(existingSalt)
    : crypto.getRandomValues(new Uint8Array(16));
  const saltB64 = toBase64Url(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(plain),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${saltB64}$${toBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPasscode(plain: string, stored: string): Promise<boolean> {
  if (!stored.startsWith('pbkdf2$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const recomputed = await hashPasscode(plain, parts[1]);
  return timingSafeEqual(encoder.encode(recomputed), encoder.encode(stored));
}

export function generateId(prefix = 'id'): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function generateExamToken6(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let token = '';
  for (let i = 0; i < 6; i++) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return token;
}

// Google Identity Services RS256 ID Token Verification via official Google JWKS
interface GoogleJwk {
  kid: string;
  kty: string;
  alg: string;
  n: string;
  e: string;
}

let cachedJwks: { keys: GoogleJwk[]; fetchedAt: number } | null = null;

async function getGoogleJwks(): Promise<GoogleJwk[]> {
  const now = Date.now();
  if (cachedJwks && now - cachedJwks.fetchedAt < 3600 * 1000) {
    return cachedJwks.keys;
  }
  const resp = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!resp.ok) {
    throw new Error('Gagal mengambil kunci publik Google JWKS');
  }
  const data = (await resp.json()) as { keys: GoogleJwk[] };
  cachedJwks = { keys: data.keys || [], fetchedAt: now };
  return cachedJwks.keys;
}

export interface VerifiedGoogleUser {
  email: string;
  name: string;
  picture?: string;
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string
): Promise<VerifiedGoogleUser | null> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [hB64, pB64, sB64] = parts;
    const header = JSON.parse(decoder.decode(fromBase64Url(hB64))) as { kid?: string; alg?: string };
    const payload = JSON.parse(decoder.decode(fromBase64Url(pB64))) as {
      aud?: string;
      iss?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    if (payload.aud !== expectedClientId) return null;
    if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now) return null;
    if (!payload.email || !payload.email_verified) return null;

    const keys = await getGoogleJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      fromBase64Url(sB64),
      encoder.encode(`${hB64}.${pB64}`)
    );

    if (!verified) return null;

    return {
      email: payload.email.toLowerCase(),
      name: payload.name || payload.email.split('@')[0],
      picture: payload.picture,
    };
  } catch {
    return null;
  }
}
