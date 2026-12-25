/**
 * Loaded with `node -r` into the real server by tests/integration/shutdown.test.js.
 * Windows cannot deliver SIGTERM to a handler, so signals are emitted from inside the process on request.
 */
const nodemailer = require('nodemailer');

// nothing may reach a real SMTP server
nodemailer.createTransport = () => ({
  verify: () => Promise.resolve(),
  sendMail: () =>
    new Promise((resolve) => {
      setTimeout(() => {
        process.send('mail sent', resolve);
      }, 1000);
    }),
});

// shortens the forced exit delay of the server, so that the test for it does not take 10 seconds
const forcedExitMs = Number(process.env.TEST_FORCED_EXIT_MS);
if (forcedExitMs) {
  const originalSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms, ...args) => originalSetTimeout(fn, ms === 10000 ? forcedExitMs : ms, ...args);
}

process.on('message', (message) => {
  if (message === 'uncaughtException') {
    setImmediate(() => {
      throw new Error('boom from test');
    });
  } else {
    process.emit(message);
  }
});

// sent after the main module has run, so its handlers are registered
setImmediate(() => process.send('ready'));
