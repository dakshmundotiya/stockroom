const path = require('path');
const multer = require('multer');

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Detect actual image format by inspecting binary magic bytes (file signature).
 * Prevents spoofed uploads where non-image content is renamed or sent with a fake MIME type.
 */
const detectImageFormat = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: "RIFF" (bytes 0-3) + "WEBP" (bytes 8-11)
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
};

/**
 * Check if declared MIME type matches detected binary format
 */
const isMimeCompatible = (mimeType, detectedFormat) => {
  const mime = String(mimeType || '').toLowerCase();
  if (detectedFormat === 'jpeg') return mime === 'image/jpeg' || mime === 'image/jpg';
  if (detectedFormat === 'png') return mime === 'image/png';
  if (detectedFormat === 'webp') return mime === 'image/webp';
  return false;
};

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const mime = String(file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (!ALLOWED_MIME_TYPES.has(mime)) {
    const err = new Error('Unsupported file format. Only JPEG, JPG, PNG, and WebP images are allowed.');
    err.statusCode = 400;
    err.errorType = 'UnsupportedImageType';
    return cb(err, false);
  }

  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    const err = new Error('Unsupported file extension. Only .jpg, .jpeg, .png, and .webp files are allowed.');
    err.statusCode = 400;
    err.errorType = 'UnsupportedImageType';
    return cb(err, false);
  }

  return cb(null, true);
};

const uploadSingle = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter,
}).single('image');

/**
 * Express middleware handling multipart single-image upload with strict size, MIME,
 * extension, and binary content (magic-byte) validation.
 */
const handleProductImageUpload = (req, res, next) => {
  uploadSingle(req, res, (err) => {
    if (err) {
      if (err.name === 'MulterError') {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Uploaded image exceeds the maximum allowed size of 5 MB.'
            : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
            ? 'Please upload a single image file using the "image" field.'
            : 'Invalid file upload request.';
        return res.status(400).json({
          success: false,
          error: 'FileUploadError',
          message,
        });
      }

      return res.status(err.statusCode || 400).json({
        success: false,
        error: err.errorType || 'InvalidImageError',
        message: err.message || 'Invalid image upload.',
      });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        error: 'MissingImageFile',
        message: 'Please attach an image file using the "image" field.',
      });
    }

    // Validate actual binary file signature
    const detectedFormat = detectImageFormat(req.file.buffer);
    if (!detectedFormat || !isMimeCompatible(req.file.mimetype, detectedFormat)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidImageContent',
        message: 'The uploaded file content does not match a valid JPEG, PNG, or WebP image.',
      });
    }

    req.validatedImageFormat = detectedFormat;
    next();
  });
};

module.exports = {
  MAX_IMAGE_SIZE_BYTES,
  ALLOWED_MIME_TYPES,
  ALLOWED_EXTENSIONS,
  detectImageFormat,
  isMimeCompatible,
  handleProductImageUpload,
};
