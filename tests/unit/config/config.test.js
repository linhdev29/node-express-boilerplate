import { jest } from '@jest/globals';

const original = { ...process.env };

const loadConfig = async (env) => {
  jest.resetModules();
  // an empty value counts as unset, and stops a local .env file from filling it in
  Object.assign(process.env, { TRUST_PROXY: '', CORS_ORIGIN: '', APP_URL: '' }, env);
  const { default: config } = await import('../../../src/config/config.js');
  return config;
};

describe('Config', () => {
  afterEach(() => {
    Object.assign(process.env, original);
  });

  describe('TRUST_PROXY', () => {
    test('should be off by default', async () => {
      expect((await loadConfig({})).trustProxy).toBe(false);
    });

    test.each([
      ['0', 0],
      ['2', 2],
      ['10', 10],
      ['loopback', ['loopback']],
      ['loopback, linklocal,uniquelocal', ['loopback', 'linklocal', 'uniquelocal']],
      ['10.0.0.1,192.168.0.0/16', ['10.0.0.1', '192.168.0.0/16']],
      ['::1,fc00::/7', ['::1', 'fc00::/7']],
      ['::ffff:10.0.0.0/104', ['::ffff:10.0.0.0/104']],
      ['::ffff:0:0/97,2001:db8::/32', ['::ffff:0:0/97', '2001:db8::/32']],
    ])('should accept %s', async (value, expected) => {
      expect((await loadConfig({ TRUST_PROXY: value })).trustProxy).toEqual(expected);
    });

    test.each(['true', 'TRUE', 'false', '-1', '1.5', 'example.com', '10.0.0.0/33', '0.0.0.0/0', 'loopback,true', ','])(
      'should reject %s',
      async (value) => {
        await expect(loadConfig({ TRUST_PROXY: value })).rejects.toThrow(/TRUST_PROXY/);
      }
    );

    test.each([
      '11',
      '999',
      '::ffff:0:0/96',
      '::ffff:0.0.0.0/96',
      '::FFFF:0000:0000/96',
      '0:0:0:0:0:ffff:0:0/96',
      '0000:0000:0000:0000:0000:ffff:0a00:0001/8',
      '::ffff:10.0.0.0/8',
      // wider IPv6 ranges that contain every IPv4-mapped address
      '::/1',
      '::/80',
    ])('should reject %s, which trusts too much', async (value) => {
      await expect(loadConfig({ TRUST_PROXY: value })).rejects.toThrow(/TRUST_PROXY/);
    });
  });

  describe('CORS_ORIGIN', () => {
    test.each([
      'a.example.com',
      'localhost:3000',
      'https://a.example.com/path',
      'https://A.example.com',
      'HTTPS://a.example.com',
      'https://a.example.com:443',
      'https://a.example.com?x=1',
      'https://*.example.com/x',
      'null',
      ',',
      ' / ',
      'https://a.example.com,b.example.com',
      '*,b.example.com',
    ])('should reject %s', async (value) => {
      await expect(loadConfig({ CORS_ORIGIN: value })).rejects.toThrow(/CORS_ORIGIN/);
    });

    test('should allow every origin by default', async () => {
      expect((await loadConfig({})).corsOrigin).toBe('*');
    });

    test('should split a comma-separated list, without trailing slashes', async () => {
      const { corsOrigin } = await loadConfig({ CORS_ORIGIN: 'https://a.example.com/, http://localhost:8080' });

      expect(corsOrigin).toEqual(['https://a.example.com', 'http://localhost:8080']);
    });

    test('should allow every origin if the list contains *', async () => {
      expect((await loadConfig({ CORS_ORIGIN: 'https://a.example.com,*' })).corsOrigin).toBe('*');
    });
  });

  describe('APP_URL', () => {
    test('should default to http://localhost:3000 outside production', async () => {
      expect((await loadConfig({ NODE_ENV: 'development' })).appUrl).toBe('http://localhost:3000');
    });

    test('should be required in production', async () => {
      await expect(loadConfig({ NODE_ENV: 'production' })).rejects.toThrow(/APP_URL/);
    });

    test.each([
      ['https://app.example.com/', 'https://app.example.com'],
      ['http://example.com/base/path//', 'http://example.com/base/path'],
    ])('should accept %s without its trailing slashes', async (value, expected) => {
      expect((await loadConfig({ NODE_ENV: 'production', APP_URL: value })).appUrl).toBe(expected);
    });

    test.each(['app.example.com', 'ftp://example.com', 'mailto:a@example.com', 'https://example.com/?a=1'])(
      'should reject %s',
      async (value) => {
        await expect(loadConfig({ APP_URL: value })).rejects.toThrow(/APP_URL/);
      }
    );
  });
});
