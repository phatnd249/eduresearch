const express = require('express');
const router = express.Router();
const forecastController = require('../controllers/forecastController');
const { authenticateToken } = require('../middlewares/auth');

router.get('/overview', authenticateToken, forecastController.getOverview);
router.post('/prepare-inputs', authenticateToken, forecastController.prepareInputs);
router.post('/predict', authenticateToken, forecastController.runPredict);
router.post('/history', authenticateToken, forecastController.saveHistory);
router.get('/history', authenticateToken, forecastController.getHistory);
router.get('/history/:id', authenticateToken, forecastController.getHistoryDetail);

module.exports = router;
