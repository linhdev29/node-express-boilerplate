import { jest } from '@jest/globals';
import setupTestDB from './setupTestDB.js';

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
    // Plain functions, so that nothing can reach a real SMTP server.
    const { default: nodemailer } = await import('nodemailer');
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({
      verify: () => Promise.resolve(),
      sendMail: () => Promise.resolve(),
    });
    const { default: config } = await import('../../src/config/config.js');
    config.env = 'production';
    ({ default: production.logger } = await import('../../src/config/logger.js'));
    production.logger.silent = true;
    ({ default: production.app } = await import('../../src/app.js'));
    ({ default: production.authController } = await import('../../src/controllers/auth.controller.js'));
    ({ default: production.userService } = await import('../../src/services/user.service.js'));
    ({ default: production.emailService } = await import('../../src/services/email.service.js'));
    ({ default: mongoose } = await import('mongoose'));
    await mongoose.connect(config.mongoose.url, config.mongoose.options);
  });

  afterEach(async () => {
    await production.authController.waitForPendingEmails();
    await mongoose.disconnect();
  });

  return production;
};

export default setupProductionApp;
