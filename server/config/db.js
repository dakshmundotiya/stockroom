const mongoose = require('mongoose');

const DEFAULT_DB_NAME = 'stockroom';
const DEFAULT_MAX_RETRIES = 3;
const MAX_ALLOWED_RETRIES = 10;
const DEFAULT_BASE_RETRY_DELAY_MS = 1000;
const DEFAULT_MAX_RETRY_DELAY_MS = 10000;

let listenersRegistered = false;
let retryGeneration = 0;
let activeSleepCancel = null;

/**
 * Parse bounded non-negative retry count from env.
 */
const parseRetryCount = (raw, fallback = DEFAULT_MAX_RETRIES) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const num = Number.parseInt(raw, 10);
  if (!Number.isInteger(num) || num < 0) return fallback;
  return Math.min(num, MAX_ALLOWED_RETRIES);
};

/**
 * Compute capped exponential backoff delay in milliseconds for a 1-indexed retry attempt.
 */
const computeConnectBackoffMs = (
  attempt,
  baseDelayMs = DEFAULT_BASE_RETRY_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_RETRY_DELAY_MS
) => {
  const safeBase = Math.max(0, Number(baseDelayMs) || 0);
  const safeMax = Math.max(safeBase, Number(maxDelayMs) || safeBase);
  const exp = Math.max(0, (Number(attempt) || 1) - 1);
  return Math.min(safeMax, safeBase * (2 ** exp));
};

/**
 * Cancel any in-flight MongoDB initial connection retry loop during graceful shutdown.
 */
const cancelPendingConnectRetries = () => {
  retryGeneration += 1;
  if (typeof activeSleepCancel === 'function') {
    const cancel = activeSleepCancel;
    activeSleepCancel = null;
    cancel();
  }
};

const defaultSleep = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      activeSleepCancel = null;
      resolve(false);
    }, ms);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    activeSleepCancel = () => {
      clearTimeout(timer);
      resolve(true);
    };
  });

/**
 * Redact any credentials or full MongoDB URIs from error messages before logging.
 */
const sanitizeErrorMessage = (message = '') => {
  return String(message)
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_MONGO_URI]')
    .replace(/(password|passwd|pwd)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
};

/**
 * Parse URI metadata safely without returning or logging username/password.
 */
const inspectMongoUri = (rawUri) => {
  const match = rawUri.match(/^(mongodb(?:\+srv)?):\/\/([^/?]+)(\/([^?]*))?(\?(.*))?$/i);
  if (!match) {
    return { valid: false };
  }

  const scheme = match[1].toLowerCase();
  const authority = match[2];
  const dbPath = match[4] ? match[4].trim() : '';
  const atIndex = authority.lastIndexOf('@');

  let host = authority;
  let hasCredentials = false;
  let hasPlaceholderBrackets = false;

  if (atIndex !== -1) {
    hasCredentials = true;
    const credentials = authority.slice(0, atIndex);
    host = authority.slice(atIndex + 1);
    hasPlaceholderBrackets = /[<>]/.test(credentials);
  }

  return {
    valid: true,
    scheme,
    host,
    dbName: dbPath || null,
    hasCredentials,
    hasPlaceholderBrackets,
  };
};

/**
 * Classify a Mongoose/MongoDB connection error into a safe, actionable diagnostic.
 */
const classifyConnectionError = (error, uriInfo) => {
  const safeMessage = sanitizeErrorMessage(error?.message || 'Unknown database error');
  const code = error?.code;
  const codeName = error?.codeName || '';
  const name = error?.name || 'Error';
  const lower = safeMessage.toLowerCase();

  if (
    code === 8000 ||
    code === 18 ||
    codeName === 'AuthenticationFailed' ||
    lower.includes('bad auth') ||
    lower.includes('authentication failed') ||
    lower.includes('auth error')
  ) {
    const hints = [
      'Verify the Database User username and password in MongoDB Atlas -> Security -> Database Access.',
      'Ensure there are no literal angle brackets (< >) around the username or password in server/.env.',
      'URL-encode special characters in the password (e.g., @ -> %40, : -> %3A, / -> %2F, # -> %23, ? -> %3F).',
      'Confirm the user has read/write access (e.g., atlasAdmin or readWriteAnyDatabase) on the cluster.',
    ];
    if (uriInfo?.hasPlaceholderBrackets) {
      hints.unshift('Detected literal "<" or ">" characters inside the URI credentials — remove them and keep only the actual username and password.');
    }
    return {
      category: 'AUTHENTICATION ERROR',
      details: `${name}${code ? ` (code ${code})` : ''}: ${safeMessage}`,
      hints,
    };
  }

  if (
    code === 'ENOTFOUND' ||
    code === 'EREFUSED' ||
    code === 'ESERVFAIL' ||
    lower.includes('querysrv') ||
    lower.includes('getaddrinfo') ||
    lower.includes('enotfound')
  ) {
    return {
      category: 'DNS / SRV RESOLUTION ERROR',
      details: `${name}${code ? ` (${code})` : ''}: ${safeMessage}`,
      hints: [
        'Verify the cluster hostname in server/.env matches the exact hostname shown in MongoDB Atlas -> Connect -> Drivers.',
        'Check your internet connection, VPN, proxy, or local DNS settings (some ISPs/routers block SRV lookups; public DNS 8.8.8.8 / 1.1.1.1 may resolve it).',
        'Confirm the Atlas cluster is active and has not been paused or deleted.',
      ],
    };
  }

  if (
    name === 'MongoServerSelectionError' ||
    name === 'MongooseServerSelectionError' ||
    name === 'MongoNetworkError' ||
    name === 'MongoNetworkTimeoutError' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    lower.includes('could not connect to any servers') ||
    lower.includes('timed out') ||
    lower.includes('tlsv1 alert internal error') ||
    lower.includes('ssl alert number 80') ||
    lower.includes('ssl') ||
    lower.includes('tls') ||
    lower.includes('whitelist') ||
    lower.includes('ip address')
  ) {
    return {
      category: 'NETWORK / CONNECTIVITY ERROR',
      details: `${name}${code ? ` (${code})` : ''}: ${safeMessage}`,
      hints: [
        'Verify your current public IP address is allowed in MongoDB Atlas -> Security -> Network Access.',
        'Check if your firewall, antivirus, or corporate/campus network blocks outbound port 27017.',
        'Confirm the Atlas cluster is running and not paused.',
      ],
    };
  }

  if (name === 'MongoParseError' || lower.includes('invalid scheme') || lower.includes('invalid connection string')) {
    return {
      category: 'URI FORMAT ERROR',
      details: `${name}: ${safeMessage}`,
      hints: [
        'Ensure MONGO_URI starts with "mongodb+srv://" or "mongodb://" with no surrounding spaces or quotes.',
        'Verify the format: mongodb+srv://USERNAME:PASSWORD@CLUSTER_HOST/stockroom?retryWrites=true&w=majority',
      ],
    };
  }

  return {
    category: 'MONGODB CONNECTION ERROR',
    details: `${name}${code ? ` (code ${code})` : ''}: ${safeMessage}`,
    hints: [
      'Double-check MONGO_URI in server/.env and MongoDB Atlas cluster status.',
    ],
  };
};

/**
 * Register Mongoose lifecycle listeners once.
 * Shutdown signals (SIGINT/SIGTERM) are handled centrally in server.js to avoid duplicate exits.
 */
const registerListeners = () => {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    console.log(`✅ [MongoDB Connected] Host: ${mongoose.connection.host}, Database: ${mongoose.connection.name}`);
  });

  mongoose.connection.on('error', (err) => {
    console.error('❌ [MongoDB Connection Error]:', sanitizeErrorMessage(err.message));
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('⚠️  [MongoDB Disconnected] Connection closed.');
  });
};

/**
 * MongoDB Atlas Connection Configuration
 * Handles persistent connection, pooling, bounded startup retries with exponential backoff,
 * safe credential-redacted diagnostics, and lifecycle events.
 */
const connectDB = async (options = {}) => {
  const {
    uri: overrideUri,
    connectFn = (targetUri, opts) => mongoose.connect(targetUri, opts),
    sleepFn = defaultSleep,
    maxRetries = parseRetryCount(process.env.MONGO_CONNECT_RETRIES, DEFAULT_MAX_RETRIES),
    baseDelayMs = DEFAULT_BASE_RETRY_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_RETRY_DELAY_MS,
    exitOnFailure = process.env.NODE_ENV === 'production',
    registerMongooseListeners = true,
    logger = console,
  } = options;

  const rawUri = overrideUri !== undefined ? overrideUri : process.env.MONGO_URI;
  const myGeneration = retryGeneration;

  if (!rawUri || !String(rawUri).trim()) {
    if (exitOnFailure) {
      logger.error('❌ [MongoDB Configuration Error]: MONGO_URI is not defined in production.');
      process.exit(1);
    }
    logger.warn('⚠️  [Database Warning] MONGO_URI is not defined in environment variables. Running in detached database mode.');
    return null;
  }

  const uri = String(rawUri).trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const uriInfo = inspectMongoUri(uri);

  if (!uriInfo.valid) {
    logger.error('❌ [MongoDB Configuration Error] [URI FORMAT ERROR]: MONGO_URI format is invalid (expected mongodb+srv:// or mongodb://).');
    if (exitOnFailure) {
      process.exit(1);
    }
    return null;
  }

  if (uriInfo.hasPlaceholderBrackets) {
    logger.warn('⚠️  [MongoDB Config Warning] Detected literal "<" or ">" characters inside MONGO_URI credentials. Remove template angle brackets from server/.env.');
  }

  if (registerMongooseListeners) {
    registerListeners();
  }

  const connectOptions = {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10000,
  };

  // Preserve explicit MONGO_DB_NAME or stockroom default when the URI omits a database path
  if (!uriInfo.dbName) {
    connectOptions.dbName = process.env.MONGO_DB_NAME?.trim() || DEFAULT_DB_NAME;
  }

  const totalAttempts = Math.max(1, maxRetries + 1);
  let lastError = null;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    if (myGeneration !== retryGeneration) {
      logger.warn('⚠️  [MongoDB Retry Cancelled] Aborting remaining startup connection attempts due to shutdown.');
      return null;
    }

    try {
      const conn = await connectFn(uri, connectOptions);
      return conn;
    } catch (error) {
      lastError = error;
      const diagnosis = classifyConnectionError(error, uriInfo);
      logger.error(
        `❌ [MongoDB Connection Attempt ${attempt}/${totalAttempts} Failed] [${diagnosis.category}] ${diagnosis.details}`
      );

      const isFinalAttempt = attempt >= totalAttempts;
      if (isFinalAttempt) {
        diagnosis.hints.forEach((hint) => {
          logger.error(`   → ${hint}`);
        });
        break;
      }

      if (myGeneration !== retryGeneration) {
        logger.warn('⚠️  [MongoDB Retry Cancelled] Aborting remaining startup connection attempts due to shutdown.');
        return null;
      }

      const delayMs = computeConnectBackoffMs(attempt, baseDelayMs, maxDelayMs);
      logger.warn(`⏳ [MongoDB Retry] Retrying connection in ${delayMs}ms (attempt ${attempt + 1}/${totalAttempts})...`);
      const cancelled = await sleepFn(delayMs);
      if (cancelled || myGeneration !== retryGeneration) {
        logger.warn('⚠️  [MongoDB Retry Cancelled] Aborting remaining startup connection attempts due to shutdown.');
        return null;
      }
    }
  }

  if (lastError && exitOnFailure) {
    process.exit(1);
  }
  return null;
};

connectDB.DEFAULT_MAX_RETRIES = DEFAULT_MAX_RETRIES;
connectDB.computeConnectBackoffMs = computeConnectBackoffMs;
connectDB.cancelPendingConnectRetries = cancelPendingConnectRetries;
connectDB.sanitizeErrorMessage = sanitizeErrorMessage;
connectDB.inspectMongoUri = inspectMongoUri;

module.exports = connectDB;
