/**
 * Middleware & Tiện ích ghi nhật ký hoạt động & an ninh hệ thống
 * Lưu đồng thời vào file security-audit.log và bảng activity_logs trong DB (SQLite & PostgreSQL).
 */

const fs = require('fs');
const path = require('path');
const db = require('../config/db');

const isPostgres = !!process.env.DATABASE_URL;
let tableReady = false;

function ensureActivityLogsTable(cb) {
  if (tableReady) return cb && cb(null);
  const idCol = isPostgres ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const tsCol = isPostgres ? 'TIMESTAMPTZ DEFAULT NOW()' : 'TEXT DEFAULT CURRENT_TIMESTAMP';
  const sql = `
    CREATE TABLE IF NOT EXISTS activity_logs (
      id ${idCol},
      action_type TEXT NOT NULL,
      module TEXT NOT NULL,
      description TEXT NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      user_id INTEGER,
      user_name TEXT,
      user_email TEXT,
      role TEXT,
      ip TEXT,
      duration_ms INTEGER DEFAULT 0,
      detail_json TEXT,
      created_at ${tsCol}
    )
  `;
  db.run(sql, [], (err) => {
    if (!err) tableReady = true;
    if (cb) cb(err);
  });
}

const logDir = path.resolve(__dirname, '../logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}
const auditLogFile = path.join(logDir, 'security-audit.log');

function writeAuditEntry(entry) {
  const line = `[${entry.timestamp}] [${entry.level || 'INFO'}] [${entry.event}] IP=${entry.ip || 'unknown'} User=${entry.userId || 'anonymous'} Role=${entry.role || 'none'} Message=${entry.message} Detail=${JSON.stringify(entry.detail || {})}\n`;
  console.log(`[AUDIT] ${entry.event} - ${entry.message}`);
  fs.appendFile(auditLogFile, line, (err) => {
    if (err) console.error('[AUDIT LOG ERROR] Không thể ghi file audit log:', err.message);
  });
}

function logSecurityEvent(event, { ip, userId, role, message, detail, level = 'WARN' }) {
  writeAuditEntry({
    timestamp: new Date().toISOString(),
    event,
    level,
    ip,
    userId,
    role,
    message,
    detail
  });
}

function inferModuleAndAction(method, urlPath) {
  const cleanPath = String(urlPath || '').split('?')[0];
  let moduleName = 'Hệ thống';
  if (cleanPath.includes('/surveys')) moduleName = 'Khảo sát';
  else if (cleanPath.includes('/responses')) moduleName = 'Phản hồi';
  else if (cleanPath.includes('/forecast')) moduleName = 'Dự báo AT';
  else if (cleanPath.includes('/documents')) moduleName = 'Kho tài liệu';
  else if (cleanPath.includes('/users')) moduleName = 'Người dùng';
  else if (cleanPath.includes('/auth')) moduleName = 'Xác thực';

  let actionType = 'OTHER';
  if (cleanPath.includes('/import')) actionType = 'IMPORT';
  else if (cleanPath.includes('/auth')) actionType = 'AUTH';
  else if (method === 'POST') actionType = 'CREATE';
  else if (method === 'PUT' || method === 'PATCH') actionType = 'UPDATE';
  else if (method === 'DELETE') actionType = 'DELETE';

  // Tạo mô tả tiếng Việt dễ đọc
  let description = `${method} ${cleanPath}`;
  if (cleanPath.includes('/surveys')) {
    if (cleanPath.includes('/seed-responses')) description = 'Sinh dữ liệu mẫu cho khảo sát';
    else if (cleanPath.includes('/seed-all')) description = 'Sinh dữ liệu mẫu cho tất cả khảo sát';
    else if (cleanPath.includes('/clone')) description = 'Nhân bản bộ khảo sát';
    else if (cleanPath.includes('/status')) description = 'Thay đổi trạng thái khảo sát';
    else if (cleanPath.includes('/simulate-whatif')) description = 'Chạy mô phỏng What-If (XGBoost)';
    else if (method === 'POST') description = 'Tạo mới bộ khảo sát';
    else if (method === 'PUT') description = 'Chỉnh sửa thông tin bộ khảo sát';
    else if (method === 'DELETE') description = 'Xóa bộ khảo sát';
  } else if (cleanPath.includes('/responses')) {
    if (cleanPath.includes('/import')) description = 'Import dữ liệu phản hồi từ tệp';
    else if (cleanPath.includes('/bulk-delete')) description = 'Xóa hàng loạt dữ liệu phản hồi';
    else if (cleanPath.includes('/bulk-status')) description = 'Cập nhật trạng thái hàng loạt phản hồi';
    else if (cleanPath.includes('/clear-all')) description = 'Xóa toàn bộ phản hồi của khảo sát';
    else if (cleanPath.includes('/reindex-ids')) description = 'Đánh lại mã ID phản hồi';
    else if (method === 'POST') description = 'Thêm mới phản hồi khảo sát';
    else if (method === 'PUT' || method === 'PATCH') description = 'Chỉnh sửa thông số phiếu phản hồi';
    else if (method === 'DELETE') description = 'Xóa một phản hồi khảo sát';
  } else if (cleanPath.includes('/forecast')) {
    if (cleanPath.includes('/prepare-inputs')) description = 'Kiểm tra & tổng hợp 5 biến đầu vào Ridge';
    else if (cleanPath.includes('/predict')) description = 'Chạy dự báo AT (Ridge + SHAP)';
    else if (cleanPath.includes('/history')) description = 'Lưu kết quả dự báo AT vào lịch sử';
  } else if (cleanPath.includes('/documents')) {
    if (method === 'POST') description = 'Tải lên tài liệu nghiên cứu mới';
    else if (method === 'DELETE') description = 'Xóa tài liệu nghiên cứu';
  } else if (cleanPath.includes('/users')) {
    if (method === 'POST') description = 'Tạo tài khoản người dùng mới';
    else if (method === 'PUT' || method === 'PATCH') description = 'Cập nhật thông tin / quyền người dùng';
    else if (method === 'DELETE') description = 'Xóa tài khoản người dùng';
  } else if (cleanPath.includes('/auth')) {
    if (cleanPath.includes('/login')) description = 'Đăng nhập hệ thống';
    else if (cleanPath.includes('/register')) description = 'Đăng ký tài khoản';
    else if (cleanPath.includes('/profile')) description = 'Cập nhật hồ sơ cá nhân';
    else if (cleanPath.includes('/change-password')) description = 'Đổi mật khẩu';
  }

  return { moduleName, actionType, description };
}

function sanitizeDetailPayload(body) {
  if (!body || typeof body !== 'object') return {};
  const redactedKeys = new Set(['password', 'newPassword', 'currentPassword', 'token', 'uploadedRows', 'items', 'responses', 'questions', 'hypotheses']);
  const summary = {};
  Object.keys(body).slice(0, 12).forEach((k) => {
    if (redactedKeys.has(k)) {
      if (Array.isArray(body[k])) summary[`${k}_count`] = body[k].length;
      return;
    }
    const val = body[k];
    if (typeof val === 'string' && val.length > 160) {
      summary[k] = `${val.slice(0, 160)}...`;
    } else if (typeof val !== 'object' || val === null) {
      summary[k] = val;
    }
  });
  if (Array.isArray(body.items)) summary.items_count = body.items.length;
  if (Array.isArray(body.ids)) summary.ids_count = body.ids.length;
  return summary;
}

function saveActivityLogToDB(entry) {
  ensureActivityLogsTable((err) => {
    if (err) return;
    const sql = `
      INSERT INTO activity_logs (
        action_type, module, description, method, path, status_code,
        user_id, user_name, user_email, role, ip, duration_ms, detail_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    db.run(
      sql,
      [
        entry.actionType,
        entry.moduleName,
        entry.description,
        entry.method,
        entry.path,
        entry.statusCode,
        entry.userId,
        entry.userName,
        entry.userEmail,
        entry.role,
        entry.ip,
        entry.durationMs,
        JSON.stringify(entry.detail || {}),
      ],
      (insertErr) => {
        if (insertErr) {
          console.error('[ACTIVITY LOG DB ERROR]', insertErr.message);
        }
      }
    );
  });
}

// Middleware ghi nhật ký các thao tác thay đổi dữ liệu (POST, PUT, DELETE, PATCH)
const auditHttpMiddleware = (req, res, next) => {
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const start = Date.now();
    const capturedBody = sanitizeDetailPayload(req.body);

    res.on('finish', () => {
      const duration = Date.now() - start;
      const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
      const userId = req.user ? req.user.id : null;
      const userName = req.user ? (req.user.name || req.user.email) : (capturedBody.email || 'Khách / Hệ thống');
      const userEmail = req.user ? req.user.email : (capturedBody.email || null);
      const role = req.user ? req.user.role : 'none';
      const cleanPath = String(req.originalUrl || '').split('?')[0];

      // Bỏ qua chính endpoint xóa/đọc log hoặc mô phỏng What-If liên tục
      if (cleanPath.includes('/activity-logs')) return;

      const { moduleName, actionType, description } = inferModuleAndAction(req.method, cleanPath);

      saveActivityLogToDB({
        actionType,
        moduleName,
        description,
        method: req.method,
        path: cleanPath,
        statusCode: res.statusCode,
        userId,
        userName,
        userEmail,
        role,
        ip,
        durationMs: duration,
        detail: {
          ...capturedBody,
          statusCode: res.statusCode,
        },
      });

      const isSensitivePath = cleanPath.includes('/auth') ||
                              cleanPath.includes('/users') ||
                              cleanPath.includes('/documents') ||
                              cleanPath.includes('/responses') ||
                              cleanPath.includes('/surveys');

      if (isSensitivePath || res.statusCode >= 400) {
        logSecurityEvent('HTTP_MUTATION', {
          ip,
          userId: userId || 'anonymous',
          role,
          message: `${req.method} ${req.originalUrl} -> HTTP ${res.statusCode} (${duration}ms)`,
          detail: { statusCode: res.statusCode, durationMs: duration },
          level: res.statusCode >= 400 ? 'WARN' : 'INFO',
        });
      }
    });
  }
  next();
};

module.exports = { logSecurityEvent, auditHttpMiddleware, ensureActivityLogsTable };
