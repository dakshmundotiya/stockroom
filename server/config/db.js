const mongoose = require('mongoose');

/**
 * MongoDB Atlas Connection Configuration
 * Handles persistent connection, pooling, and lifecycle events
 */
const connectDB = async () => {
  const uri = process.env.MONGO_URI;

  if (!uri) {
    console.warn('⚠️  [Database Warning] MONGO_URI is not defined in environment variables. Running in detached database mode.');
    return null;
  }

  // Connection lifecycle listeners
  mongoose.connection.on('connected', () => {
    console.log(`✅ [MongoDB Connected] Host: ${mongoose.connection.host}, Database: ${mongoose.connection.name}`);
  });

  mongoose.connection.on('error', (err) => {
    console.error('❌ [MongoDB Connection Error]:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('⚠️  [MongoDB Disconnected] Connection closed.');
  });

  // Graceful shutdown
  process.on('SIGINT', async () => {
    await mongoose.connection.close();
    console.log('MongoDB connection closed due to application termination (SIGINT).');
    process.exit(0);
  });

  try {
    const conn = await mongoose.connect(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    return conn;
  } catch (error) {
    console.error('❌ [MongoDB Initial Connection Failed]:', error.message);
    if (process.env.NODE_ENV === 'production') {
      process.exit(1);
    }
    return null;
  }
};

module.exports = connectDB;
