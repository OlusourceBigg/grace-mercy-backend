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
    },
    type: {
      type: String,
      enum: ['Monthly Thrift', 'Share Capital', 'Voluntary Savings'],
      default: 'Monthly Thrift',
    },
    method: {
      type: String,
      enum: ['DIRECT_TRANSFER', 'CASH_SECRETARIAT'],
      default: 'DIRECT_TRANSFER',
    },
    reference: {
      type: String,
      required: true,
      unique: true,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
    },
    senderBank: {
      type: String,
      default: 'Bank Transfer',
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

module.exports = mongoose.model('Deposit', DepositSchema);