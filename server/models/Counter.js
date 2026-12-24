const mongoose = require('mongoose');

/**
 * Counter Schema — Atomic sequence generator for race-free invoice numbering
 */
const counterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    seq: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    versionKey: false,
  }
);

const Counter = mongoose.model('Counter', counterSchema);

module.exports = Counter;
