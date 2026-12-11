// Applies ../../schema.sql to the database in .env. DESTRUCTIVE: drops every JAMEDIS table first.
const fs = require('fs');
const path = require('path');
const { pool } = require('../db');

(async () => {
  if (!process.argv.includes('--force')) {
    console.error('This drops and recreates all JAMEDIS tables. Re-run with --force (npm run db:schema does).');
    process.exit(1);
  }
  const file = path.resolve(__dirname, '../../../schema.sql');
  const sql = fs.readFileSync(file, 'utf8');
  console.log(`[schema] Applying ${file} ...`);
  await pool.query(sql);
  console.log('[schema] Done.');
  await pool.end();
})().catch((err) => {
  console.error('[schema] Failed:', err.message);
  process.exit(1);
});
