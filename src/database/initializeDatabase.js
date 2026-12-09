export function initializeDatabase(db, schemaStatements) {
  if (!Array.isArray(schemaStatements) || schemaStatements.some((statement) => typeof statement !== 'string' || !statement.trim())) {
    throw new TypeError('Database initialization requires non-empty schema statements.');
  }
  db.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    for (const statement of schemaStatements) db.exec(statement);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
