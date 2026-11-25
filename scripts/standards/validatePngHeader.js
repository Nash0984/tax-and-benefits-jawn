const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const validBitDepths = new Map([
  [0, [1, 2, 4, 8, 16]],
  [2, [8, 16]],
  [3, [1, 2, 4, 8]],
  [4, [8, 16]],
  [6, [8, 16]],
]);

export function validatePngHeader(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33 || !bytes.subarray(0, 8).equals(signature)) {
    throw new Error('Invalid PNG signature or truncated header');
  }
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('PNG must begin with a 13-byte IHDR chunk');
  }

  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  const compression = bytes[26];
  const filter = bytes[27];
  const interlace = bytes[28];

  if (
    width === 0 ||
    height === 0 ||
    width > 0x7fffffff ||
    height > 0x7fffffff ||
    !validBitDepths.get(colorType)?.includes(bitDepth) ||
    compression !== 0 ||
    filter !== 0 ||
    ![0, 1].includes(interlace)
  ) {
    throw new Error('Invalid PNG IHDR fields');
  }
}
