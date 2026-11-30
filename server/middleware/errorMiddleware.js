/**
 * Centralized Error & Not-Found Middleware
 * Formats standard JSON responses and handles Mongoose / validation edge cases
 */

// 404 Not Found Handler
const notFound = (req, res, next) => {
  const error = new Error(`Resource Not Found: ${req.method} ${req.originalUrl}`);
  res.status(404);
  next(error);
};

// Global Error Handler
const errorHandler = (err, req, res, next) => {
  let statusCode = res.statusCode === 200 ? 500 : res.statusCode;
  let message = err.message || 'Internal Server Error';
  let errorType = err.name || 'ServerError';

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
};
