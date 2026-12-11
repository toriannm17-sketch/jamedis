const cfg = require('./lib/config'); // validates secrets first and exits with a clear message if missing
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const db = require('./db');
const audit = require('./middleware/audit');
const { globalLimiter } = require('./lib/limits');

const app = express();
if (cfg.trustProxy) app.set('trust proxy', cfg.trustProxy);

/* ------------------------------ Core middleware ------------------------------ */
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => {
      // Requests with no Origin (curl, server-to-server) are allowed; browsers must come from CLIENT_ORIGIN.
      if (!origin || cfg.clientOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Origin not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json({ limit: '100kb' }));
app.use('/api', globalLimiter);
app.use(audit); // records every request (who, what, when, from where, result)

/* ---------------------------------- Routes ---------------------------------- */
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/institutions', require('./routes/institutions'));
app.use('/api/users', require('./routes/users'));
app.use('/api/patients', require('./routes/patients'));
app.use('/api/pharmacy', require('./routes/pharmacy'));
app.use('/api/queries', require('./routes/queries'));
app.use('/api/referrals', require('./routes/referrals'));
app.use('/api/portal', require('./routes/portal'));
app.use('/api', require('./routes/dashboard')); // /api/dashboard/stats and /api/audit-logs

/* --------------------------------- Fallbacks --------------------------------- */
app.use((req, res) => res.status(404).json({ message: 'Route not found.' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.message === 'Origin not allowed by CORS') return res.status(403).json({ message: 'Origin not allowed.' });
  console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
  // Never leak internals to the client.
  return res.status(500).json({ message: 'Something went wrong on our side. Please try again.' });
});

db.query('SELECT 1')
  .then(() => {
    console.log('[db] Connected to PostgreSQL over SSL.');
    if (cfg.mailMode !== 'smtp') console.warn('[mail] MAIL_MODE=console: verification codes are printed here instead of emailed (demo only).');
    app.listen(cfg.port, () => console.log(`[server] JAMEDIS API running on http://localhost:${cfg.port}`));
  })
  .catch((err) => {
    console.error('[db] Could not connect to the database:', err.message);
    process.exit(1);
  });
