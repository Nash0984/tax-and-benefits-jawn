// One instance per agency runtime. It never stores payloads or credentials.
export function createAiCallScope() {
  const byCase = new Map();
  return {
    register(caseId, controller) {
      if (!byCase.has(caseId)) byCase.set(caseId, new Set());
      byCase.get(caseId).add(controller);
      return () => {
        const entries = byCase.get(caseId);
        entries?.delete(controller);
        if (entries?.size === 0) byCase.delete(caseId);
      };
    },
    cancelCase(caseId) {
      const entries = byCase.get(caseId);
      const count = entries?.size ?? 0;
      for (const controller of entries ?? []) controller.abort();
      byCase.delete(caseId);
      return count;
    },
  };
}
