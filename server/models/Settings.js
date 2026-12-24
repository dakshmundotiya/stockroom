const mongoose = require('mongoose');

/**
 * Settings Schema — Singleton store-level configuration for Stockroom
 */
const settingsSchema = new mongoose.Schema(
  {
    singletonKey: {
      type: String,
      default: 'default',
      unique: true,
      immutable: true,
    },
    shopName: {
      type: String,
      trim: true,
      default: 'Stockroom Boutique',
      minlength: [2, 'Shop name must be at least 2 characters long'],
      maxlength: [100, 'Shop name cannot exceed 100 characters'],
    },
    storeAddress: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Store address cannot exceed 300 characters'],
    },
    currency: {
      type: String,
      enum: {
        values: ['INR', 'USD'],
        message: '"{VALUE}" is not a supported currency',
      },
      default: 'INR',
    },
    defaultLowStockThreshold: {
      type: Number,
      default: 5,
      min: [1, 'Default low-stock threshold must be at least 1'],
      max: [1000, 'Default low-stock threshold cannot exceed 1000'],
      validate: {
        validator: Number.isInteger,
        message: 'Default low-stock threshold must be a whole integer',
      },
    },
    defaultProductView: {
      type: String,
      enum: {
        values: ['table', 'grid'],
        message: '"{VALUE}" is not a valid default product view',
      },
      default: 'table',
    },
  },
  {
    timestamps: true,
  }
);

const Settings = mongoose.model('Settings', settingsSchema);

module.exports = Settings;
