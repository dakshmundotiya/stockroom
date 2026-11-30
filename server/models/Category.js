const mongoose = require('mongoose');

/**
 * Category Schema — Taxonomy classification for shop merchandise
 * Enforces case-insensitive uniqueness to prevent duplicate categories
 */
const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      trim: true,
      minlength: [2, 'Category name must be at least 2 characters long'],
      maxlength: [60, 'Category name cannot exceed 60 characters'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Category description cannot exceed 300 characters'],
    },
  },
  {
    timestamps: true,
  }
);

// Enforce Case-Insensitive Unique Name Index via collation (strength 2 ignores case)
categorySchema.index(
  { name: 1 },
  { 
    unique: true, 
    collation: { locale: 'en', strength: 2 } 
  }
);

const Category = mongoose.model('Category', categorySchema);

module.exports = Category;
