const nodemailer = require('nodemailer');
const config = require('../config/config');
const logger = require('../config/logger');

const transport = nodemailer.createTransport(config.email.smtp);
/* istanbul ignore next */
if (config.env !== 'test') {
  transport
    .verify()
    .then(() => logger.info('Connected to email server'))
    .catch(() => logger.warn('Unable to connect to email server. Make sure you have configured the SMTP options in .env'));
}

/**
 * Strip anything shaped like a JWT from a text that is going to be logged
 * @param {string} text
 * @returns {string}
 */
const redactTokens = (text) =>
  String(text)
    // quoted-printable wraps long lines, which would split a token
    .replace(/=\r?\n/g, '')
    .replace(/eyJ[\w-]*\.[\w-]+\.[\w-]+/g, '[redacted]');

/**
 * Send an email
 * @param {string} to
 * @param {string} subject
 * @param {string} text
 * @returns {Promise}
 */
const sendEmail = async (to, subject, text) => {
  const msg = { from: config.email.from, to, subject, text };
  try {
    await transport.sendMail(msg);
  } catch (error) {
    // an SMTP server can echo the message, with its token, in the error: keep only a redacted message and stack
    const redacted = new Error(redactTokens(error.message || error));
    redacted.stack = redactTokens(error.stack || redacted.stack);
    throw redacted;
  }
};

/**
 * Send reset password email
 * @param {string} to
 * @param {string} token
 * @returns {Promise}
 */
const sendResetPasswordEmail = async (to, token) => {
  const subject = 'Reset password';
  // the reset password page of your front-end app
  const resetPasswordUrl = `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const text = `Dear user,
To reset your password, click on this link: ${resetPasswordUrl}
If you did not request any password resets, then ignore this email.`;
  await sendEmail(to, subject, text);
};

/**
 * Send verification email
 * @param {string} to
 * @param {string} token
 * @returns {Promise}
 */
const sendVerificationEmail = async (to, token) => {
  const subject = 'Email Verification';
  // the email verification page of your front-end app
  const verificationEmailUrl = `${config.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
  const text = `Dear user,
To verify your email, click on this link: ${verificationEmailUrl}
If you did not create an account, then ignore this email.`;
  await sendEmail(to, subject, text);
};

module.exports = {
  transport,
  redactTokens,
  sendEmail,
  sendResetPasswordEmail,
  sendVerificationEmail,
};
