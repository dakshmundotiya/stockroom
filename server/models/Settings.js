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
    // Opt-in GST & Business Tax Settings (strictly disabled by default; never assumes registration)
    taxSettings: {
      gstEnabled: {
        type: Boolean,
        default: false,
      },
      registrationType: {
        type: String,
        enum: {
          values: ['NONE', 'REGULAR', 'COMPOSITION'],
          message: '"{VALUE}" is not a valid GST registration type',
        },
        default: 'NONE',
      },
      legalBusinessName: {
        type: String,
        trim: true,
        default: '',
        maxlength: [150, 'Legal business name cannot exceed 150 characters'],
      },
      gstin: {
        type: String,
        trim: true,
        uppercase: true,
        default: '',
        maxlength: [15, 'GSTIN must be 15 characters'],
      },
      businessStateCode: {
        type: String,
        trim: true,
        default: '',
        maxlength: [2, 'State code must be 2 digits'],
      },
      businessStateName: {
        type: String,
        trim: true,
        default: '',
        maxlength: [80, 'State name cannot exceed 80 characters'],
      },
      defaultPricingMode: {
        type: String,
        enum: {
          values: ['EXCLUSIVE', 'INCLUSIVE'],
          message: '"{VALUE}" is not a valid default pricing mode',
        },
        default: 'INCLUSIVE',
      },
      defaultTaxRate: {
        type: Number,
        default: null,
        min: [0, 'Default GST rate cannot be negative'],
        max: [28, 'Default GST rate cannot exceed 28%'],
      },
    },
    // Barcode & Label Printing Preferences (EAN-13 internal 200-series default; QR optional & off)
    barcodeSettings: {
      defaultFormat: {
        type: String,
        enum: {
          values: ['EAN13', 'CODE128'],
          message: '"{VALUE}" is not a valid barcode format',
        },
        default: 'EAN13',
      },
      defaultLabelSize: {
        type: String,
        enum: {
          values: ['A4_24', 'A4_40', 'A4_65', 'THERMAL_50X25', 'THERMAL_58X40'],
          message: '"{VALUE}" is not a valid label size preset',
        },
        default: 'A4_24',
      },
      showQrOnLabels: {
        type: Boolean,
        default: false,
      },
      showSkuOnLabels: {
        type: Boolean,
        default: true,
      },
      showPriceOnLabels: {
        type: Boolean,
        default: true,
      },
    },
    // Notification & Low-Stock Alert Settings + Multi-Instance Concurrency Fence
    notificationSettingsRevision: {
      type: Number,
      default: 0,
      min: [0, 'notificationSettingsRevision cannot be negative'],
    },
    notificationFenceNonce: {
      type: Number,
      default: 0,
      min: [0, 'notificationFenceNonce cannot be negative'],
    },
    notificationSettings: {
      lowStockEnabled: {
        type: Boolean,
        default: true,
      },
      outOfStockEnabled: {
        type: Boolean,
        default: true,
      },
      restockEnabled: {
        type: Boolean,
        default: true,
      },
      retentionDays: {
        type: Number,
        default: 90,
        min: [7, 'Retention days must be at least 7'],
        max: [365, 'Retention days cannot exceed 365'],
        validate: {
          validator: Number.isInteger,
          message: 'Retention days must be a whole integer',
        },
      },
    },
  },
  {
    timestamps: true,
  }
);

const Settings = mongoose.model('Settings', settingsSchema);

module.exports = Settings;
