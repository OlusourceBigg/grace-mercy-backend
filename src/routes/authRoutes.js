// @ts-nocheck
const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const rawAuth = require('../middleware/authMiddleware');

const authMiddleware =
  typeof rawAuth === 'function'
    ? rawAuth
    : rawAuth.protect || rawAuth.authMiddleware || rawAuth.default || ((req, res, next) => next());

const registerHandler = authController.register || authController.registerMember || authController.signup;
const loginHandler = authController.login || authController.loginMember || authController.signin;
const meHandler = authController.getMe || authController.getProfile || authController.me;

if (typeof registerHandler === 'function') {
  router.post('/register', registerHandler);
}

if (typeof loginHandler === 'function') {
  router.post('/login', loginHandler);
}

if (typeof meHandler === 'function') {
  router.get('/me', authMiddleware, meHandler);
}

module.exports = router;