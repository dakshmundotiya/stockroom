const mongoose = require('mongoose');

const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'OTHER'];

const saleItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required for each sale item'],
    },
    name: {
      type: String,
      required: [true, 'Product name snapshot is required'],
      trim: true,
      maxlength: [160, 'Product name snapshot cannot exceed 160 characters'],
    },
    sku: {
      type: String,
      trim: true,
      default: null,
      maxlength: [60, 'SKU snapshot cannot exceed 60 characters'],
    },
    category: {
      type: String,
      trim: true,
      default: '',
      maxlength: [60, 'Category snapshot cannot exceed 60 characters'],
    },
    quantity: {
      type: Number,
      required: [true, 'Item quantity is required'],
      min: [1, 'Item quantity must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'Item quantity must be a whole integer',
      },
    },
    unitPrice: {
      type: Number,
      required: [true, 'Unit selling price snapshot is required'],
      min: [0, 'Unit selling price cannot be negative'],
    },
    unitCost: {
      type: Number,
      required: [true, 'Unit cost price snapshot is required'],
      min: [0, 'Unit cost price cannot be negative'],
    },
    lineTotal: {
      type: Number,
      required: [true, 'Line total is required'],
      min: [0, 'Line total cannot be negative'],
    },
    lineCost: {
      type: Number,
      required: [true, 'Line cost is required'],
      min: [0, 'Line cost cannot be negative'],
    },
  },
  { _id: false }
);

/**
 * Sale Schema — Immutable completed retail sale / invoice record.
 * Preserves historical product names, SKUs, and pricing snapshots even after product edits or archival.
 */
const saleSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: [true, 'Invoice number is required'],
      unique: true,
      trim: true,
    },
    clientRequestId: {
      type: String,
      trim: true,
      default: undefined,
    },
    items: {
      type: [saleItemSchema],
      required: [true, 'Sale must contain at least one item'],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Sale must contain at least one item',
      },
    },
    subtotal: {
      type: Number,
      required: [true, 'Subtotal is required'],
      min: [0, 'Subtotal cannot be negative'],
    },
    discount: {
      type: Number,
      default: 0,
      min: [0, 'Discount cannot be negative'],
      validate: {
        validator: function (val) {
          if (typeof this.subtotal === 'number') {
            return val <= this.subtotal + 0.0001;
          }
          return true;
        },
        message: 'Discount cannot exceed subtotal',
      },
    },
    total: {
      type: Number,
      required: [true, 'Final total is required'],
      min: [0, 'Final total cannot be negative'],
    },
    paymentMethod: {
      type: String,
      required: [true, 'Payment method is required'],
      enum: {
        values: PAYMENT_METHODS,
        message: '"{VALUE}" is not a supported payment method',
      },
    },
    paymentStatus: {
      type: String,
      enum: ['PAID'],
      default: 'PAID',
      immutable: true,
    },
    status: {
      type: String,
      enum: ['COMPLETED'],
      default: 'COMPLETED',
      immutable: true,
    },
    // Immutable checkout-time currency snapshot (undefined on legacy pre-hardening sales -> classified UNSPECIFIED)
    currency: {
      type: String,
      enum: {
        values: ['INR', 'USD'],
        message: '"{VALUE}" is not a supported currency',
      },
      default: undefined,
      immutable: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    customerSnapshot: {
      name: {
        type: String,
        trim: true,
        default: '',
        maxlength: [100, 'Customer name snapshot cannot exceed 100 characters'],
      },
      phone: {
        type: String,
        trim: true,
        default: '',
        maxlength: [30, 'Customer phone snapshot cannot exceed 30 characters'],
      },
      email: {
        type: String,
        trim: true,
        default: '',
        maxlength: [120, 'Customer email snapshot cannot exceed 120 characters'],
      },
      address: {
        type: String,
        trim: true,
        default: '',
        maxlength: [300, 'Customer address snapshot cannot exceed 300 characters'],
      },
    },
    customerName: {
      type: String,
      trim: true,
      default: '',
      maxlength: [100, 'Customer name cannot exceed 100 characters'],
    },
    customerPhone: {
      type: String,
      trim: true,
      default: '',
      maxlength: [30, 'Customer phone cannot exceed 30 characters'],
    },
    note: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Note cannot exceed 500 characters'],
    },
    saleDate: {
      type: Date,
      default: Date.now,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Prevent duplicate checkout submissions when clientRequestId is provided (ignores missing values)
saleSchema.index(
  { clientRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientRequestId: { $type: 'string' } },
  }
);
saleSchema.index({ saleDate: -1, createdAt: -1 });
saleSchema.index({ paymentMethod: 1, saleDate: -1 });
saleSchema.index({ currency: 1, saleDate: -1 });
saleSchema.index({ 'items.productId': 1 });
saleSchema.index(
  { customerId: 1, saleDate: -1 },
  { partialFilterExpression: { customerId: { $type: 'objectId' } } }
);

const Sale = mongoose.model('Sale', saleSchema);
Sale.PAYMENT_METHODS = PAYMENT_METHODS;

module.exports = Sale;
