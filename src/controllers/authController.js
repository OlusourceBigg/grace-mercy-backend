const User = require('../models/User');
const jwt = require('jsonwebtoken');
const { sendWhatsAppNotification } = require('../services/termii');

const generateToken = (user) => {
  return jwt.sign(
    { id: user._id, role: user.role, memberId: user.memberId },
    process.env.JWT_SECRET || 'secret_key',
    { expiresIn: '30d' }
  );
};

// @desc    Register a new member
// @route   POST /api/auth/register
exports.register = async (req, res) => {
  try {
    const { fullName, email, phone, password } = req.body;

    if (!fullName || !email || !phone || !password) {
      return res.status(400).json({ message: 'All fields are required.' });
    }

    const existingUser = await User.findOne({ $or: [{ email }, { phone }] });
    if (existingUser) {
      return res.status(400).json({ message: 'User with this email or phone already exists.' });
    }

    const count = await User.countDocuments();
    const memberId = `GM-2026-${101 + count}`;

    const user = await User.create({
      fullName,
      email,
      phone,
      password,
      memberId,
    });

    const token = generateToken(user);

    // Welcome Alert
    const welcomeMsg = `Welcome to Grace & Mercy Cooperative Society, ${user.fullName}! Your Member ID is ${user.memberId}.`;
    sendWhatsAppNotification(user.phone, welcomeMsg);

    res.status(201).json({
      token,
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      memberId: user.memberId,
      role: user.role,
      kycStatus: user.kycStatus,
    });
  } catch (error) {
    console.error('Registration Error:', error);
    res.status(500).json({ message: 'Server error during registration.' });
  }
};

// @desc    Authenticate user & get token
// @route   POST /api/auth/login
exports.login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({ message: 'Identifier and password are required.' });
    }

    const user = await User.findOne({
      $or: [
        { email: identifier.trim() },
        { phone: identifier.trim() },
        { memberId: identifier.trim() },
      ],
    });

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid credentials or password.' });
    }

    const token = generateToken(user);

    res.json({
      token,
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      memberId: user.memberId,
      role: user.role,
      kycStatus: user.kycStatus,
    });
  } catch (error) {
    console.error('Login Error:', error);
    res.status(500).json({ message: 'Server error during login.' });
  }
};

// @desc    Get current member profile and KYC
// @route   GET /api/auth/profile
exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }
    res.json(user);
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ message: 'Failed to retrieve profile details.' });
  }
};

// @desc    Update profile and submit KYC details
// @route   PUT /api/auth/kyc
exports.updateKyc = async (req, res) => {
  try {
    const { address, nin, nextOfKin, bankDetails } = req.body;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (address !== undefined) user.address = address;
    if (nin !== undefined) user.nin = nin;
    if (nextOfKin) {
      user.nextOfKin = {
        name: nextOfKin.name || user.nextOfKin.name,
        relationship: nextOfKin.relationship || user.nextOfKin.relationship,
        phone: nextOfKin.phone || user.nextOfKin.phone,
      };
    }
    if (bankDetails) {
      user.bankDetails = {
        bankName: bankDetails.bankName || user.bankDetails.bankName,
        accountNumber: bankDetails.accountNumber || user.bankDetails.accountNumber,
        accountName: bankDetails.accountName || user.bankDetails.accountName,
      };
    }

    // Auto-verify if all required identification points are provided
    if (user.nin && user.bankDetails?.accountNumber && user.nextOfKin?.phone) {
      user.kycStatus = 'Verified';
    }

    await user.save();

    res.json({
      message: 'KYC information saved successfully.',
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        memberId: user.memberId,
        role: user.role,
        address: user.address,
        nin: user.nin,
        nextOfKin: user.nextOfKin,
        bankDetails: user.bankDetails,
        kycStatus: user.kycStatus,
      },
    });
  } catch (error) {
    console.error('KYC update error:', error);
    res.status(500).json({ message: 'Failed to update KYC information.' });
  }
};