import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const EXPECTED_IN_SCOPE_REPOS = [
  'graham-oneill-website',
  'apsllccode',
  'partner-change-reporting',
  'tax-and-benefits-jawn',
  'vita-tax-preparation',
  'tax-roundtable-companion-site',
  'qc_platform',
  'rules-jawn',
  'tax-benefits-policy-system',
];

const EXPECTED_EXCLUDED_REPOS = ['qc_platform_ag', 'og2', 'ogqc1', 'JAWNmono1', 'jawnarch', 'Nash0984'];

export function verifyGcpPortfolio(workspaceRoot = root) {
  const errors = [];
  const manifestPath = join(workspaceRoot, 'infra', 'gcp', 'portfolio-manifest.json');
  if (!existsSync(manifestPath)) {
    return { ok: false, errors: ['Missing infra/gcp/portfolio-manifest.json'] };
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const repoNames = new Set((manifest.repositories ?? []).map((entry) => entry.name));

  for (const requiredRepo of EXPECTED_IN_SCOPE_REPOS) {
    if (!repoNames.has(requiredRepo)) {
      errors.push(`Missing in-scope repository in portfolio manifest: ${requiredRepo}`);
    }
  }

  const excludedSet = new Set(manifest.excludedRepositories ?? []);
  for (const excluded of EXPECTED_EXCLUDED_REPOS) {
    if (!excludedSet.has(excluded)) {
      errors.push(`Missing excluded repository guard: ${excluded}`);
    }
    if (repoNames.has(excluded)) {
      errors.push(`Excluded repository must not appear in deployment targets: ${excluded}`);
    }
  }

  if (manifest.repositoryAliases?.['income-verification-screens'] !== 'tax-and-benefits-jawn') {
    errors.push('Historical alias income-verification-screens must map to tax-and-benefits-jawn.');
  }
  if (manifest.repositoryAliases?.jawn_the_younger !== 'tax-and-benefits-jawn') {
    errors.push('Historical alias jawn_the_younger must map to tax-and-benefits-jawn.');
  }
  if (manifest.repositoryAliases?.['benefit-and-tax-rules'] !== 'rules-jawn') {
    errors.push('Historical alias benefit-and-tax-rules must map to rules-jawn.');
  }

  const jawnEntry = (manifest.repositories ?? []).find((entry) => entry.name === 'tax-and-benefits-jawn');
  if (!jawnEntry?.secretReferences?.includes('jawn-resend-staff-invite-senders')) {
    errors.push('tax-and-benefits-jawn must reference jawn-resend-staff-invite-senders.');
  }
  const vitaEntry = (manifest.repositories ?? []).find((entry) => entry.name === 'vita-tax-preparation');
  if (vitaEntry?.dataBoundary?.database !== 'vita_tax_prep') {
    errors.push('vita-tax-preparation must use isolated database vita_tax_prep.');
  }

  const requiredFiles = [
    'Dockerfile',
    '.dockerignore',
    'infra/gcp/versions.tf',
    'infra/gcp/variables.tf',
    'infra/gcp/main.tf',
    'infra/gcp/outputs.tf',
    'infra/gcp/backend.tf.example',
    'infra/gcp/environments/staging.tfvars.example',
    '.github/workflows/gcp-release.yml',
    'scripts/gcp/run-schema-release.mjs',
    'scripts/gcp/deploy-portfolio.mjs',
  ];
  for (const relPath of requiredFiles) {
    if (!existsSync(join(workspaceRoot, relPath))) {
      errors.push(`Missing required Google Cloud delivery file: ${relPath}`);
    }
  }

  const dockerfile = existsSync(join(workspaceRoot, 'Dockerfile'))
    ? readFileSync(join(workspaceRoot, 'Dockerfile'), 'utf8')
    : '';
  if (!/USER\s+app/.test(dockerfile)) errors.push('Dockerfile must run as a non-root user.');
  if (!/HEALTHCHECK/.test(dockerfile)) errors.push('Dockerfile must declare a HEALTHCHECK.');
  if (!/PORT=8080/.test(dockerfile)) errors.push('Dockerfile must default PORT to 8080 for Cloud Run.');

  const mainTf = existsSync(join(workspaceRoot, 'infra', 'gcp', 'main.tf'))
    ? readFileSync(join(workspaceRoot, 'infra', 'gcp', 'main.tf'), 'utf8')
    : '';
  if (!mainTf.includes('public_access_prevention    = "enforced"')) {
    errors.push('Cloud Storage document buckets must enforce public_access_prevention.');
  }
  if (!mainTf.includes('ssl_mode = "ENCRYPTED_ONLY"')) {
    errors.push('Cloud SQL must require encrypted connections (ssl_mode = "ENCRYPTED_ONLY").');
  }
  if (!mainTf.includes('RESEND_STAFF_INVITE_SENDERS')) {
    errors.push('Terraform must bind RESEND_STAFF_INVITE_SENDERS on tax_and_benefits_jawn.');
  }
  if (!mainTf.includes('vita_tax_prep')) {
    errors.push('Terraform must provision isolated vita_tax_prep database and identity.');
  }
  for (const excluded of EXPECTED_EXCLUDED_REPOS) {
    if (mainTf.includes(excluded)) {
      errors.push(`Terraform must not provision resources for excluded repository: ${excluded}`);
    }
  }

  const workflow = existsSync(join(workspaceRoot, '.github', 'workflows', 'gcp-release.yml'))
    ? readFileSync(join(workspaceRoot, '.github', 'workflows', 'gcp-release.yml'), 'utf8')
    : '';
  if (!workflow.includes('workload_identity_provider')) {
    errors.push('CI/CD release workflow must authenticate via Workload Identity Federation.');
  }
  if (/credentials_json/i.test(workflow)) {
    errors.push('CI/CD release workflow must not use static service account JSON keys.');
  }

  return {
    ok: errors.length === 0,
    errors,
    repositoryCount: repoNames.size,
    excludedCount: excludedSet.size,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = verifyGcpPortfolio();
  if (!result.ok) {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
    process.exit(1);
  }
  console.log(`Google Cloud portfolio verification passed: ${result.repositoryCount} in-scope repositories, ${result.excludedCount} exclusions enforced.`);
}
