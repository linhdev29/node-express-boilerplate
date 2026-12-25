const rateLimit = require('express-rate-limit');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
});

// for endpoints that send emails: successful requests count too
const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
});

// slows down guessing of the current password; use after auth, as it counts per user
const currentPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skip: (req) => req.body.currentPassword === undefined,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user.id,
});

module.exports = {
  authLimiter,
  emailLimiter,
  currentPasswordLimiter,
};
