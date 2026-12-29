const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

// Load server/.env explicitly regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, '.env') });

const app = require('./app');
const connectDB = require('./config/db');
const {
  startNotificationWorker,
  stopNotificationWorker,
} = require('./utils/notificationWorker');

const PORT = process.env.PORT || 5000;

// Start recovery worker once MongoDB connection opens (idempotent across reconnects)
mongoose.connection.once('open', () => {
  startNotificationWorker();
});

// Initialize Database Connection
connectDB();

// Start Express Server Listener
const server = app.listen(PORT, () => {
  console.log(`🚀 [Stockroom Server Ready] Listening on http://localhost:${PORT}`);
  console.log(`🩺 [Health Check] Endpoint: http://localhost:${PORT}/api/health`);
  console.log(`🌐 [Environment] Mode: ${process.env.NODE_ENV || 'development'}`);
});

// Graceful shutdown for notification recovery worker and HTTP listener
let shuttingDown = false;
const gracefulShutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Shutdown] Received ${signal}. Stopping notification worker...`);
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
