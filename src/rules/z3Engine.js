import { Worker } from 'node:worker_threads';

let active = 0;
const queue = [];
const MAX_QUEUE = 32;

function pump() {
  while (active < 2 && queue.length) {
    const { job, resolve, reject } = queue.shift();
    let worker;
    try {
      worker = new Worker(new URL('./z3Worker.js', import.meta.url), {
        workerData: job,
        execArgv: [],
      });
    } catch {
      reject(Object.assign(new Error('The rules solver is unavailable.'), { code: 'solver_unavailable' }));
      continue;
    }
    active++;
    let finished = false;
    let result;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker.terminate().finally(() => { active--; pump(); });
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => finish(Object.assign(new Error('The rules solver timed out.'), { code: 'solver_timeout' })), 15000);
    worker.once('message', (value) => { result = value; });
    worker.once('error', () => finish(Object.assign(new Error('The rules solver is unavailable.'), { code: 'solver_unavailable' })));
    worker.once('exit', () => {
      if (!finished) finish(result ? null : Object.assign(new Error('The rules solver exited.'), { code: 'solver_unavailable' }), result);
    });
  }
}

export function runZ3(job) {
  if (queue.length >= MAX_QUEUE) return Promise.reject(Object.assign(new Error('The rules solver is busy.'), { code: 'solver_busy' }));
  return new Promise((resolve, reject) => { queue.push({ job, resolve, reject }); pump(); });
}

// Internal, read-only replay. The caller must verify the saved evidence against its audit record first.
export function replayArchivedPortfolioResult(evidence, ruleCount) {
  return runZ3({ kind: 'archived_portfolio_replay', evidence, ruleCount });
}

// Internal, read-only replay; the agency service verifies the archive's audit binding first.
export function replayArchivedPartnerMonthResult(evidence) {
  return runZ3({ kind: 'archived_partner_month_replay', evidence });
}
