const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;

const PRODUCT_IMAGE_FOLDER = 'stockroom/products';

const PLACEHOLDER_VALUES = new Set([
  'your_cloudinary_cloud_name',
  'your_cloudinary_api_key',
  'your_cloudinary_api_secret',
]);

/**
 * Redact potential secrets from Cloudinary error messages before logging or returning.
 */
const sanitizeCloudinaryError = (err) => {
  const raw = err?.message || err?.error?.message || 'Cloudinary request failed.';
  const secret = process.env.CLOUDINARY_API_SECRET || '';
  const apiKey = process.env.CLOUDINARY_API_KEY || '';
  let safe = String(raw);
  if (secret && secret.length >= 6) {
    safe = safe.split(secret).join('[REDACTED]');
  }
  if (apiKey && apiKey.length >= 6) {
    safe = safe.split(apiKey).join('[REDACTED]');
  }
  return safe;
};

/**
 * Check whether a Cloudinary env value is present and not a template placeholder.
 */
const isValidEnvValue = (val) => {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) return false;
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) return false;
  return true;
};

/**
 * Validate Cloudinary configuration without exposing any secret values.
 */
const getCloudinaryConfigStatus = () => {
  const missing = [];
  if (!isValidEnvValue(process.env.CLOUDINARY_CLOUD_NAME)) missing.push('CLOUDINARY_CLOUD_NAME');
  if (!isValidEnvValue(process.env.CLOUDINARY_API_KEY)) missing.push('CLOUDINARY_API_KEY');
  if (!isValidEnvValue(process.env.CLOUDINARY_API_SECRET)) missing.push('CLOUDINARY_API_SECRET');

  return {
    configured: missing.length === 0,
    missing,
  };
};

/**
 * Configure Cloudinary SDK from environment variables.
 * Returns { ok: true } or { ok: false, message } without revealing secrets.
 */
const ensureCloudinaryConfigured = () => {
  const status = getCloudinaryConfigStatus();
  if (!status.configured) {
    return {
      ok: false,
      message: `Cloudinary is not configured. Please set valid values for ${status.missing.join(', ')} in server/.env.`,
    };
  }

  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
    api_key: process.env.CLOUDINARY_API_KEY.trim(),
    api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
    secure: true,
  });

  return { ok: true };
};

/**
 * Generate a unique, collision-resistant public ID scoped to the product.
 */
const generateProductImagePublicId = (productId) => {
  const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return `product_${String(productId)}_${Date.now()}_${suffix}`;
};

/**
 * Upload a validated image Buffer to Cloudinary via upload_stream.
 * Resolves { secureUrl, publicId } or throws a safe error.
 */
const uploadImageBuffer = (buffer, { productId, folder = PRODUCT_IMAGE_FOLDER } = {}) => {
  const cfg = ensureCloudinaryConfigured();
  if (!cfg.ok) {
    const err = new Error(cfg.message);
    err.code = 'CLOUDINARY_NOT_CONFIGURED';
    return Promise.reject(err);
  }

  const publicId = generateProductImagePublicId(productId || 'item');

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: 'image',
        overwrite: false,
        unique_filename: false,
      },
      (error, result) => {
        if (error) {
          const safeError = new Error(`Image upload failed: ${sanitizeCloudinaryError(error)}`);
          safeError.code = 'CLOUDINARY_UPLOAD_ERROR';
          return reject(safeError);
        }
        if (!result || !result.secure_url || !result.public_id) {
          const safeError = new Error('Image upload returned an incomplete response from Cloudinary.');
          safeError.code = 'CLOUDINARY_UPLOAD_ERROR';
          return reject(safeError);
        }
        return resolve({
          secureUrl: result.secure_url,
          publicId: result.public_id,
          format: result.format || null,
          bytes: result.bytes || buffer.length,
        });
      }
    );

    uploadStream.end(buffer);
  });
};

/**
 * Delete a Cloudinary image asset by its verified public ID.
 * Never logs or exposes credentials.
 */
const deleteImageAsset = async (publicId) => {
  if (!publicId || typeof publicId !== 'string' || !publicId.trim()) {
    return { result: 'skipped' };
  }

  const cfg = ensureCloudinaryConfigured();
  if (!cfg.ok) {
    const err = new Error(cfg.message);
    err.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw err;
  }

  try {
    const result = await cloudinary.uploader.destroy(publicId.trim(), {
      resource_type: 'image',
      invalidate: true,
    });
    return result || { result: 'ok' };
  } catch (error) {
    const safeError = new Error(`Cloudinary cleanup failed: ${sanitizeCloudinaryError(error)}`);
    safeError.code = 'CLOUDINARY_DELETE_ERROR';
    throw safeError;
  }
};

module.exports = {
  cloudinary,
  PRODUCT_IMAGE_FOLDER,
  getCloudinaryConfigStatus,
  ensureCloudinaryConfigured,
  generateProductImagePublicId,
  uploadImageBuffer,
  deleteImageAsset,
  sanitizeCloudinaryError,
};
