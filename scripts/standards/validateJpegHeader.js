const frameMarkers = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const standaloneMarkers = new Set([
  0x01, 0xd8, 0xd9, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7,
]);

export function validateJpegHeader(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('Invalid JPEG start marker or truncated file');
  }

  let offset = 2;
  let hasDimensions = false;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) throw new Error('Invalid JPEG marker boundary');
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === undefined || marker === 0x00) throw new Error('Invalid JPEG marker');
    if (marker === 0xda) break;
    if (standaloneMarkers.has(marker)) continue;
    if (offset + 2 > bytes.length) throw new Error('Truncated JPEG segment length');
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length)
      throw new Error('Invalid JPEG segment length');
    if (frameMarkers.has(marker)) {
      if (length < 8) throw new Error('Truncated JPEG frame header');
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      if (!width || !height) throw new Error('Invalid JPEG dimensions');
      hasDimensions = true;
    }
    offset += length;
  }
  if (!hasDimensions) throw new Error('JPEG frame dimensions were not found before image data');
}
