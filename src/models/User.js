// @ts-nocheck
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // Optional & sparse so registration without email succeeds
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    password: {
      type: String,
      required: true,
    },
    memberId: {
      type: String,
      unique: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['Member', 'Admin', 'Executive'],
      default: 'Member',
    },
    adminTitle: {
      type: String,
      default: '',
    },
    // Cooperative Account Ledger Balances
    totalSavings: {
      type: Number,
      default: 0,
    },
    monthlyThrift: {
      type: Number,
      default: 10000,
    },
    shareCapital: {
      type: Number,
      default: 0,
    },
    // KYC Verification Records
    kycStatus: {
      type: String,
      enum: ['Pending', 'Verified', 'Rejected'],
      default: 'Pending',
    },
    nin: {
      type: String,
      default: '',
      trim: true,
    },
    address: {
      type: String,
      default: '',
      trim: true,
    },
    nextOfKin: {
      type: String,
      default: '',
      trim: true,
    },
    // Payout / Disbursement Settlement Account
    disbursementAccount: {
      bankName: { type: String, default: '' },
      accountNumber: { type: String, default: '' },
      accountName: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

// Auto-generate official Member ID before initial creation
UserSchema.pre('validate', async function (next) {
  if (!this.memberId) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    this.memberId = `GM-2026-${randomSuffix}`;
  }
  next();
});

// Protect password hashing: only re-hash when password field is modified
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

// Password comparison helper method
UserSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', UserSchema);