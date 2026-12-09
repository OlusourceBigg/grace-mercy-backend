// @ts-nocheck
const mongoose = require('mongoose');

const DepositSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 100,
    },
    type: {
      type: String,
      default: 'Monthly Thrift',
      trim: true,
    },
    paymentMethod: {
      type: String,
      default: 'Bank Transfer',
      trim: true,
    },
    senderName: {
      type: String,
      default: 'Cooperative Member',
      trim: true,
    },
    senderAccountName: {
      type: String,
      default: '',
      trim: true,
    },
    senderBank: {
      type: String,
      default: 'Bank Transfer',
      trim: true,
    },
    senderBankName: {
      type: String,
      default: 'Direct Transfer',
      trim: true,
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected'],
      default: 'Pending',
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verifiedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

// Sync alias fields automatically before validation/saving
DepositSchema.pre('validate', function (next) {
  if (!this.senderName && this.senderAccountName) {
    this.senderName = this.senderAccountName;
  }
  if (!this.senderAccountName && this.senderName) {
    this.senderAccountName = this.senderName;
  }
  if (!this.senderBank && this.senderBankName) {
    this.senderBank = this.senderBankName;
  }
  if (!this.senderBankName && this.senderBank) {
    this.senderBankName = this.senderBank;
  }
  next();
});

module.exports = mongoose.model('Deposit', DepositSchema);