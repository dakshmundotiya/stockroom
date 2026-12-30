/**
 * Centralized Error & Not-Found Middleware
 * Formats standard JSON responses and handles Mongoose / validation edge cases
 */

/**
 * Redact potential secrets, JWTs, credentials, or MongoDB URIs before server-side error logging.
 */
const sanitizeErrorForLog = (raw) =>
  String(raw || 'Unknown error')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_MONGO_URI]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_JWT]')
    .replace(/(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');

// 404 Not Found Handler
const notFound = (req, res, next) => {
  const error = new Error(`Resource Not Found: ${req.method} ${req.originalUrl}`);
  res.status(404);
  next(error);
};

// Global Error Handler
const errorHandler = (err, req, res, next) => {
  const errStatus =
    Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode <= 599
      ? err.statusCode
      : null;

  let statusCode = res.statusCode === 200 ? (errStatus || 500) : res.statusCode;
  let message = err.message || 'Internal Server Error';
  let errorType = err.errorType || err.name || 'ServerError';

  // Express body-parser payload too large
  if (err.type === 'entity.too.large' || err.status === 413) {
    statusCode = 413;
    errorType = 'PayloadTooLarge';
    message = 'Request payload exceeds the maximum allowed size.';
  }

  // Express body-parser malformed JSON
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    errorType = 'InvalidJson';
    message = 'Invalid JSON request body.';
  }

  // Mongoose Bad ObjectId (CastError)
  if (err.name === 'CastError' && err.kind === 'ObjectId') {
    statusCode = 400;
    errorType = 'InvalidIdError';
    message = `Invalid resource ID format: "${err.value}"`;
  }

  // Mongoose Validation Error
  if (err.name === 'ValidationError') {
    statusCode = 400;
    errorType = 'ValidationError';
    const errors = Object.values(err.errors).map((val) => val.message);
    message = errors.join(', ');
  }

  // MongoDB Duplicate Key Error (Code 11000)
  if (err.code === 11000) {
    statusCode = 400;
    errorType = 'DuplicateKeyError';
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    message = `Duplicate value entered for "${field}". It must be unique.`;
  }

  // JWT Token Errors
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    errorType = 'AuthenticationError';
    message = 'Invalid authentication token signature.';
  }

  if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    errorType = 'TokenExpiredError';
    message = 'Authentication session has expired. Please log in again.';
  }

  // Multer File Upload Errors
  if (err.name === 'MulterError') {
    statusCode = 400;
    errorType = 'FileUploadError';
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = 'Uploaded file exceeds the maximum allowed limit of 5 MB.';
    }
  }

  const isProduction = process.env.NODE_ENV === 'production';

  // Never expose internal JWT configuration details in production responses
  if (err.name === 'JwtConfigError') {
    statusCode = 500;
    errorType = 'ServerConfigurationError';
    console.error(
      `[Server Configuration Error] ${req?.method || ''} ${req?.originalUrl || ''} - ${sanitizeErrorForLog(err.message)}`.trim()
    );
    if (isProduction) {
      message = 'Authentication service is temporarily unavailable.';
    }
  } else if (statusCode >= 500) {
    // Log sanitized diagnostics server-side and return generic 500 message in production
    console.error(
      `[Internal Server Error] ${req?.method || ''} ${req?.originalUrl || ''} - ${err.name || 'Error'}: ${sanitizeErrorForLog(err.message)}`.trim()
    );
    if (isProduction) {
      errorType = 'ServerError';
      message = 'An unexpected server error occurred. Please try again later.';
    }
  }

  res.status(statusCode).json({
    success: false,
    error: errorType,
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

module.exports = {
  notFound,
  errorHandler,
  sanitizeErrorForLog,
};
