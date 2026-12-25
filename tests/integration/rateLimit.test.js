const request = require('supertest');
const httpStatus = require('http-status');
const moment = require('moment');
const config = require('../../src/config/config');
const tokenService = require('../../src/services/token.service');
const { tokenTypes } = require('../../src/config/tokens');
const setupProductionApp = require('../utils/setupProductionApp');
const { userOne, userTwo, admin, insertUsers } = require('../fixtures/user.fixture');
const { userOneAccessToken, adminAccessToken } = require('../fixtures/token.fixture');

const production = setupProductionApp();

const userTwoAccessToken = tokenService.generateToken(
  userTwo._id,
  moment().add(config.jwt.accessExpirationMinutes, 'minutes'),
  tokenTypes.ACCESS
);

const repeat = async (times, send) => {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await send(i);
  }
};

const post = (path, body) => request(production.app).post(path).send(body);

describe('Rate limits in production', () => {
  beforeEach(async () => {
    await insertUsers([userOne, userTwo, admin]);
  });

  describe('auth routes', () => {
    const wrongLogin = { email: userOne.email, password: 'wrongPassword1' };

    test.each(['/v1//auth/login', '/v1/auth//login'])('should limit failed logins sent to %s', async (path) => {
      await repeat(20, () => post('/v1/auth/login', wrongLogin).expect(httpStatus.UNAUTHORIZED));

      await post(path, wrongLogin).expect(httpStatus.TOO_MANY_REQUESTS);
    });

    test.each(['/v1//auth/forgot-password', '/v1/auth//forgot-password'])(
      'should limit successful emails requested from %s',
      async (path) => {
        await repeat(5, () => post(path, { email: userOne.email }).expect(httpStatus.NO_CONTENT));

        await post(path, { email: userOne.email }).expect(httpStatus.TOO_MANY_REQUESTS);
        await post('/v1/auth/forgot-password', { email: userOne.email }).expect(httpStatus.TOO_MANY_REQUESTS);
      }
    );

    test.each(['/v1//auth/send-verification-email', '/v1/auth//send-verification-email'])(
      'should limit successful verification emails requested from %s',
      async (path) => {
        const send = () => post(path).set('Authorization', `Bearer ${userOneAccessToken}`);
        await repeat(5, () => send().expect(httpStatus.NO_CONTENT));

        await send().expect(httpStatus.TOO_MANY_REQUESTS);
      }
    );

    test('should not count requests rejected by the email limit against login', async () => {
      await repeat(25, () => post('/v1/auth/forgot-password', { email: userOne.email }));

      await post('/v1/auth/login', { email: userOne.email, password: userOne.password }).expect(httpStatus.OK);
    });
  });

  describe('PATCH /v1/users/:userId', () => {
    const patch = (user, accessToken, body) =>
      request(production.app).patch(`/v1/users/${user._id}`).set('Authorization', `Bearer ${accessToken}`).send(body);
    const guess = { password: 'newPassword1', currentPassword: 'wrongPassword1' };

    test('should return 429 after 10 failed requests with currentPassword', async () => {
      await repeat(10, () => patch(userOne, userOneAccessToken, guess).expect(httpStatus.BAD_REQUEST));

      await patch(userOne, userOneAccessToken, guess).expect(httpStatus.TOO_MANY_REQUESTS);
      await patch(userOne, userOneAccessToken, { ...guess, currentPassword: userOne.password }).expect(
        httpStatus.TOO_MANY_REQUESTS
      );
    });

    test('should not count successful requests', async () => {
      await repeat(9, () => patch(userOne, userOneAccessToken, guess).expect(httpStatus.BAD_REQUEST));
      await patch(userOne, userOneAccessToken, { password: 'password1', currentPassword: userOne.password }).expect(
        httpStatus.OK
      );
      await patch(userOne, userOneAccessToken, guess).expect(httpStatus.BAD_REQUEST);

      await patch(userOne, userOneAccessToken, guess).expect(httpStatus.TOO_MANY_REQUESTS);
    });

    test('should not count or block updates without currentPassword', async () => {
      await repeat(11, () =>
        patch(userOne, userOneAccessToken, { password: 'newPassword1' }).expect(httpStatus.BAD_REQUEST)
      );
      await repeat(10, () => patch(userOne, userOneAccessToken, guess).expect(httpStatus.BAD_REQUEST));

      await patch(userOne, userOneAccessToken, { name: 'New name' }).expect(httpStatus.OK);
    });

    test('should count each user separately', async () => {
      await repeat(11, () => patch(userOne, userOneAccessToken, guess));

      await patch(userTwo, userTwoAccessToken, guess).expect(httpStatus.BAD_REQUEST);
      await patch(userOne, adminAccessToken, { name: 'New name', currentPassword: 'x' }).expect(httpStatus.OK);
      await patch(userOne, userOneAccessToken, guess).expect(httpStatus.TOO_MANY_REQUESTS);
    });
  });
});
