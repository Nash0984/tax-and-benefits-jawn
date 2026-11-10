// Deliberately has no network, filesystem, logger, or durable message storage.
// Outcomes are test scenarios, never claims that a real message was delivered.
export function createSyntheticProvider() {
  return {
    async send({ operationId, scenario }) {
      if (scenario === 'failure') return { status: 'failed', reason: 'simulated_rejection' };
      if (scenario === 'timeout') return { status: 'unknown', reason: 'simulated_timeout' };
      return { status: 'simulated_delivered', reason: 'simulation_complete', reference: `synthetic-${operationId}` };
    },
  };
}
