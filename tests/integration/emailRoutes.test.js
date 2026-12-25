import { jest } from '@jest/globals';
import request from 'supertest';
import httpStatus from 'http-status';
import app from '../../src/app.js';
import authController from '../../src/controllers/auth.controller.js';
import logger from '../../src/config/logger.js';
import { emailService, tokenService, userService } from '../../src/services/index.js';
import { Token } from '../../src/models/index.js';
import setupTestDB from '../utils/setupTestDB.js';
import { userOne, insertUsers } from '../fixtures/user.fixture.js';
import { userOneAccessToken } from '../fixtures/token.fixture.js';
import config from '../../src/config/config.js';

setupTestDB();

const forgotPassword = (server, email) => request(server).post('/v1/auth/forgot-password').send({ email });

describe('Email routes', () => {
  describe('POST /v1/auth/send-verification-email', () => {
    afterEach(() => {
      config.env = 'test';
    });

    test('should not log the token if the SMTP server echoes the message in its error', async () => {
      await insertUsers([userOne]);
      let token;
      jest.spyOn(emailService.transport, 'sendMail').mockImplementation(async ({ text }) => {
        [, token] = text.match(/token=(\S+)/);
        const error = new Error(`554 rejected: ${text}`);
        error.response = `554 ${text}`;
        // the way a quoted-printable message is wrapped
        error.command = `token=3D${token.slice(0, 50)}=\r\n${token.slice(50)}`;
        throw error;
      });
      const logError = jest.spyOn(logger, 'error').mockImplementation(() => {});
      config.env = 'production';

      await request(app)
        .post('/v1/auth/send-verification-email')
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .expect(httpStatus.INTERNAL_SERVER_ERROR);

      expect(logError).toHaveBeenCalledTimes(1);
      const [[error]] = logError.mock.calls;
      const logged = [error.message, error.stack, JSON.stringify(error)].join('\n');
      expect(logged).toContain('554 rejected');
      expect(logged).not.toContain(token.slice(0, 50));
      expect(logged).not.toContain(token.slice(-40));
    });
  });

  describe('POST /v1/auth/forgot-password', () => {
    let sendMail;

    beforeEach(() => {
      sendMail = jest.spyOn(emailService.transport, 'sendMail').mockResolvedValue();
    });

    // nothing may still be running when the next test clears the database
    afterEach(() => authController.waitForPendingEmails());

    test('should return 204 with an empty body, send no mail and create no token for an unknown email', async () => {
      const res = await forgotPassword(app, 'nobody@example.com').expect(httpStatus.NO_CONTENT);
      await authController.waitForPendingEmails();

      expect(res.body).toEqual({});
      expect(sendMail).not.toHaveBeenCalled();
      expect(await Token.countDocuments()).toBe(0);
    });

    test('should return 204 with an empty body and send the mail for a known email', async () => {
      await insertUsers([userOne]);
      const spy = jest.spyOn(emailService, 'sendResetPasswordEmail');

      const res = await forgotPassword(app, userOne.email).expect(httpStatus.NO_CONTENT);
      await authController.waitForPendingEmails();

      expect(res.body).toEqual({});
      expect(spy).toHaveBeenCalledWith(userOne.email, expect.any(String));
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(await Token.countDocuments({ user: userOne._id, type: 'resetPassword' })).toBe(1);
    });

    test('should respond without waiting for the SMTP server', async () => {
      await insertUsers([userOne]);
      sendMail.mockReturnValue(new Promise(() => {}));

      await forgotPassword(app, userOne.email).timeout(2000).expect(httpStatus.NO_CONTENT);
      // this send never settles, so there is nothing to wait for
      jest.spyOn(authController, 'waitForPendingEmails').mockResolvedValue();
    });

    test('should return 204 and log the failure without the token if sending the mail fails', async () => {
      await insertUsers([userOne]);
      let token;
      sendMail.mockImplementation(async ({ text }) => {
        [, token] = text.match(/token=(\S+)/);
        throw new Error(`550 rejected link token=${token}`);
      });
      const logError = jest.spyOn(logger, 'error').mockImplementation(() => {});

      await forgotPassword(app, userOne.email).expect(httpStatus.NO_CONTENT);
      await authController.waitForPendingEmails();

      expect(logError).toHaveBeenCalledWith(expect.stringContaining('550 rejected'));
      expect(JSON.stringify(logError.mock.calls)).not.toContain(token);
    });

    test('should respond before looking the user up', async () => {
      let finishLookup;
      const lookup = new Promise((resolve) => {
        finishLookup = resolve;
      });
      const getUserByEmail = jest.spyOn(userService, 'getUserByEmail').mockReturnValue(lookup);

      try {
        await forgotPassword(app, userOne.email).timeout(2000).expect(httpStatus.NO_CONTENT);
        expect(getUserByEmail).toHaveBeenCalled();
      } finally {
        finishLookup(null);
      }
    });

    test.each([
      ['looking the user up', () => jest.spyOn(userService, 'getUserByEmail')],
      ['creating the token', () => jest.spyOn(tokenService, 'generateResetPasswordToken')],
    ])('should return 204 and log without any token if %s fails', async (step, spyOnStep) => {
      await insertUsers([userOne]);
      spyOnStep().mockRejectedValue(new Error('database down eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl'));
      const logError = jest.spyOn(logger, 'error').mockImplementation(() => {});

      await forgotPassword(app, userOne.email).expect(httpStatus.NO_CONTENT);
      await authController.waitForPendingEmails();

      expect(logError).toHaveBeenCalledWith(expect.stringContaining('database down'));
      expect(JSON.stringify(logError.mock.calls)).not.toContain('eyJ');
      expect(sendMail).not.toHaveBeenCalled();
    });

    test('should send the mail to the address stored for the user, not the one typed', async () => {
      await insertUsers([userOne]);

      await forgotPassword(app, userOne.email.toUpperCase()).expect(httpStatus.NO_CONTENT);
      await authController.waitForPendingEmails();

      expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: userOne.email }));
    });

    test('should return 400 if email is missing or invalid', async () => {
      await request(app).post('/v1/auth/forgot-password').send().expect(httpStatus.BAD_REQUEST);
      await forgotPassword(app, 'not-an-email').expect(httpStatus.BAD_REQUEST);
    });
  });
});
