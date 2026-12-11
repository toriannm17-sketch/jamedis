const rateLimit = require('express-rate-limit');

const make = (windowMinutes, max, message) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message },
  });

module.exports = {
  globalLimiter: make(15, 600, 'Too many requests. Please slow down.'),
  authLimiter: make(15, 20, 'Too many sign-in attempts. Try again in a few minutes.'),
  publicFormLimiter: make(60, 10, 'Too many submissions from this address. Try again later.'),
  searchLimiter: make(1, 20, 'Too many searches. Wait a minute and try again.'),
  checkInLimiter: make(15, 30, 'Too many check-in attempts. Try again in a few minutes.'),
};
