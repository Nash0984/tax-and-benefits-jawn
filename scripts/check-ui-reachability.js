import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { inspectUiReachability } from './repository/uiReachability.js';

const report = await inspectUiReachability(process.cwd());
const repositoryFiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
report.outsideApplicationUiFiles = repositoryFiles.filter((path) =>
  /\.(html?|jsx|tsx|vue|svelte|astro|mdx)$/.test(path) && !/^(public|frontend)\//.test(path));
await mkdir('generated-artifacts', { recursive: true });
await writeFile('generated-artifacts/ui-reachability.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ counts: report.counts, pages: report.pages,
  disconnectedModules: report.disconnectedModules,
  inactiveInClerkModeModules: report.inactiveInClerkModeModules,
  outsideApplicationUiFiles: report.outsideApplicationUiFiles,
  unreferencedRendererCandidates: report.unreferencedRendererCandidates,
  missingLocalScripts: report.missingLocalScripts, computedReferences: report.computedReferences }, null, 2));
console.log('Full machine-readable findings: generated-artifacts/ui-reachability.json');
