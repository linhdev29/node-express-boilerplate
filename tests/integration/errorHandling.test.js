import { jest } from '@jest/globals';
import request from 'supertest';
import httpStatus from 'http-status';
import setupProductionApp from '../utils/setupProductionApp.js';

const production = setupProductionApp();

describe('Error handling in production', () => {
  let logError;

  beforeEach(() => {
    logError = jest.spyOn(production.logger, 'error');
  });

  const loggedOutput = () => logError.mock.calls.map(([entry]) => entry.stack || String(entry)).join('\n');

  test('should return 413 with its own message if the body is too large', async () => {
    const res = await request(production.app)
      .post('/v1/auth/login')
      .send({ email: 'user@example.com', password: 'a'.repeat(200 * 1024) })
      .expect(httpStatus.REQUEST_ENTITY_TOO_LARGE);

    expect(res.body).toEqual({ code: httpStatus.REQUEST_ENTITY_TOO_LARGE, message: 'request entity too large' });
  });

  test('should return 400 with the parser message if the JSON is malformed, without logging the body', async () => {
    const res = await request(production.app)
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"password": s3cretPass1}')
      .expect(httpStatus.BAD_REQUEST);

    expect(res.body.code).toBe(httpStatus.BAD_REQUEST);
    expect(res.body.message).toMatch(/JSON/);
    expect(loggedOutput()).not.toContain('s3cret');
    expect(loggedOutput()).toContain('Malformed JSON');
  });

  test('should return 400 for a malformed URL without logging a stack', async () => {
    const res = await request(production.app).get('/v1/users/%ZZ').expect(httpStatus.BAD_REQUEST);

    expect(res.body).toEqual({ code: httpStatus.BAD_REQUEST, message: 'Malformed URL' });
    // only the access log line
    expect(logError.mock.calls).toEqual([[expect.stringContaining('message: Malformed URL')]]);
  });

  test('should mask an unexpected error as 500 and log its stack once', async () => {
    const error = new Error('Database is on fire');
    jest.spyOn(production.userService, 'getUserByEmail').mockRejectedValue(error);

    const res = await request(production.app)
      .post('/v1/auth/login')
      .send({ email: 'user@example.com', password: 's3cretPass1' })
      .expect(httpStatus.INTERNAL_SERVER_ERROR);

    expect(res.body).toEqual({ code: httpStatus.INTERNAL_SERVER_ERROR, message: 'Internal Server Error' });
    expect(loggedOutput().split(error.stack)).toHaveLength(2);
    expect(loggedOutput()).not.toContain('s3cret');
  });
});
