const path = require('path');
const dotenv = require('dotenv');

// Load server/.env explicitly regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, '.env') });

const app = require('./app');
const connectDB = require('./config/db');

const PORT = process.env.PORT || 5000;

// Initialize Database Connection
connectDB();

// Start Express Server Listener
const server = app.listen(PORT, () => {
  console.log(`🚀 [Stockroom Server Ready] Listening on http://localhost:${PORT}`);
  console.log(`🩺 [Health Check] Endpoint: http://localhost:${PORT}/api/health`);
  console.log(`🌐 [Environment] Mode: ${process.env.NODE_ENV || 'development'}`);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('❌ [Unhandled Rejection]:', err.message);
  // Do not crash server in development
  if (process.env.NODE_ENV === 'production') {
    server.close(() => process.exit(1));
  }
});
