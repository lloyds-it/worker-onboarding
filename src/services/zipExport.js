/**
 * Pure-JS PKZIP archive builder (Store method 0 + IEEE 802.3 CRC-32)
 * Zero external dependencies — supports images, PDFs, and UTF-8 filenames.
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export const computeCrc32 = (bytes) => {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

export const sanitizeZipFilename = (rawName, fallback = 'file.bin') => {
  const cleaned = String(rawName || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_./]+|[_ ]+$/g, '');
  return cleaned || fallback;
};

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf'
};

export const dataUrlToUint8Array = (dataUrl) => {
  const str = String(dataUrl || '').trim();
  const match = str.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/i);
  if (!match) return null;
  const mime = String(match[1] || 'application/octet-stream').toLowerCase();
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  let bytes;

  if (isBase64) {
    const cleanB64 = payload.replace(/\s+/g, '');
    if (typeof atob === 'function') {
      const bin = atob(cleanB64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    } else if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(cleanB64, 'base64'));
    } else {
      throw new Error('Base64 decoder unavailable.');
    }
  } else {
    const decoded = decodeURIComponent(payload);
    bytes = new TextEncoder().encode(decoded);
  }

  return {
    mime,
    ext: MIME_TO_EXT[mime] || 'bin',
    bytes
  };
};

/**
 * Build a binary PKZIP archive from `{ name, bytes | dataUrl }` entries.
 * Returns a Uint8Array in both browser and Node environments.
 */
export const buildZipBytes = (entries = []) => {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  const usedNames = new Set();
  const prepared = [];

  for (const item of entries) {
    if (!item) continue;
    let bytes = item.bytes instanceof Uint8Array ? item.bytes : null;
    let ext = item.ext || '';
    if (!bytes && item.dataUrl) {
      const parsed = dataUrlToUint8Array(item.dataUrl);
      if (!parsed || !parsed.bytes?.length) continue;
      bytes = parsed.bytes;
      if (!ext) ext = parsed.ext;
    }
    if (!bytes) continue;

    let safeName = sanitizeZipFilename(item.name, `worker_file.${ext || 'bin'}`);
    if (ext && !/\.[a-z0-9]{2,5}$/i.test(safeName)) {
      safeName = `${safeName}.${ext}`;
    }
    if (usedNames.has(safeName.toLowerCase())) {
      const dotIdx = safeName.lastIndexOf('.');
      const stem = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
      const suffix = dotIdx > 0 ? safeName.slice(dotIdx) : '';
      let counter = 2;
      while (usedNames.has(`${stem}_${counter}${suffix}`.toLowerCase())) {
        counter += 1;
      }
      safeName = `${stem}_${counter}${suffix}`;
    }
    usedNames.add(safeName.toLowerCase());

    const nameBytes = encoder.encode(safeName);
    const crc = computeCrc32(bytes);
    prepared.push({ nameBytes, bytes, crc });
  }

  let localTotalSize = 0;
  let centralTotalSize = 0;
  for (const f of prepared) {
    localTotalSize += 30 + f.nameBytes.length + f.bytes.length;
    centralTotalSize += 46 + f.nameBytes.length;
  }

  const totalSize = localTotalSize + centralTotalSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  let offset = 0;
  const centralOffsets = [];

  for (const f of prepared) {
    centralOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true);     // Version needed (2.0)
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true);      // Compression method: 0 (STORE)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, f.crc, true);
    view.setUint32(offset + 18, f.bytes.length, true);
    view.setUint32(offset + 22, f.bytes.length, true);
    view.setUint16(offset + 26, f.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);     // Extra field length
    output.set(f.nameBytes, offset + 30);
    output.set(f.bytes, offset + 30 + f.nameBytes.length);
    offset += 30 + f.nameBytes.length + f.bytes.length;
  }

  const centralStart = offset;
  for (let i = 0; i < prepared.length; i += 1) {
    const f = prepared[i];
    const localOffset = centralOffsets[i];
    view.setUint32(offset, 0x02014b50, true); // Central directory signature
    view.setUint16(offset + 4, 20, true);     // Version made by
    view.setUint16(offset + 6, 20, true);     // Version needed
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 10, 0, true);     // Compression method: STORE
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, f.crc, true);
    view.setUint32(offset + 20, f.bytes.length, true);
    view.setUint32(offset + 24, f.bytes.length, true);
    view.setUint16(offset + 28, f.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);     // Extra field length
    view.setUint16(offset + 32, 0, true);     // Comment length
    view.setUint16(offset + 34, 0, true);     // Disk number start
    view.setUint16(offset + 36, 0, true);     // Internal attrs
    view.setUint32(offset + 38, 0, true);     // External attrs
    view.setUint32(offset + 42, localOffset, true);
    output.set(f.nameBytes, offset + 46);
    offset += 46 + f.nameBytes.length;
  }

  // End of central directory record
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralTotalSize, true);
  view.setUint32(offset + 16, centralStart, true);
  view.setUint16(offset + 20, 0, true);

  return output;
};

export const buildZipBlob = (entries = []) => {
  const bytes = buildZipBytes(entries);
  return new Blob([bytes], { type: 'application/zip' });
};
