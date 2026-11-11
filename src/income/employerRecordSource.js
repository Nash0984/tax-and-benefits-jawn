// Reads local synthetic payroll fixtures only. Provider implementations must
// use the full program-scoped adapter contract, including source provenance,
// pay period and normalization metadata; this fixture is not a live connector.
export function createEmployerRecordSource(recordsByApplicationNumber) {
  return {
    find(applicationNumber) {
      const record = recordsByApplicationNumber[applicationNumber];
      if (!record) return null;
      return {
        sourceRecordId: record.sourceRecordId,
        employerName: record.employerName,
        monthlyPay: record.monthlyPay,
        payFrequency: record.payFrequency,
        periodStart: record.periodStart,
        periodEnd: record.periodEnd,
        sourceVerified: true,
        normalizationMethod: 'monthly-fixture',
        normalizationCitation: null,
      };
    },
  };
}

export function createSyntheticPayrollAdapter(employerRecords) {
  return {
    id: 'synthetic-employer-record',
    displayName: 'Synthetic payroll fixture',
    program: 'SNAP',
    environment: 'synthetic',
    lookup({ applicationNumber }) {
      return employerRecords.find(applicationNumber);
    },
  };
}
