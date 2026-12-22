import React, { useState, useEffect } from 'react';
import {
  History, Search, RefreshCw, Trash2, Eye, PlusCircle, Edit3, AlertCircle, Upload, Shield, X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { activityLogsAPI } from '../services/api';
import Toast from '../components/Toast';

const ACTION_BADGES = {
  CREATE: { label: 'Thêm mới', bg: '#ECFDF5', color: '#059669' },
  UPDATE: { label: 'Chỉnh sửa', bg: '#EFF6FF', color: '#2563EB' },
  DELETE: { label: 'Xóa dữ liệu', bg: '#FEF2F2', color: '#DC2626' },
  IMPORT: { label: 'Import tệp', bg: '#F5F3FF', color: '#7C3AED' },
  AUTH: { label: 'Xác thực', bg: '#FFFBEB', color: '#D97706' },
  OTHER: { label: 'Khác', bg: '#F1F5F9', color: '#475569' },
};

const ActivityLogs = () => {
  const { currentUser } = useAuth();
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({ total: 0, createCount: 0, updateCount: 0, deleteCount: 0, importCount: 0, errorCount: 0 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [selectedLog, setSelectedLog] = useState(null);

  const [toast, setToast] = useState({ message: '', type: 'success' });
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: 'success' }), 3500);
  };

  const fetchLogs = async () => {
    try {
      setLoading(true);
      const data = await activityLogsAPI.getAll({
        module: moduleFilter,
        actionType: actionFilter,
        search,
        limit: 150,
      });
      setLogs(data?.logs || []);
      setStats(data?.stats || { total: 0, createCount: 0, updateCount: 0, deleteCount: 0, importCount: 0, errorCount: 0 });
    } catch (err) {
      showToast(err.message || 'Không thể tải nhật ký hoạt động.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, [moduleFilter, actionFilter]);

  const handleClearLogs = async () => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa toàn bộ nhật ký hoạt động hệ thống?')) return;
    try {
      await activityLogsAPI.clearAll();
      showToast('Đã xóa toàn bộ nhật ký hoạt động.');
      fetchLogs();
    } catch (err) {
      showToast(err.message || 'Lỗi khi xóa nhật ký.', 'error');
    }
  };

  const renderDetailPreview = (detail) => {
    if (!detail || typeof detail !== 'object') return '—';
    const keys = Object.keys(detail).filter((k) => k !== 'statusCode');
    if (keys.length === 0) return '—';
    return keys
      .slice(0, 3)
      .map((k) => `${k}: ${String(detail[k]).slice(0, 35)}`)
      .join(' • ');
  };

  return (
    <div>
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'success' })} />

      {/* HEADER */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#4F46E5', backgroundColor: '#EEF2FF', padding: '0.2rem 0.6rem', borderRadius: '4px' }}>
              System Audit &amp; Activity Trail
            </span>
          </div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 'bold', color: 'var(--text-main)', marginBottom: '0.25rem' }}>
            Nhật Ký Hoạt Động Hệ Thống
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: 0 }}>
            Tự động ghi nhận các thao tác thêm mới, chỉnh sửa, xóa dữ liệu, import và dự báo trên toàn hệ thống EduResearch.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={fetchLogs} disabled={loading} style={{ fontSize: '0.84rem' }}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
          {currentUser?.role === 'admin' && (
            <button className="btn btn-outline" onClick={handleClearLogs} style={{ fontSize: '0.84rem', color: '#DC2626', borderColor: '#FECACA' }}>
              <Trash2 size={15} />
              <span>Xóa nhật ký</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        <div className="card" style={{ padding: '1rem 1.2rem', borderLeft: '4px solid #4F46E5' }}>
          <div style={{ fontSize: '0.74rem', fontWeight: '700', color: '#64748B' }}>TỔNG HOẠT ĐỘNG</div>
          <div style={{ fontSize: '1.85rem', fontWeight: '800', color: '#0F172A', marginTop: '0.2rem' }}>{stats.total}</div>
        </div>
        <div className="card" style={{ padding: '1rem 1.2rem', borderLeft: '4px solid #10B981' }}>
          <div style={{ fontSize: '0.74rem', fontWeight: '700', color: '#64748B' }}>THÊM MỚI (CREATE)</div>
          <div style={{ fontSize: '1.85rem', fontWeight: '800', color: '#059669', marginTop: '0.2rem' }}>{stats.createCount}</div>
        </div>
        <div className="card" style={{ padding: '1rem 1.2rem', borderLeft: '4px solid #3B82F6' }}>
          <div style={{ fontSize: '0.74rem', fontWeight: '700', color: '#64748B' }}>CHỈNH SỬA (UPDATE)</div>
          <div style={{ fontSize: '1.85rem', fontWeight: '800', color: '#2563EB', marginTop: '0.2rem' }}>{stats.updateCount}</div>
        </div>
        <div className="card" style={{ padding: '1rem 1.2rem', borderLeft: '4px solid #EF4444' }}>
          <div style={{ fontSize: '0.74rem', fontWeight: '700', color: '#64748B' }}>XÓA DỮ LIỆU (DELETE)</div>
          <div style={{ fontSize: '1.85rem', fontWeight: '800', color: '#DC2626', marginTop: '0.2rem' }}>{stats.deleteCount}</div>
        </div>
        <div className="card" style={{ padding: '1rem 1.2rem', borderLeft: '4px solid #8B5CF6' }}>
          <div style={{ fontSize: '0.74rem', fontWeight: '700', color: '#64748B' }}>IMPORT / LỖI HTTP</div>
          <div style={{ fontSize: '1.85rem', fontWeight: '800', color: '#7C3AED', marginTop: '0.2rem' }}>
            {stats.importCount} <span style={{ fontSize: '0.95rem', color: '#DC2626' }}>/ {stats.errorCount} lỗi</span>
          </div>
        </div>
      </div>

      {/* FILTER BAR */}
      <div className="card" style={{ padding: '1rem 1.25rem', marginBottom: '1.25rem', display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            className="input"
            placeholder="Tìm kiếm mô tả, người dùng, tên trường, đường dẫn..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') fetchLogs(); }}
            style={{ width: '100%', paddingLeft: '2.25rem' }}
          />
        </div>

        <select className="input" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} style={{ minWidth: '160px' }}>
          <option value="all">Tất cả phân hệ</option>
          <option value="Khảo sát">Khảo sát</option>
          <option value="Phản hồi">Phản hồi</option>
          <option value="Dự báo AT">Dự báo AT</option>
          <option value="Kho tài liệu">Kho tài liệu</option>
          <option value="Người dùng">Người dùng</option>
          <option value="Xác thực">Xác thực</option>
        </select>

        <select className="input" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} style={{ minWidth: '160px' }}>
          <option value="all">Tất cả hành động</option>
          <option value="CREATE">Thêm mới</option>
          <option value="UPDATE">Chỉnh sửa</option>
          <option value="DELETE">Xóa dữ liệu</option>
          <option value="IMPORT">Import tệp</option>
          <option value="AUTH">Xác thực</option>
        </select>

        <button className="btn btn-primary" onClick={fetchLogs} style={{ fontSize: '0.84rem' }}>
          Tìm kiếm
        </button>
      </div>

      {/* LOGS TABLE */}
      <div className="card" style={{ padding: '1.25rem', overflowX: 'auto' }}>
        {loading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#64748B' }}>Đang tải nhật ký hoạt động...</div>
        ) : logs.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748B' }}>
            Chưa có hoạt động nào khớp với bộ lọc hiện tại.
          </div>
        ) : (
          <table className="data-table" style={{ width: '100%', fontSize: '0.84rem', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <th style={{ padding: '0.7rem 0.8rem' }}>Thời gian</th>
                <th style={{ padding: '0.7rem 0.8rem' }}>Người thực hiện</th>
                <th style={{ padding: '0.7rem 0.8rem' }}>Phân hệ</th>
                <th style={{ padding: '0.7rem 0.8rem' }}>Hành động</th>
                <th style={{ padding: '0.7rem 0.8rem' }}>Mô tả &amp; Dữ liệu thay đổi</th>
                <th style={{ padding: '0.7rem 0.8rem', textAlign: 'center' }}>Trạng thái</th>
                <th style={{ padding: '0.7rem 0.8rem', textAlign: 'right' }}>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const badge = ACTION_BADGES[log.action_type] || ACTION_BADGES.OTHER;
                const isErr = log.status_code >= 400;
                return (
                  <tr key={log.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '0.65rem 0.8rem', color: '#64748B', whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                      {new Date(log.created_at).toLocaleString('vi-VN')}
                    </td>
                    <td style={{ padding: '0.65rem 0.8rem' }}>
                      <div style={{ fontWeight: '600', color: '#0F172A' }}>{log.user_name || 'Hệ thống'}</div>
                      <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{log.user_email || log.role}</div>
                    </td>
                    <td style={{ padding: '0.65rem 0.8rem', fontWeight: '600', color: '#334155' }}>
                      {log.module}
                    </td>
                    <td style={{ padding: '0.65rem 0.8rem' }}>
                      <span style={{ padding: '0.18rem 0.55rem', borderRadius: '999px', fontSize: '0.73rem', fontWeight: '700', backgroundColor: badge.bg, color: badge.color }}>
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ padding: '0.65rem 0.8rem' }}>
                      <div style={{ fontWeight: '600', color: '#0F172A' }}>{log.description}</div>
                      <div style={{ fontSize: '0.73rem', color: '#64748B', marginTop: '0.15rem' }}>
                        {renderDetailPreview(log.detail)}
                      </div>
                    </td>
                    <td style={{ padding: '0.65rem 0.8rem', textAlign: 'center' }}>
                      <span style={{
                        padding: '0.15rem 0.5rem',
                        borderRadius: '6px',
                        fontSize: '0.73rem',
                        fontWeight: '700',
                        backgroundColor: isErr ? '#FEF2F2' : '#ECFDF5',
                        color: isErr ? '#DC2626' : '#059669',
                      }}>
                        HTTP {log.status_code}
                      </span>
                    </td>
                    <td style={{ padding: '0.65rem 0.8rem', textAlign: 'right' }}>
                      <button className="btn btn-outline" onClick={() => setSelectedLog(log)} style={{ fontSize: '0.75rem', padding: '0.28rem 0.6rem' }}>
                        <Eye size={13} /> Xem
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* MODAL CHI TIẾT LOG */}
      {selectedLog && (
        <div className="modal-backdrop" onClick={() => setSelectedLog(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '620px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Chi tiết Nhật ký #{selectedLog.id}</h3>
              <button className="modal-close-btn" onClick={() => setSelectedLog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ fontSize: '0.86rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                <div><b>Thời gian:</b> {new Date(selectedLog.created_at).toLocaleString('vi-VN')}</div>
                <div><b>Người thực hiện:</b> {selectedLog.user_name} ({selectedLog.role})</div>
                <div><b>Phân hệ:</b> {selectedLog.module}</div>
                <div><b>Endpoint:</b> <code>{selectedLog.method} {selectedLog.path}</code></div>
                <div><b>Trạng thái:</b> HTTP {selectedLog.status_code} ({selectedLog.duration_ms}ms)</div>
                <div><b>IP:</b> {selectedLog.ip || 'N/A'}</div>
              </div>
              <div>
                <b>Mô tả:</b> {selectedLog.description}
              </div>
              <div>
                <b>Dữ liệu ghi nhận (Payload Summary):</b>
                <pre style={{ marginTop: '0.4rem', padding: '0.85rem', borderRadius: '8px', backgroundColor: '#0F172A', color: '#E2E8F0', fontSize: '0.78rem', overflowX: 'auto' }}>
                  {JSON.stringify(selectedLog.detail || {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ActivityLogs;
