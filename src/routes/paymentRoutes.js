const express = require('express');
const router = express.Router();
const {
  initializePayment,
  verifyPayment,
  paystackWebhook,
} = require('../controllers/paymentController');
const { protect } = require('../middleware/authMiddleware');

// Member endpoints
router.post('/initialize', protect, initializePayment);
router.get('/verify/:reference', protect, verifyPayment);

// Gateway webhook endpoint
router.post('/webhook', express.raw({ type: 'application/json' }), paystackWebhook);

module.exports = router;