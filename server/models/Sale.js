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
    // Immutable per-item GST snapshot (undefined on legacy pre-Phase-19 sales)
    hsnSacCode: { type: String, trim: true, default: undefined, maxlength: 8 },
    taxClassification: {
      type: String,
      enum: ['NON_GST', 'TAXABLE', 'NIL_RATED', 'EXEMPT'],
      default: undefined,
    },
    gstApplicable: { type: Boolean, default: undefined },
    gstRate: { type: Number, default: undefined, min: 0, max: 28 },
    taxPricingMode: {
      type: String,
      enum: ['EXCLUSIVE', 'INCLUSIVE', null],
      default: undefined,
    },
    discountAllocated: { type: Number, default: undefined, min: 0 },
    taxableValue: { type: Number, default: undefined, min: 0 },
    cgstRate: { type: Number, default: undefined, min: 0, max: 28 },
    cgstAmount: { type: Number, default: undefined, min: 0 },
    sgstRate: { type: Number, default: undefined, min: 0, max: 28 },
    sgstAmount: { type: Number, default: undefined, min: 0 },
    igstRate: { type: Number, default: undefined, min: 0, max: 28 },
    igstAmount: { type: Number, default: undefined, min: 0 },
    totalTax: { type: Number, default: undefined, min: 0 },
    linePayable: { type: Number, default: undefined, min: 0 },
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
    // Immutable invoice-level GST snapshot (undefined on legacy pre-Phase-19 sales -> NEVER inferred)
    taxSnapshot: {
      type: new mongoose.Schema(
        {
          gstApplied: { type: Boolean, required: true },
          registrationType: { type: String, enum: ['NONE', 'REGULAR', 'COMPOSITION'], default: 'NONE' },
          businessLegalName: { type: String, trim: true, default: '' },
          businessGstin: { type: String, trim: true, default: '' },
          businessStateCode: { type: String, trim: true, default: '' },
          businessStateName: { type: String, trim: true, default: '' },
          placeOfSupplyStateCode: { type: String, trim: true, default: '' },
          placeOfSupplyStateName: { type: String, trim: true, default: '' },
          supplyType: { type: String, enum: ['INTRA_STATE', 'INTER_STATE', 'NOT_APPLICABLE'], default: 'NOT_APPLICABLE' },
          customerGstin: { type: String, trim: true, default: '' },
          customerStateCode: { type: String, trim: true, default: '' },
          totalTaxableValue: { type: Number, default: 0, min: 0 },
          totalCgst: { type: Number, default: 0, min: 0 },
          totalSgst: { type: Number, default: 0, min: 0 },
          totalIgst: { type: Number, default: 0, min: 0 },
          totalTax: { type: Number, default: 0, min: 0 },
          grandTotal: { type: Number, default: 0, min: 0 },
        },
        { _id: false }
      ),
      default: undefined,
      immutable: true,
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
      gstin: {
        type: String,
        trim: true,
        uppercase: true,
        default: '',
        maxlength: [15, 'Customer GSTIN snapshot cannot exceed 15 characters'],
      },
      stateCode: {
        type: String,
        trim: true,
        default: '',
        maxlength: [2, 'Customer state code snapshot cannot exceed 2 characters'],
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
saleSchema.index({ 'taxSnapshot.gstApplied': 1, saleDate: -1 });
saleSchema.index({ 'items.productId': 1 });
saleSchema.index(
  { customerId: 1, saleDate: -1 },
  { partialFilterExpression: { customerId: { $type: 'objectId' } } }
);

const Sale = mongoose.model('Sale', saleSchema);
Sale.PAYMENT_METHODS = PAYMENT_METHODS;

module.exports = Sale;
