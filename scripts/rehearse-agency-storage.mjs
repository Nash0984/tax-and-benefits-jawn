import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

// This opt-in rehearsal creates its own cluster. It deliberately cannot connect
// to an existing database, load application records, or take production input.
const commands = ['initdb', 'pg_ctl', 'psql', 'pg_dump', 'pg_restore', 'openssl'];
const baseEnv = { PATH: process.env.PATH, LANG: 'C', LC_ALL: 'C' };
for (const command of commands) {
  const check = spawnSync(command, ['--version'], { env: baseEnv, encoding: 'utf8' });
  if (check.error) throw new Error(`Install ${command} before running the local agency storage rehearsal.`, { cause: check.error });
}
if (process.getuid?.() === 0) throw new Error('Run the rehearsal as a non-root operating system user.');
const root = mkdtempSync(join(tmpdir(), 'jawn-agency-rehearsal-'));
const pgdata = join(root, 'cluster');
const socket = join(root, 'socket');
const pgLog = join(root, 'postgres.log');
const admin = userInfo().username;
const alpha = 'rehearsal_alpha';
const beta = 'rehearsal_beta';
const platform = 'rehearsal_platform';
const runtimeRoles = [alpha, beta, platform];
const database = (role) => `${role}_store`;
let port;
let attemptedStart = false;

function run(command, args, { env = baseEnv, input } = {}) {
  const result = spawnSync(command, args, { env, input, encoding: 'utf8', timeout: 25_000 });
  if (result.error) throw new Error(`${command}: ${result.error.message}`, { cause: result.error });
  return result;
}

function checked(command, args, options) {
  const result = run(command, args, options);
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

async function loopbackPort() {
  const probe = createServer();
  try {
    await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
    return probe.address().port;
  } finally {
    if (probe.listening) await new Promise((resolve) => probe.close(resolve));
  }
}

const file = (name, extension) => join(root, `${name}.${extension}`);
function generateCertificates() {
  checked('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-days', '1', '-subj', '/CN=Local agency rehearsal only',
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
    '-keyout', file('ca', 'key'), '-out', file('ca', 'crt')]);
  for (const name of ['127.0.0.1', ...runtimeRoles]) {
    const isServer = name === '127.0.0.1';
    writeFileSync(file(name, 'ext'), isServer
      ? 'extendedKeyUsage=serverAuth\nsubjectAltName=IP:127.0.0.1\n'
      : 'extendedKeyUsage=clientAuth\n', { mode: 0o600 });
    checked('openssl', ['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-nodes', '-subj', `/CN=${name}`, '-keyout', file(name, 'key'), '-out', file(name, 'csr')]);
    chmodSync(file(name, 'key'), 0o600);
    checked('openssl', ['x509', '-req', '-sha256', '-days', '1', '-in', file(name, 'csr'),
      '-CA', file('ca', 'crt'), '-CAkey', file('ca', 'key'), '-CAcreateserial',
      '-extfile', file(name, 'ext'), '-out', file(name, 'crt')]);
  }
}

const configString = (value) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;
function startCluster() {
  mkdirSync(socket, { mode: 0o700 });
  checked('initdb', ['-D', pgdata, '--auth-local=peer', '--auth-host=reject', `--username=${admin}`, '--no-instructions']);
  writeFileSync(join(pgdata, 'postgresql.conf'), [
    "listen_addresses = '127.0.0.1'", `port = ${port}`, `unix_socket_directories = ${configString(socket)}`,
    "unix_socket_permissions = 0700", 'ssl = on', `ssl_ca_file = ${configString(file('ca', 'crt'))}`,
    `ssl_cert_file = ${configString(file('127.0.0.1', 'crt'))}`, `ssl_key_file = ${configString(file('127.0.0.1', 'key'))}`, '',
  ].join('\n'), { flag: 'a' });
  writeFileSync(join(pgdata, 'pg_hba.conf'), [
    '# Only the test operator may migrate or restore over the private local socket.',
    'local all all peer',
    `hostssl all ${runtimeRoles.join(',')} 127.0.0.1/32 cert`,
    'host all all 127.0.0.1/32 reject',
    '',
  ].join('\n'));
  attemptedStart = true;
  checked('pg_ctl', ['-D', pgdata, '-l', pgLog, '-t', '10', '-w', 'start']);
}

const localConnection = () => ['-h', socket, '-p', String(port), '-U', admin];
const psqlOptions = ['-X', '--no-password', '-v', 'ON_ERROR_STOP=1', '-At'];
function operator(db, sql) {
  return checked('psql', [...psqlOptions, ...localConnection(), '-d', db], { input: sql });
}

function client(role, db, sql, certificateOwner = role) {
  const env = { ...baseEnv, PGSSLMODE: 'verify-full', PGSSLROOTCERT: file('ca', 'crt'),
    PGSSLCERT: file(certificateOwner, 'crt'), PGSSLKEY: file(certificateOwner, 'key'), PGCONNECT_TIMEOUT: '5' };
  const result = run('psql', [...psqlOptions, '-h', '127.0.0.1', '-p', String(port), '-U', role, '-d', db], { input: sql, env });
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

function succeeds(role, db, sql, expected) {
  const result = client(role, db, sql);
  assert.equal(result.status, 0, result.stderr);
  if (expected !== undefined) assert.equal(result.stdout, expected);
}

function denies(role, db, sql, message, certificateOwner) {
  const result = client(role, db, sql, certificateOwner);
  assert.notEqual(result.status, 0, `${role} should not have access to ${db}`);
  assert.match(result.stderr, message);
}

function allocate(role, db = database(role)) {
  operator('postgres', `CREATE DATABASE ${db}; REVOKE ALL ON DATABASE ${db} FROM PUBLIC;
    GRANT CONNECT ON DATABASE ${db} TO ${role};`);
  operator(db, 'REVOKE CREATE ON SCHEMA public FROM PUBLIC;');
}

function configure() {
  for (const role of runtimeRoles) {
    operator('postgres', `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;`);
    allocate(role);
  }
  operator('postgres', 'REVOKE ALL ON DATABASE postgres FROM PUBLIC; REVOKE ALL ON DATABASE template1 FROM PUBLIC;');
  operator(database(platform), `CREATE TABLE reviewed_rule (version text PRIMARY KEY);
    INSERT INTO reviewed_rule VALUES ('synthetic-2026-v1');
    GRANT SELECT ON reviewed_rule TO ${platform};`);
  for (const role of [alpha, beta]) {
    operator(database(role), `CREATE TABLE case_evidence (id integer PRIMARY KEY, case_proof text NOT NULL);
      INSERT INTO case_evidence VALUES (1, '${role}-synthetic-proof');`);
    grantCaseUse(role);
  }
}

function grantCaseUse(role, db = database(role)) {
  operator(db, `GRANT SELECT, INSERT, UPDATE, DELETE ON case_evidence TO ${role};`);
}

function exercise() {
  succeeds(platform, database(platform), 'SELECT version FROM reviewed_rule;', 'synthetic-2026-v1');
  denies(platform, database(platform), "DELETE FROM reviewed_rule;", /permission denied for table/);
  for (const [owner, other] of [[alpha, beta], [beta, alpha]]) {
    succeeds(owner, database(owner), 'SELECT case_proof FROM case_evidence;', `${owner}-synthetic-proof`);
    denies(owner, database(other), 'SELECT * FROM case_evidence;', /permission denied for database/);
    denies(owner, database(platform), 'SELECT * FROM reviewed_rule;', /permission denied for database/);
    denies(platform, database(owner), 'SELECT * FROM case_evidence;', /permission denied for database/);
    denies(other, database(other), 'SELECT * FROM case_evidence;', /authentication failed/, owner);
    denies(owner, database(owner), 'SET ROLE ' + other + ';', /permission denied to set role/);
  }
  console.log('PASS: Certificates and database grants isolate both agencies and prevent the platform from reading cases.');

  const backup = file('alpha', 'dump');
  const target = `${database(alpha)}_restored`;
  checked('pg_dump', [...localConnection(), '-d', database(alpha), '-Fc', '-f', backup]);
  succeeds(alpha, database(alpha), "UPDATE case_evidence SET case_proof='changed-after-backup' WHERE id=1;");
  allocate(alpha, target);
  checked('pg_restore', [...localConnection(), '-d', target, '--no-owner', '--no-privileges', '--single-transaction', backup]);
  grantCaseUse(alpha, target);
  succeeds(alpha, target, 'SELECT case_proof FROM case_evidence;', `${alpha}-synthetic-proof`);
  succeeds(alpha, database(alpha), 'SELECT case_proof FROM case_evidence;', 'changed-after-backup');
  succeeds(beta, database(beta), 'SELECT case_proof FROM case_evidence;', `${beta}-synthetic-proof`);
  denies(beta, target, 'SELECT * FROM case_evidence;', /permission denied for database/);
  denies(platform, target, 'SELECT * FROM case_evidence;', /permission denied for database/);
  console.log('PASS: Restoring agency Alpha to a fresh database retains its proof and isolation without touching Beta.');
}

try {
  port = await loopbackPort();
  generateCertificates();
  startCluster();
  configure();
  exercise();
} finally {
  if (attemptedStart && run('pg_ctl', ['-D', pgdata, 'status']).status === 0) {
    execFileSync('pg_ctl', ['-D', pgdata, '-m', 'fast', '-t', '10', '-w', 'stop'], { env: baseEnv, stdio: 'inherit', timeout: 15_000 });
  }
  rmSync(root, { recursive: true, force: true });
}
