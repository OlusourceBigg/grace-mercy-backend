// @ts-nocheck
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { sendWhatsAppNotification } = require('../services/termii');

const generateToken = (user) =>
  jwt.sign(
    { id: user._id, role: user.role, memberId: user.memberId },
    process.env.JWT_SECRET || 'grace_mercy_dev_secret',
    { expiresIn: '30d' }
  );

const normalizePhone = (rawPhone = '') => {
  const digits = String(rawPhone).replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  return digits;
};

const formatUserResponse = (user) => ({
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

exports.register = async (req, res) => {
  try {
    const { fullName, email, phone, password, monthlyThrift } = req.body;

    if (!fullName || !phone || !password) {
      return res.status(400).json({
        message: 'Full name, phone number, and password are required.',
      });
    }

    const cleanPhone = normalizePhone(phone);
    const cleanEmail = email ? String(email).trim().toLowerCase() : undefined;

    const duplicateChecks = [{ phone: cleanPhone }, { phone: String(phone).trim() }];
    if (cleanEmail) {
      duplicateChecks.push({ email: cleanEmail });
    }

    const existingUser = await User.findOne({ $or: duplicateChecks });
    if (existingUser) {
      return res.status(400).json({
        message: 'User with this email or phone number already exists.',
      });
    }

    // Generate unique Member ID (e.g., GM-2026-105) without colliding after deletions
    const count = await User.countDocuments();
    let sequence = 101 + count;
    let memberId = `GM-2026-${sequence}`;
    while (await User.exists({ memberId })) {
      sequence += 1;
      memberId = `GM-2026-${sequence}`;
    }

    const userPayload = {
      fullName: String(fullName).trim(),
      phone: cleanPhone,
      password: String(password),
      monthlyThrift: Number(monthlyThrift) || 10000,
      memberId,
      role: 'Member',
      kycStatus: 'Pending',
    };
    if (cleanEmail) {
      userPayload.email = cleanEmail;
    }

    const user = await User.create(userPayload);
    const token = generateToken(user);

    // Send WhatsApp Welcome Message (non-blocking if Termii is slow)
    try {
      const welcomeMsg = `Welcome to Grace & Mercy Cooperative Society, ${user.fullName}! Your Member ID is ${user.memberId}. Complete your KYC in the app to activate your E-Membership Card.`;
      Promise.resolve(sendWhatsAppNotification(user.phone, welcomeMsg)).catch((notifyErr) => {
        console.warn('WhatsApp Welcome Warning:', notifyErr?.message || notifyErr);
      });
    } catch (notifyErr) {
      console.warn('WhatsApp Welcome Warning:', notifyErr?.message || notifyErr);
    }

    const safeUser = formatUserResponse(user);
    return res.status(201).json({
      token,
      user: safeUser,
      ...safeUser,
    });
  } catch (error) {
    console.error('Register Error:', error);
    return res.status(500).json({ message: 'Server error during registration.' });
  }
};

exports.login = async (req, res) => {
  try {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ message: 'Identifier and password are required.' });
    }

    const rawId = String(identifier).trim();
    const normalizedIdPhone = normalizePhone(rawId);

    const user = await User.findOne({
      $or: [
        { memberId: rawId },
        { phone: rawId },
        { phone: normalizedIdPhone },
        { email: rawId.toLowerCase() },
      ],
    });

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid credentials or password.' });
    }

    const token = generateToken(user);
    const safeUser = formatUserResponse(user);

    return res.json({
      token,
      user: safeUser,
      ...safeUser,
    });
  } catch (error) {
    console.error('Login Error:', error);
    return res.status(500).json({ message: 'Server error during login.' });
  }
};