import { createHash, randomBytes } from 'node:crypto';
import { detectDocumentType, MAXIMUM_DOCUMENT_BYTES } from './documentStore.js';
import { trimSlashes, trimTrailingSlashes } from '../server/trimTrailingSlashes.js';

const AGENCY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const STORED_NAME_PATTERN = /^[0-9a-f]{16}-[0-9a-f]{12}\.(jpg|png|pdf)$/;
const METADATA_TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

export async function fetchGoogleMetadataAccessToken(fetchImpl = fetch) {
  const response = await fetchImpl(METADATA_TOKEN_URL, {
    headers: { 'Metadata-Flavor': 'Google' },
  });
  if (!response.ok) {
    throw new Error(`Google Cloud metadata token request failed with status ${response.status}.`);
  }
  const payload = await response.json();
  if (typeof payload?.access_token !== 'string' || !payload.access_token) {
    throw new Error('Google Cloud metadata response did not include an access token.');
  }
  return payload.access_token;
}

export function buildAgencyDocumentObjectName({ agencyId, storedName, prefix = 'agencies' }) {
  if (!AGENCY_ID_PATTERN.test(agencyId)) {
    throw new Error('Invalid agencyId for Cloud Storage document boundary.');
  }
  if (!STORED_NAME_PATTERN.test(storedName)) {
    throw new Error('Invalid stored document name.');
  }
  const cleanPrefix = trimSlashes(prefix || 'agencies');
  return `${cleanPrefix}/${agencyId}/documents/${storedName}`;
}

export function createGcsDocumentStore({
  bucket,
  agencyId,
  prefix = 'agencies',
  getAccessToken = () => fetchGoogleMetadataAccessToken(),
  fetchImpl = fetch,
  apiBaseUrl = 'https://storage.googleapis.com',
}) {
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('A valid Google Cloud Storage bucket name is required.');
  }
  if (!AGENCY_ID_PATTERN.test(agencyId)) {
    throw new Error('A valid agencyId is required to isolate Cloud Storage objects.');
  }

  const normalizedBaseUrl = trimTrailingSlashes(apiBaseUrl);

  async function authorizedFetch(url, options = {}) {
    const token = await getAccessToken();
    const headers = {
      ...(options.headers ?? {}),
      authorization: `Bearer ${token}`,
    };
    return fetchImpl(url, { ...options, headers });
  }

  return Object.freeze({
    agencyId,
    bucket,
    objectName(storedName) {
      return buildAgencyDocumentObjectName({ agencyId, storedName, prefix });
    },
    async save(buffer, extension) {
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error('Document buffer must be non-empty.');
      }
      if (buffer.length > MAXIMUM_DOCUMENT_BYTES) {
        throw new Error(`Document exceeds maximum size of ${MAXIMUM_DOCUMENT_BYTES} bytes.`);
      }
      const detected = detectDocumentType(buffer);
      if (!detected || detected.extension !== extension) {
        throw new Error('Document bytes do not match an allowed file type.');
      }
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const storedName = `${sha256.slice(0, 16)}-${randomBytes(6).toString('hex')}.${extension}`;
      const objectPath = buildAgencyDocumentObjectName({ agencyId, storedName, prefix });
      const uploadUrl = `${normalizedBaseUrl}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectPath)}&ifGenerationMatch=0`;
      const response = await authorizedFetch(uploadUrl, {
        method: 'POST',
        headers: {
          'content-type': detected.contentType,
          'x-goog-meta-agency-id': agencyId,
          'x-goog-meta-sha256': sha256,
        },
        body: buffer,
      });
      if (!response.ok) {
        throw new Error(`Cloud Storage upload failed with status ${response.status}.`);
      }
      return { storedName, sha256, objectPath };
    },
    async read(storedName) {
      const objectPath = buildAgencyDocumentObjectName({ agencyId, storedName, prefix });
      const readUrl = `${normalizedBaseUrl}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
      const response = await authorizedFetch(readUrl, { method: 'GET' });
      if (response.status === 404) {
        const error = new Error('Stored document not found.');
        error.code = 'ENOENT';
        throw error;
      }
      if (!response.ok) {
        throw new Error(`Cloud Storage read failed with status ${response.status}.`);
      }
      return Buffer.from(await response.arrayBuffer());
    },
    async exists(storedName) {
      const objectPath = buildAgencyDocumentObjectName({ agencyId, storedName, prefix });
      const metadataUrl = `${normalizedBaseUrl}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`;
      const response = await authorizedFetch(metadataUrl, { method: 'GET' });
      if (response.status === 404) return false;
      if (!response.ok) {
        throw new Error(`Cloud Storage existence check failed with status ${response.status}.`);
      }
      return true;
    },
    async delete(storedName) {
      const objectPath = buildAgencyDocumentObjectName({ agencyId, storedName, prefix });
      const deleteUrl = `${normalizedBaseUrl}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`;
      const response = await authorizedFetch(deleteUrl, { method: 'DELETE' });
      if (response.status === 404) return false;
      if (!response.ok) {
        throw new Error(`Cloud Storage delete failed with status ${response.status}.`);
      }
      return true;
    },
  });
}
