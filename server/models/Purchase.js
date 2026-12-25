const mongoose = require('mongoose');

const PURCHASE_STATUSES = ['DRAFT', 'RECEIVED'];

const supplierSnapshotSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    contactPerson: { type: String, trim: true, default: '', maxlength: 100 },
    phone: { type: String, trim: true, default: '', maxlength: 30 },
    email: { type: String, trim: true, default: '', maxlength: 120 },
  },
  { _id: false }
);

const purchaseItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required for each purchase item'],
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
    unitCost: {
      type: Number,
      required: [true, 'Purchase unit cost is required'],
      min: [0, 'Purchase unit cost cannot be negative'],
    },
    lineTotal: {
      type: Number,
      required: [true, 'Line total is required'],
      min: [0, 'Line total cannot be negative'],
    },
    // Populated atomically on receive for full quantity & WAC cost audit trail
    previousQuantity: { type: Number, default: null, min: 0 },
    newQuantity: { type: Number, default: null, min: 0 },
    previousCostPrice: { type: Number, default: null, min: 0 },
    newCostPrice: { type: Number, default: null, min: 0 },
  },
  { _id: false }
);

/**
 * Purchase Schema — Draft and immutable Received supplier purchase orders.
 * No GST/tax calculations are included in v1.
 */
const purchaseSchema = new mongoose.Schema(
  {
    purchaseNumber: {
      type: String,
      required: [true, 'Purchase number is required'],
      unique: true,
      trim: true,
    },
    supplierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      required: [true, 'Supplier reference is required'],
      index: true,
    },
    supplierSnapshot: {
      type: supplierSnapshotSchema,
      required: [true, 'Supplier snapshot is required'],
    },
    referenceNumber: {
      type: String,
      trim: true,
      default: '',
      maxlength: [80, 'Reference / invoice number cannot exceed 80 characters'],
    },
    purchaseDate: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: {
        values: PURCHASE_STATUSES,
        message: '"{VALUE}" is not a valid purchase status',
      },
      default: 'DRAFT',
      index: true,
    },
    items: {
      type: [purchaseItemSchema],
      required: [true, 'Purchase must contain at least one item'],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Purchase must contain at least one item',
      },
    },
    totalUnits: {
      type: Number,
      required: [true, 'Total units is required'],
      min: [1, 'Total units must be at least 1'],
    },
    totalAmount: {
      type: Number,
      required: [true, 'Total purchase amount is required'],
      min: [0, 'Total purchase amount cannot be negative'],
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
    },
    receivedAt: {
      type: Date,
      default: null,
    },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    receiveRequestId: {
      type: String,
      trim: true,
      default: undefined,
    },
  },
  {
    timestamps: true,
  }
);

purchaseSchema.index(
  { receiveRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { receiveRequestId: { $type: 'string' } },
  }
);
purchaseSchema.index({ purchaseDate: -1, createdAt: -1 });
purchaseSchema.index({ supplierId: 1, status: 1, purchaseDate: -1 });
purchaseSchema.index({ status: 1, purchaseDate: -1 });
purchaseSchema.index({ 'items.productId': 1 });

const Purchase = mongoose.model('Purchase', purchaseSchema);
Purchase.STATUSES = PURCHASE_STATUSES;

module.exports = Purchase;
