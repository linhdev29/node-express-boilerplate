import morgan from 'morgan';
import config from './config.js';
import logger from './logger.js';

morgan.token('message', (req, res) => res.locals.errorMessage || '');
// the query string is left out, because reset password and verify email links carry their token in it
morgan.token('path', (req) => (req.originalUrl || req.url).split('?')[0]);

const getIpFormat = () => (config.env === 'production' ? ':remote-addr - ' : '');
const successResponseFormat = `${getIpFormat()}:method :path :status - :response-time ms`;
const errorResponseFormat = `${getIpFormat()}:method :path :status - :response-time ms - message: :message`;

const successHandler = morgan(successResponseFormat, {
  skip: (req, res) => res.statusCode >= 400,
  stream: { write: (message) => logger.info(message.trim()) },
});

const errorHandler = morgan(errorResponseFormat, {
  skip: (req, res) => res.statusCode < 400,
  stream: { write: (message) => logger.error(message.trim()) },
});

export default {
  successHandler,
  errorHandler,
};
