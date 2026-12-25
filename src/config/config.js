import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import Joi from 'joi';
import net from 'net';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const MAX_PROXY_HOPS = 10;

// an IPv6 range holding all the IPv4-mapped addresses would trust every IPv4 client
const coversAllIpv4 = (ip, prefix) => {
  if (prefix > 96) return false;
  const range = new net.BlockList();
  range.addSubnet(ip, prefix, 'ipv6');
  return range.check('::ffff:0:0', 'ipv6');
};

const isSubnet = (value) => {
  if (['loopback', 'linklocal', 'uniquelocal'].includes(value)) return true;
  const [ip, prefix, ...rest] = value.split('/');
  const version = net.isIP(ip);
  if (!version || rest.length) return false;
  if (prefix === undefined) return true;
  // a prefix of 0 would trust everyone
  if (!/^\d+$/.test(prefix) || prefix < 1 || prefix > (version === 4 ? 32 : 128)) return false;
  return version === 4 || !coversAllIpv4(ip, Number(prefix));
};

// "true" is rejected on purpose: it lets clients choose their own IP address, and so evade the rate limits
const parseTrustProxy = (value, helpers) => {
  if (/^\d+$/.test(value)) return value <= MAX_PROXY_HOPS ? Number(value) : helpers.error('any.invalid');
  const subnets = value.split(',').map((entry) => entry.trim());
  return subnets.every(isSubnet) ? subnets : helpers.error('any.invalid');
};

// whether a browser could ever send this as its Origin header
const isOrigin = (value) => {
  try {
    return new URL(value).origin === value;
  } catch (error) {
    return false;
  }
};

const parseCorsOrigin = (value, helpers) => {
  const origins = value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (!origins.length || !origins.every((origin) => origin === '*' || isOrigin(origin))) {
    return helpers.error('any.invalid');
  }
  return origins.includes('*') ? '*' : origins;
};

const appUrl = Joi.string()
  .empty('')
  .uri({ scheme: ['http', 'https'] })
  // the links are built by appending a path and a query string
  .pattern(/\?/, { invert: true })
  .description('URL of the front-end app, used for the links in emails');

const envVarsSchema = Joi.object()
  .keys({
    NODE_ENV: Joi.string().valid('production', 'development', 'test').required(),
    PORT: Joi.number().default(3000),
    TRUST_PROXY: Joi.string()
      .empty('')
      .custom(parseTrustProxy)
      .default(false)
      .messages({
        'any.invalid': `{{#label}} must be a hop count up to ${MAX_PROXY_HOPS} or a comma-separated list of IPs, subnets or names`,
      }),
    CORS_ORIGIN: Joi.string()
      .empty('')
      .custom(parseCorsOrigin)
      .default('*')
      .messages({ 'any.invalid': '{{#label}} must be * or a comma-separated list of origins like https://app.example.com' }),
    APP_URL: Joi.when('NODE_ENV', {
      is: 'production',
      then: appUrl.required(),
      otherwise: appUrl.default('http://localhost:3000'),
    }),
    MONGODB_URL: Joi.string().required().description('Mongo DB url'),
    JWT_SECRET: Joi.string().required().description('JWT secret key'),
    JWT_ACCESS_EXPIRATION_MINUTES: Joi.number().default(30).description('minutes after which access tokens expire'),
    JWT_REFRESH_EXPIRATION_DAYS: Joi.number().default(30).description('days after which refresh tokens expire'),
    JWT_RESET_PASSWORD_EXPIRATION_MINUTES: Joi.number()
      .default(10)
      .description('minutes after which reset password token expires'),
    JWT_VERIFY_EMAIL_EXPIRATION_MINUTES: Joi.number()
      .default(10)
      .description('minutes after which verify email token expires'),
    SMTP_HOST: Joi.string().description('server that will send the emails'),
    SMTP_PORT: Joi.number().description('port to connect to the email server'),
    SMTP_USERNAME: Joi.string().description('username for email server'),
    SMTP_PASSWORD: Joi.string().description('password for email server'),
    EMAIL_FROM: Joi.string().description('the from field in the emails sent by the app'),
  })
  .unknown();

const { value: envVars, error } = envVarsSchema.prefs({ errors: { label: 'key' } }).validate(process.env);

if (error) {
  throw new Error(`Config validation error: ${error.message}`);
}

export default {
  env: envVars.NODE_ENV,
  port: envVars.PORT,
  trustProxy: envVars.TRUST_PROXY,
  corsOrigin: envVars.CORS_ORIGIN,
  appUrl: envVars.APP_URL && envVars.APP_URL.replace(/\/+$/, ''),
  mongoose: {
    url: envVars.MONGODB_URL + (envVars.NODE_ENV === 'test' ? '-test' : ''),
    options: {
      useCreateIndex: true,
      useNewUrlParser: true,
      useUnifiedTopology: true,
    },
  },
  jwt: {
    secret: envVars.JWT_SECRET,
    accessExpirationMinutes: envVars.JWT_ACCESS_EXPIRATION_MINUTES,
    refreshExpirationDays: envVars.JWT_REFRESH_EXPIRATION_DAYS,
    resetPasswordExpirationMinutes: envVars.JWT_RESET_PASSWORD_EXPIRATION_MINUTES,
    verifyEmailExpirationMinutes: envVars.JWT_VERIFY_EMAIL_EXPIRATION_MINUTES,
  },
  email: {
    smtp: {
      host: envVars.SMTP_HOST,
      port: envVars.SMTP_PORT,
      auth: {
        user: envVars.SMTP_USERNAME,
        pass: envVars.SMTP_PASSWORD,
      },
    },
    from: envVars.EMAIL_FROM,
  },
};
