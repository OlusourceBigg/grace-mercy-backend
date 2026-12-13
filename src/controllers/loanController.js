// @ts-nocheck
const Loan = require('../models/Loan');
const User = require('../models/User');

const getAuthUserId = (req) =>
  req.user?._id || req.user?.id || req.member?._id || req.member?.id;

const checkEligibility = async (req, res) => {
  try {
    const userId = getAuthUserId(req);
    const member = await User.findById(userId);
    if (!member) {
      return res.status(404).json({ message: 'Member profile not found.' });
    }

    const totalSavings = Number(member.totalSavings || 0);
    const maxLoan = totalSavings * 2;

    return res.json({
      totalSavings,
      maxLoanAmount: maxLoan,
    });
  } catch (error) {
    return res.status(500).json({
      message: 'Failed to check loan eligibility.',
      error: error.message,
    });
  }
};

const applyLoan = async (req, res) => {
  try {
    const { amount, durationMonths, purpose } = req.body;
    const userId = getAuthUserId(req);
    const member = await User.findById(userId);
    if (!member) {
      return res.status(404).json({ message: 'Member profile not found.' });
    }

    const totalSavings = Number(member.totalSavings || 0);
    const maxEligible = totalSavings * 2;
    if (amount > maxEligible && maxEligible > 0) {
      return res.status(400).json({
        message: `Requested amount exceeds eligible limit of NGN ${maxEligible}`,
      });
    }

    const loan = await Loan.create({
      user: member._id,
      member: member._id,
      amount: Number(amount),
      durationMonths: Number(durationMonths || 6),
      purpose: purpose || '',
      status: 'Pending',
    });

    return res.status(201).json({
      message: 'Loan application submitted successfully.',
      loan,
    });
  } catch (error) {
    return res.status(500).json({
      message: 'Failed to submit loan application.',
      error: error.message,
    });
  }
};

const getMyLoans = async (req, res) => {
  try {
    const userId = getAuthUserId(req);
    const loans = await Loan.find({
      $or: [{ user: userId }, { member: userId }],
    }).sort({ createdAt: -1 });

    return res.json(loans);
  } catch (error) {
    return res.status(500).json({
      message: 'Failed to fetch loans.',
      error: error.message,
    });
  }
};

module.exports = {
  checkEligibility,
  applyLoan,
  getMyLoans,
};