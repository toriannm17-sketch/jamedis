const { authenticator } = require('otplib');
const QRCode = require('qrcode');

// Standard RFC 6238 TOTP: works with Authy, Google Authenticator, Microsoft Authenticator, etc.
authenticator.options = { digits: 6, step: 30, window: 1 };

const STEP_SECONDS = 30;

const newSecret = () => authenticator.generateSecret();
const keyUri = (account, secret) => authenticator.keyuri(account, 'JAMEDIS', secret);
const qrDataUrl = (uri) => QRCode.toDataURL(uri, { margin: 1, width: 220 });

// Returns the 30-second time step the code belongs to, or null if the code is wrong.
// The step is stored so the same code cannot be used twice.
function checkStep(code, secret) {
  const clean = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  try {
    const delta = authenticator.checkDelta(clean, secret);
    if (delta === null || delta === undefined) return null;
    return Math.floor(Date.now() / 1000 / STEP_SECONDS) + delta;
  } catch {
    return null;
  }
}

module.exports = { newSecret, keyUri, qrDataUrl, checkStep };
