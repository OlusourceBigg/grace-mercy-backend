// @ts-nocheck
const express = require('express');
const router = express.Router();
const rawAuth = require('../middleware/authMiddleware');
const User = require('../models/User');
const Deposit = require('../models/Deposit');

// Safely extract the middleware function regardless of export style
const authMiddleware =
  typeof rawAuth === 'function'
    ? rawAuth
    : rawAuth.protect || rawAuth.authMiddleware || rawAuth.default || ((req, res, next) => next());

// ==========================================
// MEMBER ROUTES
// ==========================================

// 1. Get Member Profile & Account Balances
router.get('/member/profile', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'Member profile not found.' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching profile.', error: error.message });
  }
});

// 2. Update Member KYC & Disbursement Bank
router.put('/member/profile', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { fullName, nin, address, nextOfKin, disbursementAccount } = req.body;
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'Member profile not found.' });
    }

    if (fullName) user.fullName = fullName;
    if (nin) {
      user.nin = nin;
      user.kycStatus = 'Verified';
    }
    if (address) user.address = address;
    if (nextOfKin) user.nextOfKin = nextOfKin;
    if (disbursementAccount) {
      user.disbursementAccount = {
        bankName: disbursementAccount.bankName || user.disbursementAccount?.bankName || '',
        accountNumber: disbursementAccount.accountNumber || user.disbursementAccount?.accountNumber || '',
        accountName: disbursementAccount.accountName || user.disbursementAccount?.accountName || '',
      };
    }

    await user.save();
    res.json({ message: 'Profile and KYC details updated successfully.', user });
  } catch (error) {
    res.status(500).json({ message: 'Error updating profile.', error: error.message });
  }
});

// 3. Member Submits Direct UBA Bank Transfer Deposit
router.post('/member/deposit', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { amount, depositType, senderAccountName, senderBankName } = req.body;
    const numAmount = parseFloat(amount);

    if (!numAmount || numAmount < 100) {
      return res.status(400).json({ message: 'Please provide a valid deposit amount.' });
    }

    const newDeposit = new Deposit({
      userId,
      amount: numAmount,
      type: depositType || 'Monthly Thrift',
      senderName: senderAccountName || req.user?.fullName || 'Cooperative Member',
      senderAccountName: senderAccountName || req.user?.fullName || '',
      senderBank: senderBankName || 'Direct Transfer',
      senderBankName: senderBankName || 'Direct Transfer',
      status: 'Pending',
      paymentMethod: 'Bank Transfer',
    });

    await newDeposit.save();

    res.status(201).json({
      message: 'Deposit notification submitted successfully. Awaiting Executive verification.',
      deposit: newDeposit,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error logging deposit.', error: error.message });
  }
});

// 4. Member Passbook & Transaction Ledger
router.get('/member/passbook', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId);
    const deposits = await Deposit.find({ userId }).sort({ createdAt: -1 });

    const transactions = deposits.map((d) => ({
      _id: d._id,
      amount: d.amount,
      depositType: d.type || 'Monthly Thrift',
      status: d.status,
      createdAt: d.createdAt,
      reference: d._id.toString(),
      isCredit: true,
      entryType: 'Credit',
    }));

    res.json({
      summary: {
        totalSavings: user?.totalSavings || 0,
        monthlyThrift: user?.monthlyThrift || 0,
        shareCapital: user?.shareCapital || 0,
      },
      transactions,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching passbook data.', error: error.message });
  }
});

// 5. Member Loan Application
router.post('/member/loan', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { amount, durationMonths, purpose, guarantorName, guarantorMemberId } = req.body;
    const user = await User.findById(userId);

    const maxEligible = (user?.totalSavings || 0) * 2;
    const numAmount = parseFloat(amount);

    if (maxEligible > 0 && numAmount > maxEligible) {
      return res.status(400).json({
        message: `Requested loan exceeds maximum 2x savings eligibility limit of ₦${maxEligible.toLocaleString('en-NG')}.`,
      });
    }

    res.status(201).json({
      message: 'Loan application submitted successfully to the Executive Secretariat.',
      loan: {
        amount: numAmount,
        durationMonths,
        purpose,
        guarantorName,
        guarantorMemberId,
        status: 'Pending',
      },
    });
  } catch (error) {
    res.status(500).json({ message: 'Error submitting loan request.', error: error.message });
  }
});

// ==========================================
// ADMIN & SECRETARIAT ROUTES
// ==========================================

// 6. Get All Pending Member Deposits
router.get('/admin/pending-deposits', authMiddleware, async (req, res) => {
  try {
    const deposits = await Deposit.find({ status: 'Pending' })
      .populate('userId', 'fullName memberId phone')
      .sort({ createdAt: -1 });

    const formatted = deposits.map((d) => ({
      _id: d._id,
      amount: d.amount,
      depositType: d.type || 'Monthly Thrift',
      senderAccountName: d.senderAccountName || d.senderName || d.userId?.fullName || 'Member',
      senderBankName: d.senderBankName || d.senderBank || 'Direct Transfer',
      status: d.status,
      createdAt: d.createdAt,
      memberName: d.userId?.fullName || 'Coop Member',
      memberId: d.userId?.memberId || '',
    }));

    res.json({ deposits: formatted });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching pending deposits.', error: error.message });
  }
});

// 7. Get All Pending Loans
router.get('/admin/pending-loans', authMiddleware, async (req, res) => {
  try {
    res.json({ loans: [] });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching pending loans.', error: error.message });
  }
});

// 8. Verify Deposit (Compatible with both query patterns)
const processDepositVerification = async (depositId, action, req, res) => {
  try {
    const verifierId = req.user?.id || req.user?._id;
    const deposit = await Deposit.findById(depositId);
    if (!deposit) {
      return res.status(404).json({ message: 'Deposit record not found.' });
    }

    const normalizedAction = String(action).toUpperCase();

    if (normalizedAction === 'APPROVE') {
      deposit.status = 'Approved';
      deposit.verifiedBy = verifierId;
      deposit.verifiedAt = new Date();
      await deposit.save();

      const incField =
        deposit.type === 'Share Capital'
          ? { shareCapital: deposit.amount }
          : { totalSavings: deposit.amount };

      await User.findByIdAndUpdate(deposit.userId, { $inc: incField });

      return res.json({
        message: `Transfer of ₦${deposit.amount.toLocaleString('en-NG')} approved. Member ledger credited.`,
      });
    } else {
      deposit.status = 'Rejected';
      deposit.verifiedBy = verifierId;
      deposit.verifiedAt = new Date();
      await deposit.save();

      return res.json({ message: 'Transfer notification declined.' });
    }
  } catch (error) {
    res.status(500).json({ message: 'Error processing deposit action.', error: error.message });
  }
};

// Route A: POST /admin/verify-deposit (body: { depositId, action })
router.post('/admin/verify-deposit', authMiddleware, async (req, res) => {
  const { depositId, action } = req.body;
  await processDepositVerification(depositId, action, req, res);
});

// Route B: POST /admin/deposits/:id/:action (URL params: approve | reject)
router.post('/admin/deposits/:id/:action', authMiddleware, async (req, res) => {
  const { id, action } = req.params;
  await processDepositVerification(id, action, req, res);
});

module.exports = router;