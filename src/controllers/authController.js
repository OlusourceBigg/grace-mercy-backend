// @ts-nocheck
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const generateToken = (user) => {
  const secret = process.env.JWT_SECRET || 'grace_mercy_coop_secret_2026';
  return jwt.sign(
    {
      id: user._id,
      memberId: user.memberId,
      role: user.role,
    },
    secret,
    { expiresIn: '30d' }
  );
};

// Normalize Nigerian phone numbers into local 11-digit format (e.g., 07055877000)
const normalizePhone = (rawPhone) => {
  if (!rawPhone) return '';
  let digits = String(rawPhone).replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) {
    digits = '0' + digits.slice(3);
  }
  return digits;
};

// Build possible phone format variants for reliable database lookup
const getPhoneVariants = (rawInput) => {
  const trimmed = String(rawInput || '').trim();
  const normalized = normalizePhone(trimmed);
  const variants = new Set([trimmed]);

  if (normalized) {
    variants.add(normalized);
    if (normalized.startsWith('0') && normalized.length === 11) {
      const intl = '234' + normalized.slice(1);
      variants.add(intl);
      variants.add('+' + intl);
    }
  }
  return Array.from(variants);
};

const formatUserResponse = (user) => ({
  id: user._id,
  _id: user._id,
  fullName: user.fullName,
  name: user.fullName,
  email: user.email || '',
  phone: user.phone,
  memberId: user.memberId,
  role: user.role,
  adminTitle: user.adminTitle || '',
  totalSavings: user.totalSavings || 0,
  monthlyThrift: user.monthlyThrift || 0,
  shareCapital: user.shareCapital || 0,
  address: user.address || '',
  nin: user.nin || '',
  nextOfKin: user.nextOfKin || '',
  disbursementAccount: user.disbursementAccount || {
    bankName: '',
    accountNumber: '',
    accountName: '',
  },
  bankDetails: user.disbursementAccount || {},
  kycStatus: user.kycStatus || 'Pending',
});

// ==========================================
// 1. REGISTER NEW COOPERATIVE MEMBER
// ==========================================
exports.register = async (req, res) => {
  try {
    const { fullName, name, phone, email, password, monthlyThrift } = req.body;
    const resolvedName = (fullName || name || '').trim();
    const normalizedPhone = normalizePhone(phone);

    if (!resolvedName || !normalizedPhone || !password) {
      return res.status(400).json({
        message: 'Full name, phone number, and password are required.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        message: 'Password must be at least 6 characters long.',
      });
    }

    // Check if phone number is already registered under any Nigerian format variant
    const phoneVariants = getPhoneVariants(phone);
    const existingUser = await User.findOne({ phone: { $in: phoneVariants } });

    if (existingUser) {
      return res.status(400).json({
        message: `Phone number ${normalizedPhone} is already registered (Member ID: ${existingUser.memberId}). Please sign in instead.`,
      });
    }

    const newUser = new User({
      fullName: resolvedName,
      phone: normalizedPhone,
      email: email ? String(email).trim().toLowerCase() : '',
      password: String(password).trim(),
      monthlyThrift: Number(monthlyThrift) || 10000,
      role: 'Member',
    });

    await newUser.save();

    const token = generateToken(newUser);

    return res.status(201).json({
      message: 'Cooperative account created successfully.',
      token,
      user: formatUserResponse(newUser),
    });
  } catch (error) {
    console.error('Register error:', error);
    if (error.code === 11000) {
      return res.status(400).json({
        message: 'An account with these details already exists. Please log in.',
      });
    }
    return res.status(500).json({
      message: 'Registration failed on server.',
      error: error.message,
    });
  }
};

// ==========================================
// 2. LOGIN WITH MEMBER ID OR PHONE NUMBER
// ==========================================
exports.login = async (req, res) => {
  try {
    const { identifier, phone, memberId, email, password } = req.body;
    const rawLogin = String(identifier || phone || memberId || email || '').trim();

    if (!rawLogin || !password) {
      return res.status(400).json({
        message: 'Please enter your Member ID or phone number and password.',
      });
    }

    const phoneVariants = getPhoneVariants(rawLogin);
    const escapedLogin = rawLogin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const user = await User.findOne({
      $or: [
        { phone: { $in: phoneVariants } },
        { memberId: { $regex: new RegExp(`^${escapedLogin}$`, 'i') } },
        { email: rawLogin.toLowerCase() },
      ],
    });

    if (!user) {
      return res.status(401).json({
        message: 'Account not found. Check your Member ID or phone number.',
      });
    }

    const isMatch = await bcrypt.compare(String(password).trim(), user.password);
    if (!isMatch) {
      return res.status(401).json({
        message: 'Incorrect password. Please try again.',
      });
    }

    const token = generateToken(user);

    return res.json({
      message: 'Login successful.',
      token,
      user: formatUserResponse(user),
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({
      message: 'Authentication error on server.',
      error: error.message,
    });
  }
};

// ==========================================
// 3. GET CURRENT AUTHENTICATED USER
// ==========================================
exports.getMe = async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }
    return res.json(formatUserResponse(user));
  } catch (error) {
    return res.status(500).json({ message: 'Error fetching user profile.' });
  }
};

// ==========================================
// 4. UPDATE KYC & BANK DETAILS
// ==========================================
exports.updateKyc = async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { address, nin, nextOfKin, bankDetails, disbursementAccount } = req.body;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'Member account not found.' });
    }

    if (address !== undefined) user.address = address;
    if (nextOfKin !== undefined) user.nextOfKin = nextOfKin;
    if (nin !== undefined && String(nin).trim()) {
      user.nin = String(nin).trim();
      user.kycStatus = 'Verified';
    }

    const bankSource = disbursementAccount || bankDetails;
    if (bankSource) {
      user.disbursementAccount = {
        bankName: bankSource.bankName || user.disbursementAccount?.bankName || '',
        accountNumber: bankSource.accountNumber || user.disbursementAccount?.accountNumber || '',
        accountName: bankSource.accountName || user.disbursementAccount?.accountName || '',
      };
    }

    await user.save();

    return res.json({
      message: 'KYC information saved successfully.',
      user: formatUserResponse(user),
    });
  } catch (error) {
    console.error('KYC update error:', error);
    return res.status(500).json({ message: 'Failed to update KYC information.' });
  }
};