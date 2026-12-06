const axios = require('axios');
const crypto = require('crypto');
const User = require('../models/User');

const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;

// 1. Initialize Paystack Transaction
exports.initializePayment = async (req, res) => {
  try {
    const { amount, depositType } = req.body;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'User record not found.' });
    }

    if (!amount || Number(amount) < 100) {
      return res.status(400).json({ message: 'Minimum deposit is ₦100.' });
    }

    // Unique transaction reference
    const reference = `GM_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const paystackPayload = {
      email: user.email || `${user.phone}@gracemercy.com`,
      amount: Math.round(Number(amount) * 100), // Converted to Kobo
      reference,
      metadata: {
        userId: user._id.toString(),
        memberId: user.memberId,
        depositType: depositType || 'Monthly Thrift',
        fullName: user.fullName,
      },
      callback_url: 'https://standard.paystack.co/close',
    };

    const response = await axios.post(
      'https://api.paystack.co/transaction/initialize',
      paystackPayload,
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET}`,
          'Content-Type': 'application/json',
        },
      }
    );

    res.json({
      authorization_url: response.data.data.authorization_url,
      reference: response.data.data.reference,
    });
  } catch (error) {
    console.error('Paystack Init Error:', error.response?.data || error.message);
    res.status(500).json({ 
      message: error.response?.data?.message || 'Failed to initialize Paystack checkout.' 
    });
  }
};

// 2. Verify Paystack Transaction & Credit Member Account
exports.verifyPayment = async (req, res) => {
  try {
    const { reference } = req.params;

    const response = await axios.get(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET}`,
        },
      }
    );

    const data = response.data.data;

    if (data.status !== 'success') {
      return res.status(400).json({ message: 'Transaction was not successful.' });
    }

    const { userId, depositType } = data.metadata;
    const paidAmount = data.amount / 100; // Convert Kobo back to Naira

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'Target member record not found.' });
    }

    // Prevent duplicate crediting
    const alreadyProcessed = user.passbook?.some((tx) => tx.reference === reference);
    if (alreadyProcessed) {
      return res.json({ 
        message: 'Transaction already verified and ledger credited.', 
        balance: user.totalSavings 
      });
    }

    // Increment Savings
    user.totalSavings = (user.totalSavings || 0) + paidAmount;

    if (depositType === 'Monthly Thrift') {
      user.monthlyThrift = (user.monthlyThrift || 0) + paidAmount;
    } else if (depositType === 'Share Capital') {
      user.shareCapital = (user.shareCapital || 0) + paidAmount;
    }

    // Record Credit Entry into Passbook
    if (!user.passbook) user.passbook = [];
    user.passbook.push({
      entryType: 'CREDIT',
      title: depositType || 'Thrift Deposit',
      amount: paidAmount,
      reference,
      status: 'Success',
      createdAt: new Date(),
    });

    await user.save();

    res.json({
      message: 'Deposit verified and ledger credited successfully!',
      balance: user.totalSavings,
    });
  } catch (error) {
    console.error('Paystack Verification Error:', error.response?.data || error.message);
    res.status(500).json({ message: 'Verification error from payment gateway.' });
  }
};

// 3. Webhook Listener (Server-to-Server Fallback)
exports.paystackWebhook = async (req, res) => {
  try {
    const hash = crypto
      .createHmac('sha512', PAYSTACK_SECRET)
      .update(JSON.stringify(req.body))
      .digest('hex');

    if (hash !== req.headers['x-paystack-signature']) {
      return res.status(401).send('Invalid signature');
    }

    const event = req.body;
    if (event.event === 'charge.success') {
      const data = event.data;
      const { userId, depositType } = data.metadata;
      const paidAmount = data.amount / 100;
      const reference = data.reference;

      const user = await User.findById(userId);
      if (user) {
        const exists = user.passbook?.some((t) => t.reference === reference);
        if (!exists) {
          user.totalSavings = (user.totalSavings || 0) + paidAmount;
          if (depositType === 'Monthly Thrift') {
            user.monthlyThrift = (user.monthlyThrift || 0) + paidAmount;
          } else if (depositType === 'Share Capital') {
            user.shareCapital = (user.shareCapital || 0) + paidAmount;
          }
          if (!user.passbook) user.passbook = [];
          user.passbook.push({
            entryType: 'CREDIT',
            title: depositType || 'Thrift Deposit',
            amount: paidAmount,
            reference,
            status: 'Success',
            createdAt: new Date(),
          });
          await user.save();
        }
      }
    }
    res.sendStatus(200);
  } catch (err) {
    console.error('Webhook error:', err);
    res.sendStatus(500);
  }
};