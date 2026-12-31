const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

// Load server/.env explicitly regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, '.env') });

const app = require('./app');
const connectDB = require('./config/db');
const { validateJwtSecret, validateDemoJwtSecret } = require('./utils/token');
const { isDemoModeEnabled } = require('./middleware/demoModeMiddleware');
const {
  startNotificationWorker,
  stopNotificationWorker,
  getNotificationWorkerStatus,
} = require('./utils/notificationWorker');

// Fail fast in production if JWT secret(s) are missing, short, placeholder/fallback, or not separated
if (process.env.NODE_ENV === 'production') {
  const jwtCheck = isDemoModeEnabled(process.env)
    ? validateDemoJwtSecret(process.env)
    : validateJwtSecret(process.env);
  if (!jwtCheck.valid) {
    console.error(`❌ [Startup Configuration Error] ${jwtCheck.reason}`);
    process.exit(1);
  }
}

const PORT = process.env.PORT || 5000;

// Start recovery worker once MongoDB connection opens (idempotent across reconnects)
mongoose.connection.once('open', () => {
  const started = startNotificationWorker();
  const status = getNotificationWorkerStatus();
  if (started) {
    console.log(
      `🔔 [Notification Worker] Started (interval=${status.pollIntervalMs}ms, batchSize=${status.batchSize}).`
    );
  } else {
    const reason = status.disabledReason || 'already_running';
    console.log(`🔕 [Notification Worker] Not started (${reason}).`);
  }
});

// Initialize Database Connection
connectDB();

// Start Express Server Listener
const server = app.listen(PORT, () => {
  console.log(`🚀 [Stockroom Server Ready] Listening on http://localhost:${PORT}`);
  console.log(`🩺 [Health Check] Endpoint: http://localhost:${PORT}/api/health`);
  console.log(`🌐 [Environment] Mode: ${process.env.NODE_ENV || 'development'}`);
});

// Graceful shutdown for connection retries, notification recovery worker, and HTTP listener
let shuttingDown = false;
const gracefulShutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Shutdown] Received ${signal}. Stopping pending retries and notification worker...`);
  if (typeof connectDB.cancelPendingConnectRetries === 'function') {
    connectDB.cancelPendingConnectRetries();
  }
  try {
    await stopNotificationWorker({ timeoutMs: 5000 });
  } catch (err) {
    console.error('[Shutdown Warning] Notification worker stop error:', err.message);
  }
  server.close(() => {
    mongoose.connection.close(false).finally(() => process.exit(0));
  });
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('❌ [Unhandled Rejection]:', err.message);
  // Do not crash server in development
  if (process.env.NODE_ENV === 'production') {
    gracefulShutdown('unhandledRejection');
  }
});
