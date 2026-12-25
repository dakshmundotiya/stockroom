const mongoose = require('mongoose');

/**
 * StockTransaction Schema — Immutable audit log of all quantity changes
 * Validates mathematical consistency across add, remove, and manual adjustments
 */
const stockTransactionSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required'],
      index: true,
    },
    changeAmount: {
      type: Number,
      required: [true, 'Stock change amount is required'],
      validate: [
        {
          validator: Number.isInteger,
          message: 'Change amount must be an integer count',
        },
        {
          validator: function (val) {
            if (
              this.transactionType === 'STOCK_ADDED' ||
              this.transactionType === 'OPENING_BALANCE' ||
              this.transactionType === 'PURCHASE'
            ) {
              return val > 0;
            }
            if (this.transactionType === 'STOCK_REMOVED' || this.transactionType === 'SALE') return val < 0;
            return true;
          },
          message: function () {
            if (this.transactionType === 'STOCK_ADDED') {
              return 'STOCK_ADDED transaction must have a positive changeAmount';
            }
            if (this.transactionType === 'OPENING_BALANCE') {
              return 'OPENING_BALANCE transaction must have a positive changeAmount';
            }
            if (this.transactionType === 'PURCHASE') {
              return 'PURCHASE transaction must have a positive changeAmount';
            }
            if (this.transactionType === 'STOCK_REMOVED') {
              return 'STOCK_REMOVED transaction must have a negative changeAmount';
            }
            if (this.transactionType === 'SALE') {
              return 'SALE transaction must have a negative changeAmount';
            }
            return 'Invalid changeAmount for transaction type';
          },
        },
      ],
    },
    previousQuantity: {
      type: Number,
      required: [true, 'Previous quantity is required'],
      min: [0, 'Previous quantity cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Previous quantity must be an integer',
      },
    },
    newQuantity: {
      type: Number,
      required: [true, 'New quantity is required'],
      min: [0, 'New quantity cannot be negative'],
      validate: [
        {
          validator: Number.isInteger,
          message: 'New quantity must be an integer',
        },
        {
          validator: function (val) {
            if (typeof this.changeAmount === 'number' && typeof this.previousQuantity === 'number') {
              return this.previousQuantity + this.changeAmount === val;
            }
            return true;
          },
          message: function () {
            return `Inconsistent quantity calculation: previousQuantity (${this.previousQuantity}) + changeAmount (${this.changeAmount}) must equal newQuantity (${this.newQuantity})`;
          },
        },
      ],
    },
    transactionType: {
      type: String,
      required: [true, 'Transaction type is required'],
      enum: {
        values: ['OPENING_BALANCE', 'STOCK_ADDED', 'STOCK_REMOVED', 'MANUAL_ADJUSTMENT', 'SALE', 'PURCHASE'],
        message: '"{VALUE}" is not a recognized transaction type',
      },
    },
    referenceType: {
      type: String,
      enum: ['SALE', 'PURCHASE', null],
      default: null,
    },
    saleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Sale',
      default: null,
    },
    invoiceNumber: {
      type: String,
      trim: true,
      default: null,
    },
    purchaseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Purchase',
      default: null,
    },
    purchaseNumber: {
      type: String,
      trim: true,
      default: null,
    },
    reason: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Reason cannot exceed 500 characters'],
    },
    note: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Note cannot exceed 1000 characters'],
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    // Transactions are append-only; createdAt is preserved and updatedAt is omitted
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Normalize sign for STOCK_REMOVED / SALE if caller provided positive change magnitude
stockTransactionSchema.pre('validate', function () {
  if (
    (this.transactionType === 'STOCK_REMOVED' || this.transactionType === 'SALE') &&
    typeof this.changeAmount === 'number' &&
    this.changeAmount > 0
  ) {
    this.changeAmount = -this.changeAmount;
  }
});

// Optimize retrieval of chronological product audit history and filtered ledger queries
stockTransactionSchema.index({ productId: 1, createdAt: -1 });
stockTransactionSchema.index({ createdAt: -1 });
stockTransactionSchema.index({ transactionType: 1, createdAt: -1 });

const StockTransaction = mongoose.model('StockTransaction', stockTransactionSchema);

module.exports = StockTransaction;
