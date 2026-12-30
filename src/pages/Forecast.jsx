import React, { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  ScatterChart, Scatter, ZAxis, ReferenceLine, PieChart, Pie
} from 'recharts';
import {
  Activity, Database, CheckCircle2, AlertTriangle, Play, ArrowRight, ArrowLeft,
  Save, History, Eye, Upload, FileSpreadsheet, Cpu, BarChart3, Clock,
  RefreshCw, ShieldCheck, Info, X, Search, Check
} from 'lucide-react';
import { forecastAPI } from '../services/api';
import Toast from '../components/Toast';

const PILLAR_META = [
  { code: 'SP', name: 'Hoạch định chiến lược', color: '#3B82F6' },
  { code: 'LD', name: 'Năng lực lãnh đạo', color: '#8B5CF6' },
  { code: 'DX', name: 'Năng lực tổ chức và chuyển đổi số', color: '#10B981' },
  { code: 'RO', name: 'Nguồn lực và hạ tầng kỹ thuật', color: '#F59E0B' },
  { code: 'CS', name: 'Chất lượng dịch vụ giáo dục', color: '#EC4899' },
];

const STEPS_NAV = [
  { id: 1, label: '1. Tổng quan', tag: 'Nên có', icon: Activity },
  { id: 2, label: '2. Chọn dữ liệu', tag: 'Bắt buộc', icon: Database },
  { id: 3, label: '3. Kiểm tra 5 yếu tố', tag: 'Bắt buộc', icon: ShieldCheck },
  { id: 4, label: '4. Kết quả AT (Ridge)', tag: 'Bắt buộc', icon: Cpu },
  { id: 5, label: '5. Giải thích SHAP', tag: 'Nên có', icon: BarChart3 },
  { id: 6, label: '6. Lịch sử dự báo', tag: 'Khuyến nghị', icon: History },
];

function parseCSVText(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i]; });
    return obj;
  });
}

function getValueColor(val, min = 1, max = 5) {
  const t = Math.max(0, Math.min(1, (val - min) / (max - min)));
  if (t >= 0.7) return '#EC4899';
  if (t >= 0.45) return '#8B5CF6';
  return '#3B82F6';
}

const Forecast = () => {
  const [activeScreen, setActiveScreen] = useState(1);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);

  // Screen 2 selection state
  const [dataSourceMode, setDataSourceMode] = useState('eduresearch');
  const [selectedInstitution, setSelectedInstitution] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedRows, setUploadedRows] = useState([]);

  // Screen 3, 4, 5 state
  const [preparedData, setPreparedData] = useState(null);
  const [predictionData, setPredictionData] = useState(null);
  const [savedCode, setSavedCode] = useState(null);
  const [saving, setSaving] = useState(false);

  // Screen 6 History state
  const [historyList, setHistoryList] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryDetail, setSelectedHistoryDetail] = useState(null);

  // Animated execution process modal
  const [processModal, setProcessModal] = useState({
    active: false,
    title: '',
    steps: [],
    currentStepIdx: 0,
    percent: 0,
  });

  const [toast, setToast] = useState({ message: '', type: 'success' });
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: 'success' }), 3500);
  };

  const loadOverviewAndHistory = async () => {
    try {
      setLoading(true);
      const [ov, hist] = await Promise.all([
        forecastAPI.getOverview(),
        forecastAPI.getHistory(),
      ]);
      setOverview(ov);
      setHistoryList(Array.isArray(hist) ? hist : []);
      const validInst = (ov?.institutions || []).find((d) => d.responsesCount > 0);
      if (validInst && !selectedInstitution) {
        setSelectedInstitution(validInst.institution);
      } else if (ov?.institutions?.length > 0 && !selectedInstitution) {
        setSelectedInstitution(ov.institutions[0].institution);
      }
    } catch (err) {
      showToast(err.message || 'Không thể tải dữ liệu phân hệ dự báo.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverviewAndHistory();
  }, []);

  const runAnimatedProcess = async (title, stepLabels, asyncTask) => {
    setProcessModal({
      active: true,
      title,
      steps: stepLabels,
      currentStepIdx: 0,
      percent: 12,
    });

    const taskPromise = asyncTask();

    for (let i = 0; i < stepLabels.length; i++) {
      setProcessModal((prev) => ({
        ...prev,
        currentStepIdx: i,
        percent: Math.round(((i + 0.7) / stepLabels.length) * 90),
      }));
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 420));
    }

    const result = await taskPromise;

    setProcessModal((prev) => ({
      ...prev,
      currentStepIdx: stepLabels.length,
      percent: 100,
    }));
    await new Promise((r) => setTimeout(r, 260));
    setProcessModal((prev) => ({ ...prev, active: false }));
    return result;
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const parsed = JSON.parse(content);
          const rows = Array.isArray(parsed) ? parsed : (parsed.rows || []);
          setUploadedRows(rows);
          showToast(`Đã đọc ${rows.length} dòng từ tệp ${file.name}.`);
        } else {
          const rows = parseCSVText(content);
          setUploadedRows(rows);
          showToast(`Đã đọc ${rows.length} dòng từ tệp ${file.name}.`);
        }
      } catch {
        showToast('Không thể đọc định dạng tệp. Vui lòng dùng CSV hoặc JSON hợp lệ.', 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleProceedToInputs = async () => {
    if (dataSourceMode === 'eduresearch' && !selectedInstitution) {
      showToast('Vui lòng chọn một Trường / Cơ sở giáo dục.', 'error');
      return;
    }
    if (dataSourceMode === 'upload' && uploadedRows.length === 0) {
      showToast('Vui lòng tải lên tệp dữ liệu CSV hoặc JSON.', 'error');
      return;
    }

    try {
      const payload = dataSourceMode === 'upload'
        ? { uploadedRows, datasetName: uploadedFileName || 'Tệp tải lên', institution: 'Đơn vị nhập liệu' }
        : { institution: selectedInstitution };

      const res = await runAnimatedProcess(
        'Đang kiểm tra & tổng hợp dữ liệu khảo sát',
        [
          'Tiếp nhận bản ghi từ nguồn dữ liệu đã chọn...',
          'Kiểm tra phiếu hợp lệ & lọc nhiễu theo quy trình chuẩn...',
          'Kiểm tra phạm vi thang đo [1, 5] và thiếu biến...',
          'Tổng hợp 5 biến đầu vào: SP, LD, DX, RO, CS (không StandardScaler)...',
        ],
        () => forecastAPI.prepareInputs(payload)
      );

      setPreparedData(res);
      setPredictionData(null);
      setSavedCode(null);
      setActiveScreen(3);
    } catch (err) {
      setProcessModal((prev) => ({ ...prev, active: false }));
      showToast(err.message || 'Lỗi khi tổng hợp dữ liệu.', 'error');
    }
  };

  const handleRunRidgeForecast = async () => {
    if (!preparedData?.inputs) return;
    try {
      const res = await runAnimatedProcess(
        'Đang thực hiện dự báo AT bằng mô hình Ridge',
        [
          `Nạp mô hình Ridge Regression (alpha = 1.0, ${overview?.modelOverview?.version || 'ridge-v1.0'})...`,
          'Đưa vector 5 biến chưa chuẩn hóa (SP, LD, DX, RO, CS) vào mô hình...',
          'Ước lượng giá trị mục tiêu AT (Transformation Adaptability)...',
          'Tính toán giải thích SHAP LinearExplainer (Global & Local)...',
        ],
        () => forecastAPI.predict(preparedData.inputs)
      );

      setPredictionData(res);
      setSavedCode(null);
      setActiveScreen(4);
    } catch (err) {
      setProcessModal((prev) => ({ ...prev, active: false }));
      showToast(err.message || 'Lỗi khi chạy mô hình Ridge.', 'error');
    }
  };

  const handleSaveForecast = async () => {
    if (!predictionData || !preparedData) return;
    try {
      setSaving(true);
      const res = await forecastAPI.saveHistory({
        surveyId: preparedData.datasetMeta?.surveyId || null,
        datasetName: preparedData.datasetMeta?.datasetName || 'Khảo sát',
        institution: preparedData.datasetMeta?.institution || 'Cơ sở giáo dục đại học',
        dataSource: preparedData.datasetMeta?.dataSource || 'Khảo sát trên EduResearch',
        inputs: predictionData.inputs,
        predictedAT: predictionData.predictedAT,
        modelVersion: predictionData.modelInfo?.version || 'ridge-v1.0',
        localShap: predictionData.localShap || [],
      });
      setSavedCode(res.analysisCode);
      showToast(`Đã lưu kết quả phân tích (${res.analysisCode})!`, 'success');
      await loadOverviewAndHistory();
    } catch (err) {
      showToast(err.message || 'Lỗi khi lưu kết quả.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleViewHistoryDetail = async (id) => {
    try {
      const detail = await forecastAPI.getHistoryDetail(id);
      setSelectedHistoryDetail(detail);
      setActiveScreen(6);
    } catch (err) {
      showToast(err.message || 'Không thể tải chi tiết bản ghi.', 'error');
    }
  };

  const modelInfo = overview?.modelOverview || {};
  const institutionsList = overview?.institutions || [];
  const recentRuns = overview?.recentRuns || [];
  const selectedInstObj = institutionsList.find((d) => d.institution === selectedInstitution);

  const beeswarmChartData = (() => {
    const sample = predictionData?.beeswarmSample || [];
    const orderMap = { LD: 5, CS: 4, RO: 3, DX: 2, SP: 1 };
    const pts = [];
    sample.slice(0, 45).forEach((row, idx) => {
      Object.entries(orderMap).forEach(([feat, yPos]) => {
        const jitter = ((idx % 7) - 3) * 0.05;
        pts.push({
          x: row[`shap_${feat}`],
          y: yPos + jitter,
          feature: feat,
          val: row[feat],
          color: getValueColor(row[feat]),
        });
      });
    });
    return pts;
  })();

  const filteredHistory = historyList.filter((r) => {
    if (!historySearch.trim()) return true;
    const q = historySearch.toLowerCase();
    return (
      String(r.analysisCode || '').toLowerCase().includes(q) ||
      String(r.institution || '').toLowerCase().includes(q) ||
      String(r.dataset_name || '').toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ position: 'relative' }}>
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'success' })} />

      {/* OVERLAY QUÁ TRÌNH CHẠY TỪNG BƯỚC */}
      {processModal.active && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(3px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '480px', padding: '1.75rem', borderRadius: '16px', backgroundColor: 'white' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: '#EEF2FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <RefreshCw size={20} className="animate-spin" />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#4F46E5', textTransform: 'uppercase' }}>Đang xử lý quy trình</div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: '700', color: '#0F172A', margin: 0 }}>{processModal.title}</h3>
              </div>
            </div>
            <div style={{ height: '8px', borderRadius: '999px', backgroundColor: '#E2E8F0', overflow: 'hidden', marginBottom: '1.15rem' }}>
              <div style={{ width: `${processModal.percent}%`, height: '100%', background: 'linear-gradient(90deg, #4F46E5, #2563EB)', transition: 'width 0.35s ease' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {processModal.steps.map((label, idx) => {
                const isDone = idx < processModal.currentStepIdx;
                const isCurrent = idx === processModal.currentStepIdx;
                return (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.84rem', color: isDone ? '#059669' : (isCurrent ? '#1E3A8A' : '#94A3B8'), fontWeight: isCurrent ? '600' : '400' }}>
                    {isDone ? <CheckCircle2 size={16} color="#059669" /> : (isCurrent ? <RefreshCw size={15} className="animate-spin" color="#4F46E5" /> : <Clock size={15} color="#CBD5E1" />)}
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* BREADCRUMB & HEADER */}
      <div style={{ marginBottom: '1.15rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <div style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: '600', marginBottom: '0.2rem' }}>
            Phân hệ Dự báo &rsaquo; {STEPS_NAV.find((s) => s.id === activeScreen)?.label}
          </div>
          <h1 style={{ fontSize: '1.65rem', fontWeight: 'bold', color: '#0F172A', margin: 0 }}>
            Dự Báo Mức Độ Thích Ứng Giáo Dục Đại Học (AT)
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.74rem', fontWeight: '700', padding: '0.25rem 0.65rem', borderRadius: '999px', backgroundColor: '#EEF2FF', color: '#4338CA' }}>
            Ridge Regression (α = {modelInfo.alpha ?? 1.0})
          </span>
          <span style={{ fontSize: '0.74rem', fontWeight: '700', padding: '0.25rem 0.65rem', borderRadius: '999px', backgroundColor: modelInfo.status === 'ready' ? '#ECFDF5' : '#FEF2F2', color: modelInfo.status === 'ready' ? '#059669' : '#DC2626' }}>
            {modelInfo.status === 'ready' ? '● Sẵn sàng' : '○ Chưa sẵn sàng'}
          </span>
        </div>
      </div>

      {/* THANH 6 BƯỚC TRÊN 1 TRANG */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem', marginBottom: '1.4rem' }}>
        {STEPS_NAV.map((st) => {
          const Icon = st.icon;
          const isActive = activeScreen === st.id;
          const isDisabled = (st.id === 3 && !preparedData) || ((st.id === 4 || st.id === 5) && !predictionData);
          return (
            <button
              key={st.id}
              type="button"
              disabled={isDisabled}
              onClick={() => setActiveScreen(st.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.68rem 0.85rem',
                borderRadius: '10px',
                border: isActive ? '2px solid #4F46E5' : '1px solid #E2E8F0',
                backgroundColor: isActive ? '#EEF2FF' : 'white',
                opacity: isDisabled ? 0.5 : 1,
                cursor: isDisabled ? 'not-allowed' : 'pointer',
                textAlign: 'left',
              }}
            >
              <div style={{ padding: '0.38rem', borderRadius: '8px', backgroundColor: isActive ? '#4F46E5' : '#F1F5F9', color: isActive ? 'white' : '#64748B', flexShrink: 0 }}>
                <Icon size={15} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: '700', color: isActive ? '#312E81' : '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{st.label}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* GIAO DIỆN 1: TỔNG QUAN PHÂN HỆ DỰ BÁO (BỐ CỤC DASHBOARD BOLDBI)  */}
      {/* ================================================================= */}
      {activeScreen === 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* 4 KPI Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
            <div className="card" style={{ padding: '1rem 1.2rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: '600' }}>MÔ HÌNH ĐANG SỬ DỤNG</div>
              <div style={{ fontSize: '1.2rem', fontWeight: '800', color: '#0F172A', marginTop: '0.25rem' }}>Ridge Regression</div>
              <div style={{ fontSize: '0.74rem', color: '#4F46E5', marginTop: '0.15rem' }}>alpha = {modelInfo.alpha ?? 1.0} • Không StandardScaler</div>
            </div>
            <div className="card" style={{ padding: '1rem 1.2rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: '600' }}>BIẾN MỤC TIÊU</div>
              <div style={{ fontSize: '1.2rem', fontWeight: '800', color: '#0F172A', marginTop: '0.25rem' }}>AT (Thang 1–5)</div>
              <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.15rem' }}>Transformation Adaptability</div>
            </div>
            <div className="card" style={{ padding: '1rem 1.2rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: '600' }}>CÁC BIẾN ĐẦU VÀO</div>
              <div style={{ fontSize: '1.2rem', fontWeight: '800', color: '#1E3A8A', marginTop: '0.25rem' }}>SP, LD, DX, RO, CS</div>
              <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.15rem' }}>5 nhóm yếu tố chuẩn hóa</div>
            </div>
            <div className="card" style={{ padding: '1rem 1.2rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: '600' }}>PHIÊN BẢN MÔ HÌNH</div>
              <div style={{ fontSize: '1.2rem', fontWeight: '800', color: '#059669', marginTop: '0.25rem' }}>{modelInfo.version || 'ridge-v1.0'}</div>
              <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.15rem' }}>
                Cập nhật: {modelInfo.updated_at ? new Date(modelInfo.updated_at).toLocaleDateString('vi-VN') : 'Hôm nay'}
              </div>
            </div>
          </div>

          {/* 2-Column Main Panel */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
            <div className="card" style={{ padding: '1.5rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 'bold', color: '#0F172A', marginBottom: '0.4rem' }}>
                  Dự báo mức độ thích ứng giáo dục đại học
                </h2>
                <p style={{ fontSize: '0.84rem', color: '#64748B', lineHeight: 1.55, marginBottom: '1.25rem' }}>
                  Hệ thống sử dụng mô hình <b>Ridge Regression (alpha = 1.0)</b> đã huấn luyện sẵn làm mô hình dự báo chính (cùng dữ liệu chưa chuẩn hóa như thực nghiệm), kết hợp <b>SHAP LinearExplainer</b> để giải thích kết quả.
                </p>
                <div style={{ padding: '0.9rem', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '0.82rem', color: '#334155', marginBottom: '1.25rem' }}>
                  <div>• Trường / Cơ sở giáo dục có dữ liệu trên EduResearch: <b>{institutionsList.filter((d) => d.responsesCount > 0).length}</b> / {institutionsList.length} trường</div>
                  <div style={{ marginTop: '0.25rem' }}>• Tổng số lần dự báo đã lưu: <b>{historyList.length}</b></div>
                </div>
              </div>
              <button
                className="btn btn-primary"
                onClick={() => setActiveScreen(2)}
                style={{ width: '100%', padding: '0.8rem', fontSize: '0.94rem', justifyContent: 'center', borderRadius: '10px', background: 'linear-gradient(135deg, #4F46E5, #2563EB)' }}
              >
                <Play size={16} />
                <span>Tạo phân tích mới</span>
              </button>
            </div>

            <div className="card" style={{ padding: '1.5rem', borderRadius: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', margin: 0, color: '#0F172A' }}>
                  Những lần dự báo gần đây
                </h3>
                <button className="btn btn-outline" onClick={() => setActiveScreen(6)} style={{ fontSize: '0.76rem', padding: '0.35rem 0.7rem' }}>
                  Xem lịch sử
                </button>
              </div>
              {loading ? (
                <div style={{ color: '#64748B', fontSize: '0.85rem' }}>Đang tải...</div>
              ) : recentRuns.length === 0 ? (
                <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: '#64748B', fontSize: '0.85rem', backgroundColor: '#F8FAFC', borderRadius: '10px' }}>
                  Chưa có lần dự báo nào. Nhấn <b>"Tạo phân tích mới"</b> để bắt đầu.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {recentRuns.map((run) => (
                    <div
                      key={run.id}
                      onClick={() => handleViewHistoryDetail(run.id)}
                      style={{ padding: '0.7rem 0.9rem', borderRadius: '10px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.83rem', fontWeight: '700', color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {run.analysisCode} — {run.dataset_name}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: '#64748B' }}>
                          {run.institution} • {new Date(run.created_at).toLocaleDateString('vi-VN')}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: '1.05rem', fontWeight: '800', color: '#4F46E5' }}>{Number(run.predicted_at).toFixed(2)}</div>
                        <div style={{ fontSize: '0.67rem', color: '#64748B' }}>AT / 5.0</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* GIAO DIỆN 2: TIẾP NHẬN DỮ LIỆU (BỐ CỤC FLOW EDITOR AKKIO)        */}
      {/* ================================================================= */}
      {activeScreen === 2 && (
        <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: '1.25rem', alignItems: 'start' }}>
          {/* Flow Sidebar (như hình Akkio trang 3) */}
          <div className="card" style={{ padding: '1.1rem', borderRadius: '12px', backgroundColor: '#F8FAFC' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#64748B', textTransform: 'uppercase', marginBottom: '0.85rem' }}>
              Luồng xử lý dữ liệu
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {[
                { step: '1. Input Table', desc: 'Chọn nguồn dữ liệu', active: true },
                { step: '2. Validation', desc: 'Kiểm tra & lọc nhiễu', active: false },
                { step: '3. Ridge Predict', desc: 'Dự báo AT (alpha=1.0)', active: false },
                { step: '4. SHAP Report', desc: 'Global & Beeswarm', active: false },
              ].map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '0.65rem 0.75rem',
                    borderRadius: '8px',
                    backgroundColor: item.active ? 'white' : 'transparent',
                    border: item.active ? '1.5px solid #4F46E5' : '1px dashed #CBD5E1',
                  }}
                >
                  <div style={{ fontSize: '0.8rem', fontWeight: '700', color: item.active ? '#4F46E5' : '#475569' }}>{item.step}</div>
                  <div style={{ fontSize: '0.7rem', color: '#64748B' }}>{item.desc}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Main Input Panel */}
          <div className="card" style={{ padding: '1.5rem', borderRadius: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#4F46E5', textTransform: 'uppercase' }}>INPUT DATASET</div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 'bold', color: '#0F172A', margin: 0 }}>
                  Tiếp nhận và lựa chọn dữ liệu khảo sát
                </h2>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={`btn ${dataSourceMode === 'eduresearch' ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setDataSourceMode('eduresearch')}
                  style={{ fontSize: '0.8rem' }}
                >
                  <Database size={14} /> Khảo sát EduResearch
                </button>
                <button
                  type="button"
                  className={`btn ${dataSourceMode === 'upload' ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setDataSourceMode('upload')}
                  style={{ fontSize: '0.8rem' }}
                >
                  <Upload size={14} /> Tải tệp lên
                </button>
              </div>
            </div>

            {dataSourceMode === 'eduresearch' ? (
              <div>
                {selectedInstObj && (
                  <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', padding: '0.75rem 1rem', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', marginBottom: '1rem', fontSize: '0.8rem' }}>
                    <span><b>Trường đang chọn:</b> {selectedInstObj.institution}</span>
                    <span><b>Số bộ khảo sát:</b> {selectedInstObj.surveysCount}</span>
                    <span><b>Tổng phản hồi:</b> {selectedInstObj.responsesCount}</span>
                    <span><b>Trạng thái:</b> {selectedInstObj.dataStatus}</span>
                  </div>
                )}
                <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px', marginBottom: '1.25rem' }}>
                  <table className="data-table" style={{ width: '100%', fontSize: '0.83rem', borderCollapse: 'collapse' }}>
                    <thead style={{ backgroundColor: '#F8FAFC' }}>
                      <tr>
                        <th style={{ padding: '0.65rem 0.8rem', width: '40px' }}>Chọn</th>
                        <th style={{ padding: '0.65rem 0.8rem' }}>Cơ sở giáo dục (Trường)</th>
                        <th style={{ padding: '0.65rem 0.8rem', textAlign: 'center' }}>Số bộ khảo sát</th>
                        <th style={{ padding: '0.65rem 0.8rem' }}>Thời gian khảo sát</th>
                        <th style={{ padding: '0.65rem 0.8rem', textAlign: 'center' }}>Số lượng phản hồi</th>
                        <th style={{ padding: '0.65rem 0.8rem', textAlign: 'center' }}>Trạng thái dữ liệu</th>
                        <th style={{ padding: '0.65rem 0.8rem' }}>Nguồn dữ liệu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {institutionsList.map((inst) => {
                        const isChecked = selectedInstitution === inst.institution;
                        return (
                          <tr
                            key={inst.institution}
                            onClick={() => setSelectedInstitution(inst.institution)}
                            style={{ borderTop: '1px solid #F1F5F9', backgroundColor: isChecked ? '#EEF2FF' : 'white', cursor: 'pointer' }}
                          >
                            <td style={{ padding: '0.65rem 0.8rem', textAlign: 'center' }}>
                              <input type="radio" name="forecastInstitution" checked={isChecked} onChange={() => setSelectedInstitution(inst.institution)} style={{ accentColor: '#4F46E5' }} />
                            </td>
                            <td style={{ padding: '0.65rem 0.8rem', fontWeight: '700', color: '#0F172A' }}>{inst.institution}</td>
                            <td style={{ padding: '0.65rem 0.8rem', textAlign: 'center', color: '#475569' }}>{inst.surveysCount} bộ</td>
                            <td style={{ padding: '0.65rem 0.8rem', color: '#64748B', fontSize: '0.78rem' }}>
                              {inst.minDate ? new Date(inst.minDate).toLocaleDateString('vi-VN') : '—'}
                              {inst.maxDate && inst.maxDate !== inst.minDate ? ` – ${new Date(inst.maxDate).toLocaleDateString('vi-VN')}` : ''}
                            </td>
                            <td style={{ padding: '0.65rem 0.8rem', textAlign: 'center', fontWeight: '700' }}>{inst.responsesCount}</td>
                            <td style={{ padding: '0.65rem 0.8rem', textAlign: 'center' }}>
                              <span style={{
                                padding: '0.16rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: '700',
                                backgroundColor: inst.dataStatus === 'Hợp lệ' ? '#ECFDF5' : (inst.dataStatus === 'Cần kiểm tra' ? '#FFFBEB' : '#F1F5F9'),
                                color: inst.dataStatus === 'Hợp lệ' ? '#059669' : (inst.dataStatus === 'Cần kiểm tra' ? '#D97706' : '#64748B'),
                              }}>
                                {inst.dataStatus}
                              </span>
                            </td>
                            <td style={{ padding: '0.65rem 0.8rem', fontSize: '0.78rem', color: '#475569' }}>{inst.source}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div style={{ padding: '2rem', border: '2px dashed #CBD5E1', borderRadius: '12px', textAlign: 'center', backgroundColor: '#F8FAFC', marginBottom: '1.25rem' }}>
                <FileSpreadsheet size={36} color="#4F46E5" style={{ margin: '0 auto 0.75rem auto' }} />
                <div style={{ fontWeight: '600', marginBottom: '0.35rem' }}>Tải lên tệp dữ liệu khảo sát (.csv hoặc .json)</div>
                <p style={{ fontSize: '0.8rem', color: '#64748B', marginBottom: '1rem' }}>
                  Hỗ trợ các cột <code>SP, LD, DX, RO, CS</code> hoặc mã câu hỏi Likert <code>STR1.., LEA1.., CAP1.., RES1.., SER1..</code>
                </p>
                <input type="file" accept=".csv,.json" onChange={handleFileUpload} />
                {uploadedRows.length > 0 && (
                  <div style={{ marginTop: '0.85rem', fontSize: '0.84rem', color: '#059669', fontWeight: '600' }}>
                    ✓ Đã nạp {uploadedRows.length} bản ghi từ {uploadedFileName}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button className="btn btn-outline" onClick={() => setActiveScreen(1)}>
                <ArrowLeft size={15} /> Quay lại Tổng quan
              </button>
              <button className="btn btn-primary" onClick={handleProceedToInputs} style={{ padding: '0.6rem 1.35rem', background: 'linear-gradient(135deg, #4F46E5, #2563EB)' }}>
                <span>Tiếp tục</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* GIAO DIỆN 3: KIỂM TRA & TỔNG HỢP 5 YẾU TỐ (BỐ CỤC EXPERIAN 2x3) */}
      {/* ================================================================= */}
      {activeScreen === 3 && preparedData && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* LƯỚI 2x3 GIỐNG HÌNH EXPERIAN CAIS VALIDATION OVERVIEW TRONG WORD */}
          <div className="forecast-grid-2x3">
            {/* Ô 1: Summary Info (4 thanh màu ngang) */}
            <div className="card" style={{ padding: '1rem', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.65rem' }}>
                Thông tin tổng quan (Summary Info)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.78rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#14B8A6', color: 'white', gap: '0.5rem' }}>
                  <span>Bộ dữ liệu</span>
                  <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '170px' }}>{preparedData.datasetMeta?.datasetName}</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#1E3A8A', color: 'white', gap: '0.5rem' }}>
                  <span>Cơ sở giáo dục</span>
                  <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '170px' }}>{preparedData.datasetMeta?.institution}</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#EC4899', color: 'white', gap: '0.5rem' }}>
                  <span>Nguồn dữ liệu</span>
                  <b>{preparedData.datasetMeta?.dataSource}</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#7C3AED', color: 'white', gap: '0.5rem' }}>
                  <span>Mô hình áp dụng</span>
                  <b>Ridge (alpha = 1.0)</b>
                </div>
              </div>
            </div>

            {/* Ô 2: Solid Pie Chart + Legend bên phải */}
            <div className="card" style={{ padding: '1rem', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.5rem' }}>
                Phân bổ trạng thái bản ghi
              </div>
              {(() => {
                const pieBreakdown = [
                  { name: 'Hợp lệ', value: preparedData.datasetMeta?.cleanCount || 0, color: '#14B8A6' },
                  { name: 'Speeders (<20s)', value: preparedData.datasetMeta?.speedersCount || 0, color: '#F59E0B' },
                  { name: 'Straightlining', value: preparedData.datasetMeta?.straightliningCount || 0, color: '#8B5CF6' },
                  { name: 'Thiếu dữ liệu', value: preparedData.datasetMeta?.missingCount || 0, color: '#EF4444' },
                ].filter((d) => d.value > 0);
                const chartRows = pieBreakdown.length > 0 ? pieBreakdown : [{ name: 'Hợp lệ', value: 1, color: '#14B8A6' }];
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 125px', alignItems: 'center', gap: '0.5rem', height: '165px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={chartRows} cx="50%" cy="50%" outerRadius={64} dataKey="value" stroke="white" strokeWidth={1.5}>
                          {chartRows.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.73rem' }}>
                      {chartRows.map((item, idx) => (
                        <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                            <span style={{ width: '9px', height: '9px', borderRadius: '2px', backgroundColor: item.color, flexShrink: 0 }} />
                            <span style={{ color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</span>
                          </div>
                          <b style={{ color: '#0F172A' }}>{item.value}</b>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Ô 3: Bảng kiểm tra quy tắc (Green/Amber/Red badges) */}
            <div className="card" style={{ padding: '1rem', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.6rem' }}>
                Kiểm tra quy tắc dữ liệu (Validation)
              </div>
              <div style={{ border: '1px solid #E2E8F0', borderRadius: '6px', overflow: 'hidden', fontSize: '0.74rem' }}>
                {[
                  { status: (preparedData.validation?.missingVars?.length || 0) === 0 ? 'Green' : 'Amber', rule: 'Đủ 5 biến SP, LD, DX, RO, CS', ok: (preparedData.validation?.missingVars?.length || 0) === 0 },
                  { status: (preparedData.validation?.outOfRangeVars?.length || 0) === 0 ? 'Green' : 'Amber', rule: 'Giá trị thuộc thang đo [1, 5]', ok: (preparedData.validation?.outOfRangeVars?.length || 0) === 0 },
                  { status: 'Green', rule: 'Không dùng StandardScaler', ok: true },
                  { status: (preparedData.datasetMeta?.speedersCount || 0) === 0 ? 'Green' : 'Amber', rule: 'Kiểm tra Speeders (< 20 giây)', ok: (preparedData.datasetMeta?.speedersCount || 0) === 0 },
                  { status: (preparedData.datasetMeta?.straightliningCount || 0) === 0 ? 'Green' : 'Amber', rule: 'Kiểm tra Straightlining', ok: (preparedData.datasetMeta?.straightliningCount || 0) === 0 },
                  { status: (preparedData.datasetMeta?.cleanCount || 0) > 0 ? 'Green' : 'Red', rule: 'Có bản ghi hợp lệ để dự báo', ok: (preparedData.datasetMeta?.cleanCount || 0) > 0 },
                ].map((r, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.35rem 0.55rem', borderTop: i > 0 ? '1px solid #F1F5F9' : 'none', backgroundColor: i % 2 === 0 ? 'white' : '#F8FAFC' }}>
                    <span style={{
                      width: '48px', textAlign: 'center', padding: '0.1rem 0.25rem', borderRadius: '4px', fontWeight: '700', fontSize: '0.67rem', flexShrink: 0,
                      backgroundColor: r.status === 'Green' ? '#DCFCE7' : (r.status === 'Amber' ? '#FEF3C7' : '#FEE2E2'),
                      color: r.status === 'Green' ? '#15803D' : (r.status === 'Amber' ? '#B45309' : '#B91C1C'),
                    }}>
                      {r.status === 'Green' ? 'Đạt' : (r.status === 'Amber' ? 'Lưu ý' : 'Lỗi')}
                    </span>
                    <span style={{ color: '#334155' }}>{r.rule}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Ô 4: Record Counts (4 thanh màu ngang) */}
            <div className="card" style={{ padding: '1rem', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.65rem' }}>
                Thống kê số lượng bản ghi (Record Counts)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#14B8A6', color: 'white' }}>
                  <span>Tổng số bản ghi (Total)</span>
                  <b style={{ fontSize: '0.95rem' }}>{preparedData.datasetMeta?.rawCount}</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#1E3A8A', color: 'white' }}>
                  <span>Bản ghi hợp lệ (Valid)</span>
                  <b style={{ fontSize: '0.95rem' }}>{preparedData.datasetMeta?.cleanCount}</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#EC4899', color: 'white' }}>
                  <span>Phiếu bị loại (Rejected)</span>
                  <b style={{ fontSize: '0.95rem' }}>{preparedData.datasetMeta?.flaggedCount}</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: '#EF4444', color: 'white' }}>
                  <span>Biến thiếu / Ngoài [1, 5]</span>
                  <b style={{ fontSize: '0.95rem' }}>{(preparedData.validation?.missingVars?.length || 0) + (preparedData.validation?.outOfRangeVars?.length || 0)}</b>
                </div>
              </div>
            </div>

            {/* Ô 5: Bảng tổng hợp 5 yếu tố (SP, LD, DX, RO, CS) */}
            <div className="card" style={{ padding: '1rem', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.6rem' }}>
                Tổng hợp 5 biến đầu vào Ridge
              </div>
              <table className="data-table" style={{ width: '100%', fontSize: '0.76rem', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ backgroundColor: '#F8FAFC' }}>
                    <th style={{ padding: '0.4rem 0.5rem' }}>Biến</th>
                    <th style={{ padding: '0.4rem 0.5rem' }}>Nhóm yếu tố</th>
                    <th style={{ padding: '0.4rem 0.5rem', textAlign: 'right' }}>Giá trị</th>
                  </tr>
                </thead>
                <tbody>
                  {PILLAR_META.map((p) => (
                    <tr key={p.code} style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '0.4rem 0.5rem', fontWeight: '800', color: p.color }}>{p.code}</td>
                      <td style={{ padding: '0.4rem 0.5rem', color: '#475569' }}>{p.name}</td>
                      <td style={{ padding: '0.4rem 0.5rem', textAlign: 'right', fontWeight: '700', color: '#0F172A' }}>
                        {preparedData.inputs?.[p.code] !== undefined ? Number(preparedData.inputs[p.code]).toFixed(3) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Ô 6: Bảng lý do loại bỏ / cảnh báo (Rejection Rules) */}
            <div className="card" style={{ padding: '1rem', borderRadius: '10px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.6rem' }}>
                  Chi tiết lọc nhiễu &amp; Cảnh báo
                </div>
                <table className="data-table" style={{ width: '100%', fontSize: '0.75rem', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F8FAFC' }}>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Quy tắc lọc</th>
                      <th style={{ padding: '0.4rem 0.5rem', textAlign: 'right' }}>Số phiếu</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '0.4rem 0.5rem', color: '#475569' }}>Trả lời quá nhanh (&lt; 20s)</td>
                      <td style={{ padding: '0.4rem 0.5rem', textAlign: 'right', fontWeight: '700' }}>{preparedData.datasetMeta?.speedersCount || 0}</td>
                    </tr>
                    <tr style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '0.4rem 0.5rem', color: '#475569' }}>Straightlining (chọn 1 mức)</td>
                      <td style={{ padding: '0.4rem 0.5rem', textAlign: 'right', fontWeight: '700' }}>{preparedData.datasetMeta?.straightliningCount || 0}</td>
                    </tr>
                    <tr style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '0.4rem 0.5rem', color: '#475569' }}>Thiếu câu hỏi Likert (&ge; 30%)</td>
                      <td style={{ padding: '0.4rem 0.5rem', textAlign: 'right', fontWeight: '700' }}>{preparedData.datasetMeta?.missingCount || 0}</td>
                    </tr>
                  </tbody>
                </table>
                {preparedData.validation?.warnings?.length > 0 && (
                  <div style={{ marginTop: '0.55rem', padding: '0.45rem 0.6rem', borderRadius: '6px', backgroundColor: '#FFFBEB', color: '#92400E', fontSize: '0.71rem', lineHeight: 1.4 }}>
                    {preparedData.validation.warnings[0]}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem', paddingTop: '0.75rem', borderTop: '1px solid #E2E8F0', gap: '0.5rem' }}>
                <button className="btn btn-outline" onClick={() => setActiveScreen(2)} style={{ fontSize: '0.78rem', padding: '0.45rem 0.75rem' }}>
                  <ArrowLeft size={14} /> Đổi dữ liệu
                </button>
                <button className="btn btn-primary" onClick={handleRunRidgeForecast} style={{ fontSize: '0.8rem', padding: '0.5rem 1rem', background: 'linear-gradient(135deg, #4F46E5, #2563EB)' }}>
                  <Cpu size={14} /> Thực hiện dự báo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* GIAO DIỆN 4: KẾT QUẢ DỰ BÁO AT BẰNG RIDGE (BỐ CỤC TRANG 6 & 7)    */}
      {/* ================================================================= */}
      {activeScreen === 4 && predictionData && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Top Row: Donut Result + Local Explain Chart (giống Simulation Result trang 6) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) 1.5fr', gap: '1.25rem' }}>
            {/* Donut AT */}
            <div className="card" style={{ padding: '1.5rem', borderRadius: '14px', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: '700', textTransform: 'uppercase', color: '#64748B', marginBottom: '0.5rem' }}>
                KẾT QUẢ DỰ BÁO MỨC ĐỘ THÍCH ỨNG AT
              </div>
              <div style={{ position: 'relative', width: '190px', height: '190px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[
                        { name: 'AT', value: Math.max(0, predictionData.predictedAT) },
                        { name: 'Còn lại', value: Math.max(0, 5 - predictionData.predictedAT) },
                      ]}
                      cx="50%"
                      cy="50%"
                      startAngle={90}
                      endAngle={-270}
                      innerRadius={62}
                      outerRadius={84}
                      dataKey="value"
                      stroke="none"
                    >
                      <Cell fill="#4F46E5" />
                      <Cell fill="#E2E8F0" />
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                  <div style={{ fontSize: '2.1rem', fontWeight: '800', color: '#0F172A', lineHeight: 1 }}>
                    {Number(predictionData.predictedAT).toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#64748B', marginTop: '0.2rem' }}>/ 5,00</div>
                </div>
              </div>
              <div style={{ fontSize: '0.8rem', color: '#64748B', marginTop: '0.5rem' }}>
                Giá trị được mô hình Ridge ước lượng
              </div>
            </div>

            {/* Explain Chart (+/- contribution bar) */}
            <div className="card" style={{ padding: '1.5rem', borderRadius: '14px' }}>
              <div style={{ fontSize: '0.95rem', fontWeight: '700', color: '#0F172A', marginBottom: '0.25rem' }}>
                Đóng góp của 5 yếu tố vào dự báo AT (LinearExplainer)
              </div>
              <div style={{ fontSize: '0.78rem', color: '#64748B', marginBottom: '0.75rem' }}>
                Mức nền E[f(X)] = <b>{predictionData.expectedValue}</b> • Thanh xanh: kéo tăng AT, thanh hồng: kéo giảm AT.
              </div>
              <div style={{ height: '210px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={predictionData.localShap} margin={{ top: 10, right: 15, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="variable" tick={{ fontSize: 12, fontWeight: 'bold' }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <ReferenceLine y={0} stroke="#64748B" />
                    <Tooltip formatter={(val) => [val >= 0 ? `+${val}` : val, 'SHAP']} />
                    <Bar dataKey="shap_value" radius={[4, 4, 0, 0]}>
                      {(predictionData.localShap || []).map((entry) => (
                        <Cell key={entry.variable} fill={entry.shap_value >= 0 ? '#10B981' : '#EC4899'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* 5 Input Feature Tiles + Actions (như hình trang 6 & 7) */}
          <div className="card" style={{ padding: '1.35rem 1.5rem', borderRadius: '14px' }}>
            <div style={{ fontSize: '0.92rem', fontWeight: '700', color: '#0F172A', marginBottom: '0.85rem' }}>
              Các yếu tố đầu vào đã sử dụng ({preparedData?.datasetMeta?.datasetName})
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.85rem', marginBottom: '1.25rem' }}>
              {PILLAR_META.map((p) => (
                <div key={p.code} style={{ padding: '0.85rem', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: '800', color: p.color }}>{p.code}</div>
                  <div style={{ fontSize: '1.45rem', fontWeight: '800', color: '#0F172A', margin: '0.2rem 0' }}>
                    {Number(predictionData.inputs?.[p.code] ?? 0).toFixed(3)}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', justifyContent: 'space-between', alignItems: 'center' }}>
              <button className="btn btn-outline" onClick={() => setActiveScreen(2)}>
                <ArrowLeft size={15} /> Quay lại bước dữ liệu
              </button>
              <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                <button className="btn btn-outline" onClick={handleSaveForecast} disabled={saving || !!savedCode}>
                  <Save size={15} /> {savedCode ? `Đã lưu (${savedCode})` : (saving ? 'Đang lưu...' : 'Lưu kết quả phân tích')}
                </button>
                <button className="btn btn-primary" onClick={() => setActiveScreen(5)} style={{ background: 'linear-gradient(135deg, #4F46E5, #2563EB)' }}>
                  <BarChart3 size={16} /> Xem giải thích SHAP <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* GIAO DIỆN 5: GIẢI THÍCH SHAP (BỐ CỤC EXPLAINERDASHBOARD TRANG 8-9)*/}
      {/* ================================================================= */}
      {activeScreen === 5 && predictionData && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ padding: '0.85rem 1.1rem', borderRadius: '10px', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', fontSize: '0.82rem', color: '#1E3A8A', display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}>
            <Info size={17} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              Các biểu đồ bên dưới (Global, Dependence LD, Beeswarm) thể hiện kết quả phân tích <b>tổng thể trên tập dữ liệu nghiên cứu</b> bằng <code>LinearExplainer</code>, tách biệt với phần giải thích cục bộ cho lần dự báo hiện tại.
            </div>
          </div>

          {/* Hàng trên: Khu vực A (MEAN_ABS_SHAP) + Khu vực C (Dependence Plot LD) giống trang 8 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
            {/* KHU VỰC A */}
            <div className="card" style={{ padding: '1.4rem', borderRadius: '14px' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#0F172A', marginBottom: '0.2rem' }}>
                Khu vực A — Mức độ quan trọng tổng thể (SHAP Global)
              </h3>
              <p style={{ fontSize: '0.78rem', color: '#64748B', marginBottom: '0.85rem' }}>
                Xếp hạng 5 yếu tố theo tỷ trọng mức độ quan trọng tương đối (%).
              </p>
              <div style={{ height: '260px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={predictionData.globalImportance} margin={{ top: 10, right: 15, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="variable" tick={{ fontSize: 12, fontWeight: 'bold' }} />
                    <YAxis unit="%" tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => [`${val}%`, 'Mức độ quan trọng']} />
                    <Bar dataKey="pct" name="Mức độ quan trọng (%)" radius={[6, 6, 0, 0]} fill="#93C5FD" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* KHU VỰC C */}
            <div className="card" style={{ padding: '1.4rem', borderRadius: '14px' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#0F172A', marginBottom: '0.2rem' }}>
                Khu vực C — Phân tích yếu tố LD (SHAP Dependence)
              </h3>
              <p style={{ fontSize: '0.78rem', color: '#64748B', marginBottom: '0.85rem' }}>
                Biểu đồ phụ thuộc của LD (trục X) theo tác động SHAP (trục Y), tô màu theo biến RO.
              </p>
              <div style={{ height: '260px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 15, bottom: 10, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis type="number" dataKey="ld" name="LD" domain={[1, 5]} tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="shap_ld" name="SHAP(LD)" tick={{ fontSize: 11 }} />
                    <ZAxis range={[40, 40]} />
                    <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="3 3" />
                    <Tooltip formatter={(val, name, props) => name === 'SHAP(LD)' ? [val, `SHAP(LD) • RO = ${props.payload.ro}`] : [val, name]} />
                    <Scatter data={predictionData.dependenceLd || []}>
                      {(predictionData.dependenceLd || []).map((pt, i) => (
                        <Cell key={i} fill={getValueColor(pt.ro)} fillOpacity={0.8} />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* KHU VỰC B: SHAP BEESWARM */}
          <div className="card" style={{ padding: '1.4rem', borderRadius: '14px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#0F172A', marginBottom: '0.2rem' }}>
              Khu vực B — Phân bố đóng góp (SHAP Beeswarm)
            </h3>
            <p style={{ fontSize: '0.78rem', color: '#64748B', marginBottom: '0.85rem' }}>
              Quan sát chiều hướng đóng góp (+/-) của các giá trị đầu vào lên AT (Xanh: thấp, Hồng: cao).
            </p>
            <div style={{ height: '260px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" dataKey="x" name="SHAP value" tick={{ fontSize: 11 }} />
                  <YAxis
                    type="number"
                    dataKey="y"
                    domain={[0.5, 5.5]}
                    ticks={[1, 2, 3, 4, 5]}
                    tickFormatter={(v) => ({ 5: 'LD', 4: 'CS', 3: 'RO', 2: 'DX', 1: 'SP' }[v] || '')}
                    tick={{ fontSize: 12, fontWeight: 'bold' }}
                  />
                  <ZAxis range={[36, 36]} />
                  <ReferenceLine x={0} stroke="#94A3B8" strokeDasharray="3 3" />
                  <Tooltip formatter={(val, name, props) => name === 'SHAP value' ? [val, `${props.payload.feature} (Giá trị: ${props.payload.val})`] : [val, name]} />
                  <Scatter data={beeswarmChartData}>
                    {beeswarmChartData.map((pt, i) => (
                      <Cell key={i} fill={pt.color} fillOpacity={0.78} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Mở rộng Local SHAP + Điều hướng */}
          <div className="card" style={{ padding: '1.25rem 1.5rem', borderRadius: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <details style={{ flex: '1 1 360px' }}>
                <summary style={{ cursor: 'pointer', fontSize: '0.92rem', fontWeight: '700', color: '#1E3A8A' }}>
                  Chức năng mở rộng: Xem giải thích cục bộ cho lần dự báo hiện tại (Local SHAP)
                </summary>
                <div style={{ marginTop: '0.85rem' }}>
                  <table className="data-table" style={{ width: '100%', fontSize: '0.84rem', borderCollapse: 'collapse' }}>
                    <thead style={{ backgroundColor: '#F8FAFC' }}>
                      <tr>
                        <th style={{ padding: '0.55rem 0.8rem' }}>Yếu tố</th>
                        <th style={{ padding: '0.55rem 0.8rem', textAlign: 'center' }}>Giá trị đầu vào</th>
                        <th style={{ padding: '0.55rem 0.8rem', textAlign: 'center' }}>Tỷ trọng (%)</th>
                        <th style={{ padding: '0.55rem 0.8rem', textAlign: 'right' }}>SHAP value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(predictionData.localShap || []).map((s) => (
                        <tr key={s.variable} style={{ borderTop: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '0.55rem 0.8rem', fontWeight: '700' }}>{s.variable}</td>
                          <td style={{ padding: '0.55rem 0.8rem', textAlign: 'center' }}>{s.input_score}</td>
                          <td style={{ padding: '0.55rem 0.8rem', textAlign: 'center' }}>{s.pct}%</td>
                          <td style={{ padding: '0.55rem 0.8rem', textAlign: 'right', fontWeight: '700', color: s.shap_value >= 0 ? '#059669' : '#DC2626' }}>
                            {s.shap_value >= 0 ? `+${s.shap_value}` : s.shap_value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
              <div style={{ display: 'flex', gap: '0.5rem', alignSelf: 'flex-start' }}>
                <button className="btn btn-outline" onClick={() => setActiveScreen(4)}>
                  <ArrowLeft size={15} /> Quay lại Kết quả AT
                </button>
                <button className="btn btn-primary" onClick={handleSaveForecast} disabled={saving || !!savedCode}>
                  <Save size={15} /> {savedCode ? `Đã lưu (${savedCode})` : 'Lưu kết quả'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* GIAO DIỆN 6: LỊCH SỬ DỰ BÁO (BỐ CỤC APPNAVA TRANG 10)            */}
      {/* ================================================================= */}
      {activeScreen === 6 && (
        <div className="card" style={{ padding: '1.5rem', borderRadius: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 'bold', color: '#0F172A', margin: 0 }}>
                Lịch sử và chi tiết các lần dự báo AT
              </h2>
              <p style={{ fontSize: '0.82rem', color: '#64748B', margin: '0.2rem 0 0 0' }}>
                Tra cứu các lần phân tích đã lưu kèm bộ dữ liệu, đơn vị, mô hình Ridge và kết quả AT.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  placeholder="Tìm mã, đơn vị, bộ dữ liệu..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  style={{ padding: '0.45rem 0.75rem 0.45rem 2rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }}
                />
              </div>
              <button className="btn btn-primary" onClick={() => setActiveScreen(2)} style={{ fontSize: '0.82rem' }}>
                <Play size={14} /> Tạo phân tích mới
              </button>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748B', backgroundColor: '#F8FAFC', borderRadius: '10px' }}>
              Chưa có bản ghi lịch sử phù hợp.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
              <table className="data-table" style={{ width: '100%', fontSize: '0.84rem', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ backgroundColor: '#2563EB', color: 'white' }}>
                    <th style={{ padding: '0.7rem 0.85rem', color: 'white' }}>Mã phân tích</th>
                    <th style={{ padding: '0.7rem 0.85rem', color: 'white' }}>Cơ sở giáo dục</th>
                    <th style={{ padding: '0.7rem 0.85rem', color: 'white' }}>Bộ dữ liệu</th>
                    <th style={{ padding: '0.7rem 0.85rem', color: 'white' }}>Thời gian</th>
                    <th style={{ padding: '0.7rem 0.85rem', textAlign: 'center', color: 'white' }}>Mô hình</th>
                    <th style={{ padding: '0.7rem 0.85rem', textAlign: 'center', color: 'white' }}>Kết quả AT</th>
                    <th style={{ padding: '0.7rem 0.85rem', textAlign: 'right', color: 'white' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((row) => (
                    <tr key={row.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '0.65rem 0.85rem', fontWeight: '700', color: '#4F46E5' }}>{row.analysisCode}</td>
                      <td style={{ padding: '0.65rem 0.85rem' }}>{row.institution}</td>
                      <td style={{ padding: '0.65rem 0.85rem', fontWeight: '500' }}>{row.dataset_name}</td>
                      <td style={{ padding: '0.65rem 0.85rem', color: '#64748B' }}>{new Date(row.created_at).toLocaleString('vi-VN')}</td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'center' }}>
                        <span style={{ padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.74rem', fontWeight: '600', backgroundColor: '#EEF2FF', color: '#4338CA' }}>
                          {row.model_name}
                        </span>
                      </td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'center', fontWeight: '800', color: '#0F172A' }}>
                        {Number(row.predicted_at).toFixed(2)} / 5,00
                      </td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>
                        <button className="btn btn-outline" onClick={() => handleViewHistoryDetail(row.id)} style={{ fontSize: '0.76rem', padding: '0.3rem 0.65rem' }}>
                          <Eye size={14} /> Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedHistoryDetail && (
            <div style={{ marginTop: '1.5rem', padding: '1.25rem', borderRadius: '12px', border: '1px solid #C7D2FE', backgroundColor: '#F8FAFC' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#1E3A8A', margin: 0 }}>
                  Chi tiết {selectedHistoryDetail.analysisCode} — {selectedHistoryDetail.dataset_name}
                </h3>
                <button className="btn btn-outline" onClick={() => setSelectedHistoryDetail(null)} style={{ padding: '0.25rem 0.5rem' }}>
                  <X size={15} />
                </button>
              </div>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.85rem', fontSize: '0.84rem' }}>
                <span><b>Kết quả AT:</b> {Number(selectedHistoryDetail.predicted_at).toFixed(3)} / 5,00</span>
                <span><b>SP:</b> {selectedHistoryDetail.sp}</span>
                <span><b>LD:</b> {selectedHistoryDetail.ld}</span>
                <span><b>DX:</b> {selectedHistoryDetail.dx}</span>
                <span><b>RO:</b> {selectedHistoryDetail.ro}</span>
                <span><b>CS:</b> {selectedHistoryDetail.cs}</span>
              </div>
              {Array.isArray(selectedHistoryDetail.localShap) && selectedHistoryDetail.localShap.length > 0 && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {selectedHistoryDetail.localShap.map((s) => (
                    <span key={s.variable} style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', backgroundColor: 'white', border: '1px solid #E2E8F0', fontSize: '0.76rem', fontWeight: '600' }}>
                      {s.variable}: {s.shap_value >= 0 ? `+${s.shap_value}` : s.shap_value} ({s.pct}%)
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Forecast;
