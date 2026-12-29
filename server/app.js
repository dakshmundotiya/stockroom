const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const authRoutes = require('./routes/authRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const productRoutes = require('./routes/productRoutes');
const stockRoutes = require('./routes/stockRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const saleRoutes = require('./routes/saleRoutes');
const reportRoutes = require('./routes/reportRoutes');
const supplierRoutes = require('./routes/supplierRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const customerRoutes = require('./routes/customerRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();

// CORS Configuration
const allowedOrigins = [
  process.env.CLIENT_URL,
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5173', 'http://127.0.0.1:5173'] : []),
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (curl, mobile, server-to-server) or matching allowed origins
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin "${origin}" is not permitted by CORS policy.`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

// Body and Cookie Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Request Logger (Development)
if (process.env.NODE_ENV !== 'test') {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      console.log(`[API] ${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms`);
    });
    next();
  });
}

// Health Check Endpoint
app.get('/api/health', (req, res) => {
  const dbStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };

  const dbState = mongoose.connection.readyState;

  res.status(200).json({
    success: true,
    service: 'Stockroom API',
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    environment: process.env.NODE_ENV || 'development',
    database: {
      status: dbStates[dbState] || 'unknown',
      readyState: dbState,
      host: mongoose.connection.host || null,
      name: mongoose.connection.name || null,
    },
  });
});

// Root API Probe
app.get('/', (req, res) => {
  res.json({
    service: 'Stockroom API Service',
    version: '1.0.0',
    documentation: '/dev/prd.md',
    healthCheck: '/api/health',
  });
});

// Authentication Routes
app.use('/api/auth', authRoutes);

// Category Management Routes
app.use('/api/categories', categoryRoutes);

// Product Catalog Routes
app.use('/api/products', productRoutes);

// Stock Adjustments & Transaction Ledger Routes
app.use('/api/stock', stockRoutes);

// Dashboard & Inventory Analytics Routes
app.use('/api/dashboard', dashboardRoutes);

// Store & Owner Settings Routes
app.use('/api/settings', settingsRoutes);

// Sales & Billing (POS) Routes
app.use('/api/sales', saleRoutes);

// Reports & Data Export Routes
app.use('/api/reports', reportRoutes);

// Suppliers & Purchase Management Routes
app.use('/api/suppliers', supplierRoutes);
app.use('/api/purchases', purchaseRoutes);

// Customer Management Routes
app.use('/api/customers', customerRoutes);

// Expense Management Routes
app.use('/api/expenses', expenseRoutes);

// Notification & Low-Stock Alert Routes
app.use('/api/notifications', notificationRoutes);

// Centralized 404 & Error Handling
app.use(notFound);
app.use(errorHandler);

module.exports = app;
