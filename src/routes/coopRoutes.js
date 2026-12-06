// @ts-nocheck
const express = require('express');
const router = express.Router();

// Safe import handling for both object and function export patterns
const authImport = require('../middleware/authMiddleware');
const authMiddleware = typeof authImport === 'function' 
  ? authImport 
  : (authImport.authMiddleware || authImport.protect || authImport.verifyToken);

const User = require('../models/User');
const Deposit = require('../models/Deposit');

// GET /api/coop/summary - Member financial summary
router.get('/summary', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User record not found.' });
    }

    res.json({
      totalSavings: user.totalSavings || 0,
      monthlyThrift: user.monthlyThrift || 0,
      shareCapital: user.shareCapital || 0,
      kycStatus: user.kycStatus || 'Pending',
      memberId: user.memberId,
      fullName: user.fullName,
      role: user.role,
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch account summary.', error: error.message });
  }
});

// GET /api/coop/deposits - Member personal deposits list
router.get('/deposits', authMiddleware, async (req, res) => {
  try {
    const deposits = await Deposit.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.json(deposits);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch deposits.', error: error.message });
  }
});

// POST /api/coop/deposits/direct-transfer - Member logs direct bank transfer
router.post('/deposits/direct-transfer', authMiddleware, async (req, res) => {
  try {
    const { amount, depositType, reference, senderName, senderBank } = req.body;

    const numAmount = parseFloat(amount);
    if (!numAmount || numAmount < 100) {
      return res.status(400).json({ message: 'Deposit amount must be at least ₦100.' });
    }

    if (!senderName || !senderName.trim()) {
      return res.status(400).json({ message: 'Sender account name is required for verification.' });
    }

    const existingRef = await Deposit.findOne({ reference });
    if (existingRef) {
      return res.status(400).json({ message: 'Duplicate transaction reference detected.' });
    }

    const deposit = new Deposit({
      userId: req.user.id,
      amount: numAmount,
      type: depositType || 'Monthly Thrift',
      method: 'DIRECT_TRANSFER',
      reference: reference || `GM-TRF-${Math.floor(100000 + Math.random() * 900000)}`,
      senderName: senderName.trim(),
      senderBank: senderBank ? senderBank.trim() : 'Bank Transfer',
      status: 'Pending',
    });

    await deposit.save();

    res.status(201).json({
      message: 'Bank transfer recorded successfully. Awaiting Executive verification.',
      deposit,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error submitting transfer notice.', error: error.message });
  }
});

// GET /api/coop/profile - Member KYC Profile
router.get('/profile', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Failed to load profile.', error: error.message });
  }
});

// PUT /api/coop/profile - Update Member KYC & Bank Records
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    const { nin, residentialAddress, nextOfKin, disbursementAccount } = req.body;

    const updated = await User.findByIdAndUpdate(
      req.user.id,
      {
        nin,
        residentialAddress,
        nextOfKin,
        disbursementAccount,
      },
      { new: true }
    ).select('-password');

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Failed to update KYC profile.', error: error.message });
  }
});

// ==========================================
// EXECUTIVE & ADMIN VERIFICATION ENDPOINTS
// ==========================================

// GET /api/coop/admin/pending-deposits - Fetch all pending bank transfers
router.get('/admin/pending-deposits', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'Executive') {
      return res.status(403).json({ message: 'Access denied: Executive credentials required.' });
    }

    const pending = await Deposit.find({ status: 'Pending' })
      .populate('userId', 'fullName memberId phone')
      .sort({ createdAt: -1 });

    res.json(pending);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch pending deposits.', error: error.message });
  }
});

// POST /api/coop/admin/verify-deposit - Executive approves or rejects transfer
router.post('/admin/verify-deposit', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'Executive') {
      return res.status(403).json({ message: 'Access denied: Executive credentials required.' });
    }

    const { depositId, action } = req.body; // action: 'APPROVE' or 'REJECT'
    const deposit = await Deposit.findById(depositId);

    if (!deposit || deposit.status !== 'Pending') {
      return res.status(404).json({ message: 'Pending deposit record not found or already treated.' });
    }

    if (action === 'APPROVE') {
      deposit.status = 'Approved';
      deposit.verifiedBy = req.user.id;
      deposit.verifiedAt = new Date();
      await deposit.save();

      const incField =
        deposit.type === 'Share Capital' ? { shareCapital: deposit.amount } : { totalSavings: deposit.amount };

      await User.findByIdAndUpdate(deposit.userId, { $inc: incField });

      return res.json({
        message: `Transfer of ₦${deposit.amount.toLocaleString()} approved. Member ledger credited.`,
      });
    } else {
      deposit.status = 'Rejected';
      deposit.verifiedBy = req.user.id;
      deposit.verifiedAt = new Date();
      await deposit.save();

      return res.json({ message: 'Transfer notification declined.' });
    }
  } catch (error) {
    res.status(500).json({ message: 'Error processing deposit action.', error: error.message });
  }
});

module.exports = router;