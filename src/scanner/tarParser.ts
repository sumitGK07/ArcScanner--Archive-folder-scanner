export interface TarEntry {
  name: string;
  size: number;
  mtime: number;
  type: 'file' | 'directory' | 'other';
  data: Uint8Array;
}

const decoder = new TextDecoder('utf-8', { fatal: false });

function readString(buf: Uint8Array, offset: number, length: number): string {
  let end = offset;
  const max = Math.min(offset + length, buf.length);
  while (end < max && buf[end] !== 0) {
    end++;
  }
  return decoder.decode(buf.subarray(offset, end));
}

function readOctal(buf: Uint8Array, offset: number, length: number): number {
  const str = readString(buf, offset, length).trim();
  if (!str) return 0;
  // Support GNU base-256 binary size encoding (high bit set)
  if ((buf[offset] & 0x80) !== 0) {
    let val = 0;
    for (let i = 1; i < length; i++) {
      val = val * 256 + buf[offset + i];
    }
    return val;
  }
  const parsed = parseInt(str, 8);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function isZeroBlock(buf: Uint8Array, offset: number): boolean {
  const limit = Math.min(offset + 512, buf.length);
  for (let i = offset; i < limit; i++) {
    if (buf[i] !== 0) return false;
  }
  return true;
}

function parsePaxPath(data: Uint8Array): string | null {
  const text = decoder.decode(data);
  const lines = text.split('\n');
  for (const line of lines) {
    const spaceIdx = line.indexOf(' ');
    if (spaceIdx === -1) continue;
    const kv = line.slice(spaceIdx + 1);
    if (kv.startsWith('path=')) {
      return kv.slice(5);
    }
  }
  return null;
}

/**
 * Pure client-side USTAR / GNU / PAX TAR parser.
 */
export function parseTarArchive(buffer: Uint8Array, maxEntries = 50000): {
  entries: TarEntry[];
  truncated: boolean;
} {
  const entries: TarEntry[] = [];
  let offset = 0;
  let truncated = false;
  let pendingLongName: string | null = null;
  let pendingPaxPath: string | null = null;

  while (offset + 512 <= buffer.length) {
    if (isZeroBlock(buffer, offset)) {
      offset += 512;
      continue;
    }

    if (entries.length >= maxEntries) {
      truncated = true;
      break;
    }

    const rawName = readString(buffer, offset, 100);
    const size = readOctal(buffer, offset + 124, 12);
    const mtimeSeconds = readOctal(buffer, offset + 136, 12);
    const typeFlag = String.fromCharCode(buffer[offset + 156]);
    const ustarMagic = readString(buffer, offset + 257, 6);
    const prefix = ustarMagic.startsWith('ustar') ? readString(buffer, offset + 345, 155) : '';

    const dataStart = offset + 512;
    const dataEnd = Math.min(dataStart + size, buffer.length);
    const paddedSize = Math.ceil(size / 512) * 512;
    const nextOffset = dataStart + paddedSize;

    // GNU LongName record
    if (typeFlag === 'L') {
      pendingLongName = readString(buffer, dataStart, size).replace(/\0+$/, '');
      offset = nextOffset;
      continue;
    }

    // PAX extended header
    if (typeFlag === 'x' || typeFlag === 'g') {
      if (typeFlag === 'x') {
        pendingPaxPath = parsePaxPath(buffer.subarray(dataStart, dataEnd));
      }
      offset = nextOffset;
      continue;
    }

    let fullName = pendingPaxPath || pendingLongName || (prefix ? `${prefix}/${rawName}` : rawName);
    pendingLongName = null;
    pendingPaxPath = null;
    fullName = fullName.replace(/^\.\//, '');

    if (typeFlag === '5' || fullName.endsWith('/')) {
      entries.push({
        name: fullName,
        size: 0,
        mtime: mtimeSeconds * 1000,
        type: 'directory',
        data: new Uint8Array(0),
      });
    } else if (typeFlag === '0' || typeFlag === '\0' || typeFlag === '') {
      // Slice creates a view referencing the underlying tar buffer without copying
      entries.push({
        name: fullName,
        size,
        mtime: mtimeSeconds * 1000,
        type: 'file',
        data: buffer.subarray(dataStart, dataEnd),
      });
    }

    if (nextOffset <= offset) {
      break;
    }
    offset = nextOffset;
  }

  return { entries, truncated };
}
