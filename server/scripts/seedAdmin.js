const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

// Load environment variables
dotenv.config();

const connectDB = require('../config/db');
const { User } = require('../models');

/**
 * CLI Script: Securely seed initial shop owner admin account
 * Single-tenant constraint: only 1 admin account permitted
 */
const seedAdmin = async () => {
  console.log('--- Stockroom Admin Initialization ---');

  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminUsername = process.env.ADMIN_USERNAME || 'Rajesh Sharma';

  if (!adminEmail || !adminPassword) {
    console.error('❌ [Error]: ADMIN_EMAIL and ADMIN_PASSWORD must be defined in your environment variables.');
    process.exit(1);
  }

  const normalizedEmail = adminEmail.trim().toLowerCase();

  // Establish live database connection
  await connectDB();

  if (mongoose.connection.readyState !== 1) {
    console.error('❌ [Error]: MongoDB connection is unavailable. Cannot initialize admin account without live database.');
    process.exit(1);
  }

  try {
    // 1. Check if an account already exists with this email
    const existingAdmin = await User.findOne({ email: normalizedEmail });
    if (existingAdmin) {
      console.log(`ℹ️  [Notice]: Admin account (${normalizedEmail}) already initialized. Duplicate creation prevented.`);
      process.exit(0);
    }

    // 2. Strict single-tenant guard: prevent creating additional accounts if any user exists
    const totalUsers = await User.countDocuments();
    if (totalUsers > 0) {
      console.warn('⚠️  [Single-Tenant Policy]: An administrative account already exists in the system. Setup cannot create multiple accounts.');
      process.exit(0);
    }

    // 3. Hash password with bcrypt work factor 10
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(adminPassword, saltRounds);

    // 4. Create initial admin record
    const newAdmin = await User.create({
      username: adminUsername.trim(),
      email: normalizedEmail,
      passwordHash,
    });

    console.log(`✅ [Success]: Admin account initialized successfully for: ${newAdmin.email} (${newAdmin.username})`);
    process.exit(0);
  } catch (error) {
    console.error('❌ [Error initializing admin account]:', error.message);
    process.exit(1);
  }
};

seedAdmin();
