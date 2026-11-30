const mongoose = require('mongoose');

/**
 * StockTransaction Schema — Immutable audit log of all quantity changes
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
      validate: {
        validator: Number.isInteger,
        message: 'Change amount must be an integer count',
      },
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
      validate: {
        validator: Number.isInteger,
        message: 'New quantity must be an integer',
      },
    },
    transactionType: {
      type: String,
      required: [true, 'Transaction type is required'],
      enum: {
        values: ['STOCK_ADDED', 'STOCK_REMOVED', 'MANUAL_ADJUSTMENT'],
        message: '"{VALUE}" is not a recognized transaction type',
      },
    },
    reason: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Reason cannot exceed 500 characters'],
    },
  },
  {
    // Transactions are append-only; createdAt is preserved and updatedAt is omitted
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Optimize retrieval of chronological product audit history
stockTransactionSchema.index({ productId: 1, createdAt: -1 });

const StockTransaction = mongoose.model('StockTransaction', stockTransactionSchema);

module.exports = StockTransaction;
