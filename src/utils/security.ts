import * as idb from 'idb-keyval';

const INTEGRITY_KEY_STORAGE = 'rubiks-integrity-key';
const SAVE_DOMAIN_PREFIX = 'rubiks-save-v1:';
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_IMAGE_DIM = 8192;
const TARGET_MAX_WIDTH = 1920;
const TARGET_MAX_HEIGHT = 1080;

export const SAFE_COLOR_CLASSES = new Set([
  'bg-zinc-950',
  'bg-slate-950',
  'bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-950 via-zinc-950 to-black',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const DATA_URL_RASTER_RE =
  /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * Cryptographically strong, unbiased random integer in [0, max).
 * Uses rejection sampling over Uint32Array to avoid modulo bias.
 */
export function secureRandomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 0xffffffff) {
    throw new RangeError('secureRandomInt max must be a positive 32-bit integer');
  }
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error('Secure Web Crypto RNG is unavailable');
  }
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  let value = 0;
  do {
    cryptoObj.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % max;
}

/**
 * Generates a unique cryptographic identifier for scrambles and solve records.
 */
export function generateSecureId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.randomUUID) {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `id-${Date.now().toString(36)}`;
}

export function isSafeColorClass(value: unknown): value is string {
  return typeof value === 'string' && SAFE_COLOR_CLASSES.has(value);
}

export function isSafeRasterDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 2_800_000 &&
    DATA_URL_RASTER_RE.test(value)
  );
}

function hasValidImageMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === 'image/jpeg') {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (mime === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    );
  }
  return false;
}

export type ImageValidationResult =
  | { ok: true; dataUrl: string; sanitizedName: string }
  | { ok: false; error: string };

/**
 * Validates and re-encodes a custom background image upload into a clean raster data URL.
 * Blocks SVG, HTML, polyglot payloads, oversized files, and invalid magic bytes.
 */
export async function validateAndNormalizeImageUpload(
  file: File
): Promise<ImageValidationResult> {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, error: 'Selected file is empty or unreadable.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Image exceeds the 2 MB maximum upload limit.' };
  }

  const lowerName = (file.name || '').toLowerCase();
  if (
    lowerName.endsWith('.svg') ||
    lowerName.endsWith('.svgz') ||
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm')
  ) {
    return {
      ok: false,
      error: 'Only PNG, JPEG, and WEBP raster images are permitted.',
    };
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: 'Unsupported format. Please upload a PNG, JPEG, or WEBP image.',
    };
  }

  let headerBytes: Uint8Array;
  try {
    const buffer = await file.slice(0, 16).arrayBuffer();
    headerBytes = new Uint8Array(buffer);
  } catch {
    return { ok: false, error: 'Could not read image header bytes.' };
  }

  if (!hasValidImageMagicBytes(headerBytes, file.type)) {
    return {
      ok: false,
      error: 'File content does not match a valid PNG, JPEG, or WEBP image.',
    };
  }

  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
    }

    let sourceWidth = bitmap?.width ?? 0;
    let sourceHeight = bitmap?.height ?? 0;
    let imgEl: HTMLImageElement | null = null;

    if (!bitmap) {
      objectUrl = URL.createObjectURL(file);
      imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image decode failed'));
        img.src = objectUrl!;
      });
      sourceWidth = imgEl.naturalWidth;
      sourceHeight = imgEl.naturalHeight;
    }

    if (
      !Number.isFinite(sourceWidth) ||
      !Number.isFinite(sourceHeight) ||
      sourceWidth <= 0 ||
      sourceHeight <= 0 ||
      sourceWidth > MAX_IMAGE_DIM ||
      sourceHeight > MAX_IMAGE_DIM
    ) {
      return {
        ok: false,
        error: 'Image dimensions are invalid or exceed 8192px.',
      };
    }

    const scale = Math.min(
      1,
      TARGET_MAX_WIDTH / sourceWidth,
      TARGET_MAX_HEIGHT / sourceHeight
    );
    const outWidth = Math.max(1, Math.round(sourceWidth * scale));
    const outHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, error: 'Browser canvas context unavailable.' };
    }

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, outWidth, outHeight);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, outWidth, outHeight);
    }

    let normalizedUrl = canvas.toDataURL('image/webp', 0.88);
    if (!normalizedUrl.startsWith('data:image/webp')) {
      normalizedUrl = canvas.toDataURL('image/png');
    }

    if (!isSafeRasterDataUrl(normalizedUrl)) {
      return { ok: false, error: 'Processed image failed safety validation.' };
    }

    const sanitizedName =
      file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9 _-]/g, '')
        .trim()
        .slice(0, 18) || 'Custom Image';

    return { ok: true, dataUrl: normalizedUrl, sanitizedName };
  } catch {
    return {
      ok: false,
      error: 'Unable to decode image file. It may be corrupted.',
    };
  } finally {
    bitmap?.close();
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getOrCreateIntegrityKey(): Promise<CryptoKey | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;

  try {
    const existing = await idb.get<CryptoKey>(INTEGRITY_KEY_STORAGE);
    if (existing) {
      return existing;
    }

    const generated = await subtle.generateKey(
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );
    await idb.set(INTEGRITY_KEY_STORAGE, generated);
    return generated;
  } catch {
    return null;
  }
}

export interface SignedSaveEnvelope {
  v: 1;
  payload: string;
  sig: string;
}

/**
 * Signs a serialized Zustand state string with a non-extractable Web Crypto HMAC-SHA256 key.
 */
export async function signProgressionPayload(payload: string): Promise<string> {
  const key = await getOrCreateIntegrityKey();
  const subtle = globalThis.crypto?.subtle;
  if (!key || !subtle) {
    return JSON.stringify({ v: 1, payload, sig: '' } satisfies SignedSaveEnvelope);
  }

  const encoded = new TextEncoder().encode(`${SAVE_DOMAIN_PREFIX}${payload}`);
  const sigBuf = await subtle.sign('HMAC', key, encoded);
  const sig = bytesToBase64(new Uint8Array(sigBuf));

  return JSON.stringify({
    v: 1,
    payload,
    sig,
  } satisfies SignedSaveEnvelope);
}

/**
 * Verifies a stored progression envelope against the device's non-extractable HMAC key.
 * Returns { payload, tampered: false } if valid, or { payload: null, tampered: true } if invalid.
 */
export async function verifyProgressionEnvelope(
  rawValue: string | null | undefined
): Promise<{ payload: string | null; tampered: boolean }> {
  if (!rawValue) {
    return { payload: null, tampered: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    return { payload: null, tampered: true };
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as SignedSaveEnvelope).v !== 1 ||
    typeof (parsed as SignedSaveEnvelope).payload !== 'string' ||
    typeof (parsed as SignedSaveEnvelope).sig !== 'string'
  ) {
    return { payload: null, tampered: true };
  }

  const envelope = parsed as SignedSaveEnvelope;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return { payload: envelope.payload, tampered: false };
  }

  const key = await idb.get<CryptoKey>(INTEGRITY_KEY_STORAGE);
  if (!key || !envelope.sig) {
    return { payload: null, tampered: true };
  }

  try {
    const encoded = new TextEncoder().encode(`${SAVE_DOMAIN_PREFIX}${envelope.payload}`);
    const sigBytes = base64ToBytes(envelope.sig);
    const sigBuffer = sigBytes.buffer.slice(
      sigBytes.byteOffset,
      sigBytes.byteOffset + sigBytes.byteLength
    ) as ArrayBuffer;
    const isValid = await subtle.verify('HMAC', key, sigBuffer, encoded);
    if (!isValid) {
      return { payload: null, tampered: true };
    }
    return { payload: envelope.payload, tampered: false };
  } catch {
    return { payload: null, tampered: true };
  }
}
