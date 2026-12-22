const express = require('express');
const router = express.Router();
const activityLogController = require('../controllers/activityLogController');
const { authenticateToken } = require('../middlewares/auth');

router.get('/', authenticateToken, activityLogController.getActivityLogs);
router.delete('/clear', authenticateToken, activityLogController.clearActivityLogs);

module.exports = router;
