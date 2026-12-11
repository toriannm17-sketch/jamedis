require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');

// Return DATE columns as 'YYYY-MM-DD' strings (avoids time-zone shifting of birthdays).
types.setTypeParser(1082, (value) => value);

const caPath = path.resolve(__dirname, process.env.DB_CA_PATH || './ca.pem');

if (!fs.existsSync(caPath)) {
  console.error(
    `\n[db] Aiven CA certificate not found at: ${caPath}\n` +
      '     Download "CA certificate" from your Aiven PostgreSQL service page and save it as backend/ca.pem.\n'
  );
  process.exit(1);
}

// Discrete settings (not a connection URL): a "?sslmode=" inside a URL would override the CA below.
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => console.error('[db] idle client error:', err.message));

// Runs fn(client) inside BEGIN/COMMIT and rolls back if it throws.
async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore rollback errors */
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query: (text, params) => pool.query(text, params), withTx };
