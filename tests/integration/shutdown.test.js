// eslint-disable-next-line security/detect-child-process
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const httpStatus = require('http-status');
const setupTestDB = require('../utils/setupTestDB');
const { userOne, insertUsers } = require('../fixtures/user.fixture');

setupTestDB();
jest.setTimeout(30000);

const root = path.join(__dirname, '../..');
const children = [];
const agents = [];
const servers = [];

const listen = (server) => new Promise((resolve) => server.listen(0, () => resolve(server.address().port)));

const getFreePort = async () => {
  const server = net.createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
};

const within = (ms, promise, what) => {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out waiting for ${what}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const startServer = async (env = {}) => {
  const port = await getFreePort();
  const child = spawn(process.execPath, ['-r', './tests/utils/shutdownPreload.js', 'src/index.js'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const server = { child, port, output: '', messages: [] };
  children.push(child);
  const waiters = [];
  const check = () => waiters.forEach((waiter) => waiter());
  const collect = (chunk) => {
    server.output += chunk;
    check();
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.on('message', (message) => {
    server.messages.push(message);
    check();
  });
  const exited = new Promise((resolve) => child.on('close', (code) => resolve(code)));

  server.waitFor = (predicate, what) =>
    within(
      15000,
      new Promise((resolve) => {
        const waiter = () => predicate() && resolve();
        waiters.push(waiter);
        waiter();
      }),
      `${what}\n${server.output}`
    );
  server.waitForExit = (ms = 5000) => within(ms, exited, `exit\n${server.output}`);
  server.signal = (name) => child.send(name);

  await server.waitFor(() => server.messages.includes('ready'), 'start');
  return server;
};

const startListening = async (env) => {
  const server = await startServer(env);
  await server.waitFor(() => server.output.includes('Listening to port'), 'listen');
  return server;
};

const keepAliveAgent = () => {
  const agent = new http.Agent({ keepAlive: true });
  agents.push(agent);
  return agent;
};

const get = ({ port }, agent) =>
  new Promise((resolve, reject) => {
    http
      .get({ port, path: '/v1/nothing', agent }, (res) => res.resume().on('end', () => resolve(res.statusCode)))
      .on('error', reject);
  });

// a request that the server has received but cannot answer until finish() sends the body
const startRequest = async ({ port }) => {
  const body = JSON.stringify({ email: 'nobody@example.com', password: 'password1' });
  const req = http.request({
    port,
    method: 'POST',
    path: '/v1/auth/login',
    agent: keepAliveAgent(),
    headers: { 'Content-Type': 'application/json', 'Content-Length': body.length, Expect: '100-continue' },
  });
  const response = new Promise((resolve, reject) => {
    req.on('response', (res) =>
      res.resume().on('end', () => resolve({ status: res.statusCode, connection: res.headers.connection }))
    );
    req.on('error', reject);
  });
  response.catch(() => {});
  await new Promise((resolve) => {
    req.on('continue', resolve);
    req.flushHeaders();
  });
  return {
    finish: () => {
      req.end(body);
      return response;
    },
  };
};

const isRefused = ({ port }) =>
  new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.on('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => resolve(true));
  });

const occurrences = (text, part) => text.split(part).length - 1;

describe('Shutdown of src/index.js', () => {
  afterEach(async () => {
    children.splice(0).forEach((child) => child.exitCode === null && child.kill('SIGKILL'));
    agents.splice(0).forEach((agent) => agent.destroy());
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });

  test.each(['SIGTERM', 'SIGINT'])('should exit 0 on %s when idle', async (signal) => {
    const server = await startListening();

    server.signal(signal);

    expect(await server.waitForExit()).toBe(0);
  });

  test('should exit 0 with an open keep-alive connection', async () => {
    const server = await startListening();
    expect(await get(server, keepAliveAgent())).toBe(httpStatus.NOT_FOUND);

    server.signal('SIGTERM');

    expect(await server.waitForExit(3000)).toBe(0);
  });

  test('should exit 0 with a connection that has not sent any request', async () => {
    const server = await startListening();
    const socket = net.connect(server.port, '127.0.0.1').on('error', () => {});
    await new Promise((resolve) => socket.on('connect', resolve));
    // answered after the server has accepted the silent connection
    await get(server, false);

    server.signal('SIGTERM');

    try {
      expect(await server.waitForExit(3000)).toBe(0);
    } finally {
      socket.destroy();
    }
  });

  test('should refuse new connections, finish the request in flight and exit 0, shutting down once', async () => {
    const server = await startListening();
    const request = await startRequest(server);

    server.signal('SIGTERM');
    server.signal('SIGTERM');
    server.signal('SIGINT');
    await server.waitFor(() => server.output.includes('SIGINT received'), 'signals');

    expect(await isRefused(server)).toBe(true);
    // answered by a database query, so MongoDB is still connected; the client keeps the connection open
    expect(await request.finish()).toEqual({ status: httpStatus.UNAUTHORIZED, connection: 'close' });
    expect(await server.waitForExit(3000)).toBe(0);
    expect(occurrences(server.output, 'Shutting down')).toBe(1);
  });

  test('should close the connection after a request that arrives during shutdown', async () => {
    const server = await startListening();
    const socket = net.connect(server.port, '127.0.0.1').on('error', () => {});
    let received = '';
    socket.on('data', (chunk) => {
      received += chunk;
    });
    const closed = new Promise((resolve) => socket.on('close', resolve));
    const requestLine = 'GET /v1/nothing HTTP/1.1\r\nHost: localhost\r\n';
    // one answered request, then half of the next one, so that the connection is not idle
    socket.write(`${requestLine}\r\n${requestLine}`);
    await within(3000, new Promise((resolve) => socket.once('data', resolve)), 'the first response');
    expect(received).toContain('Connection: keep-alive');

    server.signal('SIGTERM');
    await server.waitFor(() => server.output.includes('Shutting down'), 'shutdown');
    received = '';
    socket.write('\r\n');
    await within(3000, closed, 'the connection to close');

    expect(received).toContain('404 Not Found');
    expect(received).toContain('Connection: close');
    expect(await server.waitForExit(3000)).toBe(0);
  });

  test('should wait for pending emails before exiting', async () => {
    await insertUsers([userOne]);
    const server = await startListening();
    await new Promise((resolve, reject) => {
      const req = http.request(
        {
          port: server.port,
          method: 'POST',
          path: '/v1/auth/forgot-password',
          headers: { 'Content-Type': 'application/json' },
        },
        (res) => res.resume().on('end', resolve)
      );
      req.on('error', reject);
      req.end(JSON.stringify({ email: userOne.email }));
    });

    server.signal('SIGTERM');

    expect(await server.waitForExit()).toBe(0);
    expect(server.messages).toContain('mail sent');
  });

  test('should force exit 1 when a request never finishes', async () => {
    const server = await startListening({ TEST_FORCED_EXIT_MS: '1000' });
    await startRequest(server);

    server.signal('SIGTERM');

    expect(await server.waitForExit()).toBe(1);
    expect(server.output).toContain('Shutdown timed out');
  });

  test('should exit 0 on a signal that arrives before MongoDB is connected', async () => {
    // accepts connections and never answers
    const sockets = [];
    const blackHole = net.createServer((socket) => sockets.push(socket.on('error', () => {})));
    const port = await listen(blackHole);
    servers.push(blackHole);
    const server = await startServer({ MONGODB_URL: `mongodb://127.0.0.1:${port}/agent_b` });
    await server.waitFor(() => sockets.length > 0, 'the connection attempt');

    server.signal('SIGTERM');

    try {
      expect(await server.waitForExit()).toBe(0);
      expect(server.output).not.toContain('Listening to port');
    } finally {
      sockets.forEach((socket) => socket.destroy());
    }
  });

  test('should log and exit 1 when MongoDB cannot be reached', async () => {
    const port = await getFreePort();
    const server = await startServer({
      MONGODB_URL: `mongodb://127.0.0.1:${port}/agent_b?serverSelectionTimeoutMS=500&appName=shutdown`,
    });

    expect(await server.waitForExit(10000)).toBe(1);
    expect(server.output).toContain('ECONNREFUSED');
  });

  test('should finish the request in flight and exit 1 after an uncaught exception', async () => {
    const server = await startListening();
    const request = await startRequest(server);

    server.signal('uncaughtException');
    await server.waitFor(() => server.output.includes('boom from test'), 'the error to be logged');

    expect(await request.finish()).toEqual({ status: httpStatus.UNAUTHORIZED, connection: 'close' });
    expect(await server.waitForExit(3000)).toBe(1);
  });
});
