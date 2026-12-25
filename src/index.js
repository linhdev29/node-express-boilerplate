const mongoose = require('mongoose');
const app = require('./app');
const config = require('./config/config');
const logger = require('./config/logger');
const authController = require('./controllers/auth.controller');

// the process manager must wait longer than this before killing, see kill_timeout in ecosystem.config.json
const SHUTDOWN_TIMEOUT_MS = 10000;

let server;
let connected = false;
let shuttingDown = false;
let exitCode = 0;
// connections that have not sent a request yet, e.g. opened in advance by a browser
const unusedSockets = new Set();
const pendingResponses = new Set();

// tells the client not to reuse the connection, which is about to be closed
const closeAfter = (res) => {
  if (!res.headersSent) res.setHeader('Connection', 'close');
};

const closeServer = async () => {
  if (!server) return;
  pendingResponses.forEach(closeAfter);
  // a keep-alive connection that was busy when closing started becomes idle later
  const closeIdle = setInterval(() => server.closeIdleConnections(), 100);
  // the only possible error is that the server is not listening, which needs no handling
  const closed = new Promise((resolve) => server.close(resolve));
  // these are not idle for Node, so close() would wait for them
  unusedSockets.forEach((socket) => socket.destroy());
  await closed;
  clearInterval(closeIdle);
};

const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down');
  setTimeout(() => {
    logger.error('Shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  try {
    await closeServer();
    await authController.waitForPendingEmails();
    // disconnecting while the first connection is still pending would wait for it
    if (connected) await mongoose.disconnect();
  } catch (error) {
    logger.error(error);
    exitCode = 1;
  }
  process.exit(exitCode);
};

const unexpectedErrorHandler = (error) => {
  logger.error(error);
  exitCode = 1;
  shutdown();
};

process.on('uncaughtException', unexpectedErrorHandler);
process.on('unhandledRejection', unexpectedErrorHandler);

['SIGTERM', 'SIGINT'].forEach((signal) => {
  process.on(signal, () => {
    logger.info(`${signal} received`);
    shutdown();
  });
});

mongoose.connect(config.mongoose.url, config.mongoose.options).then(() => {
  connected = true;
  if (shuttingDown) return;
  logger.info('Connected to MongoDB');
  server = app.listen(config.port, () => {
    logger.info(`Listening to port ${config.port}`);
  });
  server.on('connection', (socket) => {
    unusedSockets.add(socket);
    socket.on('close', () => unusedSockets.delete(socket));
  });
  // before the app, which may send the headers right away
  server.prependListener('request', (req, res) => {
    unusedSockets.delete(req.socket);
    pendingResponses.add(res);
    res.on('close', () => pendingResponses.delete(res));
    if (shuttingDown) closeAfter(res);
  });
});
