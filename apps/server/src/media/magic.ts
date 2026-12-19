/** Number of leading bytes {@link matchesMagic} needs. */
export const MAGIC_BYTES = 12;

const ascii = (b: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...b.subarray(from, to));

const HEIF_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];
const AVIF_BRANDS = ['avif', 'avis', 'mif1', 'msf1'];

/**
 * True when the first bytes of a file fit the declared MIME type (ADR 0018 section 2, PATCH 4).
 * Only signatures, nothing is decoded. Unknown types never match.
 */
export function matchesMagic(head: Uint8Array, mime: string): boolean {
  switch (mime) {
    case 'image/png':
      return (
        head.length >= 8 &&
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => head[i] === v)
      );
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/gif': {
      const sig = ascii(head, 0, 6);
      return sig === 'GIF87a' || sig === 'GIF89a';
    }
    case 'image/webp':
      return head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP';
    case 'image/avif':
      return (
        head.length >= 12 &&
        ascii(head, 4, 8) === 'ftyp' &&
        AVIF_BRANDS.includes(ascii(head, 8, 12))
      );
    case 'image/heic':
    case 'image/heif':
      return (
        head.length >= 12 &&
        ascii(head, 4, 8) === 'ftyp' &&
        HEIF_BRANDS.includes(ascii(head, 8, 12))
      );
    default:
      return false;
  }
}
