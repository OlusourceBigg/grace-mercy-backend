// @ts-nocheck
const User = require('../models/User');
const Deposit = require('../models/Deposit');

const formatMemberProfile = (user) => ({
  id: user._id,
  _id: user._id,
  fullName: user.fullName,
  email: user.email || '',
  phone: user.phone,
  memberId: user.memberId,
  monthlyThrift: Number(user.monthlyThrift) || 10000,
  role: user.role || 'Member',
  kycStatus: user.kycStatus || 'Pending',
  nin: user.nin || '',
  address: user.address || '',
  nextOfKin: user.nextOfKin || '',
  disbursementAccount: user.disbursementAccount || {
    bankName: '',
    accountNumber: '',
    accountName: '',
  },
  totalSavings: Number(user.totalSavings) || 0,
  createdAt: user.createdAt,
});

exports.getSummary = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'Member account not found.' });
    }

    const deposits = await Deposit.find({ user: req.user.id });

    const totalSavings = deposits.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
    const monthlyThrift = deposits
      .filter((d) => (d.type || d.depositType) === 'Monthly Thrift')
      .reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
    const shareCapital = deposits
      .filter((d) => (d.type || d.depositType) === 'Share Capital')
      .reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

    return res.json({
      totalSavings,
      monthlyThrift,
      shareCapital,
      kycStatus: user.kycStatus || 'Pending',
    });
  } catch (error) {
    console.error('Summary Error:', error);
    return res.status(500).json({ message: 'Failed to retrieve account summary.' });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'Member account not found.' });
    }

    const deposits = await Deposit.find({ user: req.user.id });
    const computedSavings = deposits.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

    const profile = formatMemberProfile(user);
    if (computedSavings > profile.totalSavings) {
      profile.totalSavings = computedSavings;
    }

    return res.json(profile);
  } catch (error) {
    console.error('Get Profile Error:', error);
    return res.status(500).json({ message: 'Failed to retrieve member profile.' });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'Member account not found.' });
    }

    const {
      fullName,
      nin,
      address,
      nextOfKin,
      disbursementAccount,
      kycStatus,
    } = req.body;

    if (nin !== undefined) {
      const cleanNin = String(nin).trim();
      if (cleanNin && !/^\d{11}$/.test(cleanNin)) {
        return res.status(400).json({
          message: 'National Identification Number (NIN) must be exactly 11 digits.',
        });
      }
      user.nin = cleanNin;
    }

    if (fullName !== undefined && String(fullName).trim()) {
      user.fullName = String(fullName).trim();
    }
    if (address !== undefined) {
      user.address = String(address).trim();
    }
    if (nextOfKin !== undefined) {
      user.nextOfKin = String(nextOfKin).trim();
    }
    if (disbursementAccount && typeof disbursementAccount === 'object') {
      user.disbursementAccount = {
        bankName: String(disbursementAccount.bankName || '').trim(),
        accountNumber: String(disbursementAccount.accountNumber || '').trim(),
        accountName: String(disbursementAccount.accountName || user.fullName || '').trim(),
      };
    }

    const hasCompleteKyc =
      /^\d{11}$/.test(String(user.nin || '').trim()) &&
      String(user.address || '').trim().length > 0 &&
      String(user.nextOfKin || '').trim().length > 0 &&
      String(user.disbursementAccount?.bankName || '').trim().length > 0 &&
      String(user.disbursementAccount?.accountNumber || '').trim().length >= 10;

    if (hasCompleteKyc) {
      user.kycStatus = user.kycStatus === 'Verified' ? 'Verified' : kycStatus || 'Submitted';
    } else if (kycStatus && user.kycStatus !== 'Verified') {
      user.kycStatus = kycStatus;
    }

    await user.save();

    const updated = formatMemberProfile(user);
    return res.json({
      message: hasCompleteKyc
        ? 'KYC details saved and E-Membership Card activated.'
        : 'Profile details updated.',
      user: updated,
      ...updated,
    });
  } catch (error) {
    console.error('Update Profile Error:', error);
    return res.status(500).json({ message: 'Failed to update member profile and KYC.' });
  }
};

exports.createDeposit = async (req, res) => {
  try {
    const {
      type,
      depositType,
      amount,
      reference,
      senderAccountName,
      senderBankName,
    } = req.body;

    const numericAmount = Number(amount);
    if (!numericAmount || numericAmount <= 0) {
      return res.status(400).json({ message: 'Valid deposit amount is required.' });
    }

    const category = type || depositType || 'Monthly Thrift';
    const depositRef = reference || `GM-DEP-${Date.now().toString().slice(-6)}`;

    const deposit = await Deposit.create({
      user: req.user.id,
      type: category,
      depositType: category,
      amount: numericAmount,
      reference: depositRef,
      senderAccountName: senderAccountName ? String(senderAccountName).trim() : '',
      senderBankName: senderBankName ? String(senderBankName).trim() : '',
      status: 'Pending Verification',
    });

    return res.status(201).json({
      message: 'Deposit notification logged successfully.',
      deposit,
    });
  } catch (error) {
    console.error('Create Deposit Error:', error);
    return res.status(500).json({ message: 'Failed to log deposit.' });
  }
};