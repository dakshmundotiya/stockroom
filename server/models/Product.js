const mongoose = require('mongoose');

/**
 * Product Schema — Core inventory item record for retail gift & décor shop
 */
const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      minlength: [2, 'Product name must be at least 2 characters long'],
      maxlength: [120, 'Product name cannot exceed 120 characters'],
      index: true,
    },
    category: {
      type: String,
      required: [true, 'Product category is required'],
      trim: true,
      index: true,
    },
    sku: {
      type: String,
      trim: true,
      uppercase: true,
      // Convert empty strings or whitespace to undefined so MongoDB sparse index skips them
      set: (val) => (val && typeof val === 'string' && val.trim() !== '' ? val.trim().toUpperCase() : undefined),
      default: undefined,
    },
    // Optional barcode (independent from SKU). Internal 200-series EAN-13 codes are
    // strictly for in-store identification, not globally assigned GS1 manufacturer codes.
    barcode: {
      type: String,
      trim: true,
      uppercase: true,
      set: (val) => (val && typeof val === 'string' && val.trim() !== '' ? val.trim().toUpperCase() : undefined),
      default: undefined,
      maxlength: [48, 'Barcode cannot exceed 48 characters'],
    },
    barcodeFormat: {
      type: String,
      enum: {
        values: ['EAN13', 'CODE128', null],
        message: '"{VALUE}" is not a valid barcode format',
      },
      default: null,
    },
    quantity: {
      type: Number,
      required: [true, 'Product quantity is required'],
      default: 0,
      min: [0, 'Quantity cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Quantity must be an integer count',
      },
      index: true,
    },
    costPrice: {
      type: Number,
      required: [true, 'Cost price is required'],
      min: [0, 'Cost price cannot be negative'],
    },
    sellingPrice: {
      type: Number,
      required: [true, 'Selling price is required'],
      min: [0, 'Selling price cannot be negative'],
    },
    // Optional GST classification & HSN/SAC (never auto-assigned to existing products)
    hsnSacCode: {
      type: String,
      trim: true,
      default: '',
      maxlength: [8, 'HSN/SAC code cannot exceed 8 characters'],
    },
    taxClassification: {
      type: String,
      enum: {
        values: ['NON_GST', 'TAXABLE', 'NIL_RATED', 'EXEMPT'],
        message: '"{VALUE}" is not a valid tax classification',
      },
      default: 'NON_GST',
    },
    gstRate: {
      type: Number,
      default: null,
      min: [0, 'GST rate cannot be negative'],
      max: [28, 'GST rate cannot exceed 28%'],
    },
    taxPricingMode: {
      type: String,
      enum: {
        values: ['INHERIT', 'EXCLUSIVE', 'INCLUSIVE'],
        message: '"{VALUE}" is not a valid tax pricing mode',
      },
      default: 'INHERIT',
    },
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: [1, 'Low stock threshold must be at least 1 unit'],
      validate: {
        validator: Number.isInteger,
        message: 'Low stock threshold must be an integer',
      },
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    imageUrl: {
      type: String,
      default: null,
    },
    imagePublicId: {
      type: String,
      default: null,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    // Monotonic notification reconciliation fence fields (updated with timestamps: false by reconciler)
    alertRevision: {
      type: Number,
      default: 0,
      min: [0, 'alertRevision cannot be negative'],
    },
    lastReconciledRevision: {
      type: Number,
      default: 0,
      min: [0, 'lastReconciledRevision cannot be negative'],
    },
    lastReconciledSettingsRevision: {
      type: Number,
      default: 0,
      min: [0, 'lastReconciledSettingsRevision cannot be negative'],
    },
    notificationReconciliationPending: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Virtual Relationship: Connect to Category collection by category name
productSchema.virtual('categoryDetails', {
  ref: 'Category',
  localField: 'category',
  foreignField: 'name',
  justOne: true,
});

// Virtual: Dynamic Stock Status Indicator
productSchema.virtual('stockStatus').get(function () {
  if (this.quantity === 0) {
    return 'out-of-stock';
  }
  if (this.quantity <= this.lowStockThreshold) {
    return 'low-stock';
  }
  return 'in-stock';
});

// Virtual: Inventory Holding Valuations
productSchema.virtual('inventoryCostValue').get(function () {
  return this.quantity * this.costPrice;
});

productSchema.virtual('estimatedSellingValue').get(function () {
  return this.quantity * this.sellingPrice;
});

productSchema.virtual('potentialGrossMargin').get(function () {
  return (this.quantity * this.sellingPrice) - (this.quantity * this.costPrice);
});

// Performance Indexing Strategy
// 1. Text search index across product name and SKU
productSchema.index({ name: 'text', sku: 'text' });

// 2. Compound index for category and stock quantity queries
productSchema.index({ category: 1, quantity: 1 });

// 3. Sparse unique index for optional SKU field (skips undefined / omitted SKUs)
productSchema.index({ sku: 1 }, { unique: true, sparse: true });

// 3b. Partial unique index for optional barcode field (safer than sparse against accidental null writes)
productSchema.index(
  { barcode: 1 },
  { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } }
);

// 4. Chronological indexing for recently added products
productSchema.index({ createdAt: -1 });

// 5. Valid compound partial index for O(pending) recovery worker scans (zero entries when idle)
productSchema.index(
  { notificationReconciliationPending: 1, _id: 1 },
  {
    name: 'idx_products_notif_pending',
    partialFilterExpression: { notificationReconciliationPending: true },
  }
);

const Product = mongoose.model('Product', productSchema);

module.exports = Product;
