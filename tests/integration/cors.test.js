import { jest } from '@jest/globals';
import request from 'supertest';

const original = process.env.CORS_ORIGIN;

const loadApp = async (corsOrigin) => {
  jest.resetModules();
  process.env.CORS_ORIGIN = corsOrigin;
  const { default: app } = await import('../../src/app.js');
  return app;
};

const get = (app, origin) => request(app).get('/v1/nothing').set('Origin', origin);
const preflight = (app, origin) =>
  request(app).options('/v1/auth/login').set('Origin', origin).set('Access-Control-Request-Method', 'POST');

describe('CORS', () => {
  afterAll(() => {
    process.env.CORS_ORIGIN = original || '';
  });

  test('should allow every origin by default', async () => {
    const app = await loadApp('');

    expect((await get(app, 'https://other.example.com')).headers['access-control-allow-origin']).toBe('*');
    expect((await preflight(app, 'https://other.example.com')).headers['access-control-allow-origin']).toBe('*');
  });

  test.each([
    ['malformed', '{', 400],
    ['too large', JSON.stringify({ name: 'a'.repeat(200 * 1024) }), 413],
  ])('should send the headers when the body is %s', async (name, body, status) => {
    const app = await loadApp('https://a.example.com');

    const res = await request(app)
      .post('/v1/auth/login')
      .set('Origin', 'https://a.example.com')
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(status);

    expect(res.headers['access-control-allow-origin']).toBe('https://a.example.com');
  });

  test.each([
    ['requests', get],
    ['preflight requests', preflight],
  ])('should echo only listed origins on %s', async (name, send) => {
    const app = await loadApp('https://a.example.com,https://b.example.com');

    const listed = await send(app, 'https://b.example.com');
    const unlisted = await send(app, 'https://other.example.com');

    expect(listed.headers['access-control-allow-origin']).toBe('https://b.example.com');
    expect(unlisted.headers).not.toHaveProperty('access-control-allow-origin');
  });
});
