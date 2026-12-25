const request = require('supertest');
const httpStatus = require('http-status');
const setupProductionApp = require('../utils/setupProductionApp');

const original = process.env.TRUST_PROXY;
const production = setupProductionApp();

const login = (forwardedFor) =>
  request(production.app)
    .post('/v1/auth/login')
    .set('X-Forwarded-For', forwardedFor)
    .send({ email: 'nobody@example.com', password: 'password1' });

const failLogins = async (forwardedFor) => {
  for (let i = 0; i < 20; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await login(forwardedFor(i)).expect(httpStatus.UNAUTHORIZED);
  }
};

// beforeAll runs before the beforeEach that loads the app
const useTrustProxy = (value) => {
  beforeAll(() => {
    process.env.TRUST_PROXY = value;
  });
};

describe('Rate limits behind a proxy', () => {
  afterAll(() => {
    process.env.TRUST_PROXY = original || '';
  });

  describe('with one trusted hop', () => {
    useTrustProxy('1');

    test('should count each client separately', async () => {
      await failLogins(() => '203.0.113.1');

      await login('203.0.113.1').expect(httpStatus.TOO_MANY_REQUESTS);
      await login('203.0.113.2').expect(httpStatus.UNAUTHORIZED);
      // only the address added by the proxy counts, not what the client sent before it
      await login('198.51.100.9, 203.0.113.1').expect(httpStatus.TOO_MANY_REQUESTS);
    });
  });

  describe('by default', () => {
    useTrustProxy('');

    test('should not let a spoofed X-Forwarded-For evade the limit', async () => {
      await failLogins((i) => `203.0.113.${i}`);

      await login('198.51.100.9').expect(httpStatus.TOO_MANY_REQUESTS);
    });
  });
});
