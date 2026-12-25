const express = require('express');
const request = require('supertest');
const morgan = require('../../../src/config/morgan');
const logger = require('../../../src/config/logger');

describe('Access log', () => {
  test.each([
    ['info', 204],
    ['error', 401],
  ])('should not contain the token of a link at level %s', async (level, status) => {
    const logSpy = jest.spyOn(logger, level).mockImplementation(() => {});
    const app = express();
    app.use(morgan.successHandler, morgan.errorHandler);
    app.use((req, res) => res.status(status).end());

    await request(app).post('/v1/auth/reset-password?a=1&token=secret.jwt-value&b=2');
    await request(app).post('/v1/auth/reset-password?%74oken=secret.jwt-value');

    const lines = logSpy.mock.calls.map(([line]) => line);
    expect(lines).toHaveLength(2);
    expect(lines.join()).toContain('/v1/auth/reset-password');
    expect(lines.join()).not.toContain('secret');
  });
});
