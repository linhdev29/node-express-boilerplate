const setupTestDB = require('./setupTestDB');

/**
 * Give each test a fresh app in production mode, with its own limiter counters and mongoose instance.
 * (jest.isolateModules is not enough: Jest 26 reuses modules that are already loaded.)
 * @returns {Object} filled with { app, authController, userService, emailService, logger } before each test
 */
const setupProductionApp = () => {
  setupTestDB();
  const production = {};
  let mongoose;

  beforeEach(async () => {
    jest.resetModules();
    /* eslint-disable global-require */
    // Plain functions, so that nothing can reach a real SMTP server.
    jest.spyOn(require('nodemailer'), 'createTransport').mockReturnValue({
      verify: () => Promise.resolve(),
      sendMail: () => Promise.resolve(),
    });
    const config = require('../../src/config/config');
    config.env = 'production';
    production.logger = require('../../src/config/logger');
    production.logger.silent = true;
    production.app = require('../../src/app');
    production.authController = require('../../src/controllers/auth.controller');
    production.userService = require('../../src/services/user.service');
    production.emailService = require('../../src/services/email.service');
    mongoose = require('mongoose');
    /* eslint-enable global-require */
    await mongoose.connect(config.mongoose.url, config.mongoose.options);
  });

  afterEach(async () => {
    await production.authController.waitForPendingEmails();
    await mongoose.disconnect();
  });

  return production;
};

module.exports = setupProductionApp;
