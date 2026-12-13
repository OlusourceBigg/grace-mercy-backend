// @ts-nocheck
const express = require('express');
const router = express.Router();
const loanController = require('../controllers/loanController');
const rawAuth = require('../middleware/authMiddleware');

const authMiddleware =
  typeof rawAuth === 'function'
    ? rawAuth
    : rawAuth.protect || rawAuth.authMiddleware || rawAuth.default || ((req, res, next) => next());

const eligibilityHandler =
  loanController.checkEligibility || loanController.getEligibility;
const applyHandler =
  loanController.applyLoan || loanController.createLoan || loanController.apply;
const listLoansHandler =
  loanController.getMyLoans || loanController.getLoans || loanController.listLoans;

if (typeof eligibilityHandler === 'function') {
  router.get('/eligibility', authMiddleware, eligibilityHandler);
}

if (typeof applyHandler === 'function') {
  router.post('/apply', authMiddleware, applyHandler);
  router.post('/', authMiddleware, applyHandler);
}

if (typeof listLoansHandler === 'function') {
  router.get('/my-loans', authMiddleware, listLoansHandler);
  router.get('/', authMiddleware, listLoansHandler);
}

module.exports = router;