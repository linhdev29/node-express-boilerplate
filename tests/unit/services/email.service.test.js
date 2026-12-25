import { jest } from '@jest/globals';

const original = process.env.APP_URL;

describe('Email links', () => {
  let emailService;
  let sendMail;

  beforeEach(async () => {
    jest.resetModules();
    process.env.APP_URL = 'https://example.com/base/';
    ({ default: emailService } = await import('../../../src/services/email.service.js'));
    sendMail = jest.spyOn(emailService.transport, 'sendMail').mockResolvedValue();
  });

  afterAll(() => {
    process.env.APP_URL = original || '';
  });

  test('sendEmail should rethrow only a message and a stack, both without tokens', async () => {
    const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
    const failure = new Error(`550 eyJhbGciOiJIUzI1NiJ9.eyJzdWIi=\r\nOiIxIn0.c2lnbmF0dXJl rejected ${token}`);
    failure.response = token;
    sendMail.mockRejectedValue(failure);

    const error = await emailService.sendEmail('user@example.com', 'subject', token).catch((e) => e);

    expect(error.message).toBe('550 [redacted] rejected [redacted]');
    expect(error.stack).toContain('[redacted]');
    expect(error.stack).not.toContain('eyJ');
    expect(Object.keys(error)).toEqual([]);
  });

  test.each([
    ['sendResetPasswordEmail', 'reset-password'],
    ['sendVerificationEmail', 'verify-email'],
  ])('%s should link to APP_URL with a URL-safe token', async (method, page) => {
    await emailService[method]('user@example.com', 'a.b c&d#e');

    const { text } = sendMail.mock.calls[0][0];
    expect(text).toContain(`: https://example.com/base/${page}?token=a.b%20c%26d%23e\n`);
  });
});
