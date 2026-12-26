const mongoose = require('mongoose');

/**
 * Normalize a phone number cleanly without indiscriminate last-10-digit truncation.
 * - Indian formats (`+91 98765-43210`, `919876543210`, `9876543210`) all normalize to the 10-digit local string (`9876543210`).
 * - International numbers starting with `+` keep their country code prefix (`+14155550199`) so they never falsely collide with Indian local numbers or other countries.
 * - Other digit strings keep all digits intact.
 */
const normalizePhone = (raw = '') => {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  // Indian country-code normalization (+91XXXXXXXXXX or 91XXXXXXXXXX -> XXXXXXXXXX)
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }

  // Indian local 10-digit format (only when no non-India explicit '+' country code was entered)
  if (!hasPlus && digits.length === 10) {
    return digits;
  }

  // Preserve explicit '+' prefix for international numbers so they stay distinct from local numbers
  return hasPlus ? `+${digits}` : digits;
};

/**
 * Customer Schema — Retail customer directory for Stockroom.
 * Phone numbers are intentionally NON-unique to support walk-ins (no phone)
 * and shared family/office phone numbers; duplicate warnings are enforced in the controller.
 */
const customerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
      minlength: [2, 'Customer name must be at least 2 characters long'],
      maxlength: [100, 'Customer name cannot exceed 100 characters'],
    },
    phone: {
      type: String,
      trim: true,
      default: '',
      maxlength: [30, 'Phone number cannot exceed 30 characters'],
    },
    phoneNormalized: {
      type: String,
      trim: true,
      default: '',
      maxlength: [32, 'Normalized phone cannot exceed 32 characters'],
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
      maxlength: [120, 'Email cannot exceed 120 characters'],
      validate: {
        validator: (val) => !val || /^\S+@\S+\.\S+$/.test(val),
        message: 'Please provide a valid email address',
      },
    },
    address: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Address cannot exceed 300 characters'],
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
      maxlength: [15, 'Customer GSTIN must be 15 characters'],
    },
    stateCode: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2, 'State code must be 2 digits'],
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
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
  },
  {
    timestamps: true,
  }
);

customerSchema.pre('validate', function () {
  this.phoneNormalized = normalizePhone(this.phone || '');
});

// Active/archived directory sorting (case-insensitive)
customerSchema.index(
  { isArchived: 1, name: 1 },
  { collation: { locale: 'en', strength: 2 } }
);
// Non-unique normalized phone lookup for duplicate warnings & POS search
customerSchema.index({ phoneNormalized: 1, isArchived: 1 });
// Fast "new customers" reporting by creation date
customerSchema.index({ createdAt: -1 });

const Customer = mongoose.model('Customer', customerSchema);
Customer.normalizePhone = normalizePhone;

module.exports = Customer;
