const axios = require('axios');

const TERMII_API_KEY = process.env.TERMII_API_KEY;
const TERMII_SENDER_ID = process.env.TERMII_SENDER_ID || 'GraceMercy';
const TERMII_BASE_URL = process.env.TERMII_BASE_URL || 'https://api.ng.termii.com/api';

/**
 * Format a phone number to standard Nigerian international format (234...)
 * Handles 080..., +234..., or 234...
 */
const formatPhoneNumber = (phone) => {
  if (!phone) return '';
  let cleaned = phone.replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '234' + cleaned.substring(1);
  }
  return cleaned;
};

/**
 * Send WhatsApp / SMS notification via Termii
 * Safely falls back if keys are placeholder/unconfigured
 */
const sendWhatsAppNotification = async (phoneNumber, message) => {
  if (!TERMII_API_KEY || TERMII_API_KEY.includes('your_termii_api_key')) {
    console.log(`[Termii Disabled/Dev Mode] Notification to ${phoneNumber}: ${message}`);
    return;
  }

  const destination = formatPhoneNumber(phoneNumber);

  const payload = {
    to: destination,
    from: TERMII_SENDER_ID,
    sms: message,
    type: 'plain',
    channel: 'generic', // or 'whatsapp' if enabled on your Termii device
    api_key: TERMII_API_KEY,
  };

  try {
    const response = await axios.post(`${TERMII_BASE_URL}/sms/send`, payload);
    return response.data;
  } catch (error) {
    console.error('Termii Notification Error:', error.response?.data || error.message);
  }
};

module.exports = {
  sendWhatsAppNotification,
  formatPhoneNumber,
};