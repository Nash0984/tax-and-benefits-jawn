// Looks up a household's pay record from an employer data source.
// This version reads a local sample file. To connect a real source, return an object with the same find() method
// that calls the data provider and returns { employerName, monthlyPay } in whole dollars, or null when nothing matches.
export function createEmployerRecordSource(recordsByApplicationNumber) {
  return {
    find(applicationNumber) {
      const record = recordsByApplicationNumber[applicationNumber];
      if (!record) return null;
      if (!Number.isInteger(record.monthlyPay) || record.monthlyPay < 0) return null;
      return { employerName: String(record.employerName), monthlyPay: record.monthlyPay };
    },
  };
}
