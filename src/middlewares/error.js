const mongoose = require('mongoose');
const httpStatus = require('http-status');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');

const errorConverter = (err, req, res, next) => {
  let error = err;
  if (!(error instanceof ApiError)) {
    const statusCode =
      error.statusCode || (error instanceof mongoose.Error ? httpStatus.BAD_REQUEST : httpStatus.INTERNAL_SERVER_ERROR);
    // express sets this status on the URIError of a path parameter that cannot be decoded, e.g. %ZZ
    const isMalformedUrl = err instanceof URIError && statusCode === httpStatus.BAD_REQUEST;
    const message = isMalformedUrl ? 'Malformed URL' : error.message || httpStatus[statusCode];
    // client errors that http-errors marks as safe to expose, e.g. a body that is too large or malformed
    const isExposed = err.expose === true && statusCode >= 400 && statusCode < 500;
    error = new ApiError(statusCode, message, isMalformedUrl || isExposed, err.stack);
    if (err.type === 'entity.parse.failed') {
      // the parser quotes the request body in its message, which must not be logged
      error.logMessage = 'Malformed JSON';
    }
  }
  next(error);
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let { statusCode, message } = err;
  if (config.env === 'production' && !err.isOperational) {
    statusCode = httpStatus.INTERNAL_SERVER_ERROR;
    message = httpStatus[httpStatus.INTERNAL_SERVER_ERROR];
  }

  res.locals.errorMessage = err.logMessage || err.message;

  const response = {
    code: statusCode,
    message,
    ...(config.env === 'development' && { stack: err.stack }),
  };

  const isServerError = statusCode >= httpStatus.INTERNAL_SERVER_ERROR;
  if (config.env === 'development' || (config.env === 'production' && isServerError)) {
    logger.error(err);
  }

  res.status(statusCode).send(response);
};

module.exports = {
  errorConverter,
  errorHandler,
};
