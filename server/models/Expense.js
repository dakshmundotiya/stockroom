const mongoose = require('mongoose');

const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Employee Salaries',
  'Packaging',
  'Transportation',
  'Marketing',
  'Maintenance',
  'Internet & Telephone',
  'Miscellaneous',
];

const EXPENSE_PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER'];
const SUPPORTED_CURRENCIES = ['INR', 'USD'];
const TRACKED_AUDIT_FIELDS = ['amount', 'expenseDate', 'category'];

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const editChangeSchema = new mongoose.Schema(
  {
    field: {
      type: String,
      required: true,
      enum: TRACKED_AUDIT_FIELDS,
    },
    oldValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    newValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { _id: false }
);

const editHistoryEntrySchema = new mongoose.Schema(
  {
    editedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    editedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    changes: {
      type: [editChangeSchema],
      default: [],
    },
  },
  { _id: false }
);

/**
 * Expense Schema — Operating expenses for Stockroom (separate from inventory purchases/COGS).
 * Supports soft-archival, currency snapshotting, idempotency, and append-only financial editHistory.
 */
const expenseSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Expense title is required'],
      trim: true,
      minlength: [2, 'Expense title must be at least 2 characters long'],
      maxlength: [120, 'Expense title cannot exceed 120 characters'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Description cannot exceed 500 characters'],
    },
    category: {
      type: String,
      required: [true, 'Expense category is required'],
      trim: true,
      minlength: [2, 'Category must be at least 2 characters long'],
      maxlength: [60, 'Category cannot exceed 60 characters'],
    },
    amount: {
      type: Number,
      required: [true, 'Expense amount is required'],
      min: [0.01, 'Expense amount must be greater than zero'],
      set: (val) => (typeof val === 'number' && Number.isFinite(val) ? roundMoney(val) : val),
      validate: {
        validator: (val) => Number.isFinite(val) && val > 0,
        message: 'Expense amount must be a positive finite number',
      },
    },
    currency: {
      type: String,
      enum: {
        values: SUPPORTED_CURRENCIES,
        message: '"{VALUE}" is not a supported currency',
      },
      default: 'INR',
      immutable: true,
    },
    expenseDate: {
      type: Date,
      required: [true, 'Expense date is required'],
      default: Date.now,
    },
    paymentMethod: {
      type: String,
      required: [true, 'Payment method is required'],
      enum: {
        values: EXPENSE_PAYMENT_METHODS,
        message: '"{VALUE}" is not a supported payment method',
      },
    },
    referenceNumber: {
      type: String,
      trim: true,
      default: '',
      maxlength: [80, 'Reference number cannot exceed 80 characters'],
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
    },
    clientRequestId: {
      type: String,
      trim: true,
      default: undefined,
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
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    archivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // Append-only audit log recording changes to amount, expenseDate, and category
    editHistory: {
      type: [editHistoryEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

expenseSchema.index({ isArchived: 1, expenseDate: -1, createdAt: -1 });
expenseSchema.index({ isArchived: 1, category: 1, expenseDate: -1 });
expenseSchema.index({ paymentMethod: 1, expenseDate: -1 });
expenseSchema.index({ currency: 1, isArchived: 1, expenseDate: -1 });
expenseSchema.index(
  { clientRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientRequestId: { $type: 'string' } },
  }
);

const Expense = mongoose.model('Expense', expenseSchema);
Expense.DEFAULT_CATEGORIES = DEFAULT_EXPENSE_CATEGORIES;
Expense.PAYMENT_METHODS = EXPENSE_PAYMENT_METHODS;
Expense.SUPPORTED_CURRENCIES = SUPPORTED_CURRENCIES;
Expense.TRACKED_AUDIT_FIELDS = TRACKED_AUDIT_FIELDS;

module.exports = Expense;
