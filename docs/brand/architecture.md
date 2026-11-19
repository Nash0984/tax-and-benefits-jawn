# Brand architecture and white-label presentation

**Runtime mode decision:** The owner approved fully white-label presentation as the
starting mode for agency branding controls. This does not approve a shared visual
direction from `identity.json`; the existing per-agency palette remains the default.

## Family, products and customer identity are separate

**Joint Access Welfare Network** is the umbrella. A family can contain several
named products, integrated capabilities and optional services; it must not be
reduced to one dashboard or one program. **Tax & Benefits JAWN** and **QC JAWN**
are established examples, not a closed product catalog. The existing Miro
**VITA Helper JAWN Screen Map** demonstrates another product naming context,
not proof that its entire workflow is integrated into this application.

Keep a stable internal product key separate from:

- the default family name;
- the default product name;
- the customer-facing service name;
- the customer's organization and jurisdiction;
- an optional endorsement or attribution.

A rename must not alter a rule package, database owner, authorization binding,
program identity, API identifier or audit history. Keep existing technical
identifiers compatible; no bulk renaming of tables or repositories for cosmetics.

## Three reversible presentation modes

| Element | JAWN family | Co-branded | Fully white-label |
| --- | --- | --- | --- |
| Umbrella | JAWN | Customer identity leads | Customer identity only |
| Product title | Approved JAWN product name | JAWN name or agreed customer name | Customer-selected product/service name |
| Example | Tax & Benefits JAWN | Example County Services · Tax & Benefits JAWN | Example County Services · Benefits & Tax Services |
| QC example | QC JAWN | Example County Services · QC JAWN | Example County Services · Quality Review |
| Attribution | Optional family descriptor | Optional “Powered by JAWN” | None required by this proposed design |
| Logo | Approved JAWN mark | Approved customer/JAWN lockup | Approved customer mark |
| Legal disclosures | Accurate | Accurate | Accurate; no false provider or government claims |
| Permissions and data | Unchanged | Unchanged | Unchanged |

“Example County Services” is fictional. The visual kit's switch changes only
illustrative presentation. The application has a separate, administrator-only
runtime control that resolves branding from the selected agency's isolated store.

## Resolve identity coherently

Resolution order: agency-scoped versioned defaults → authorized agency/customer
overrides → language-specific labels.
Use the authenticated scope, or an explicitly validated public jurisdiction/
agency route, to resolve branding. A browser URL parameter or a display name
must never grant access.

Each agency's existing isolated database holds the versioned identity and audit
history. Supported settings are the agency and product display names, optional
PNG logo, fixed theme identifier, contrast-checked primary color, accent color,
mode, and optional JAWN attribution. White-label mode rejects JAWN attribution.
Status semantics, focus accessibility and legal authority are not free-form
branding.

Show a draft preview before activation. Save the previous valid version for
rollback. Switching presentation mode back restores the approved family/product
defaults without losing the customer's configuration. Audit configuration
changes without copying personal household information into the brand record.

## Naming and use rules

Use JAWN and the expanded name in family-level product explanations, approved
marketing, partnership and developer-facing contexts. Use the relevant product
name when describing a particular offering. Use the selected customer/service
name in customer-facing full white-label experiences.

Do not force internal module names into public navigation. Program names such
as SNAP and Medicaid retain their actual meanings in every mode. Their rules
and records remain distinct even when the person sees a connected service.

Prefer descriptive product names that help users predict the job. Maintain an
approved-name register with product key, audience, default name, variants,
pronunciation, owner, status and effective version. The JSON examples here are
not a trademark clearance or an approved inventory of every portfolio product.

## What the review demonstrates

The visual kit switches identity across illustrative applicant, staff, owner,
email, slide and document specimens while retaining shared primitives. It does
not make the whole app white-label simply by rendering those specimens.
Implementation acceptance must trace the same resolved identity into navigation,
sign-in/recovery, public pages, emails, PDFs, receipts, exports, help, document
metadata and authorized API presentation. No JAWN leak in full white-label mode
unless a required, accurate disclosure or an agreed customer configuration calls
for it. Machine identifiers and permission checks remain stable underneath.
