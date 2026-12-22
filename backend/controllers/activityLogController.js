const db = require('../config/db');
const { ensureActivityLogsTable } = require('../middlewares/auditLogger');

exports.getActivityLogs = (req, res) => {
  ensureActivityLogsTable((tErr) => {
    if (tErr) return res.status(500).json({ error: tErr.message });

    const { module = 'all', actionType = 'all', search = '', limit = 150 } = req.query;
    const safeLimit = Math.min(300, Math.max(10, parseInt(limit, 10) || 150));

    let where = `WHERE 1=1`;
    const params = [];

    if (module && module !== 'all') {
      where += ` AND module = ?`;
      params.push(module);
    }
    if (actionType && actionType !== 'all') {
      where += ` AND action_type = ?`;
      params.push(actionType);
    }
    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      where += ` AND (description LIKE ? OR path LIKE ? OR user_name LIKE ? OR user_email LIKE ? OR detail_json LIKE ?)`;
      params.push(term, term, term, term, term);
    }

    const listSql = `SELECT * FROM activity_logs ${where} ORDER BY id DESC LIMIT ?`;
    db.all(listSql, [...params, safeLimit], (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });

      const formatted = (rows || []).map((r) => {
        let detail = {};
        try {
          detail = r.detail_json ? JSON.parse(r.detail_json) : {};
        } catch {
          detail = {};
        }
        return { ...r, detail };
      });

      db.get(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN action_type = 'CREATE' THEN 1 ELSE 0 END) as createCount,
          SUM(CASE WHEN action_type = 'UPDATE' THEN 1 ELSE 0 END) as updateCount,
          SUM(CASE WHEN action_type = 'DELETE' THEN 1 ELSE 0 END) as deleteCount,
          SUM(CASE WHEN action_type = 'IMPORT' THEN 1 ELSE 0 END) as importCount,
          SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errorCount
        FROM activity_logs`,
        [],
        (sErr, statRow) => {
          if (sErr) return res.status(500).json({ error: sErr.message });
          res.json({
            logs: formatted,
            stats: {
              total: parseInt(statRow?.total, 10) || 0,
              createCount: parseInt(statRow?.createCount, 10) || 0,
              updateCount: parseInt(statRow?.updateCount, 10) || 0,
              deleteCount: parseInt(statRow?.deleteCount, 10) || 0,
              importCount: parseInt(statRow?.importCount, 10) || 0,
              errorCount: parseInt(statRow?.errorCount, 10) || 0,
            },
          });
        }
      );
    });
  });
};

exports.clearActivityLogs = (req, res) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Chỉ quản trị viên mới có quyền xóa nhật ký hoạt động.' });
  }
  ensureActivityLogsTable((tErr) => {
    if (tErr) return res.status(500).json({ error: tErr.message });
    db.run(`DELETE FROM activity_logs`, [], (err) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: 'Đã xóa toàn bộ nhật ký hoạt động hệ thống.' });
    });
  });
};
