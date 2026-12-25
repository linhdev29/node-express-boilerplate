const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const logger = require('../config/logger');
const { authService, userService, tokenService, emailService } = require('../services');

const register = catchAsync(async (req, res) => {
  const user = await userService.createUser(req.body);
  const tokens = await tokenService.generateAuthTokens(user);
  res.status(httpStatus.CREATED).send({ user, tokens });
});

const login = catchAsync(async (req, res) => {
  const { email, password } = req.body;
  const user = await authService.loginUserWithEmailAndPassword(email, password);
  const tokens = await tokenService.generateAuthTokens(user);
  res.send({ user, tokens });
});

const logout = catchAsync(async (req, res) => {
  await authService.logout(req.body.refreshToken);
  res.status(httpStatus.NO_CONTENT).send();
});

const refreshTokens = catchAsync(async (req, res) => {
  const tokens = await authService.refreshAuth(req.body.refreshToken);
  res.send({ ...tokens });
});

const pendingEmails = new Set();

const sendResetPassword = async (email) => {
  try {
    const user = await userService.getUserByEmail(email);
    if (!user) return;
    const resetPasswordToken = await tokenService.generateResetPasswordToken(user.email);
    await emailService.sendResetPasswordEmail(user.email, resetPasswordToken);
  } catch (error) {
    // errors can quote the token (e.g. an SMTP server echoing the message), so strip anything shaped like a JWT
    const reason = String((error && error.message) || error).replace(/eyJ[\w-]*\.[\w-]+\.[\w-]+/g, '[redacted]');
    logger.error(`Failed to send reset password email: ${reason}`);
  }
};

const forgotPassword = (req, res) => {
  // respond before doing any work, so that neither the response nor its timing reveals who is registered
  res.status(httpStatus.NO_CONTENT).send();
  const task = sendResetPassword(req.body.email);
  pendingEmails.add(task);
  task.finally(() => pendingEmails.delete(task));
};

/**
 * Wait for the emails that are still being sent after their response, e.g. in tests
 * @returns {Promise}
 */
const waitForPendingEmails = () => Promise.all(pendingEmails);

const resetPassword = catchAsync(async (req, res) => {
  await authService.resetPassword(req.query.token, req.body.password);
  res.status(httpStatus.NO_CONTENT).send();
});

const sendVerificationEmail = catchAsync(async (req, res) => {
  const verifyEmailToken = await tokenService.generateVerifyEmailToken(req.user);
  await emailService.sendVerificationEmail(req.user.email, verifyEmailToken);
  res.status(httpStatus.NO_CONTENT).send();
});

const verifyEmail = catchAsync(async (req, res) => {
  await authService.verifyEmail(req.query.token);
  res.status(httpStatus.NO_CONTENT).send();
});

module.exports = {
  register,
  login,
  logout,
  refreshTokens,
  forgotPassword,
  resetPassword,
  sendVerificationEmail,
  verifyEmail,
  waitForPendingEmails,
};
