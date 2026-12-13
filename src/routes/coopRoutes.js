// @ts-nocheck
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const router = express.Router();
const rawAuth = require('../middleware/authMiddleware');
const User = require('../models/User');
const Deposit = require('../models/Deposit');

let Loan = null;
try {
  Loan = require('../models/Loan');
} catch {
  Loan = null;
}

const getLoansCollection = () => mongoose.connection.collection('loans');

const toObjectId = (id) => {
  try {
    return new mongoose.Types.ObjectId(id);
  } catch {
    return id;
  }
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Safely extract middleware functions regardless of export style
const authMiddleware =
  typeof rawAuth === 'function'
    ? rawAuth
    : rawAuth.protect || rawAuth.authMiddleware || rawAuth.default || ((req, res, next) => next());

const adminOnly =
  typeof rawAuth?.adminOnly === 'function'
    ? rawAuth.adminOnly
    : (req, res, next) => {
        if (req.user && (req.user.role === 'Admin' || req.user.role === 'Executive')) {
          return next();
        }
        return res.status(403).json({ message: 'Executive or Admin access required.' });
      };

const formatAdminDeposit = (d) => ({
  _id: d._id,
  amount: d.amount,
  depositType: d.type || 'Monthly Thrift',
  senderAccountName: d.senderAccountName || d.senderName || d.userId?.fullName || 'Member',
  senderBankName: d.senderBankName || d.senderBank || 'Direct Transfer',
  reference: d.reference || d._id.toString(),
  status: d.status,
  reviewNote: d.reviewNote || '',
  verifiedBy: d.verifiedBy || null,
  verifiedAt: d.verifiedAt || null,
  createdAt: d.createdAt,
  member: d.userId || null,
  memberName: d.userId?.fullName || 'Coop Member',
  memberId: d.userId?.memberId || '',
});

// ==========================================
// MEMBER ROUTES
// ==========================================

// 0. Reset Passcode (verified via Phone / Member ID + 11-digit NIN)
router.post('/member/reset-passcode', async (req, res) => {
  try {
    const { identifier, memberId, nin, newPassword } = req.body;
    const cleanId = String(identifier || '').trim();
    const cleanMemberId = String(memberId || '').trim();
    const cleanNin = String(nin || '').trim();
    const cleanPass = String(newPassword || '').trim();

    if (!cleanId || !/^\d{11}$/.test(cleanNin) || cleanPass.length < 6) {
      return res.status(400).json({
        message: 'Provide your phone number, 11-digit NIN, and a new passcode (min 6 characters).',
      });
    }

    const query = {
      $or: [{ phone: cleanId }, { memberId: cleanId }],
      nin: cleanNin,
    };
    if (cleanMemberId) {
      query.memberId = new RegExp(`^${escapeRegex(cleanMemberId)}$`, 'i');
    }

    const user = await User.findOne(query);
    if (!user) {
      return res.status(404).json({
        message: 'No member matched those verification details. Check your phone, Member ID, and NIN.',
      });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(cleanPass, salt);
    await user.save();

    return res.json({
      message: 'Passcode updated successfully. You can now sign in with your new passcode.',
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error resetting passcode.', error: error.message });
  }
});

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
      // Leave pending for Executive approval unless already verified
      if (user.kycStatus !== 'Verified' && user.kycStatus !== 'Approved') {
        user.kycStatus = 'Pending';
      }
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
    res.json({ message: 'Profile and KYC details submitted for Executive review.', user });
  } catch (error) {
    res.status(500).json({ message: 'Error updating profile.', error: error.message });
  }
});

// 3. Member Submits Direct UBA Bank Transfer Deposit
router.post('/member/deposit', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { amount, depositType, senderAccountName, senderBankName, reference } = req.body;
    const numAmount = parseFloat(amount);

    if (!numAmount || numAmount < 100) {
      return res.status(400).json({ message: 'Please provide a valid deposit amount.' });
    }

    const cleanRef =
      typeof reference === 'string' && reference.trim()
        ? reference.trim()
        : `GM-DEP-${Date.now().toString().slice(-8)}`;

    const newDeposit = new Deposit({
      userId,
      amount: numAmount,
      type: depositType || 'Monthly Thrift',
      senderName: senderAccountName || req.user?.fullName || 'Cooperative Member',
      senderAccountName: senderAccountName || req.user?.fullName || '',
      senderBank: senderBankName || 'Direct Transfer',
      senderBankName: senderBankName || 'Direct Transfer',
      reference: cleanRef,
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
      reference: d.reference || d._id.toString(),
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

// 5. Member Loan Application (persisted to MongoDB)
router.post('/member/loan', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { amount, durationMonths, purpose, guarantorName, guarantorMemberId } = req.body;
    const user = await User.findById(userId);

    const maxEligible = (user?.totalSavings || 0) * 2;
    const numAmount = parseFloat(amount);

    if (!numAmount || numAmount < 5000) {
      return res.status(400).json({ message: 'Minimum cooperative loan application is ₦5,000.' });
    }

    if (maxEligible > 0 && numAmount > maxEligible) {
      return res.status(400).json({
        message: `Requested loan exceeds maximum 2x savings eligibility limit of ₦${maxEligible.toLocaleString('en-NG')}.`,
      });
    }

    const now = new Date();
    const doc = {
      member: user?._id || toObjectId(userId),
      userId: user?._id || toObjectId(userId),
      memberName: user?.fullName || 'Coop Member',
      memberId: user?.memberId || '',
      amount: numAmount,
      durationMonths: Number(durationMonths) || 6,
      purpose: (purpose || '').trim(),
      guarantorName: (guarantorName || '').trim(),
      guarantorMemberId: (guarantorMemberId || '').trim(),
      status: 'Pending',
      createdAt: now,
      updatedAt: now,
    };

    const insertRes = await getLoansCollection().insertOne(doc);
    const savedLoan = { _id: insertRes.insertedId, ...doc };

    res.status(201).json({
      message: 'Loan application submitted successfully to the Executive Secretariat.',
      loan: savedLoan,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error submitting loan request.', error: error.message });
  }
});

// ==========================================
// ADMIN & SECRETARIAT ROUTES
// ==========================================

// 6a. Get All Pending Member Deposits
router.get('/admin/pending-deposits', authMiddleware, adminOnly, async (req, res) => {
  try {
    const deposits = await Deposit.find({ status: 'Pending' })
      .populate('userId', 'fullName memberId phone')
      .sort({ createdAt: -1 });

    res.json({ deposits: deposits.map(formatAdminDeposit) });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching pending deposits.', error: error.message });
  }
});

// 6b. Full Executive Payment History & Filters (All / Pending / Approved / Rejected)
router.get('/admin/deposits', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { status, category, search, from, to, page = 1, limit = 30 } = req.query;
    const query = {};

    if (status && ['Pending', 'Approved', 'Rejected'].includes(status)) {
      query.status = status;
    }
    if (category) {
      query.type = category;
    }
    if (from || to) {
      query.createdAt = {};
      if (from) query.createdAt.$gte = new Date(from);
      if (to) query.createdAt.$lte = new Date(`${to}T23:59:59.999Z`);
    }
    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      const matchedUsers = await User.find({
        $or: [{ fullName: rx }, { memberId: rx }, { phone: rx }],
      }).select('_id');
      query.$or = [
        { userId: { $in: matchedUsers.map((u) => u._id) } },
        { senderAccountName: rx },
        { senderName: rx },
        { senderBankName: rx },
        { senderBank: rx },
        { reference: rx },
      ];
    }

    const safePage = Math.max(Number(page) || 1, 1);
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const skip = (safePage - 1) * safeLimit;

    const [rows, total, summaryAgg] = await Promise.all([
      Deposit.find(query)
        .populate('userId', 'fullName memberId phone')
        .populate('verifiedBy', 'fullName memberId role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit),
      Deposit.countDocuments(query),
      Deposit.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ]),
    ]);

    const summary = {
      pendingCount: 0,
      pendingAmount: 0,
      approvedCount: 0,
      approvedAmount: 0,
      rejectedCount: 0,
      rejectedAmount: 0,
    };
    summaryAgg.forEach((bucket) => {
      if (bucket._id === 'Pending') {
        summary.pendingCount = bucket.count;
        summary.pendingAmount = bucket.amount;
      } else if (bucket._id === 'Approved') {
        summary.approvedCount = bucket.count;
        summary.approvedAmount = bucket.amount;
      } else if (bucket._id === 'Rejected') {
        summary.rejectedCount = bucket.count;
        summary.rejectedAmount = bucket.amount;
      }
    });

    res.json({
      deposits: rows.map(formatAdminDeposit),
      total,
      page: safePage,
      summary,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching deposit history.', error: error.message });
  }
});

// 6c. Single Member Payment History for Executives
router.get('/admin/members/:memberId/deposits', authMiddleware, adminOnly, async (req, res) => {
  try {
    const member = await User.findOne({ memberId: req.params.memberId }).select('-password');
    if (!member) {
      return res.status(404).json({ message: 'Member not found.' });
    }

    const deposits = await Deposit.find({ userId: member._id })
      .populate('verifiedBy', 'fullName memberId role')
      .sort({ createdAt: -1 });

    res.json({
      member,
      deposits: deposits.map(formatAdminDeposit),
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching member ledger.', error: error.message });
  }
});

// 6d. Executive Directory of All Signed-Up Members & KYC Status
router.get('/admin/members', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { kycStatus, search, limit = 60 } = req.query;
    const query = {};

    if (kycStatus && kycStatus !== 'All') {
      if (kycStatus === 'Pending') {
        query.kycStatus = { $in: ['Pending', 'Submitted', null, ''] };
      } else if (kycStatus === 'Verified') {
        query.kycStatus = { $in: ['Verified', 'Approved'] };
      } else {
        query.kycStatus = kycStatus;
      }
    }

    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      query.$or = [{ fullName: rx }, { memberId: rx }, { phone: rx }, { nin: rx }];
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 60, 1), 150);
    const [members, allUsers] = await Promise.all([
      User.find(query).select('-password').sort({ createdAt: -1 }).limit(safeLimit),
      User.find({}).select('kycStatus'),
    ]);

    const kycSummary = { total: allUsers.length, pending: 0, verified: 0, rejected: 0 };
    allUsers.forEach((u) => {
      const s = u.kycStatus || 'Pending';
      if (s === 'Verified' || s === 'Approved') kycSummary.verified += 1;
      else if (s === 'Rejected') kycSummary.rejected += 1;
      else kycSummary.pending += 1;
    });

    res.json({ members, kycSummary });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching members.', error: error.message });
  }
});

// 6e. Approve or Reject Member KYC
router.post('/admin/members/:id/kyc', authMiddleware, adminOnly, async (req, res) => {
  try {
    const verifierId = req.user?.id || req.user?._id;
    const normalized = String(req.body?.action || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalized)) {
      return res.status(400).json({ message: "Action must be 'approve' or 'reject'." });
    }

    const nextKyc = normalized === 'APPROVE' ? 'Verified' : 'Rejected';
    const updateSet = {
      kycStatus: nextKyc,
      kycVerifiedBy: verifierId,
      kycVerifiedAt: new Date(),
    };
    if (typeof req.body?.reviewNote === 'string' && req.body.reviewNote.trim()) {
      updateSet.kycReviewNote = req.body.reviewNote.trim();
    }

    const updated = await mongoose.connection
      .collection('users')
      .findOneAndUpdate(
        { _id: toObjectId(req.params.id) },
        { $set: updateSet },
        { returnDocument: 'after', projection: { password: 0 } }
      );

    const memberDoc = updated?.value || updated;
    if (!memberDoc) {
      return res.status(404).json({ message: 'Member account not found.' });
    }

    res.json({
      message:
        nextKyc === 'Verified'
          ? `KYC approved for ${memberDoc.fullName}.`
          : `KYC rejected for ${memberDoc.fullName}.`,
      member: memberDoc,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error updating member KYC.', error: error.message });
  }
});

// 7a. Get Pending (or Filtered) Loans for Executives
router.get('/admin/pending-loans', authMiddleware, adminOnly, async (req, res) => {
  try {
    const statusFilter = req.query.status || 'Pending';
    const filter = statusFilter === 'All' ? {} : { status: statusFilter };

    let rows = [];
    if (Loan) {
      rows = await Loan.find(filter)
        .populate('member', 'fullName memberId phone')
        .sort({ createdAt: -1 })
        .limit(60)
        .lean();
    } else {
      rows = await getLoansCollection().find(filter).sort({ createdAt: -1 }).limit(60).toArray();
    }

    res.json({ loans: rows });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching loans.', error: error.message });
  }
});

// 7b. Approve or Reject Loan Application (Atomic status guard)
router.post('/admin/loans/:id/:action', authMiddleware, adminOnly, async (req, res) => {
  try {
    const verifierId = req.user?.id || req.user?._id;
    const normalized = String(req.params.action || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalized)) {
      return res.status(400).json({ message: "Action must be 'approve' or 'reject'." });
    }

    const nextStatus = normalized === 'APPROVE' ? 'Approved' : 'Rejected';
    const updateSet = {
      status: nextStatus,
      approvedBy: toObjectId(verifierId),
      reviewedAt: new Date(),
      updatedAt: new Date(),
    };
    if (typeof req.body?.reviewNote === 'string' && req.body.reviewNote.trim()) {
      updateSet.reviewNote = req.body.reviewNote.trim();
    }

    const result = await getLoansCollection().findOneAndUpdate(
      { _id: toObjectId(req.params.id), status: 'Pending' },
      { $set: updateSet },
      { returnDocument: 'after' }
    );

    const loanDoc = result?.value || result;
    if (!loanDoc) {
      return res.status(409).json({
        message: 'Loan application not found or has already been reviewed.',
      });
    }

    res.json({
      message:
        nextStatus === 'Approved'
          ? `Loan of ₦${Number(loanDoc.amount || 0).toLocaleString('en-NG')} approved.`
          : 'Loan application declined.',
      loan: loanDoc,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error processing loan decision.', error: error.message });
  }
});

// 8. Verify Deposit (Atomic status guard prevents double-crediting)
const processDepositVerification = async (depositId, action, req, res) => {
  try {
    const verifierId = req.user?.id || req.user?._id;
    const normalizedAction = String(action || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalizedAction)) {
      return res.status(400).json({ message: "Action must be 'approve' or 'reject'." });
    }

    const nextStatus = normalizedAction === 'APPROVE' ? 'Approved' : 'Rejected';
    const updateFields = {
      status: nextStatus,
      verifiedBy: verifierId,
      verifiedAt: new Date(),
    };
    if (typeof req.body?.reviewNote === 'string' && req.body.reviewNote.trim()) {
      updateFields.reviewNote = req.body.reviewNote.trim();
    }

    const deposit = await Deposit.findOneAndUpdate(
      { _id: depositId, status: 'Pending' },
      { $set: updateFields },
      { new: true }
    );

    if (!deposit) {
      return res.status(409).json({
        message: 'Deposit record not found or has already been reviewed.',
      });
    }

    if (nextStatus === 'Approved') {
      const incField =
        deposit.type === 'Share Capital'
          ? { shareCapital: deposit.amount }
          : { totalSavings: deposit.amount };

      await User.findByIdAndUpdate(deposit.userId, { $inc: incField });

      return res.json({
        message: `Transfer of ₦${deposit.amount.toLocaleString('en-NG')} approved. Member ledger credited.`,
        deposit,
      });
    }

    return res.json({
      message: 'Transfer notification declined.',
      deposit,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error processing deposit action.', error: error.message });
  }
};

// Route A: POST /admin/verify-deposit (body: { depositId, action, reviewNote? })
router.post('/admin/verify-deposit', authMiddleware, adminOnly, async (req, res) => {
  const { depositId, action } = req.body;
  await processDepositVerification(depositId, action, req, res);
});

// Route B: POST /admin/deposits/:id/:action (URL params: approve | reject)
router.post('/admin/deposits/:id/:action', authMiddleware, adminOnly, async (req, res) => {
  const { id, action } = req.params;
  await processDepositVerification(id, action, req, res);
});

module.exports = router;