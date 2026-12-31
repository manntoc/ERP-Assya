const PREFIX = 'aid_';
const MIX_KEY = [0x5a, 0x3c, 0x91, 0x47, 0xd2, 0x6f, 0x19, 0xa8];

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Obfuscate raw database entity UUIDs into an opaque URL-safe segment (`aid_...`)
 * so internal UUIDs are not exposed verbatim in browser URL bars or history logs.
 */
export function encodeRouteId(rawId: string): string {
  if (!rawId) return '';
  if (rawId.startsWith(PREFIX)) return rawId;

  const encoder = new TextEncoder();
  const payload = encoder.encode(rawId);
  const out = new Uint8Array(payload.length + 1);
  let checksum = 0x42;

  for (let i = 0; i < payload.length; i += 1) {
    checksum = (checksum + payload[i] * ((i % 7) + 1)) & 0xff;
    out[i] = payload[i] ^ MIX_KEY[i % MIX_KEY.length];
  }
  out[payload.length] = checksum ^ 0xa5;

  return `${PREFIX}${toBase64Url(out)}`;
}

/**
 * Decode an obfuscated `aid_...` route segment back into its original entity ID,
 * transparently falling back to raw UUIDs for backward compatibility with older bookmarks.
 */
export function decodeRouteId(segment: string): string {
  if (!segment || !segment.startsWith(PREFIX)) {
    return segment;
  }

  const raw = fromBase64Url(segment.slice(PREFIX.length));
  if (!raw || raw.length < 2) {
    return segment;
  }

  const payloadLen = raw.length - 1;
  const decoded = new Uint8Array(payloadLen);
  let checksum = 0x42;

  for (let i = 0; i < payloadLen; i += 1) {
    const byte = raw[i] ^ MIX_KEY[i % MIX_KEY.length];
    decoded[i] = byte;
    checksum = (checksum + byte * ((i % 7) + 1)) & 0xff;
  }

  if ((raw[payloadLen] ^ 0xa5) !== checksum) {
    return segment;
  }

  try {
    return new TextDecoder().decode(decoded);
  } catch {
    return segment;
  }
}
