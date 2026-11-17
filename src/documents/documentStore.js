import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MAXIMUM_DOCUMENT_BYTES = 10 * 1024 * 1024;

// The file type comes from the first bytes of the file, never from the name or the header the browser sent.
export function detectDocumentType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { contentType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { contentType: 'application/pdf', extension: 'pdf' };
  }
  return null;
}

export function createDocumentStore(directory) {
  mkdirSync(directory, { recursive: true });
  return {
    save(buffer, extension) {
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const storedName = `${sha256.slice(0, 16)}-${randomBytes(6).toString('hex')}.${extension}`;
      writeFileSync(join(directory, storedName), buffer, { flag: 'wx' });
      return { storedName, sha256 };
    },
    read(storedName) {
      if (!/^[0-9a-f]{16}-[0-9a-f]{12}\.(jpg|png|pdf)$/.test(storedName)) throw new Error('Invalid stored document name');
      return readFileSync(join(directory, storedName));
    },
    exists(storedName) {
      if (!/^[0-9a-f]{16}-[0-9a-f]{12}\.(jpg|png|pdf)$/.test(storedName)) throw new Error('Invalid stored document name');
      try {
        lstatSync(join(directory, storedName));
        return true;
      } catch (error) {
        if (error?.code === 'ENOENT') return false;
        throw error;
      }
    },
    delete(storedName) {
      if (!/^[0-9a-f]{16}-[0-9a-f]{12}\.(jpg|png|pdf)$/.test(storedName)) throw new Error('Invalid stored document name');
      try {
        unlinkSync(join(directory, storedName));
        return true;
      } catch (error) {
        if (error?.code === 'ENOENT') return false;
        throw error;
      }
    },
  };
}
