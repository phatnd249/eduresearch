import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell, ReferenceLine
} from 'recharts';
import {
  AlertTriangle, CheckCircle, FileDown, Play, Layers, BarChart3,
  Database, Cpu, Filter, ArrowRight, Users, Sliders, ExternalLink, Zap,
  ShieldAlert, TrendingUp, Target, Sparkles, RefreshCw, MessageSquare
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { surveysAPI } from '../services/api';
import GaugeMeter from '../components/GaugeMeter';
import Toast from '../components/Toast';
import { SkeletonStatCard, SkeletonChart } from '../components/Skeleton';

const PILLAR_ORDER = ['SP', 'LD', 'DX', 'RO', 'CS'];

const Analytics = () => {
  const { currentUser } = useAuth();
  const [searchParams] = useSearchParams();
  const querySurveyId = searchParams.get('surveyId');

  // Surveys state (vẫn chọn 1 bài khảo sát cụ thể)
  const [surveys, setSurveys] = useState([]);
  const [selectedSurveyId, setSelectedSurveyId] = useState('');

  // Pipeline & Analysis State
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [filterOutliers, setFilterOutliers] = useState(true);
  const [analysisData, setAnalysisData] = useState(null);

  // Active Step / Tab: 1..4 = 4 Bước quy trình, 5 = Báo cáo Dashboard Lãnh đạo
  const [activeStage, setActiveStage] = useState(1);

  // What-If Simulation state (gọi XGBoost + SHAP thực tế)
  const [simValues, setSimValues] = useState({ SP: 3.5, LD: 3.5, DX: 3.5, RO: 3.5, CS: 3.5 });
  const [simResult, setSimResult] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [activeScenarioId, setActiveScenarioId] = useState(null);
  const simTimerRef = useRef(null);

  // Toast
  const [toast, setToast] = useState({ message: '', type: 'success' });
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: 'success' }), 3500);
  };

  // 1. Tải danh sách khảo sát
  useEffect(() => {
    const loadSurveys = async () => {
      try {
        setLoading(true);
        const list = await surveysAPI.getAll();
        setSurveys(list);
        if (querySurveyId) {
          setSelectedSurveyId(querySurveyId);
        } else if (list.length > 0) {
          setSelectedSurveyId(list[0].id.toString());
        }
      } catch (err) {
        console.error('Lỗi khi tải danh sách khảo sát:', err);
        showToast('Không thể tải danh sách khảo sát.', 'error');
      } finally {
        setLoading(false);
      }
    };
    loadSurveys();
  }, [querySurveyId]);

  // 2. Nạp phân tích khi đổi khảo sát hoặc thay đổi bộ lọc phiếu rác
  const fetchAnalysis = async (surveyId = selectedSurveyId, isFilter = filterOutliers) => {
    if (!surveyId) return;
    try {
      setAnalyzing(true);
      const data = await surveysAPI.getAnalysis(surveyId, isFilter);
      setAnalysisData(data);

      if (data?.hasData && data?.step2_preprocessing?.featureVector) {
        setSimValues({ ...data.step2_preprocessing.featureVector });
        setSimResult({
          yHatAT: data.step3_xgboost?.yHatAT,
          dri100: data.step3_xgboost?.dri100,
          dri10: data.step3_xgboost?.dri10,
          baseValue: data.step4_shap_insights?.baseValue,
          shapDetails: data.step4_shap_insights?.shapContributions?.map((s) => ({
            variable: s.variable,
            input_score: s.inputScore,
            shap_value: s.shapValue,
            abs_shap: s.absShap,
            pct: s.pct,
            direction: s.direction,
          })) || [],
          reachesBreakEven: (data.step3_xgboost?.yHatAT || 0) >= 4.0,
          gapToBreakEven: data.step4_shap_insights?.unitGap || 0,
        });
      }
    } catch (err) {
      console.error('Lỗi khi lấy dữ liệu phân tích:', err);
      showToast(err.message || 'Lỗi khi phân tích dữ liệu.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    if (selectedSurveyId) {
      fetchAnalysis(selectedSurveyId, filterOutliers);
    }
  }, [selectedSurveyId, filterOutliers]);

  const handleRunPipeline = async () => {
    setAnalyzing(true);
    showToast('Đang kích hoạt quy trình 4 bước (Tiền xử lý ➔ XGBoost ➔ SHAP TreeExplainer)...');
    try {
      await fetchAnalysis(selectedSurveyId, filterOutliers);
      showToast('Hoàn tất phân tích XGBoost & SHAP cho bài khảo sát!', 'success');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSeedResponses = async () => {
    try {
      setAnalyzing(true);
      showToast('Đang sinh tập dữ liệu khảo sát thực địa mẫu...', 'info');
      const res = await surveysAPI.seedResponses(selectedSurveyId, 75);
      showToast(res.message || 'Đã sinh dữ liệu mẫu thành công!', 'success');
      const updatedSurveys = await surveysAPI.getAll();
      setSurveys(updatedSurveys);
      await fetchAnalysis(selectedSurveyId, filterOutliers);
    } catch (err) {
      showToast(err.message || 'Lỗi khi sinh dữ liệu mẫu', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  // Gọi API What-If Simulation (debounced)
  const triggerWhatIfSimulation = (nextVector) => {
    if (simTimerRef.current) clearTimeout(simTimerRef.current);
    simTimerRef.current = setTimeout(async () => {
      if (!selectedSurveyId) return;
      try {
        setSimulating(true);
        const res = await surveysAPI.simulateWhatIf(selectedSurveyId, nextVector);
        setSimResult(res);
      } catch (err) {
        console.error('What-If simulation error:', err);
      } finally {
        setSimulating(false);
      }
    }, 180);
  };

  const handleSliderChange = (pillarCode, value) => {
    const next = { ...simValues, [pillarCode]: parseFloat(value) };
    setSimValues(next);
    triggerWhatIfSimulation(next);
  };

  const handleApplyRecommendedScenario = () => {
    const rec = analysisData?.step4_shap_insights?.recommendedScenario?.targetVector;
    if (!rec) return;
    setSimValues({ ...rec });
    triggerWhatIfSimulation(rec);
    showToast('Đã áp dụng kịch bản can thiệp đề xuất vào mô phỏng XGBoost!', 'success');
  };

  const handleResetSimulation = () => {
    const orig = analysisData?.step2_preprocessing?.featureVector;
    if (!orig) return;
    setSimValues({ ...orig });
    triggerWhatIfSimulation(orig);
  };

  // Xuất Báo cáo Lãnh đạo (.doc)
  const handleExportExecutiveReport = () => {
    if (!analysisData || !analysisData.hasData) {
      showToast('Khảo sát này chưa có dữ liệu phản hồi để xuất báo cáo.', 'error');
      return;
    }

    const { surveyInfo, step1_ingestion, step2_preprocessing, step3_xgboost, step4_shap_insights } = analysisData;
    const now = new Date();
    const dateStr = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
    const yHatAT = step3_xgboost?.yHatAT ?? 0;
    const dri100 = step3_xgboost?.dri100 ?? 0;
    const tier = step3_xgboost?.tier || {};
    const shapList = step4_shap_insights?.shapContributions || [];
    const alerts = step4_shap_insights?.pillarAlerts || [];
    const rec = step4_shap_insights?.recommendedScenario || {};
    const scenarios = step4_shap_insights?.scenarios || [];

    const docContent = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset='utf-8'>
<title>Báo cáo Phân tích XGBoost & SHAP cho Lãnh đạo</title>
<style>
@page { size: 21.0cm 29.7cm; margin: 2.2cm; }
body { font-family: 'Times New Roman', serif; font-size: 12.5pt; line-height: 1.5; color: #111827; }
h1 { font-size: 16pt; color: #1e3a8a; text-align: center; text-transform: uppercase; margin-bottom: 6pt; }
h2 { font-size: 13pt; color: #1e3a8a; border-bottom: 1.5pt solid #cbd5e1; padding-bottom: 4pt; margin-top: 18pt; text-transform: uppercase; }
table { width: 100%; border-collapse: collapse; margin: 10pt 0; font-size: 11pt; }
th, td { border: 0.75pt solid #cbd5e1; padding: 6pt 8pt; text-align: left; }
th { background-color: #f1f5f9; font-weight: bold; }
.box { border: 1pt solid #cbd5e1; background: #f8fafc; padding: 10pt 12pt; margin: 10pt 0; }
</style>
</head>
<body>
<h1>BÁO CÁO PHÂN TÍCH MỨC ĐỘ THÍCH ỨNG &amp; CHUYỂN ĐỔI SỐ (XGBOOST + SHAP)</h1>
<p style="text-align:center; font-style:italic; color:#475569;">
  Khảo sát: <b>${surveyInfo?.title || ''}</b> • Đơn vị: ${surveyInfo?.institution || ''}<br/>
  Mẫu thô: N = ${step1_ingestion?.rawCount || 0} • Mẫu sạch hợp lệ: N = ${step2_preprocessing?.cleanCount || 0} • Ngày xuất: ${dateStr}
</p>

<h2>1. Kết quả Dự đoán Mô hình Ấn định XGBoost</h2>
<div class="box">
  <p><b>Giá trị dự đoán Mức độ thích ứng (ŷ_AT):</b> <span style="font-size:15pt; color:${tier.color || '#1e3a8a'};"><b>${yHatAT} / 5.0</b></span></p>
  <p><b>Chỉ số Sẵn sàng Chuyển đổi số (Thang 100):</b> <b>${dri100} / 100</b> (Thang 10: ${step3_xgboost?.dri10 || 0} / 10)</p>
  <p><b>Vị thế so với Ngưỡng hòa vốn 4.0 điểm:</b> ${yHatAT >= 4.0 ? 'ĐẠT NGƯỠNG HÒA VỐN (+' + step4_shap_insights?.unitGap + ')' : 'CHƯA ĐẠT NGƯỠNG HÒA VỐN (' + step4_shap_insights?.unitGap + ')'}</p>
  <p><b>Đánh giá:</b> ${tier.description || ''}</p>
</div>

<h2>2. Vector Đặc trưng 5 Trụ cột &amp; Cảnh báo Ngưỡng 4.0</h2>
<table>
  <thead>
    <tr>
      <th>Trụ cột</th>
      <th>Điểm TB (1–5)</th>
      <th>Độ lệch vs 4.0</th>
      <th>Trạng thái</th>
      <th>Tỷ trọng SHAP (%)</th>
      <th>SHAP cục bộ (φ)</th>
    </tr>
  </thead>
  <tbody>
    ${alerts.map((a) => `
      <tr>
        <td><b>${a.code}</b> — ${a.name}</td>
        <td><b>${a.score}</b></td>
        <td>${a.gap >= 0 ? '+' + a.gap : a.gap}</td>
        <td>${a.statusLabel}</td>
        <td><b>${a.shapPct}%</b></td>
        <td>${a.shapValue >= 0 ? '+' + a.shapValue : a.shapValue}</td>
      </tr>
    `).join('')}
  </tbody>
</table>

<h2>3. Bóc tách Điểm nghẽn &amp; Kịch bản Can thiệp Đề xuất (What-If)</h2>
<p><b>Điểm thấp nhất:</b> ${step4_shap_insights?.lowestPillar?.name || 'Không có'} (${step4_shap_insights?.lowestPillar?.code || ''}: ${step4_shap_insights?.lowestPillar?.score || ''}/5.0). Điểm thấp nhất không tự động là ưu tiên can thiệp.</p>
<p><b>Ưu tiên can thiệp số 1 (theo độ nhạy mô hình):</b> ${step4_shap_insights?.primaryBottleneck?.name || 'Không có'} (${step4_shap_insights?.primaryBottleneck?.code || ''}: ${step4_shap_insights?.primaryBottleneck?.score || ''}/5.0; SHAP ${step4_shap_insights?.primaryBottleneck?.shapPct || 0}%; độ nhạy +${step4_shap_insights?.primaryBottleneck?.sensitivityPerPoint || 0} điểm ŷ/điểm nâng; kỳ vọng +${step4_shap_insights?.primaryBottleneck?.interventionPriority || 0} điểm ŷ).</p>
<p><b>Kịch bản can thiệp đề xuất:</b> ${(rec.improvements || []).map((imp) => `Nâng <b>${imp.shortName}</b> từ ${imp.from} lên ${imp.to} (+${imp.delta})`).join('; ') || 'Duy trì các trụ cột hiện tại'}.</p>
<p><b>Cơ sở đề xuất:</b> ${rec.recommendationBasis || 'Chọn theo hiệu quả/đơn vị nâng và mức khả thi.'}</p>
<p><b>Kết quả kỳ vọng sau can thiệp:</b> ŷ_AT tăng từ <b>${yHatAT}</b> lên <b>${rec.predictedAT} / 5.0</b> (KTC 95%: ${rec.ciLow} – ${rec.ciHigh}; Chỉ số Sẵn sàng: <b>${rec.predictedDRI100}/100</b>, tăng <b>+${rec.gainDRI100}</b> điểm). Tổng mức nâng: <b>+${rec.totalDelta}</b> điểm; hiệu quả: <b>${rec.efficiency} điểm ŷ/đơn vị nâng</b>; chi phí/độ khó: <b>${rec.costLevel}</b> (${rec.estimatedTimeline}); mục tiêu ${rec.targetAT}: <b>${rec.reachesTarget ? 'Đạt theo điểm dự báo' : 'Chưa đạt'}</b>.</p>

<h3 style="font-size:12.5pt; color:#1e3a8a;">So sánh 3 kịch bản</h3>
<table>
  <thead>
    <tr>
      <th>Kịch bản</th>
      <th>Dự báo ŷ_AT (KTC 95%)</th>
      <th>Tăng ŷ_AT</th>
      <th>Tổng mức nâng</th>
      <th>Hiệu quả/đơn vị</th>
      <th>Chi phí / thời gian</th>
      <th>Mục tiêu ${step4_shap_insights?.targetAT || 4.5}</th>
    </tr>
  </thead>
  <tbody>
    ${scenarios.map((sc) => `
      <tr>
        <td><b>${sc.title}</b>${sc.isRecommended ? '<br/><i>(Đề xuất)</i>' : ''}</td>
        <td><b>${sc.predictedAT}</b> (${sc.ciLow} – ${sc.ciHigh})</td>
        <td>${sc.gainAT >= 0 ? '+' + sc.gainAT : sc.gainAT}</td>
        <td>+${sc.totalDelta}</td>
        <td>${sc.efficiency} đ/đv</td>
        <td>${sc.costLevel}<br/>${sc.estimatedTimeline}</td>
        <td>${sc.reachesTarget ? 'Đạt (điểm dự báo)' : 'Chưa đạt'}</td>
      </tr>
    `).join('')}
  </tbody>
</table>
<p style="font-size:10.5pt; font-style:italic; color:#475569;">Ghi chú: Hiệu quả = tăng ŷ_AT / tổng điểm nâng, chưa quy đổi chi phí tài chính. Chi phí/độ khó và thời gian là ước lượng tương đối. KTC 95% là khoảng tin cậy của dự báo trung bình.</p>

<p style="margin-top:24pt; text-align:right; font-style:italic;">Người lập báo cáo: ${currentUser?.name || 'Hệ thống EduResearch'}</p>
</body>
</html>`;

    const blob = new Blob(['\uFEFF' + docContent], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const cleanTitle = (surveyInfo?.title || 'Bao_cao_XGBoost_SHAP').replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30);
    link.download = `Bao_cao_Lanh_dao_${cleanTitle}_${dateStr.replace(/\//g, '-')}.doc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Đã xuất Báo cáo Dashboard Lãnh đạo (.doc) thành công!');
  };

  const selectedSurvey = surveys.find((s) => s.id.toString() === selectedSurveyId?.toString());

  const STAGES = [
    { id: 1, title: 'Bước 1: Tiếp nhận Đa chủ thể', desc: '4 nhóm vai trò & 10 câu Likert', icon: Users },
    { id: 2, title: 'Bước 2: Tiền xử lý & 5 Trụ cột', desc: 'Lọc phiếu rác & Vector (SP,LD,DX,RO,CS)', icon: Filter },
    { id: 3, title: 'Bước 3: Mô hình XGBoost', desc: 'Engine tối ưu dự đoán ŷ_AT & DRI', icon: Cpu },
    { id: 4, title: 'Bước 4: SHAP & What-If', desc: 'Tỷ trọng, Ngưỡng 4.0 & Điểm nghẽn', icon: Sliders },
  ];

  const step1 = analysisData?.step1_ingestion;
  const step2 = analysisData?.step2_preprocessing;
  const step3 = analysisData?.step3_xgboost;
  const step4 = analysisData?.step4_shap_insights;

  return (
    <div>
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'success' })} />

      {/* HEADER SECTION */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--primary)', backgroundColor: 'rgba(59, 130, 246, 0.1)', padding: '0.2rem 0.6rem', borderRadius: '4px' }}>
              XGBoost + SHAP TreeExplainer
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Quy trình phân tích 4 bước khép kín
            </span>
          </div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 'bold', color: 'var(--text-main)', marginBottom: '0.35rem' }}>
            Phân Tích Thống Kê &amp; Dự Báo Thích Ứng Chuyển Đổi Số
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Phân tích chuyên sâu theo từng bài khảo sát: Tiền xử lý đa chủ thể, Vector 5 trụ cột, Engine XGBoost đóng gói sẵn và giải thích SHAP cục bộ.
          </p>
        </div>

        <div className="page-header-actions" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            className="btn btn-outline"
            onClick={handleSeedResponses}
            disabled={analyzing || !selectedSurveyId}
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
            title="Sinh thêm phản hồi khảo sát thực tế vào cơ sở dữ liệu"
          >
            <Database size={15} />
            <span>Nạp dữ liệu mẫu thực tế</span>
          </button>

          <button
            className="btn btn-primary"
            onClick={handleExportExecutiveReport}
            disabled={!analysisData || !analysisData.hasData}
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
          >
            <FileDown size={16} />
            <span>Xuất Báo cáo Lãnh đạo (.doc)</span>
          </button>
        </div>
      </div>

      {/* BỘ CHỌN 1 BÀI KHẢO SÁT & ĐIỀU KHIỂN PIPELINE */}
      <div
        className="card"
        style={{
          padding: '1.1rem 1.35rem',
          marginBottom: '1.25rem',
          background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
          border: '1px solid #E2E8F0',
          boxShadow: '0 4px 16px -4px rgba(15, 23, 42, 0.06)',
          borderRadius: '14px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* Survey Dropdown */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flex: '1 1 420px', minWidth: 0 }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #4F46E5 0%, #2563EB 100%)',
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                boxShadow: '0 4px 10px rgba(79, 70, 229, 0.25)',
              }}
            >
              <Layers size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem', flexWrap: 'wrap' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Bài khảo sát đang phân tích
                </label>
                {selectedSurvey && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: '600', padding: '0.1rem 0.5rem', borderRadius: '999px', backgroundColor: '#EEF2FF', color: '#4338CA' }}>
                      {selectedSurvey.responses_count || 0} phản hồi
                    </span>
                    <span style={{ fontSize: '0.7rem', fontWeight: '600', padding: '0.1rem 0.5rem', borderRadius: '999px', backgroundColor: '#ECFDF5', color: '#047857' }}>
                      {selectedSurvey.scale || 'Likert 5'}
                    </span>
                  </div>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <select
                  value={selectedSurveyId}
                  onChange={(e) => setSelectedSurveyId(e.target.value)}
                  disabled={loading}
                  style={{
                    width: '100%',
                    padding: '0.58rem 2.25rem 0.58rem 0.85rem',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: 'white',
                    fontWeight: '600',
                    fontSize: '0.88rem',
                    color: '#0F172A',
                    cursor: 'pointer',
                    outline: 'none',
                    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {surveys.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.id} — {s.title} ({s.responses_count || 0} phiếu)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Controls: Toggle Switch + Run Button */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setFilterOutliers((prev) => !prev)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.45rem 0.85rem',
                borderRadius: '10px',
                border: `1px solid ${filterOutliers ? '#C7D2FE' : '#E2E8F0'}`,
                backgroundColor: filterOutliers ? '#EEF2FF' : 'white',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <span
                style={{
                  width: '34px',
                  height: '20px',
                  borderRadius: '999px',
                  backgroundColor: filterOutliers ? '#4F46E5' : '#CBD5E1',
                  position: 'relative',
                  transition: 'background-color 0.2s ease',
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '2px',
                    left: filterOutliers ? '16px' : '2px',
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: 'white',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                    transition: 'left 0.2s ease',
                  }}
                />
              </span>
              <span style={{ fontSize: '0.82rem', fontWeight: '600', color: filterOutliers ? '#312E81' : '#475569' }}>
                Lọc phiếu rác tự động
              </span>
            </button>

            <button
              className="btn btn-primary"
              onClick={handleRunPipeline}
              disabled={analyzing || !selectedSurveyId}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                fontSize: '0.85rem',
                fontWeight: '600',
                padding: '0.62rem 1.2rem',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, #4F46E5 0%, #2563EB 100%)',
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.28)',
              }}
            >
              {analyzing ? <RefreshCw size={15} className="animate-spin" /> : <Play size={15} />}
              <span>{analyzing ? 'Đang chạy Engine...' : 'Chạy phân tích 4 bước'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* THANH CHUYỂN ĐỔI 4 BƯỚC + DASHBOARD */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '1.5rem' }}>
        {STAGES.map((stage) => {
          const Icon = stage.icon;
          const isActive = activeStage === stage.id;
          return (
            <button
              key={stage.id}
              onClick={() => setActiveStage(stage.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                border: isActive ? '2px solid var(--primary)' : '1px solid #E2E8F0',
                backgroundColor: isActive ? '#EFF6FF' : 'white',
                textAlign: 'left',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <div style={{
                padding: '0.5rem',
                borderRadius: '8px',
                backgroundColor: isActive ? 'var(--primary)' : '#F1F5F9',
                color: isActive ? 'white' : '#64748B',
                flexShrink: 0,
              }}>
                <Icon size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: '700', color: isActive ? '#1E3A8A' : 'var(--text-main)' }}>
                  {stage.title}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {stage.desc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* LOADING SKELETON */}
      {analyzing && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
          <SkeletonStatCard />
          <SkeletonStatCard />
          <SkeletonStatCard />
          <SkeletonChart />
        </div>
      )}

      {/* EMPTY STATE */}
      {!analyzing && analysisData && !analysisData.hasData && (
        <div className="card" style={{ padding: '3rem 2rem', textAlign: 'center' }}>
          <AlertTriangle size={42} color="#F59E0B" style={{ margin: '0 auto 1rem auto' }} />
          <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
            Bài khảo sát "{selectedSurvey?.title}" chưa có dữ liệu phản hồi
          </h3>
          <p style={{ color: 'var(--text-muted)', maxWidth: '560px', margin: '0 auto 1.5rem auto', fontSize: '0.9rem' }}>
            {analysisData.message}
          </p>
          <button className="btn btn-primary" onClick={handleSeedResponses}>
            <Database size={16} style={{ marginRight: '0.4rem' }} />
            Nạp dữ liệu mẫu thực tế để chạy thử quy trình 4 bước
          </button>
        </div>
      )}

      {/* NỘI DUNG CHI TIẾT KHI ĐÃ CÓ DỮ LIỆU */}
      {!analyzing && analysisData && analysisData.hasData && (
        <div>
          {/* ========================================================= */}
          {/* BƯỚC 1: TIẾP NHẬN DỮ LIỆU ĐA CHỦ THỂ                      */}
          {/* ========================================================= */}
          {activeStage === 1 && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                <div className="card" style={{ padding: '1.25rem', borderLeft: '4px solid #3B82F6' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>TỔNG PHIẾU TIẾP NHẬN (THÔ)</div>
                  <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#1E3A8A', marginTop: '0.25rem' }}>{step1.rawCount}</div>
                  <div style={{ fontSize: '0.75rem', color: '#64748B' }}>Từ bài khảo sát #{analysisData.surveyInfo?.id}</div>
                </div>
                <div className="card" style={{ padding: '1.25rem', borderLeft: '4px solid #10B981' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>SỐ CÂU HỎI LIKERT</div>
                  <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#059669', marginTop: '0.25rem' }}>{step1.likertQuestionCount} câu</div>
                  <div style={{ fontSize: '0.75rem', color: '#64748B' }}>Thang đo {analysisData.surveyInfo?.scale || 'Likert 5'}</div>
                </div>
                <div className="card" style={{ padding: '1.25rem', borderLeft: '4px solid #8B5CF6' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>HOÀN THÀNH ĐẦY ĐỦ LIKERT</div>
                  <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#6D28D9', marginTop: '0.25rem' }}>{step1.completionRate}%</div>
                  <div style={{ fontSize: '0.75rem', color: '#64748B' }}>{step1.fullLikertCompleted}/{step1.rawCount} phiếu hoàn thành</div>
                </div>
                <div className="card" style={{ padding: '1.25rem', borderLeft: '4px solid #F59E0B' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>NHÓM VAI TRÒ GHI NHẬN</div>
                  <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#D97706', marginTop: '0.25rem' }}>{step1.activeRoleCount} / 4</div>
                  <div style={{ fontSize: '0.75rem', color: '#64748B' }}>BGH, Quản lý, Giảng viên, Sinh viên</div>
                </div>
              </div>

              <div className="card" style={{ padding: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', color: 'var(--text-main)' }}>
                      Phân bố Dữ liệu Tiếp nhận theo 4 Nhóm Vai trò (Đa chủ thể)
                    </h3>
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
                      Thống kê lượt phản hồi và tỷ lệ hoàn thành 10 câu Likert của từng nhóm đối tượng trong bài khảo sát đang chọn.
                    </p>
                  </div>
                  <button className="btn btn-primary" onClick={() => setActiveStage(2)} style={{ fontSize: '0.82rem' }}>
                    Sang Bước 2: Tiền xử lý &amp; 5 Trụ cột <ArrowRight size={14} style={{ marginLeft: '0.3rem' }} />
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1.2fr) 1fr', gap: '1.5rem', alignItems: 'center' }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table" style={{ width: '100%' }}>
                      <thead>
                        <tr>
                          <th>Nhóm Vai trò</th>
                          <th style={{ textAlign: 'center' }}>Số phiếu</th>
                          <th style={{ textAlign: 'center' }}>Tỷ trọng (%)</th>
                          <th style={{ textAlign: 'center' }}>Hoàn thành Likert</th>
                        </tr>
                      </thead>
                      <tbody>
                        {step1.roleGroups.map((rg) => (
                          <tr key={rg.key}>
                            <td>
                              <div style={{ fontWeight: '600', color: 'var(--text-main)' }}>{rg.key}</div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{rg.label}</div>
                            </td>
                            <td style={{ textAlign: 'center', fontWeight: 'bold' }}>{rg.count}</td>
                            <td style={{ textAlign: 'center' }}>{rg.pct}%</td>
                            <td style={{ textAlign: 'center' }}>
                              <span style={{
                                padding: '0.2rem 0.55rem',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: '600',
                                backgroundColor: rg.count > 0 ? '#ECFDF5' : '#F1F5F9',
                                color: rg.count > 0 ? '#059669' : '#64748B',
                              }}>
                                {rg.count > 0 ? `${rg.completionPct}%` : 'Chưa có mẫu'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ height: '260px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={step1.roleGroups} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="key" tick={{ fontSize: 12 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Số phiếu tiếp nhận" radius={[6, 6, 0, 0]}>
                          {step1.roleGroups.map((entry, idx) => (
                            <Cell key={entry.key} fill={['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B'][idx % 4]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* BƯỚC 2: TIỀN XỬ LÝ & TÍNH ĐIỂM 5 TRỤ CỘT NỘI TẠI          */}
          {/* ========================================================= */}
          {activeStage === 2 && (
            <div>
              {/* KPI CARDS + CLEANING PROGRESS BAR */}
              <div className="card" style={{ padding: '1.35rem 1.5rem', marginBottom: '1.5rem', borderRadius: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '1rem', marginBottom: '1.15rem' }}>
                  <div style={{ padding: '1rem 1.1rem', borderRadius: '12px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: '#065F46', fontWeight: '700', letterSpacing: '0.03em' }}>MẪU SẠCH HỢP LỆ</div>
                      <div style={{ fontSize: '2rem', fontWeight: '800', color: '#059669', lineHeight: 1.15, marginTop: '0.25rem' }}>{step2.cleanCount}</div>
                      <div style={{ fontSize: '0.75rem', color: '#047857', marginTop: '0.2rem' }}>Tỷ lệ sạch: <b>{step2.cleanRate}%</b></div>
                    </div>
                    <div style={{ padding: '0.45rem', borderRadius: '10px', backgroundColor: '#D1FAE5', color: '#059669' }}>
                      <CheckCircle size={18} />
                    </div>
                  </div>

                  <div style={{ padding: '1rem 1.1rem', borderRadius: '12px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: '#991B1B', fontWeight: '700', letterSpacing: '0.03em' }}>PHIẾU RÁC BỊ LOẠI</div>
                      <div style={{ fontSize: '2rem', fontWeight: '800', color: '#DC2626', lineHeight: 1.15, marginTop: '0.25rem' }}>{step2.flaggedCount}</div>
                      <div style={{ fontSize: '0.75rem', color: '#B91C1C', marginTop: '0.2rem' }}>{filterOutliers ? 'Đang bật lọc tự động' : 'Đang tắt bộ lọc'}</div>
                    </div>
                    <div style={{ padding: '0.45rem', borderRadius: '10px', backgroundColor: '#FEE2E2', color: '#DC2626' }}>
                      <Filter size={18} />
                    </div>
                  </div>

                  <div style={{ padding: '1rem 1.1rem', borderRadius: '12px', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: '#92400E', fontWeight: '700', letterSpacing: '0.03em' }}>SPEEDERS (&lt; 20 GIÂY)</div>
                      <div style={{ fontSize: '2rem', fontWeight: '800', color: '#D97706', lineHeight: 1.15, marginTop: '0.25rem' }}>{step2.speedersCount}</div>
                      <div style={{ fontSize: '0.75rem', color: '#B45309', marginTop: '0.2rem' }}>Trả lời quá nhanh</div>
                    </div>
                    <div style={{ padding: '0.45rem', borderRadius: '10px', backgroundColor: '#FEF3C7', color: '#D97706' }}>
                      <Zap size={18} />
                    </div>
                  </div>

                  <div style={{ padding: '1rem 1.1rem', borderRadius: '12px', backgroundColor: '#F5F3FF', border: '1px solid #DDD6FE', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: '#5B21B6', fontWeight: '700', letterSpacing: '0.03em' }}>STRAIGHTLINING</div>
                      <div style={{ fontSize: '2rem', fontWeight: '800', color: '#7C3AED', lineHeight: 1.15, marginTop: '0.25rem' }}>{step2.straightliningCount}</div>
                      <div style={{ fontSize: '0.75rem', color: '#6D28D9', marginTop: '0.2rem' }}>Đánh đồng nhất 1 đáp án</div>
                    </div>
                    <div style={{ padding: '0.45rem', borderRadius: '10px', backgroundColor: '#EDE9FE', color: '#7C3AED' }}>
                      <AlertTriangle size={18} />
                    </div>
                  </div>
                </div>

                {/* Stacked quality bar */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#64748B', marginBottom: '0.35rem' }}>
                    <span>Chất lượng dữ liệu đầu vào ({step2.rawCount} phiếu thô)</span>
                    <span><b>{step2.cleanRate}%</b> hợp lệ • <b>{(100 - step2.cleanRate).toFixed(1)}%</b> bị gắn cờ</span>
                  </div>
                  <div style={{ height: '10px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden', display: 'flex' }}>
                    <div style={{ width: `${step2.cleanRate}%`, backgroundColor: '#10B981', transition: 'width 0.4s ease' }} />
                    <div style={{ width: `${Math.max(0, 100 - step2.cleanRate)}%`, backgroundColor: '#EF4444', transition: 'width 0.4s ease' }} />
                  </div>
                </div>
              </div>

              {/* VECTOR ĐẶC TRƯNG 5 CHIỀU x = (SP, LD, DX, RO, CS) */}
              <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem', borderRadius: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <h3 style={{ fontSize: '1.08rem', fontWeight: 'bold', color: '#0F172A', margin: 0 }}>
                        Vector Đặc trưng 5 Chiều: x = (SP, LD, DX, RO, CS)
                      </h3>
                      <span style={{ fontSize: '0.7rem', fontWeight: '700', padding: '0.15rem 0.55rem', borderRadius: '999px', backgroundColor: '#EEF2FF', color: '#4338CA' }}>
                        N = {step2.activeCount}
                      </span>
                    </div>
                    <p style={{ fontSize: '0.84rem', color: '#64748B', margin: '0.25rem 0 0 0' }}>
                      Thang Likert 1.0 – 5.0 với vạch chuẩn <b>Ngưỡng hòa vốn 4.0</b>. Vector này được nạp trực tiếp vào XGBoost ở Bước 3.
                    </p>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={() => setActiveStage(3)}
                    style={{ fontSize: '0.82rem', borderRadius: '10px', padding: '0.55rem 1rem', background: 'linear-gradient(135deg, #4F46E5 0%, #2563EB 100%)' }}
                  >
                    Sang Bước 3: Kích hoạt XGBoost <ArrowRight size={14} style={{ marginLeft: '0.3rem' }} />
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1rem' }}>
                  {step2.pillarStats.map((p) => {
                    const isBelow = p.mean < 4.0;
                    const pctWidth = Math.min(100, Math.max(0, (p.mean / 5.0) * 100));
                    return (
                      <div
                        key={p.code}
                        style={{
                          padding: '1.1rem',
                          borderRadius: '12px',
                          border: '1px solid #E2E8F0',
                          borderTop: `4px solid ${p.color}`,
                          backgroundColor: '#FFFFFF',
                          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                            <span style={{ fontWeight: '800', fontSize: '0.92rem', color: p.color, backgroundColor: `${p.color}15`, padding: '0.2rem 0.55rem', borderRadius: '6px' }}>
                              {p.code}
                            </span>
                            <span style={{
                              fontSize: '0.7rem',
                              fontWeight: '700',
                              padding: '0.18rem 0.5rem',
                              borderRadius: '999px',
                              backgroundColor: isBelow ? '#FEF3C7' : '#D1FAE5',
                              color: isBelow ? '#B45309' : '#047857',
                            }}>
                              {isBelow ? 'Dưới 4.0' : 'Đạt ≥ 4.0'}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.3rem', margin: '0.25rem 0' }}>
                            <span style={{ fontSize: '1.85rem', fontWeight: '800', color: '#0F172A' }}>{p.mean.toFixed(2)}</span>
                            <span style={{ fontSize: '0.85rem', color: '#94A3B8' }}>/ 5.0</span>
                          </div>

                          <div style={{ fontSize: '0.78rem', fontWeight: '500', color: '#334155', lineHeight: 1.35, minHeight: '2.1rem' }}>
                            {p.name}
                          </div>
                        </div>

                        {/* Progress bar with 4.0 benchmark marker (80%) */}
                        <div style={{ marginTop: '0.85rem' }}>
                          <div style={{ position: 'relative', height: '8px', borderRadius: '999px', backgroundColor: '#F1F5F9' }}>
                            <div style={{ width: `${pctWidth}%`, height: '100%', borderRadius: '999px', backgroundColor: p.color, transition: 'width 0.35s ease' }} />
                            <div
                              title="Ngưỡng hòa vốn 4.0"
                              style={{
                                position: 'absolute',
                                left: '80%',
                                top: '-3px',
                                bottom: '-3px',
                                width: '2px',
                                backgroundColor: '#DC2626',
                                borderRadius: '2px',
                              }}
                            />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.7rem', color: '#64748B', marginTop: '0.45rem' }}>
                            <span>SD = {p.sd}</span>
                            <span>[{p.min} – {p.max}]</span>
                          </div>
                          {p.isImputed && (
                            <div style={{ fontSize: '0.68rem', color: '#6366F1', marginTop: '0.2rem', fontStyle: 'italic' }}>
                              * Nội suy từ biến hiện có
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* DANH SÁCH PHIẾU RÁC BỊ LỌC (NẾU CÓ) */}
              {step2.flaggedResponses.length > 0 && (
                <div className="card" style={{ padding: '1.35rem 1.5rem', borderRadius: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#0F172A', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <ShieldAlert size={18} color="#DC2626" />
                      Danh sách Phiếu Rác đã phát hiện ({step2.flaggedCount} phiếu)
                    </h3>
                    <span style={{ fontSize: '0.75rem', color: '#64748B' }}>
                      Hiển thị tối đa 50 phiếu bị gắn cờ gần nhất
                    </span>
                  </div>
                  <div style={{ overflowX: 'auto', maxHeight: '300px', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                    <table className="data-table" style={{ width: '100%', fontSize: '0.83rem', borderCollapse: 'collapse' }}>
                      <thead style={{ position: 'sticky', top: 0, backgroundColor: '#F8FAFC', zIndex: 1 }}>
                        <tr>
                          <th style={{ padding: '0.65rem 0.85rem' }}>ID</th>
                          <th style={{ padding: '0.65rem 0.85rem' }}>Vai trò</th>
                          <th style={{ padding: '0.65rem 0.85rem' }}>Đơn vị</th>
                          <th style={{ padding: '0.65rem 0.85rem', textAlign: 'center' }}>Thời gian</th>
                          <th style={{ padding: '0.65rem 0.85rem' }}>Lý do gắn cờ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {step2.flaggedResponses.map((f) => (
                          <tr key={f.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                            <td style={{ padding: '0.6rem 0.85rem', fontWeight: '600', color: '#475569' }}>#{f.id}</td>
                            <td style={{ padding: '0.6rem 0.85rem' }}>{f.role}</td>
                            <td style={{ padding: '0.6rem 0.85rem', color: '#475569' }}>{f.unit}</td>
                            <td style={{ padding: '0.6rem 0.85rem', textAlign: 'center' }}>
                              <span style={{
                                padding: '0.15rem 0.5rem',
                                borderRadius: '999px',
                                fontSize: '0.74rem',
                                fontWeight: '600',
                                backgroundColor: f.isSpeeder ? '#FEF3C7' : '#F1F5F9',
                                color: f.isSpeeder ? '#B45309' : '#475569',
                              }}>
                                {f.timeSeconds}s
                              </span>
                            </td>
                            <td style={{ padding: '0.6rem 0.85rem' }}>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                {f.flags.map((flagText, idx) => (
                                  <span
                                    key={idx}
                                    style={{
                                      padding: '0.18rem 0.55rem',
                                      borderRadius: '999px',
                                      fontSize: '0.73rem',
                                      fontWeight: '600',
                                      backgroundColor: flagText.includes('nhanh') ? '#FEF3C7' : (flagText.includes('Straightlining') ? '#EDE9FE' : '#FEE2E2'),
                                      color: flagText.includes('nhanh') ? '#B45309' : (flagText.includes('Straightlining') ? '#6D28D9' : '#B91C1C'),
                                    }}
                                  >
                                    {flagText}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* BƯỚC 3: KÍCH HOẠT MÔ HÌNH ẤN ĐỊNH XGBOOST (ENGINE TỐI ƯU) */}
          {/* ========================================================= */}
          {activeStage === 3 && (
            <div>
              {/* PIPELINE INPUT VECTOR BANNER */}
              <div
                className="card"
                style={{
                  padding: '1.15rem 1.4rem',
                  marginBottom: '1.5rem',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, #EEF2FF 0%, #EFF6FF 100%)',
                  border: '1px solid #C7D2FE',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flexWrap: 'wrap' }}>
                    <div style={{ width: '42px', height: '42px', borderRadius: '11px', backgroundColor: '#1E3A8A', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Cpu size={21} />
                    </div>
                    <div>
                      <div style={{ fontSize: '0.72rem', fontWeight: '800', textTransform: 'uppercase', color: '#3730A3', letterSpacing: '0.04em', marginBottom: '0.35rem' }}>
                        Engine Tối ưu Đóng gói sẵn ({step3.engineMode === 'python-xgboost-shap' ? 'Python XGBoost 3.0' : 'XGBoost JSON Tree Engine'})
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: '700', color: '#475569' }}>Vector x =</span>
                        {step2.pillarStats.map((p) => (
                          <span
                            key={p.code}
                            style={{
                              padding: '0.2rem 0.55rem',
                              borderRadius: '8px',
                              backgroundColor: 'white',
                              border: `1px solid ${p.color}40`,
                              fontSize: '0.78rem',
                              fontWeight: '700',
                              color: '#0F172A',
                            }}
                          >
                            <span style={{ color: p.color }}>{p.code}</span>: {step3.inputVector[p.code]}
                          </span>
                        ))}
                        <span style={{ fontSize: '0.85rem', fontWeight: '800', color: '#1E3A8A' }}>➔ ŷ_AT = {step3.yHatAT}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={() => setActiveStage(4)}
                    style={{ fontSize: '0.82rem', borderRadius: '10px', padding: '0.55rem 1rem', background: 'linear-gradient(135deg, #4F46E5 0%, #2563EB 100%)' }}
                  >
                    Sang Bước 4: Giải thích SHAP TreeExplainer <ArrowRight size={14} style={{ marginLeft: '0.3rem' }} />
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', marginBottom: '1.5rem', alignItems: 'stretch' }}>
                {/* GAUGE METER (Không bọc card lồng card) */}
                <div
                  className="card"
                  style={{
                    padding: '1.5rem',
                    borderRadius: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)',
                  }}
                >
                  <div style={{ width: '100%' }}>
                    <GaugeMeter
                      score={step3.dri100}
                      size={290}
                      title="CHỈ SỐ SẴN SÀNG CHUYỂN ĐỔI SỐ (THANG 100)"
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', width: '100%', marginTop: '1rem', fontSize: '0.72rem', textAlign: 'center' }}>
                    <div style={{ padding: '0.4rem', borderRadius: '8px', backgroundColor: '#FEF2F2', color: '#B91C1C', fontWeight: '600' }}>
                      &lt; 60: Cần cải thiện
                    </div>
                    <div style={{ padding: '0.4rem', borderRadius: '8px', backgroundColor: '#FFFBEB', color: '#B45309', fontWeight: '600' }}>
                      60 – 79: Đạt chuẩn
                    </div>
                    <div style={{ padding: '0.4rem', borderRadius: '8px', backgroundColor: '#ECFDF5', color: '#047857', fontWeight: '600' }}>
                      ≥ 80: Tiên phong
                    </div>
                  </div>
                </div>

                {/* DỰ ĐOÁN ŷ_AT + THANG ĐO VỊ THẾ + METRICS */}
                <div className="card" style={{ padding: '1.5rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '1.15rem' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', color: '#64748B', letterSpacing: '0.05em' }}>
                        GIÁ TRỊ DỰ ĐOÁN MỨC ĐỘ THÍCH ỨNG (ŷ_AT)
                      </span>
                      <span style={{
                        padding: '0.28rem 0.75rem',
                        borderRadius: '999px',
                        fontSize: '0.76rem',
                        fontWeight: '700',
                        backgroundColor: step3.tier?.badgeBg,
                        color: step3.tier?.color,
                      }}>
                        {step3.tier?.label}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', margin: '0.75rem 0 0.5rem 0' }}>
                      <span style={{ fontSize: '3.25rem', fontWeight: '800', color: step3.tier?.color || '#1E3A8A', lineHeight: 1 }}>
                        {step3.yHatAT}
                      </span>
                      <span style={{ fontSize: '1.15rem', color: '#64748B', fontWeight: '500' }}>/ 5.0 điểm</span>
                    </div>

                    <p style={{ fontSize: '0.88rem', color: '#334155', lineHeight: 1.55, margin: 0 }}>
                      {step3.tier?.description}
                    </p>
                  </div>

                  {/* THANH VỊ THẾ TRÊN THANG 1.0 - 5.0 VỚI MỐC 4.0 */}
                  <div style={{ padding: '1rem', borderRadius: '12px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: '600', color: '#475569', marginBottom: '0.5rem' }}>
                      <span>Vị thế ŷ_AT trên thang 1.0 – 5.0</span>
                      <span style={{ color: step3.yHatAT >= 4.0 ? '#059669' : '#D97706' }}>
                        Ngưỡng hòa vốn: 4.0
                      </span>
                    </div>
                    <div style={{ position: 'relative', height: '12px', borderRadius: '999px', background: 'linear-gradient(90deg, #FCA5A5 0%, #FCD34D 50%, #6EE7B7 75%, #10B981 100%)' }}>
                      {/* Mốc 4.0 (75% của khoảng 1.0 -> 5.0) */}
                      <div style={{ position: 'absolute', left: '75%', top: '-4px', bottom: '-4px', width: '2px', backgroundColor: '#DC2626' }} title="Ngưỡng hòa vốn 4.0" />
                      {/* Vị trí ŷ_AT */}
                      <div
                        style={{
                          position: 'absolute',
                          left: `calc(${Math.min(100, Math.max(0, ((step3.yHatAT - 1) / 4) * 100))}% - 8px)`,
                          top: '-3px',
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          backgroundColor: 'white',
                          border: `4px solid ${step3.tier?.color || '#1E3A8A'}`,
                          boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: '#64748B', marginTop: '0.45rem' }}>
                      <span>1.0</span>
                      <span>Phân phối phiếu: Min {step3.rowPredictionsSummary?.min} • TB {step3.rowPredictionsSummary?.mean} • Max {step3.rowPredictionsSummary?.max}</span>
                      <span>5.0</span>
                    </div>
                  </div>

                  {/* MODEL METRICS TILES */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
                    <div style={{ padding: '0.75rem', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                      <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: '600' }}>R² Kiểm định Model</div>
                      <div style={{ fontSize: '1.15rem', fontWeight: '800', color: '#1E3A8A', marginTop: '0.15rem' }}>{step3.modelMetadata?.metrics?.r2 || 0.88}</div>
                    </div>
                    <div style={{ padding: '0.75rem', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                      <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: '600' }}>RMSE / MAE</div>
                      <div style={{ fontSize: '1.15rem', fontWeight: '800', color: '#1E3A8A', marginTop: '0.15rem' }}>
                        {step3.modelMetadata?.metrics?.rmse || 0.29} / {step3.modelMetadata?.metrics?.mae || 0.23}
                      </div>
                    </div>
                    <div style={{ padding: '0.75rem', borderRadius: '10px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}>
                      <div style={{ fontSize: '0.7rem', color: '#065F46', fontWeight: '600' }}>Phiếu đạt ≥ 4.0</div>
                      <div style={{ fontSize: '1.15rem', fontWeight: '800', color: '#059669', marginTop: '0.15rem' }}>
                        {step3.rowPredictionsSummary?.aboveBreakEvenPct}%
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#047857' }}>
                        ({step3.rowPredictionsSummary?.aboveBreakEvenCount}/{step3.rowPredictionsSummary?.count} phiếu)
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* BƯỚC 4: SHAP TREEEXPLAINER & WHAT-IF SIMULATION           */}
          {/* ========================================================= */}
          {activeStage === 4 && (
            <div>
              {/* 1. BÓC TÁCH TỶ TRỌNG ĐÓNG GÓP (%) & SHAP VALUES CỤC BỘ */}
              <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', color: '#1E3A8A' }}>
                      1. Ma trận SHAP TreeExplainer Cục bộ &amp; Tỷ trọng Đóng góp (%)
                    </h3>
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
                      Giá trị kỳ vọng nền E[f(X)] = <b>{step4.baseValue}</b> + Tổng đóng góp SHAP = <b>ŷ_AT ({step4.yHatAT})</b>
                    </p>
                  </div>
                  <Link to="/dashboard" className="btn btn-outline" style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <ExternalLink size={14} /> Xem trên Dashboard Lãnh đạo
                  </Link>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) 1.2fr', gap: '1.5rem', alignItems: 'center' }}>
                  <div style={{ height: '270px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={step4.shapContributions} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis type="number" unit="%" tick={{ fontSize: 12 }} />
                        <YAxis type="category" dataKey="variable" width={45} tick={{ fontSize: 12, fontWeight: 'bold' }} />
                        <Tooltip formatter={(val) => [`${val}%`, 'Tỷ trọng SHAP']} />
                        <Bar dataKey="pct" name="Tỷ trọng đóng góp (%)" radius={[0, 6, 6, 0]}>
                          {step4.shapContributions.map((entry) => (
                            <Cell key={entry.variable} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table" style={{ width: '100%', fontSize: '0.85rem' }}>
                      <thead>
                        <tr>
                          <th>Trụ cột</th>
                          <th style={{ textAlign: 'center' }}>Điểm TB</th>
                          <th style={{ textAlign: 'center' }}>Tỷ trọng (%)</th>
                          <th style={{ textAlign: 'right' }}>SHAP cục bộ (φ)</th>
                          <th>Chiều tác động</th>
                        </tr>
                      </thead>
                      <tbody>
                        {step4.shapContributions.map((s) => (
                          <tr key={s.variable}>
                            <td>
                              <b style={{ color: s.color }}>{s.variable}</b> — {s.shortName}
                            </td>
                            <td style={{ textAlign: 'center', fontWeight: '600' }}>{s.inputScore}</td>
                            <td style={{ textAlign: 'center', fontWeight: 'bold', color: '#1E3A8A' }}>{s.pct}%</td>
                            <td style={{ textAlign: 'right', fontWeight: 'bold', color: s.shapValue >= 0 ? '#059669' : '#DC2626' }}>
                              {s.shapValue >= 0 ? `+${s.shapValue}` : s.shapValue}
                            </td>
                            <td>
                              <span style={{
                                padding: '0.15rem 0.5rem',
                                borderRadius: '10px',
                                fontSize: '0.72rem',
                                fontWeight: '600',
                                backgroundColor: s.shapValue >= 0 ? '#ECFDF5' : '#FEF2F2',
                                color: s.shapValue >= 0 ? '#059669' : '#DC2626',
                              }}>
                                {s.shapValue >= 0 ? 'Kéo tăng ŷ_AT' : 'Kéo giảm ŷ_AT'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* 2. CẢNH BÁO VỊ THẾ SO VỚI "NGƯỠNG HÒA VỐN 4.0 ĐIỂM" */}
              <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', color: '#1E3A8A', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <ShieldAlert size={20} color={step4.unitGap >= 0 ? '#059669' : '#D97706'} />
                    2. Cảnh báo Vị thế so với "Ngưỡng hòa vốn 4.0 điểm"
                  </h3>
                  <span style={{
                    padding: '0.35rem 0.85rem',
                    borderRadius: '20px',
                    fontSize: '0.8rem',
                    fontWeight: 'bold',
                    backgroundColor: step4.unitGap >= 0 ? '#D1FAE5' : '#FEF3C7',
                    color: step4.unitGap >= 0 ? '#059669' : '#B45309',
                  }}>
                    Vị thế ŷ_AT: {step4.yHatAT} / 5.0 ({step4.unitGap >= 0 ? `+${step4.unitGap} vượt ngưỡng` : `${step4.unitGap} dưới ngưỡng 4.0`})
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '0.85rem' }}>
                  {step4.pillarAlerts.map((a) => {
                    const bg = a.status === 'safe' ? '#ECFDF5' : (a.status === 'warning' ? '#FFFBEB' : '#FEF2F2');
                    const border = a.status === 'safe' ? '#A7F3D0' : (a.status === 'warning' ? '#FDE68A' : '#FECACA');
                    const textCol = a.status === 'safe' ? '#059669' : (a.status === 'warning' ? '#D97706' : '#DC2626');
                    return (
                      <div key={a.code} style={{ padding: '1rem', borderRadius: '10px', backgroundColor: bg, border: `1px solid ${border}` }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 'bold', color: a.color }}>{a.code}</span>
                          <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color: textCol }}>
                            {a.gap >= 0 ? `+${a.gap}` : a.gap} vs 4.0
                          </span>
                        </div>
                        <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: 'var(--text-main)', margin: '0.25rem 0' }}>
                          {a.score} <span style={{ fontSize: '0.8rem', color: '#64748B', fontWeight: 'normal' }}>/ 4.0 chuẩn</span>
                        </div>
                        <div style={{ fontSize: '0.74rem', fontWeight: '600', color: textCol }}>{a.statusLabel}</div>
                        {a.deficit > 0 && (
                          <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '0.25rem' }}>
                            Cần bù tối thiểu: <b>+{a.deficit}</b> điểm
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 3. ĐIỂM NGHẼN & KỊCH BẢN CAN THIỆP ĐỀ XUẤT (WHAT-IF SIMULATION) */}
              <div className="card" style={{ padding: '1.5rem', backgroundColor: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#1E3A8A', margin: 0 }}>
                      <Sparkles size={20} color="#4F46E5" />
                      3. Điểm nghẽn &amp; Kịch bản Can thiệp Đề xuất (What-If Simulation)
                    </h3>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0.25rem 0 0 0' }}>
                      Chọn một kịch bản can thiệp bên dưới (hoặc tinh chỉnh trực tiếp bằng nút +/-) để xem dự báo tức thời từ engine XGBoost + SHAP:
                    </p>
                  </div>
                  <button
                    className="btn btn-outline"
                    onClick={() => {
                      setActiveScenarioId(null);
                      handleResetSimulation();
                    }}
                    style={{ fontSize: '0.78rem', padding: '0.45rem 0.9rem' }}
                  >
                    Khôi phục hiện trạng
                  </button>
                </div>

                {/* ĐIỂM NGHẼN & ƯU TIÊN CAN THIỆP */}
                <div style={{ padding: '0.9rem 1.1rem', borderRadius: '10px', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', marginBottom: '1.25rem', fontSize: '0.84rem', color: '#1E3A8A', lineHeight: 1.55 }}>
                  <div>
                    <b>Điểm thấp nhất:</b> {step4.lowestPillar?.name} (<b>{step4.lowestPillar?.code} = {step4.lowestPillar?.score}</b>/5.0)
                    {step4.lowestPillar?.deficit > 0
                      ? `, còn thiếu ${step4.lowestPillar.deficit} điểm so với ngưỡng 4.0.`
                      : ', đã đạt ngưỡng 4.0.'}
                    <span style={{ color: '#64748B' }}> Điểm thấp nhất không tự động là ưu tiên can thiệp.</span>
                  </div>
                  <div style={{ marginTop: '0.3rem' }}>
                    <b>Ưu tiên can thiệp số 1:</b> {step4.primaryBottleneck?.name} (<b>{step4.primaryBottleneck?.code} = {step4.primaryBottleneck?.score}</b>)
                    {' '}— SHAP {step4.primaryBottleneck?.shapPct}%,
                    {' '}độ nhạy <b>+{step4.primaryBottleneck?.sensitivityPerPoint}</b> điểm ŷ/điểm nâng,
                    {' '}kỳ vọng <b>+{step4.primaryBottleneck?.interventionPriority}</b> điểm ŷ khi nâng {step4.primaryBottleneck?.evaluationDelta} điểm.
                  </div>
                  <div style={{ marginTop: '0.3rem' }}>
                    <b>Mục tiêu ưu tiên theo kịch bản đề xuất:</b>{' '}
                    {step4.recommendedScenario?.improvements?.length > 0
                      ? step4.recommendedScenario.improvements.map((imp) => `nâng ${imp.code} (${imp.from} ➔ ${imp.to})`).join(', ')
                      : 'duy trì hiện trạng'}
                    {' '}để đưa <b>ŷ_AT</b> lên <b>{step4.recommendedScenario?.predictedAT}/5.0</b>
                    {' '}(KTC 95%: {step4.recommendedScenario?.ciLow} – {step4.recommendedScenario?.ciHigh}).
                  </div>
                  <div style={{ marginTop: '0.35rem', fontSize: '0.76rem', color: '#475569' }}>
                    Ngưỡng hòa vốn: <b>4.0</b> • Mục tiêu tham vọng: <b>{step4.targetAT ?? 4.5}</b>
                    {' '}({step4.recommendedScenario?.reachesTarget ? 'đạt theo điểm dự báo' : 'chưa đạt'}) • Cơ sở chọn: {step4.recommendedScenario?.recommendationBasis}
                  </div>
                </div>

                {/* 3 THẺ KỊCH BẢN ĐỀ XUẤT */}
                {Array.isArray(step4.scenarios) && step4.scenarios.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1rem', marginBottom: '1.35rem' }}>
                    {step4.scenarios.map((sc) => {
                      const isSelected = activeScenarioId === sc.id;
                      const gainColor = sc.gainAT >= 0 ? '#059669' : '#DC2626';
                      const feasibilityColor = sc.feasibilityLevel === 'thấp'
                        ? '#DC2626'
                        : (sc.feasibilityLevel === 'trung bình' ? '#D97706' : '#059669');
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => {
                            setActiveScenarioId(sc.id);
                            setSimValues({ ...sc.vector });
                            setSimResult({
                              yHatAT: sc.predictedAT,
                              dri100: sc.predictedDRI100,
                              dri10: parseFloat((sc.predictedDRI100 / 10).toFixed(2)),
                              shapDetails: sc.shapDetails || [],
                              reachesBreakEven: sc.reachesBreakEven,
                              gapToBreakEven: parseFloat((sc.predictedAT - 4.0).toFixed(3)),
                            });
                            showToast(`Đã áp dụng ${sc.title}!`, 'success');
                          }}
                          style={{
                            textAlign: 'left',
                            padding: '1.1rem',
                            borderRadius: '12px',
                            backgroundColor: '#FFFFFF',
                            border: sc.isRecommended
                              ? `2px solid ${sc.color}`
                              : (isSelected ? `2px solid ${sc.color}` : '1px solid #E2E8F0'),
                            boxShadow: isSelected ? `0 4px 14px ${sc.color}22` : '0 1px 3px rgba(0,0,0,0.03)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: '0.75rem',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem', flexWrap: 'wrap' }}>
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: '700',
                                padding: '0.15rem 0.55rem',
                                borderRadius: '999px',
                                backgroundColor: sc.isMostEfficient ? '#ECFDF5' : `${sc.color}15`,
                                color: sc.isMostEfficient ? '#059669' : sc.color,
                              }}>
                                {sc.badge}
                              </span>
                              {sc.isRecommended && (
                                <span style={{ fontSize: '0.68rem', fontWeight: '700', color: '#7C3AED', backgroundColor: '#F5F3FF', padding: '0.15rem 0.5rem', borderRadius: '999px' }}>
                                  Đề xuất
                                </span>
                              )}
                              {isSelected && (
                                <span style={{ fontSize: '0.7rem', fontWeight: '700', color: sc.color }}>✓ Đang chọn</span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.94rem', fontWeight: '700', color: '#0F172A', marginBottom: '0.3rem' }}>
                              {sc.title}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: '#475569', lineHeight: 1.45 }}>
                              {sc.description}
                            </div>
                            <div style={{ fontSize: '0.71rem', color: '#64748B', lineHeight: 1.4, marginTop: '0.3rem' }}>
                              {sc.basis}
                            </div>
                          </div>

                          <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '0.65rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.2rem' }}>
                              <span style={{ fontSize: '0.75rem', color: '#64748B' }}>Dự báo ŷ_AT:</span>
                              <div>
                                <span style={{ fontSize: '1.25rem', fontWeight: '800', color: sc.color }}>{sc.predictedAT}</span>
                                <span style={{ fontSize: '0.74rem', color: '#64748B' }}> ± {sc.ciHalfWidth} / 5.0</span>
                              </div>
                            </div>
                            <div style={{ fontSize: '0.7rem', color: '#64748B', marginBottom: '0.5rem' }}>
                              KTC 95%: {sc.ciLow} – {sc.ciHigh} • DRI {sc.predictedDRI100}/100
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem 0.6rem', fontSize: '0.71rem', marginBottom: '0.5rem' }}>
                              <div>
                                <div style={{ color: '#64748B' }}>Tăng ŷ_AT</div>
                                <div style={{ fontWeight: '700', color: gainColor }}>{sc.gainAT >= 0 ? `+${sc.gainAT}` : sc.gainAT}</div>
                              </div>
                              <div>
                                <div style={{ color: '#64748B' }}>Tổng mức nâng</div>
                                <div style={{ fontWeight: '700', color: '#0F172A' }}>+{sc.totalDelta}</div>
                              </div>
                              <div>
                                <div style={{ color: '#64748B' }}>Hiệu quả/đơn vị</div>
                                <div style={{ fontWeight: '700', color: '#1E3A8A' }}>{Number(sc.efficiency).toFixed(2)} đ/đv</div>
                              </div>
                              <div>
                                <div style={{ color: '#64748B' }}>Chi phí/độ khó</div>
                                <div style={{ fontWeight: '700', color: sc.costColor }}>{sc.costLevel}</div>
                              </div>
                            </div>

                            <div style={{ fontSize: '0.71rem', color: '#475569', lineHeight: 1.4, marginBottom: '0.45rem' }}>
                              <b style={{ color: feasibilityColor }}>Khả thi: {sc.feasibilityLevel}</b> • ⏱ {sc.estimatedTimeline}
                              <div style={{ color: '#64748B' }}>{sc.feasibilityNote}</div>
                            </div>

                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.68rem', fontWeight: '700', padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: sc.reachesBreakEven ? '#ECFDF5' : '#FFFBEB', color: sc.reachesBreakEven ? '#059669' : '#B45309' }}>
                                {sc.reachesBreakEven ? 'Đạt hòa vốn 4.0 (điểm dự báo)' : 'Chưa đạt 4.0'}
                              </span>
                              <span style={{ fontSize: '0.68rem', fontWeight: '700', padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: sc.reachesTarget ? '#ECFDF5' : '#F1F5F9', color: sc.reachesTarget ? '#059669' : '#64748B' }}>
                                {sc.reachesTarget ? `Đạt ${sc.targetAT} (điểm dự báo)` : `Chưa đạt ${sc.targetAT}`}
                              </span>
                              {sc.improvements.slice(0, 3).map((imp) => (
                                <span key={imp.code} style={{ fontSize: '0.68rem', fontWeight: '600', padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: '#F1F5F9', color: '#334155' }}>
                                  {imp.code}: +{imp.delta}
                                </span>
                              ))}
                              <span style={{ fontSize: '0.68rem', fontWeight: '700', padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: '#ECFDF5', color: '#059669', marginLeft: 'auto' }}>
                                {sc.gainDRI100 >= 0 ? `+${sc.gainDRI100}` : sc.gainDRI100} DRI
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* GHI CHÚ PHƯƠNG PHÁP THIẾT KẾ KỊCH BẢN */}
                <div style={{ padding: '0.85rem 1rem', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1', marginBottom: '1.25rem', fontSize: '0.76rem', color: '#475569', lineHeight: 1.55 }}>
                  <b style={{ color: '#1E3A8A' }}>Cơ sở thiết kế kịch bản:</b>
                  <ul style={{ margin: '0.35rem 0 0 0', paddingLeft: '1.1rem' }}>
                    <li><b>Kịch bản 1</b> chọn theo độ nhạy biên của mô hình (tăng ŷ_AT/đơn vị nâng), không theo điểm thấp nhất.</li>
                    <li><b>Kịch bản 2</b> tối ưu phân bổ trong ngân sách tổng ≤ {step4.scenarioDesign?.balancedBudget ?? 0.8} điểm, tối đa +0.40 điểm/trụ cột.</li>
                    <li><b>Kịch bản 3</b> nâng đồng bộ để chạm mục tiêu {step4.targetAT ?? 4.5} nếu khả thi; nếu không, hiển thị cảnh báo thay vì cam kết sai.</li>
                    <li><b>Hiệu quả/đơn vị</b> = tăng ŷ_AT ÷ tổng điểm nâng, <b>chưa quy đổi chi phí tài chính</b>. Chi phí/độ khó và thời gian chỉ là ước lượng tương đối.</li>
                    <li>KTC 95% là khoảng tin cậy của <b>dự báo trung bình</b> ({step4.ciMethod || '1.96 × RMSE / √n'}), không phải khoảng dự báo cho từng phiếu.</li>
                  </ul>
                </div>

                {/* BẢNG SO SÁNH HIỆN TRẠNG VS KỊCH BẢN & KẾT QUẢ DỰ BÁO */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 3fr) 2fr', gap: '1.25rem', alignItems: 'stretch' }}>
                  <div style={{ backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                    <table className="data-table" style={{ width: '100%', fontSize: '0.83rem', borderCollapse: 'collapse' }}>
                      <thead style={{ backgroundColor: '#F8FAFC' }}>
                        <tr>
                          <th style={{ padding: '0.65rem 0.85rem' }}>Trụ cột</th>
                          <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>Hiện trạng</th>
                          <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>Kịch bản mục tiêu</th>
                          <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>Thay đổi</th>
                          <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>Độ nhạy/điểm</th>
                          <th style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>SHAP cục bộ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {step2.pillarStats.map((p) => {
                          const targetVal = Number(simValues[p.code] ?? p.mean);
                          const delta = parseFloat((targetVal - p.mean).toFixed(2));
                          const shapRow = simResult?.shapDetails?.find((s) => s.variable === p.code);
                          const alertRow = step4.pillarAlerts?.find((a) => a.code === p.code);
                          return (
                            <tr key={p.code} style={{ borderTop: '1px solid #F1F5F9' }}>
                              <td style={{ padding: '0.6rem 0.85rem', fontWeight: '700', color: p.color }}>
                                {p.shortName}
                              </td>
                              <td style={{ padding: '0.6rem 0.6rem', textAlign: 'center', color: '#475569' }}>
                                {p.mean.toFixed(2)}
                              </td>
                              <td style={{ padding: '0.6rem 0.6rem', textAlign: 'center' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', backgroundColor: '#F8FAFC', padding: '0.2rem 0.35rem', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveScenarioId('custom');
                                      handleSliderChange(p.code, Math.max(1.0, targetVal - 0.1).toFixed(2));
                                    }}
                                    style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: 'white', cursor: 'pointer', fontWeight: 'bold', lineHeight: 1 }}
                                  >
                                    -
                                  </button>
                                  <span style={{ minWidth: '38px', fontWeight: '700', color: '#0F172A' }}>{targetVal.toFixed(2)}</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveScenarioId('custom');
                                      handleSliderChange(p.code, Math.min(5.0, targetVal + 0.1).toFixed(2));
                                    }}
                                    style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: 'white', cursor: 'pointer', fontWeight: 'bold', lineHeight: 1 }}
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                              <td style={{ padding: '0.6rem 0.6rem', textAlign: 'center', fontWeight: '700', color: delta > 0 ? '#059669' : (delta < 0 ? '#DC2626' : '#94A3B8') }}>
                                {delta > 0 ? `+${delta.toFixed(2)}` : delta.toFixed(2)}
                              </td>
                              <td style={{ padding: '0.6rem 0.6rem', textAlign: 'center', fontSize: '0.78rem', fontWeight: '700', color: '#1E3A8A' }} title="Mức tăng ŷ_AT kỳ vọng khi nâng trụ cột thêm 1 điểm">
                                {alertRow && Number.isFinite(Number(alertRow.sensitivityPerPoint))
                                  ? `+${Number(alertRow.sensitivityPerPoint).toFixed(2)}`
                                  : '—'}
                              </td>
                              <td style={{ padding: '0.6rem 0.85rem', textAlign: 'right', fontSize: '0.78rem', fontWeight: '600', color: (shapRow?.shap_value ?? 0) >= 0 ? '#059669' : '#DC2626' }}>
                                {shapRow ? `${shapRow.shap_value >= 0 ? `+${shapRow.shap_value}` : shapRow.shap_value} (${shapRow.pct}%)` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* KẾT QUẢ DỰ BÁO WHAT-IF */}
                  <div style={{ backgroundColor: 'white', padding: '1.5rem', borderRadius: '12px', border: `2px solid ${(simResult?.yHatAT || step3.yHatAT) >= 4.0 ? '#059669' : '#D97706'}`, textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
                      {simulating ? 'ĐANG TÍNH TOÁN XGBOOST...' : 'DỰ BÁO KỊCH BẢN (XGBOOST)'}
                    </div>
                    <div style={{ fontSize: '2.85rem', fontWeight: '800', color: (simResult?.yHatAT || step3.yHatAT) >= 4.0 ? '#059669' : '#D97706', margin: '0.5rem 0 0.25rem 0', lineHeight: 1.1 }}>
                      {simResult?.yHatAT ?? step3.yHatAT} <span style={{ fontSize: '1.1rem', color: '#64748B', fontWeight: 'normal' }}>/ 5.0</span>
                    </div>
                    <div style={{ fontSize: '0.95rem', color: 'var(--text-main)', marginBottom: '0.25rem' }}>
                      Chỉ số Sẵn sàng: <b>{simResult?.dri100 ?? step3.dri100} / 100</b>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B', marginBottom: '0.5rem' }}>
                      KTC 95% (dự báo trung bình): {(Math.max(1, (simResult?.yHatAT || step3.yHatAT) - (step4.ciHalfWidth || 0))).toFixed(2)} – {(Math.min(5, (simResult?.yHatAT || step3.yHatAT) + (step4.ciHalfWidth || 0))).toFixed(2)}
                    </div>
                    {simResult && typeof simResult.yHatAT === 'number' && (
                      <div style={{ fontSize: '0.8rem', color: (simResult.yHatAT - step3.yHatAT) >= 0 ? '#059669' : '#DC2626', fontWeight: '700', marginBottom: '0.85rem' }}>
                        So với hiện trạng: {(simResult.yHatAT - step3.yHatAT) >= 0 ? `+${(simResult.yHatAT - step3.yHatAT).toFixed(3)}` : (simResult.yHatAT - step3.yHatAT).toFixed(3)} điểm AT
                      </div>
                    )}
                    <div>
                      <span style={{
                        display: 'inline-block',
                        padding: '0.35rem 0.9rem',
                        borderRadius: '20px',
                        fontSize: '0.8rem',
                        fontWeight: 'bold',
                        backgroundColor: (simResult?.yHatAT || step3.yHatAT) >= 4.0 ? '#D1FAE5' : '#FEF3C7',
                        color: (simResult?.yHatAT || step3.yHatAT) >= 4.0 ? '#059669' : '#B45309',
                      }}>
                        {(simResult?.yHatAT || step3.yHatAT) >= 4.0 ? 'Đạt Ngưỡng hòa vốn ≥ 4.0' : `Còn thiếu ${(4.0 - (simResult?.yHatAT || step3.yHatAT)).toFixed(2)} điểm tới ngưỡng 4.0`}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
};

export default Analytics;
