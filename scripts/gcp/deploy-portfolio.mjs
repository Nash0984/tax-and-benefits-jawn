import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// The service was renamed. Releasing beside an old one would leave two copies, and
// Terraform would try to delete the old one, so stop and let the owner decide.
export function assertNoOldService({ projectId, environment }, run = execFileSync) {
  const oldName = `civic-${environment}-jawn-the-younger`;
  const found = String(run('gcloud', [
    'run', 'services', 'list', '--project', projectId,
    `--filter=metadata.name=${oldName}`, '--format=value(metadata.name)',
  ], { encoding: 'utf8' })).trim();
  if (found) {
    throw new Error(`The old Cloud Run service ${oldName} exists. Nothing was changed. `
      + `Move its web address and data to civic-${environment}-tax-and-benefits-jawn, or delete it, then run the release again.`);
  }
}

export function buildDeploymentPlan({
  projectId,
  region = 'us-east1',
  environment = 'staging',
  imageTag = 'dev-preview',
  repository = 'civic-portfolio',
  workspaceRoot = root,
}) {
  if (!['development', 'staging'].includes(environment)) {
    throw new Error('Deployment plan supports development or staging only; production cutover requires separate explicit approval.');
  }
  if (!projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
    throw new Error('A valid Google Cloud project ID is required.');
  }

  const manifest = JSON.parse(
    readFileSync(join(workspaceRoot, 'infra', 'gcp', 'portfolio-manifest.json'), 'utf8'),
  );
  const imageUri = `${region}-docker.pkg.dev/${projectId}/${repository}/tax-and-benefits-jawn:${imageTag}`;
  const serviceName = `civic-${environment}-tax-and-benefits-jawn`;
  const jobName = `civic-${environment}-jawn-schema-release`;

  return Object.freeze({
    projectId,
    region,
    environment,
    imageUri,
    inScopeRepositories: manifest.repositories.map((entry) => ({
      name: entry.name,
      runtimeRole: entry.runtimeRole,
      serviceName: entry.serviceName,
    })),
    excludedRepositories: manifest.excludedRepositories,
    steps: [
      {
        name: 'Build and push container image',
        command: ['gcloud', 'builds', 'submit', '--project', projectId, '--region', region, '--tag', imageUri, '.'],
      },
      {
        name: 'Point the schema release job at the new image',
        command: ['gcloud', 'run', 'jobs', 'update', jobName, '--project', projectId, '--region', region, '--image', imageUri],
      },
      {
        name: 'Run schema release job',
        command: ['gcloud', 'run', 'jobs', 'execute', jobName, '--project', projectId, '--region', region, '--wait'],
      },
      {
        name: 'Deploy Cloud Run service',
        command: [
          'gcloud', 'run', 'deploy', serviceName,
          '--project', projectId,
          '--region', region,
          '--image', imageUri,
          '--quiet',
        ],
      },
    ],
  });
}

function parseCliArgs(argv) {
  const options = { projectId: process.env.GCP_PROJECT_ID || '', region: process.env.GCP_REGION || 'us-east1', environment: 'staging', imageTag: 'dev-preview', apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--project' && argv[i + 1]) options.projectId = argv[++i];
    else if (argv[i] === '--region' && argv[i + 1]) options.region = argv[++i];
    else if (argv[i] === '--environment' && argv[i + 1]) options.environment = argv[++i];
    else if (argv[i] === '--image-tag' && argv[i + 1]) options.imageTag = argv[++i];
    else if (argv[i] === '--apply') options.apply = true;
    else if (argv[i] === '--check-old-service') options.checkOldService = true;
  }
  return options;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseCliArgs(process.argv.slice(2));
  if (!options.projectId) {
    console.error('Provide --project <GCP_PROJECT_ID> (or set GCP_PROJECT_ID). No cloud resources were modified.');
    process.exit(1);
  }
  const plan = buildDeploymentPlan(options);
  if (options.checkOldService || options.apply) {
    try {
      assertNoOldService(options);
    } catch (error) {
      console.error(error.message);
      process.exit(1);
    }
    if (options.checkOldService) {
      console.log('No old service was found.');
      process.exit(0);
    }
  }
  if (!options.apply) {
    console.log(JSON.stringify({ mode: 'dry-run', ...plan }, null, 2));
    process.exit(0);
  }
  for (const step of plan.steps) {
    console.log(`Running: ${step.name}`);
    execFileSync(step.command[0], step.command.slice(1), { stdio: 'inherit' });
  }
}
