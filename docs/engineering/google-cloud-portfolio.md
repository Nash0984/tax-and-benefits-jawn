# Google Cloud portfolio implementation

This guide documents the portable Google Cloud deployment foundation for the in-scope public-benefits and tax portfolio.

## Repository roles and exclusions

The machine-readable deployment manifest lives in `infra/gcp/portfolio-manifest.json`.

| Repository | Google Cloud role | Data and storage boundary |
| --- | --- | --- |
| `tax-and-benefits-jawn` (formerly `jawn_the_younger`, `income-verification-screens`) | Cloud Run service + Cloud Run schema release job | Dedicated `jawn_platform` PostgreSQL database, agency-prefixed Cloud Storage documents, hash-chained audit logs |
| `partner-change-reporting` | Cloud Run service | Dedicated `partner_reporting` PostgreSQL database, agency-prefixed Cloud Storage documents |
| `qc_platform` | Cloud Run service | Dedicated `qc_platform` PostgreSQL database and isolated `qc-artifacts` Cloud Storage bucket |
| `tax-benefits-policy-system` | Cloud Run service | Dedicated `policy_system` PostgreSQL database separated from applicant/case records |
| `rules-jawn` (formerly `benefit-and-tax-rules`) | Stateless Cloud Run read-only API | Read-only published rule data; shared rule packages remain versioned data artifacts |
| `jawnarch` | Cloud Run runtime service | Runtime API/portal artifacts only; shared libraries stay build-time packages |
| `apsllccode` | Cloud Storage static site + lightweight Cloud Run mailer API | Static assets on Cloud Storage; docs remain build-time |
| `graham-oneill-website` | Cloud Storage static site | Pure static site with no database or backend service |

Explicitly excluded repositories (never provisioned or modified): `qc_platform_ag`, `og2`, `ogqc1`, and `JAWNmono1`.

Google Cloud Application Integration is not used as a blanket replacement for application code. Reserve it only for future asynchronous state-agency SFTP or webhook handoffs after an agency contract and security review.

## Runtime and security design

- **Containerization:** `Dockerfile` builds a minimal Node.js 26 image running as a non-root `app` user on port 8080 with an HTTP `HEALTHCHECK` against `/healthz`.
- **Configuration and secrets:** `src/config/runtimeConfig.js` validates `PORT`, `HOST`, `APP_ENV`, `NEUTRAL_HOSTNAMES`, `CLOUD_SQL_INSTANCE`, and `DOCUMENT_STORAGE_BACKEND` at startup without logging secret values. Terraform creates Secret Manager secret shells only; secret values are never committed to Git.
- **Agency-isolated document storage:** `src/documents/gcsDocumentStore.js` stores uploaded evidence under `agencies/<agencyId>/documents/<storedName>` with magic-byte validation, SHA-256 metadata, and Cloud Storage `public_access_prevention = "enforced"`.
- **Database and schema releases:** `src/database/postgresPool.js` supports `DATABASE_URL`, `NEON_DATABASE_URL`, and Cloud SQL Unix sockets (`/cloudsql/<instance>`). `src/database/schemaRelease.js` and `scripts/gcp/run-schema-release.mjs` apply ordered SQL migrations with SHA-256 checksum verification.
- **Observability:** `src/observability/logger.js` emits Google Cloud Logging-compatible JSON logs with secret and sensitive-field redaction. `/healthz` reports process liveness only; `/readyz` checks the configured platform and agency databases and is the Cloud Monitoring uptime target; `/api/health` checks the selected agency database. Health responses stay generic and never expose internal errors.

## Deploying when a Google Cloud project is authorized

1. Authenticate `gcloud` and select your approved project and region:
   ```bash
   gcloud auth login
   gcloud config set project YOUR_PROJECT_ID
   gcloud config set run/region us-east1
   ```
2. Copy `infra/gcp/environments/staging.tfvars.example` to `infra/gcp/environments/staging.tfvars` (gitignored) and set `project_id` and `image_tag`. Leave `deploy_apps` empty.
3. Check that no service exists under the old name. This stops with a message if one does:
   ```bash
   node scripts/gcp/deploy-portfolio.mjs --project YOUR_PROJECT_ID --environment staging --check-old-service
   ```
4. Create the foundation (registry, database, buckets, service accounts and empty secrets):
   ```bash
   terraform -chdir=infra/gcp init
   terraform -chdir=infra/gcp plan -var-file=environments/staging.tfvars
   terraform -chdir=infra/gcp apply -var-file=environments/staging.tfvars
   ```
5. Create the database user, then add a value to each `jawn` secret with `gcloud secrets versions add` (never commit secret values). The rate limit secret needs at least 32 random characters.
6. Build and push the first image, using the same tag as `image_tag`:
   ```bash
   gcloud builds submit --region us-east1 --tag us-east1-docker.pkg.dev/YOUR_PROJECT_ID/civic-portfolio/tax-and-benefits-jawn:IMAGE_TAG .
   ```
7. Set `deploy_apps = ["tax_and_benefits_jawn"]`, then run `plan` and `apply` again. This creates the service and the schema release job.
8. Run the verification and the dry-run plan. Adding `--apply` runs the release:
   ```bash
   npm run gcp:verify
   node scripts/gcp/deploy-portfolio.mjs --project YOUR_PROJECT_ID --region us-east1 --environment staging
   ```

The service accepts no public requests until the owner grants `roles/run.invoker`. Nothing here grants it.

9. For automated GitHub Actions releases, configure Workload Identity Federation secrets (`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOYER_SERVICE_ACCOUNT`) and variables (`GCP_PROJECT_ID`) and run `.github/workflows/gcp-release.yml`.
