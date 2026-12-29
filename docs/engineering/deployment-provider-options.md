# Deployment provider options for the whole platform

**Reviewed:** December 24, 2026
**Status:** Provider comparison only. No provider is selected, no cloud resources
were created, and no production deployment is authorized.

## Conclusion

Cloud hosting is not required for local development or local validation. For
real agency operations, the platform must run somewhere operated either by the
platform team, an agency, or an approved hosting provider. That does not have
to be Google Cloud or even a public cloud.

Keep the provider decision open until the intended data, agency procurement
requirements, and operating model are known. The main application has a Google
Cloud deployment proposal, while active sibling repositories contain separate
Railway, Cloudflare, Vercel, and Hetzner deployment configuration. Those files
do not prove that a deployment is live, approved, or suitable for agency data.
The Google Cloud proposal also does not yet match the main application's data
boundary well enough to apply as a production foundation.

The useful shortlist is:

- **Development and public-only content:** continue local testing and the
  existing development services. Supabase or Neon can be evaluated for
  isolated development data, but neither is required to validate the app.
- **Public sites and edge services:** include Cloudflare for Government in the
  comparison. Its federal authorization covers different service sets at
  different impact levels; the existing standard Cloudflare setup does not
  automatically sit inside that government boundary.
- **Regulated agency operations:** compare Google Cloud Assured Workloads,
  AWS GovCloud (US), Azure Government, Cloudflare for Government, and an
  agency-operated environment against the actual solicitation and data
  classification.
- **Moderate federal workloads:** consider Cloud.gov where the organization is
  eligible and its FedRAMP Moderate boundary meets the buyer's requirements.
- **Supabase Cloud:** consider for development or non-sensitive services. Do
  not treat its SOC 2 or HIPAA materials as evidence of a government cloud
  authorization.

No single vendor certification authorizes this application automatically.
Authorization applies to a defined service offering and boundary; the
customer's configuration, integrations, support access, data flows, and
agency agreement still matter.

## What the current application and deployment code show

This workspace's main application is a Node.js package. Its platform-control
store uses PostgreSQL through Neon-compatible connection settings. The
production-style agency runtime is not enabled: current agency database
behavior is local and SQLite-based, and the development runtime refuses live
agency profiles. Document storage supports local files and a Google Cloud
Storage adapter. Clerk handles identity; Resend is used for staff invitation
delivery. Those external services need their own approval and data-flow review
regardless of where the app is hosted.

### Read-only portfolio inventory

The connected GitHub account returned 13 readable repositories on `main`: 10
are not archived and 3 are archived. This is the set visible to the current
connection, not proof that it covers every repository or product the owner
intends to include.

| Repository | Deployment-relevant evidence on `main` | What it means for provider fit |
| --- | --- | --- |
| `tax-and-benefits-jawn` | Node 26 container, PostgreSQL client, and Z3 solver; has the current Google Cloud infrastructure proposal. | The primary app can use container platforms, but its agency data runtime and external identity/email connections still need approval and testing. |
| `partner-change-reporting` | Node 26 container for API, portal, and mobile workspace; also has a Railway deployment file. | One image is not the whole product surface; review its API, portal, database migration, and mobile release paths separately. |
| `tax-benefits-policy-system` | Python 3.12 container and Railway deployment file. | The current GCP manifest's Python 3.13 label does not match the container source. |
| `jawnarch` | Node 26 workspace with several products; no root Dockerfile, and a Dockerfile exists for its QC product. | The GCP manifest's single `jawnarch-runtime` image needs a verified build target and product boundary before it is deployable. |
| `benefit-and-tax-rules` | Node 22 container; GitHub Actions publishes rule releases to a Neon staging channel. | The API can be stateless at runtime, but release publishing has a separate database dependency and release boundary. |
| `qc_platform` | Node 26 container with a Python 3.13 build stage; has Railway and Vercel deployment configuration. | The GCP manifest's Node 22 label is stale. The Python stage and both configured targets need a product-specific fit check. |
| `apsllccode` | Cloudflare Pages configuration plus Workers for email and rate limits; no root Dockerfile. | The active repository's deployment shape differs from the GCP manifest's static Cloud Storage and Cloud Run design. |
| `graham-oneill-website` | Static-site workspace with no root Dockerfile. | It can remain a separate public static site; it should not be counted as an agency data service. |
| `tax-roundtable-companion-site` | Active Node 24 container with API, web, and mobile workspace; absent from the GCP manifest. | Add it to the scope review before calling the current manifest a whole-platform plan. |
| `JAWNmono1` | Active Node 20 container, Helm chart, and Pulumi infrastructure package targeting Hetzner Cloud; explicitly excluded from the GCP manifest. | The owner must decide whether this is in scope, a separate product, or an alternative implementation. Do not silently treat it as retired or duplicate. |

The archived repositories are `qc_platform_ag`, `og2`, and `ogqc1`. Their
archive state distinguishes them from the 10 unarchived repositories, but this
comparison does not decide whether any archived source should be retained or
reused.

### Current deployment-manifest mismatches

The GCP portfolio manifest is a proposal, not an accurate inventory of all
active repositories or their current build entry points:

- It omits the active `tax-roundtable-companion-site` and excludes the active
  `JAWNmono1`.
- It assigns Node 22 to `partner-change-reporting` and `qc_platform`, while
  their current container definitions use Node 26.
- It assigns Python 3.13 to `tax-benefits-policy-system`, while its current
  container uses Python 3.12.
- It models `jawnarch` as one Node 22 image, but that repository has a Node 26
  workspace and no root Dockerfile.
- It models `apsllccode` as Cloud Storage static hosting plus a Cloud Run
  service; its active deployment files configure Cloudflare Pages and Workers.
- It describes the rules API runtime as read-only without a database. That is
  distinct from the current release workflow, which writes dated rule releases
  to Neon staging.

These are reasons to reconcile the deployment inventory and build plans before
provider selection, not reasons to copy all repositories into one deployment
or to choose a specific vendor. A provider decision can cover the platform
through several isolated service boundaries, but each additional provider adds
identity, logging, contract, support, and recovery work.

The Google Cloud Terraform files are a provider-specific proposal, not a
provider decision:

- They create one Cloud SQL instance and four databases separated by product.
  They do not create a separate managed database and credentials for every
  agency, as the current agency-isolation direction requires.
- The JAWN and partner-reporting services receive access to one shared
  agency-documents bucket. Agency-specific object names do not by themselves
  establish separate agency authorization, retention, or recovery boundaries.
- Cloud SQL is configured as zonal, and deletion protection is off. This is
  not a production-availability or accidental-deletion safeguard.
- The environment variable validation allows development and staging only;
  production is explicitly gated.
- The portfolio manifest includes eight deployment entries, omits one active
  repository, and excludes another active repository. The live inventory above
  separates those omissions from the three repositories marked archived.

The current repository therefore has a useful container and Google Cloud
starting point, but it does not prove an end-to-end deployment or resolve
portfolio-wide product/repository scope. The AWS and Azure alternatives would
need new deployment definitions. Both would also need an object-storage
adapter; the application currently implements Google Cloud Storage, not S3 or
Azure Blob Storage.

## Provider comparison

| Option | Where it fits | Evidence and limits | Work before real agency use |
| --- | --- | --- | --- |
| **Google Cloud**: Cloud Run, Cloud SQL, Cloud Storage, Secret Manager, Cloud Logging and Monitoring | Closest to the existing container and infrastructure code; suitable for a regulated-workload candidate when the exact services, regions, controls and agency contract fit. | Google lists these services in its FedRAMP scope, with service- and region-specific limits. Assured Workloads and the required configuration are part of a compliant deployment; the marketplace listing is not an app approval. | Reconcile product-level databases and shared bucket access with agency-level isolation; establish separate credentials and recovery boundaries; enable production safeguards; prove the app's current stores, uploads, identity and migrations work in the target. |
| **AWS GovCloud (US)**: ECS, RDS for PostgreSQL, S3, Secrets Manager and CloudWatch | Strong alternative for a U.S. government workload when the agency accepts AWS and the selected service features fit. | AWS GovCloud has a FedRAMP Class D (High) Marketplace listing. AWS maintains a separate service-and-feature scope list. ECS is listed; verify the exact ECS launch option, region, and features before choosing them. | Add and test AWS deployment automation, PostgreSQL migration, private storage, logging, identity, and agency-specific database/object boundaries. |
| **Azure Government**: government-region application hosting and approved data services | Strong alternative when the buyer uses Microsoft government cloud or requires its procurement and identity ecosystem. | Azure Government has a FedRAMP Class D (High) Marketplace listing. Government regions have different service availability and service-specific authorization scope; do not assume a public Azure product is available or authorized there. | Confirm every required compute, PostgreSQL, object-storage, key-management, and monitoring service in the selected government region and boundary. Add deployment and storage adapters, then test identity and recovery. |
| **Cloudflare for Government**: Pages, Workers, Durable Objects, containers, R2 and other listed services | A serious option for public sites and edge services; the government offering also lists container and storage services, so assess it against actual product runtimes rather than dismissing it as only a CDN. | The FedRAMP Marketplace lists Class C (Moderate) and Class D (High), but coverage varies by service: Pages and D1 are Class C only; Workers, Durable Objects, R2, and Workers Observability are listed for both; containers are Class D only. The APS repository's existing Pages configuration is not automatically a government deployment. | Confirm the government account, exact service and feature, data path, region, contract, and buyer acceptance. Test whether the Node/Python apps and their PostgreSQL, Redis, file, identity, and recovery needs fit the listed services. |
| **Cloud.gov** | A managed public-sector application platform that may reduce infrastructure operations for eligible federal workloads. | Cloud.gov documents a FedRAMP Moderate authorization and a container application runtime with managed services. Its public description does not establish state-agency eligibility or suitability for a High boundary. | Confirm the organization's eligibility, required authorization level, available backing services, tenant-isolation design, and the buyer's acceptance before investing in migration work. |
| **Supabase Cloud** | Fast development, prototypes, or services that contain only public/non-sensitive data; useful Postgres, authentication, storage, and function building blocks. | Supabase documents SOC 2 Type 2 and a HIPAA offering with a BAA and required settings. The public materials reviewed did not establish FedRAMP or StateRAMP authorization. Supabase is a backend platform, not a direct replacement for this portfolio's Express and Python container services. | Keep real agency records out unless a specific government authorization and agency approval are verified. A move would require planned schema, tenant-isolation, file-storage, identity, backup, and audit work. |
| **Neon** | Continue the existing development platform-control database while local work proceeds. | The app already accepts Neon PostgreSQL connections. Neon publishes SOC 2, ISO, GDPR, and HIPAA information; the public materials reviewed did not establish FedRAMP or StateRAMP authorization. Neon provides a database, not the complete product hosting stack. | Do not infer production suitability from current development use. Review the required agency boundary, contracts, recovery, and data classes before using it for real records. |
| **Railway** | Existing container deployment configuration in partner reporting and the policy system, with configuration also present in QC. Suitable to retain as a technical development option while data stays non-sensitive. | Railway documents SOC 2 Type II, SOC 3, and HIPAA materials. Its public compliance page reviewed here did not state FedRAMP or StateRAMP authorization. Repository configuration does not prove a live deployment or agency approval. | Verify the specific plan, service scope, contract, data handling, and buyer requirements before any protected data use; do not treat a Railway file as authorization evidence. |
| **Vercel** | Existing QC deployment configuration and public web surfaces. | Vercel documents SOC 2 and HIPAA support. Its BYOC documentation says the functions run in the customer's AWS account, but Vercel still routes requests and serves static assets and BYOC does not satisfy FedRAMP. | Limit to public/non-sensitive surfaces unless the agency approves the exact service and data path; BYOC does not remove Vercel from that path. |
| **Hetzner Cloud** | An existing Pulumi infrastructure package in `JAWNmono1` targets Hetzner Cloud. | This is evidence of an infrastructure-code target, not a live deployment or government authorization. This comparison did not verify an authorization boundary for it. | Before any agency use, verify the buyer's requirements, data location, controls, support, backups, recovery, and contract; keep protected records out until that review is complete. |
| **Agency-operated or self-hosted environment** | An agency's own approved data center or government cloud when it must operate the service or control the boundary directly. Supabase can also be self-hosted there. | This can align with agency control requirements, but the operator becomes responsible for patching, hardening, database care, scaling, backups, disaster recovery, monitoring, and support. Self-hosting does not inherit the managed vendor's authorization. | Confirm the agency's operating team, authorization boundary, service-level and recovery targets, and who owns each control. Rehearse operations and recovery before accepting records. |

Provider-level FedRAMP evidence is not a substitute for checking the exact
service, feature, region, contract, and authorization boundary. State and local
requirements vary by buyer. If the platform handles Federal Tax Information,
Protected Health Information, or restricted benefit records, classify that data
and verify the governing agency requirements before selecting a service.

## Recommended next sequence

1. **For now:** keep development local and use the existing development
   services. No Google Cloud project or state bucket is needed for local
   validation.
2. **Before a hosted test:** decide whether it contains only public/test data
   or any protected agency data. Use an isolated development or staging
   environment; never use production data for a provider trial.
3. **Before selecting production:** reconcile the product/repository list with
   the owner-approved whole-platform scope, identify who operates each product,
   and obtain the agency's required authorization level, data residency,
   identity, audit, retention, and recovery requirements.
4. **Then compare proposals:** use the same service boundaries, agency
   isolation tests, recovery objectives, support model, and workload estimate
   for each viable provider. Do not compare a database price with the cost of
   a full application platform.
5. **Only after approval:** produce a provider-specific plan. Do not apply
   Terraform or move data as part of this comparison.

No cost ranking is included. A defensible estimate needs the deployment region,
number of agency isolation units, workload profile, availability target, and
backup/retention requirements.

## Sources

### Current repository evidence

- `src/start.js`, `src/database/postgresPool.js`,
  `src/database/openDatabase.js`, `src/server/buildAgencyRuntime.js`,
  `src/config/runtimeConfig.js`, and `src/documents/gcsDocumentStore.js`
- `infra/gcp/main.tf`, `infra/gcp/variables.tf`, and
  `infra/gcp/portfolio-manifest.json`
- `docs/development-setup.md`,
  `docs/engineering/2026-11-20-tentative-resident-storage-decision.md`, and
  `docs/research/managed-storage-boundary-review.md`
- Read-only GitHub metadata and deployment entry points for the 13 repositories
  visible through the connected account, including Dockerfiles, Railway and
  Vercel deployment files, Cloudflare Wrangler files, and the JAWNmono1
  Pulumi package. This was a deployment-scope inspection, not a full code
  review or proof of deployment status.

### Provider and authorization references

- [FedRAMP Marketplace](https://marketplace.fedramp.gov/)
- [Google Cloud FedRAMP and DoD service scope](https://docs.cloud.google.com/docs/security/compliance/fedramp-dod-compliance-scope)
- [Google Cloud FedRAMP guidance](https://cloud.google.com/security/compliance/fedramp)
- [Google Services Marketplace listing](https://marketplace.fedramp.gov/products/FR1805751477)
- [AWS FedRAMP service scope](https://aws.amazon.com/compliance/services-in-scope/FedRAMP)
- [AWS GovCloud Marketplace listing](https://marketplace.fedramp.gov/products/F1603047866)
- [Azure Government service scope](https://learn.microsoft.com/en-us/azure/azure-government/compliance/azure-services-in-fedramp-auditscope)
- [Azure Government service availability](https://learn.microsoft.com/en-us/azure/azure-government/compare-azure-government-global-azure)
- [Azure Government Marketplace listing](https://marketplace.fedramp.gov/products/F1603087869)
- [Cloud.gov platform capabilities](https://docs.cloud.gov/platform/overview/platform-capabilities)
- [Cloudflare for Government FedRAMP listing and service scope](https://marketplace.fedramp.gov/products/FR2000863987A)
- [Cloudflare FedRAMP FAQ](https://www.cloudflare.com/trust-hub/compliance-resources/fedramp)
- [Supabase security](https://supabase.com/security)
- [Supabase HIPAA projects](https://supabase.com/docs/guides/platform/hipaa-projects)
- [Supabase platform services](https://supabase.com/docs/guides/platform)
- [Supabase self-hosting responsibilities](https://supabase.com/docs/guides/self-hosting)
- [Neon compliance](https://neon.com/docs/security/compliance)
- [Railway security](https://docs.railway.com/enterprise/security)
- [Railway compliance](https://docs.railway.com/enterprise/compliance)
- [Vercel security and compliance](https://vercel.com/docs/security/compliance)
- [Vercel BYOC scope](https://vercel.com/i/what-is-byoc)

This comparison is a provider-screening result, not legal advice, an
authorization package, exhaustive discovery of every account repository, or
approval to deploy.

## 2026-12-29 manifest reconciliation note

On December 29, 2026, `infra/gcp/portfolio-manifest.json`, `infra/gcp/main.tf`,
and `scripts/gcp/verify-portfolio.mjs` were reconciled against the nine active
repositories on `Nash0984`:

- `tax-and-benefits-jawn` (`nodejs-26`): replaced retired `SESSION_SECRET` and
  `RESEND_API_KEY` bindings with `RESEND_STAFF_INVITE_SENDERS`.
- `partner-change-reporting` (`nodejs-26`), `qc_platform`
  (`nodejs-26-python-3.13`), and `tax-benefits-policy-system` (`python-3.12`):
  updated runtime labels to match repository container definitions.
- `rules-jawn` (`nodejs-22`): added `benefit-and-tax-rules` as a historical
  alias and noted that release publishing writes to Neon staging separately
  from the stateless read-only API.
- `vita-tax-preparation` (`nodejs-26`) and `tax-roundtable-companion-site`
  (`nodejs-26`): added with dedicated service accounts and isolated Cloud SQL
  databases (`vita_tax_prep` under IRC 7216 and IRC 6103, and `tax_roundtable`).
- `apsllccode`: marked Cloudflare Pages and Workers as the primary deployment
  shape, retaining optional GCP fallback notes.
- `jawnarch` and `JAWNmono1` (along with `qc_platform_ag`, `og2`, `ogqc1`, and
  profile repository `Nash0984`): listed in `excludedRepositories` and removed
  from `infra/gcp/main.tf`.
- Added `infra/gcp/backend.tf.example` as a versioned GCS remote state template
  without committing bucket names or credentials.

No cloud provider is selected, no Terraform apply was run, and no production
deployment is authorized.
