import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';

export const SYNTHETIC_ROUTE_FIXTURE_ID = 'synthetic-route-test-v1';

const exactKeys = (value, expected) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === expected.slice().sort().join(',');

export function createSyntheticSubmissionSimulator({ clock = () => new Date(), createReceiptId = () => `SIM-${randomUUID()}` } = {}) {
  return Object.freeze({
    run(input, programs) {
      if (!exactKeys(input, ['programId', 'fixtureId'])
        || typeof input.programId !== 'string'
        || input.programId.length > 80
        || input.fixtureId !== SYNTHETIC_ROUTE_FIXTURE_ID) {
        throw new AppError(400, 'invalid_simulation_request', 'Choose a supported program and the synthetic route-test fixture.');
      }

      const program = programs.find((candidate) => candidate.id === input.programId);
      if (!program) throw new AppError(404, 'program_not_found', 'That program is not in the directory.');
      if (program.workflowStatus === 'source-review') {
        throw new AppError(409, 'program_source_unverified', 'This catalog candidate needs source verification before it can be routed.');
      }

      return Object.freeze({
        simulation: true,
        receiptId: createReceiptId(),
        programId: program.id,
        programName: program.name,
        authority: program.authority,
        simulatedAt: clock().toISOString(),
        status: 'simulated_route_only',
        fullApplicationComplete: false,
        applicationDataSent: false,
        eligibilityDecision: 'not_evaluated',
        message: 'This route test validated the local program path using a synthetic reference. It contains no applicant data and produces no eligibility result or authority receipt.',
      });
    },
  });
}
