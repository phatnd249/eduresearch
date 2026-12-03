import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { dashboardAPI, surveysAPI } from '../services/api';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  BarChart, Bar, Legend
} from 'recharts';
import { ClipboardList, MessageSquare, CheckCircle, BarChart2, Plus, ArrowRight, Compass, Sparkles, Filter, AlertTriangle, RefreshCw, Target, Cpu } from 'lucide-react';
import GaugeMeter from '../components/GaugeMeter';
import { Skeleton, SkeletonStatCard, SkeletonChart } from '../components/Skeleton';

const PALETTE = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#6366F1'];

const Dashboard = () => {
  const { currentUser } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedSurveyId, setSelectedSurveyId] = useState('all');
  const [execAnalysis, setExecAnalysis] = useState(null);
  const [execLoading, setExecLoading] = useState(false);

  const fetchDashboardStats = async (surveyId) => {
    try {
      setLoading(true);
      setError(null);
      const result = await dashboardAPI.getStats(surveyId);
      setData(result || {});

      // Nạp Báo cáo Dashboard XGBoost & SHAP cho Lãnh đạo
      const list = Array.isArray(result?.surveysList) ? result.surveysList : [];
      const targetId = surveyId !== 'all'
        ? surveyId
        : (list.find((s) => (s.responses_count || 0) > 0)?.id || list[0]?.id);
      if (targetId) {
        setExecLoading(true);
        try {
          const mlData = await surveysAPI.getAnalysis(targetId, true);
          setExecAnalysis(mlData);
        } catch (mlErr) {
          console.warn('Could not load executive XGBoost/SHAP summary:', mlErr.message);
          setExecAnalysis(null);
        } finally {
          setExecLoading(false);
        }
      } else {
        setExecAnalysis(null);
      }
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
      setError(err?.message || 'Không thể tải dữ liệu bảng điều khiển.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardStats(selectedSurveyId);
  }, [selectedSurveyId]);

  if (loading && !data) {
    return (
      <div style={{ animation: 'fadeIn 0.3s ease' }}>
        {/* Header Skeleton */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <Skeleton width="280px" height="2rem" style={{ marginBottom: '0.5rem' }} />
            <Skeleton width="420px" height="1rem" />
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <Skeleton width="220px" height="2.5rem" borderRadius="var(--radius-md)" />
            <Skeleton width="130px" height="2.5rem" borderRadius="var(--radius-md)" />
          </div>
        </div>

        {/* 4 Stat Cards Skeleton */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
          <SkeletonStatCard />
          <SkeletonStatCard />
          <SkeletonStatCard />
          <SkeletonStatCard />
        </div>

        {/* 2 Charts Skeleton */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
          <SkeletonChart height="300px" />
          <SkeletonChart height="300px" />
        </div>

        {/* Bottom Banner Skeleton */}
        <div className="card" style={{ padding: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ width: '60%' }}>
            <Skeleton width="50%" height="1.25rem" style={{ marginBottom: '0.5rem' }} />
            <Skeleton width="80%" height="0.875rem" />
          </div>
          <Skeleton width="140px" height="2.25rem" borderRadius="var(--radius-md)" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card" style={{ padding: '2.5rem', textAlign: 'center', margin: '2rem auto', maxWidth: '520px' }}>
        <div style={{ padding: '0.75rem', backgroundColor: '#FEE2E2', color: '#DC2626', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem' }}>
          <AlertTriangle size={24} />
        </div>
        <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', marginBottom: '0.5rem', color: 'var(--text-main)' }}>
          Không thể tải dữ liệu tổng quan
        </h3>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '1.25rem' }}>
          {error || 'Đã có lỗi xảy ra trong quá trình truy xuất dữ liệu từ máy chủ.'}
        </p>
        <button className="btn btn-primary" onClick={() => fetchDashboardStats(selectedSurveyId)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', margin: '0 auto' }}>
          <RefreshCw size={16} />
          <span>Thử tải lại</span>
        </button>
      </div>
    );
  }

  const isAllSurveys = data?.isAllSurveys ?? (selectedSurveyId === 'all');
  const totalSurveys = data?.totalSurveys || 0;
  const totalResponses = data?.totalResponses || 0;
  const validResponses = data?.validResponses || 0;
  const validRatio = totalResponses > 0 ? Math.round((validResponses / totalResponses) * 100) : 0;
  const surveyTarget = data?.target || 100;
  const pilotTarget = data?.pilotTarget || Math.round(surveyTarget * 0.15);
  const targetPct = Math.min(100, Math.round((totalResponses / Math.max(1, surveyTarget)) * 100));
  const pilotPct = Math.min(100, Math.round(((Math.min(pilotTarget, totalResponses)) / Math.max(1, pilotTarget)) * 100));

  const surveysList = Array.isArray(data?.surveysList) ? data.surveysList : [];
  const areaData = Array.isArray(data?.areaData) && data.areaData.length > 0 ? data.areaData : [
    { name: 'Thứ 2', value: 0 }, { name: 'Thứ 3', value: 0 }, { name: 'Thứ 4', value: 0 },
    { name: 'Thứ 5', value: 0 }, { name: 'Thứ 6', value: 0 }, { name: 'Thứ 7', value: 0 }, { name: 'Chủ nhật', value: 0 }
  ];
  const pieData = Array.isArray(data?.pieData) ? data.pieData : [];
  const selectedSurvey = data?.selectedSurvey || null;
  const readinessIndex = typeof data?.readinessIndex === 'number' ? data.readinessIndex : 0;
  const userName = currentUser?.name || currentUser?.email || 'Quản trị viên';
  const canManage = currentUser?.role && currentUser.role !== 'viewer';

  return (
    <div style={{ animation: 'fadeIn 0.5s ease' }}>
      {/* HEADER */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '0.35rem' }}>Dashboard</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Xin chào, <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>{userName}</span> — Hệ thống quản trị và nghiên cứu khoa học EduResearch
          </p>
        </div>
        {canManage && (
          <div className="page-header-actions" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <Link to="/clustering" className="btn btn-outline" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Compass size={16} />
              <span>Bản đồ phân cụm</span>
            </Link>
            <Link to="/surveys" className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Plus size={18} />
              <span>Tạo khảo sát</span>
            </Link>
          </div>
        )}
      </div>

      {/* THANH CHỌN NHANH BẢNG HỎI KHẢO SÁT */}
      <div className="card" style={{ padding: '1rem 1.25rem', marginBottom: '1.5rem', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC' }}>
        <div className="dashboard-filter-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: 0 }}>
            <div style={{ padding: '0.6rem', backgroundColor: '#EFF6FF', borderRadius: '8px', color: '#1E40AF', display: 'flex', flexShrink: 0 }}>
              <Filter size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
                  Phạm vi quan sát dữ liệu bảng hỏi:
                </span>
                {selectedSurvey && (
                  <span style={{ fontSize: '0.75rem', backgroundColor: '#DBEAFE', color: '#1E40AF', padding: '0.1rem 0.5rem', borderRadius: '4px', fontWeight: 'bold' }}>
                    Khảo sát #{selectedSurvey.id}
                  </span>
                )}
              </div>
              <select 
                className="input"
                value={selectedSurveyId}
                onChange={(e) => setSelectedSurveyId(e.target.value)}
                style={{ width: '100%', backgroundColor: 'white', fontWeight: '600', fontSize: '0.925rem', cursor: 'pointer', border: '1px solid #94A3B8' }}
              >
                <option value="all">
                  📊 Tất cả bảng hỏi khảo sát (Tổng hợp toàn hệ thống — {totalSurveys} bộ)
                </option>
                {surveysList.map(s => (
                  <option key={s.id} value={s.id}>
                    Khảo sát #{s.id}: {s.title} ({s.responses_count || 0} phản hồi thu nhận)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Direct Shortcuts for Selected Survey */}
          <div className="dashboard-filter-shortcuts" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Link 
              to={selectedSurveyId !== 'all' ? `/analytics?surveyId=${selectedSurveyId}` : '/analytics'} 
              className="btn btn-primary"
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.825rem', padding: '0.55rem 0.9rem' }}
            >
              <Sparkles size={15} />
              <span>Phân tích 4 bước XGBoost &rarr;</span>
            </Link>
            <Link 
              to={selectedSurveyId !== 'all' ? `/clustering?surveyId=${selectedSurveyId}` : '/clustering'} 
              className="btn btn-outline"
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.825rem', padding: '0.55rem 0.9rem' }}
            >
              <Compass size={15} />
              <span>Bản đồ phân cụm &rarr;</span>
            </Link>
          </div>

        </div>
      </div>

      {/* 4 THẺ THỐNG KÊ */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '1.25rem', marginBottom: '1.75rem' }}>
        <Link to="/surveys" className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', textDecoration: 'none', padding: '1.25rem' }}>
          <div style={{ padding: '0.85rem', backgroundColor: '#EFF6FF', borderRadius: 'var(--radius-lg)', color: '#3B82F6' }}>
            <ClipboardList size={28} />
          </div>
          <div style={{ overflow: 'hidden' }}>
            <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>
              {isAllSurveys ? totalSurveys : `#${selectedSurvey?.id || selectedSurveyId}`}
            </div>
            <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {isAllSurveys ? 'Bảng hỏi đã tạo' : (selectedSurvey?.audience === 'leadership' ? 'Ban Giám hiệu & HĐT' : (selectedSurvey?.audience === 'student_alumni' ? 'Người học & Cựu SV' : (selectedSurvey?.audience === 'dept_head' ? 'Trưởng/Phó Khoa Phòng' : 'Giảng viên & Nhân viên')))}
            </div>
          </div>
        </Link>

        <Link to={isAllSurveys ? '/responses' : `/responses?surveyId=${selectedSurvey?.id || selectedSurveyId}`} className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', textDecoration: 'none', padding: '1.25rem' }}>
          <div style={{ padding: '0.85rem', backgroundColor: '#F3E8FF', borderRadius: 'var(--radius-lg)', color: '#8B5CF6' }}>
            <MessageSquare size={28} />
          </div>
          <div>
            <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>{totalResponses}</div>
            <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
              {isAllSurveys ? 'Tổng phản hồi thu nhận' : 'Phản hồi bộ khảo sát này'}
            </div>
          </div>
        </Link>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', padding: '1.25rem' }}>
          <div style={{ padding: '0.85rem', backgroundColor: '#D1FAE5', borderRadius: 'var(--radius-lg)', color: '#10B981' }}>
            <CheckCircle size={28} />
          </div>
          <div>
            <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>{validResponses}</div>
            <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>Mẫu sạch hợp lệ (~{validRatio}%)</div>
          </div>
        </div>

        <Link to={isAllSurveys ? '/analytics' : `/analytics?surveyId=${selectedSurvey?.id || selectedSurveyId}`} className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', textDecoration: 'none', padding: '1.25rem' }}>
          <div style={{ padding: '0.85rem', backgroundColor: '#FEF3C7', borderRadius: 'var(--radius-lg)', color: '#F59E0B' }}>
            <BarChart2 size={28} />
          </div>
          <div>
            <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>4 Bước</div>
            <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>XGBoost &amp; SHAP</div>
          </div>
        </Link>
      </div>

      {/* SẢN PHẨM 1: ĐỒNG HỒ ĐO GAUGE METER & BIỂU ĐỒ XU HƯỚNG */}
      <div className="dashboard-gauge-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) 2fr', gap: '1.5rem', marginBottom: '1.75rem' }}>
        
        {/* ĐỒNG HỒ ĐO GAUGE METER */}
        <div className="card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <GaugeMeter 
            score={(!isAllSurveys && execAnalysis?.hasData && execAnalysis?.step3_xgboost?.dri100) ? execAnalysis.step3_xgboost.dri100 : (readinessIndex || 75.0)} 
            title={isAllSurveys ? 'Chỉ số Sẵn sàng Chuyển đổi (AT Tổng thể)' : `Chỉ số Sẵn sàng AT — XGBoost (Khảo sát #${selectedSurvey?.id || selectedSurveyId})`}
          />
          <div style={{ textAlign: 'center', marginTop: '0.75rem' }}>
            <Link 
              to={isAllSurveys ? '/analytics' : `/analytics?surveyId=${selectedSurvey?.id || selectedSurveyId}`} 
              style={{ fontSize: '0.8rem', color: 'var(--primary)', fontWeight: '600', textDecoration: 'none' }}
            >
              Xem phân tích 4 bước &amp; What-If &rarr;
            </Link>
          </div>
        </div>

        {/* BIỂU ĐỒ XU HƯỚNG THU MẪU */}
        <div className="card" style={{ padding: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', margin: 0 }}>Xu hướng thu thập dữ liệu</h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
                {isAllSurveys ? 'Số lượng phiếu thực tế toàn hệ thống theo thời gian thực' : `Tiến độ thu nhận của ${selectedSurvey?.title?.split('—')[0] || ''}`}
              </p>
            </div>
            <span className="badge badge-info" style={{ fontSize: '0.75rem' }}>Thời gian thực</span>
          </div>
          <div style={{ height: '260px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={areaData}>
                <defs>
                  <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#6B7280'}} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{fill: '#6B7280'}} dx={-10} />
                <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }} />
                <Area type="monotone" dataKey="value" stroke="#3B82F6" strokeWidth={3} fillOpacity={1} fill="url(#colorValue)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* LƯỚI PHÂN BỐ ĐỐI TƯỢNG VÀ TIẾN ĐỘ THU MẪU */}
      <div className="dashboard-pie-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1.4fr) 1fr', gap: '1.5rem', marginBottom: '1.75rem' }}>
        
        {/* ĐỐI TƯỢNG KHẢO SÁT */}
        <div className="card" style={{ padding: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', margin: 0 }}>Cơ cấu đối tượng người tham gia</h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0.2rem 0 0 0' }}>
                {isAllSurveys 
                  ? 'Phân bố theo các nhóm bảng hỏi khảo sát trong hệ thống' 
                  : `Phân bố theo chức danh (${selectedSurvey?.title?.split('—')[0]?.trim() || ''})`}
              </p>
            </div>
            <span style={{ fontSize: '0.75rem', backgroundColor: '#F1F5F9', color: '#475569', padding: '0.2rem 0.6rem', borderRadius: '4px', fontWeight: '600' }}>
              {pieData.length} nhóm đối tượng
            </span>
          </div>

          {pieData.length === 0 ? (
            <div style={{ height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
              Chưa có dữ liệu phản hồi cho phạm vi này
            </div>
          ) : (
            <div className="dashboard-donut-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 1fr) 1.4fr', gap: '1rem', alignItems: 'center' }}>
              {/* Donut Chart */}
              <div style={{ position: 'relative', height: '220px', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={4}
                      dataKey="value"
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={PALETTE[index % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip 
                      formatter={(val, name) => [`${val} phiếu (${totalResponses > 0 ? ((val / totalResponses) * 100).toFixed(1) : 0}%)`, name]}
                      contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)' }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Huy hiệu tổng số ở giữa tâm donut */}
                <div style={{ position: 'absolute', textAlign: 'center', pointerEvents: 'none' }}>
                  <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--text-main)', lineHeight: 1 }}>
                    {totalResponses}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    phản hồi
                  </div>
                </div>
              </div>

              {/* Danh sách nhãn đối tượng có thanh tiến độ */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', maxHeight: '240px', overflowY: 'auto', paddingRight: '0.35rem' }}>
                {pieData.map((item, index) => {
                  const pct = totalResponses > 0 ? ((item.value / totalResponses) * 100).toFixed(1) : 0;
                  const color = PALETTE[index % PALETTE.length];
                  return (
                    <div key={index} style={{ padding: '0.45rem 0.65rem', backgroundColor: '#F8FAFC', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', overflow: 'hidden' }}>
                          <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: color, flexShrink: 0 }} />
                          <span style={{ fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.fullName || item.name}>
                            {item.name}
                          </span>
                        </div>
                        <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color, flexShrink: 0 }}>
                          {item.value} ({pct}%)
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '4px', backgroundColor: '#E2E8F0', borderRadius: '2px', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', backgroundColor: color, borderRadius: '2px' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* TIẾN ĐỘ THU MẪU NGHIÊN CỨU */}
        <div className="card" style={{ padding: '1.25rem' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', marginBottom: '1.25rem' }}>
            {isAllSurveys ? 'Tiến độ thu mẫu toàn hệ thống' : `Tiến độ thu mẫu (Mục tiêu: ${surveyTarget} phiếu)`}
          </h3>
          
          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontWeight: '500', fontSize: '0.875rem' }}>Mục tiêu chính thức</span>
              <span style={{ fontWeight: 'bold', color: 'var(--primary)' }}>
                {totalResponses}/{surveyTarget} ({targetPct}%)
              </span>
            </div>
            <div style={{ width: '100%', height: '8px', backgroundColor: 'var(--bg-surface-hover)', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ width: `${targetPct}%`, height: '100%', backgroundColor: 'var(--primary)', borderRadius: '4px' }}></div>
            </div>
          </div>

          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontWeight: '500', fontSize: '0.875rem' }}>Mục tiêu tối thiểu Pilot test</span>
              <span style={{ fontWeight: 'bold', color: 'var(--secondary)' }}>
                {Math.min(pilotTarget, totalResponses)}/{pilotTarget} ({pilotPct}%)
              </span>
            </div>
            <div style={{ width: '100%', height: '8px', backgroundColor: 'var(--bg-surface-hover)', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ width: `${pilotPct}%`, height: '100%', backgroundColor: 'var(--secondary)', borderRadius: '4px' }}></div>
            </div>
          </div>
          
          <div style={{ padding: '0.75rem', backgroundColor: '#F8FAFC', borderRadius: '6px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            * Khuyến nghị thu mẫu: Cần đủ mẫu sạch (sau khi lọc Speeders &amp; Straightlining) để vector 5 trụ cột (SP, LD, DX, RO, CS) phản ánh khách quan trên mô hình XGBoost &amp; SHAP.
          </div>
        </div>

      </div>

      {/* BÁO CÁO DASHBOARD TRỰC QUAN CHO LÃNH ĐẠO NHÀ TRƯỜNG (XGBOOST & SHAP) */}
      {(execLoading || (execAnalysis && execAnalysis.hasData)) && (
        <div style={{ marginTop: '1.5rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Cpu size={18} color="#4F46E5" />
                <h2 style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#0F172A', margin: 0 }}>
                  Báo Cáo Dashboard Trực Quan Cho Lãnh Đạo (XGBoost &amp; SHAP)
                </h2>
              </div>
              {execAnalysis?.surveyInfo && (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '0.2rem 0 0 0' }}>
                  Dữ liệu từ khảo sát: <b>#{execAnalysis.surveyInfo.id} — {execAnalysis.surveyInfo.title}</b>
                </p>
              )}
            </div>
            {execAnalysis?.surveyInfo && (
              <Link
                to={`/analytics?surveyId=${execAnalysis.surveyInfo.id}`}
                className="btn btn-outline"
                style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <span>Mở phân tích 4 bước &amp; What-If</span>
                <ArrowRight size={14} />
              </Link>
            )}
          </div>

          {execLoading ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.25rem' }}>
              <SkeletonChart height="280px" />
              <SkeletonChart height="280px" />
            </div>
          ) : (
            (() => {
              const s1 = execAnalysis.step1_ingestion;
              const s2 = execAnalysis.step2_preprocessing;
              const s3 = execAnalysis.step3_xgboost;
              const s4 = execAnalysis.step4_shap_insights;
              const qual = execAnalysis.qualitative;
              return (
                <div>
                  {/* 4 KPI EXECUTIVE */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
                    <div className="card" style={{ padding: '1.15rem', borderTop: `4px solid ${s3.tier?.color || '#1E3A8A'}` }}>
                      <div style={{ fontSize: '0.73rem', fontWeight: '700', color: 'var(--text-muted)' }}>DỰ BÁO THÍCH ỨNG (ŷ_AT)</div>
                      <div style={{ fontSize: '2rem', fontWeight: 'bold', color: s3.tier?.color || '#1E3A8A', marginTop: '0.2rem' }}>
                        {s3.yHatAT} <span style={{ fontSize: '0.9rem', color: '#64748B' }}>/ 5.0</span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#475569' }}>DRI: <b>{s3.dri100}/100</b></div>
                    </div>
                    <div className="card" style={{ padding: '1.15rem', borderTop: '4px solid #3B82F6' }}>
                      <div style={{ fontSize: '0.73rem', fontWeight: '700', color: 'var(--text-muted)' }}>VỊ THẾ VS NGƯỠNG 4.0</div>
                      <div style={{ fontSize: '2rem', fontWeight: 'bold', color: s4.unitGap >= 0 ? '#059669' : '#D97706', marginTop: '0.2rem' }}>
                        {s4.unitGap >= 0 ? `+${s4.unitGap}` : s4.unitGap}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                        {s4.unitGap >= 0 ? 'Vượt ngưỡng hòa vốn 4.0' : 'Dưới ngưỡng hòa vốn 4.0'}
                      </div>
                    </div>
                    <div className="card" style={{ padding: '1.15rem', borderTop: '4px solid #10B981' }}>
                      <div style={{ fontSize: '0.73rem', fontWeight: '700', color: 'var(--text-muted)' }}>MẪU SẠCH PHÂN TÍCH</div>
                      <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#059669', marginTop: '0.2rem' }}>
                        {s2.cleanCount} <span style={{ fontSize: '0.9rem', color: '#64748B' }}>/ {s1.rawCount}</span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#475569' }}>Đã lọc {s2.flaggedCount} phiếu rác</div>
                    </div>
                    <div className="card" style={{ padding: '1.15rem', borderTop: '4px solid #DC2626' }}>
                      <div style={{ fontSize: '0.73rem', fontWeight: '700', color: 'var(--text-muted)' }}>ƯU TIÊN CAN THIỆP SỐ 1</div>
                      <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#DC2626', marginTop: '0.3rem' }}>
                        {s4.primaryBottleneck?.code} ({s4.primaryBottleneck?.score})
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#475569' }}>{s4.primaryBottleneck?.shortName}</div>
                      <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Độ nhạy +{s4.primaryBottleneck?.sensitivityPerPoint}/điểm</div>
                    </div>
                  </div>

                  {/* RADAR & SHAP CHARTS */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', marginBottom: '1.25rem' }}>
                    <div className="card" style={{ padding: '1.35rem' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#1E3A8A', marginBottom: '0.75rem' }}>
                        Biểu đồ Radar 5 Trụ cột vs. Ngưỡng hòa vốn 4.0
                      </h3>
                      <div style={{ height: '290px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <RadarChart data={s4.pillarAlerts.map((a) => ({ subject: a.code, score: a.score, benchmark: 4.0 }))}>
                            <PolarGrid stroke="#CBD5E1" />
                            <PolarAngleAxis dataKey="subject" tick={{ fontSize: 12, fontWeight: 'bold' }} />
                            <PolarRadiusAxis angle={90} domain={[0, 5]} tick={{ fontSize: 10 }} />
                            <Radar name="Điểm thực tế" dataKey="score" stroke="#2563EB" fill="#3B82F6" fillOpacity={0.35} />
                            <Radar name="Ngưỡng hòa vốn (4.0)" dataKey="benchmark" stroke="#DC2626" strokeDasharray="4 4" fill="none" />
                            <Legend />
                            <Tooltip />
                          </RadarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="card" style={{ padding: '1.35rem' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#1E3A8A', marginBottom: '0.75rem' }}>
                        Tỷ trọng Đóng góp SHAP (%) lên ŷ_AT
                      </h3>
                      <div style={{ height: '290px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={s4.shapContributions} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                            <XAxis dataKey="variable" tick={{ fontSize: 12, fontWeight: 'bold' }} />
                            <YAxis unit="%" tick={{ fontSize: 12 }} />
                            <Tooltip formatter={(val) => [`${val}%`, 'Tỷ trọng SHAP']} />
                            <Bar dataKey="pct" name="Tỷ trọng (%)" radius={[6, 6, 0, 0]}>
                              {s4.shapContributions.map((entry) => (
                                <Cell key={entry.variable} fill={entry.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* KHUYẾN NGHỊ & Ý KIẾN ĐỊNH TÍNH */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
                    <div className="card" style={{ padding: '1.35rem' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#1E3A8A', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Target size={18} color="#2563EB" />
                        Khuyến nghị Điều hành cho Lãnh đạo Nhà trường
                      </h3>
                      <ul style={{ paddingLeft: '1.2rem', margin: 0, display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.86rem', color: '#334155', lineHeight: 1.5 }}>
                        <li>
                          <b>Trạng thái tổng thể:</b> Mô hình XGBoost dự đoán mức độ thích ứng <b>ŷ_AT = {s3.yHatAT}/5.0</b> (Chỉ số Sẵn sàng <b>{s3.dri100}/100</b>).
                        </li>
                        <li>
                          <b>Trụ cột dẫn dắt mạnh nhất (SHAP hiện tại):</b> <b>{s4.shapContributions[0]?.shortName}</b> chiếm <b>{s4.shapContributions[0]?.pct}%</b> tác động lên kết quả thích ứng. SHAP phản ánh mức đóng góp tại điểm hiện tại, không đồng nghĩa với ưu tiên can thiệp.
                        </li>
                        <li>
                          <b>Ưu tiên can thiệp (theo độ nhạy mô hình):</b> <b>{s4.primaryBottleneck?.name}</b> (hiện đạt {s4.primaryBottleneck?.score}/5.0; độ nhạy +{s4.primaryBottleneck?.sensitivityPerPoint} điểm ŷ/điểm nâng; kỳ vọng +{s4.primaryBottleneck?.interventionPriority} điểm ŷ).
                          {' '}Kịch bản đề xuất: {(s4.recommendedScenario?.improvements || []).map((imp) => `nâng ${imp.code} (${imp.from} ➔ ${imp.to})`).join(', ') || 'duy trì hiện trạng'}.
                          {' '}Theo What-If, ŷ_AT lên <b>{s4.recommendedScenario?.predictedAT}/5.0</b> (KTC 95%: {s4.recommendedScenario?.ciLow} – {s4.recommendedScenario?.ciHigh}; DRI {s4.recommendedScenario?.predictedDRI100}/100).
                        </li>
                      </ul>
                    </div>

                    {qual && (
                      <div className="card" style={{ padding: '1.35rem' }}>
                        <h3 style={{ fontSize: '1rem', fontWeight: 'bold', color: '#1E3A8A', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <MessageSquare size={18} color="#8B5CF6" />
                          Tổng hợp Ý kiến Định tính ({qual.sentimentStats?.totalComments || 0} ý kiến)
                        </h3>
                        <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.75rem', fontSize: '0.8rem' }}>
                          <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', backgroundColor: '#FEF2F2', color: '#DC2626', fontWeight: '600' }}>
                            Rào cản: {qual.sentimentStats?.barrierPct || 0}%
                          </span>
                          <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', backgroundColor: '#ECFDF5', color: '#059669', fontWeight: '600' }}>
                            Đề xuất giải pháp: {qual.sentimentStats?.solutionPct || 0}%
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '190px', overflowY: 'auto' }}>
                          {(qual.textComments || []).slice(0, 3).map((c) => (
                            <div key={c.id} style={{ padding: '0.6rem 0.8rem', borderRadius: '8px', backgroundColor: '#F8FAFC', borderLeft: `3px solid ${c.topicType === 'barrier' ? '#DC2626' : '#059669'}`, fontSize: '0.8rem' }}>
                              <div style={{ fontStyle: 'italic', color: '#1E293B' }}>"{c.content}"</div>
                              <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '0.2rem' }}>— {c.role} ({c.unit})</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* THAO TÁC NHANH VÀO 4 KHÔNG GIAN SẢN PHẨM */}
      <div className="card" style={{ padding: '1.25rem' }}>
        <h3 style={{ fontSize: '1.05rem', fontWeight: 'bold', marginBottom: '1rem' }}>Không gian nghiên cứu &amp; Kết xuất sản phẩm</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '1rem' }}>
          
          <Link to={isAllSurveys ? '/analytics' : `/analytics?surveyId=${selectedSurvey?.id || selectedSurveyId}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', backgroundColor: '#EFF6FF', borderRadius: 'var(--radius-md)', border: '1px solid #BFDBFE', textDecoration: 'none', color: 'inherit' }}>
            <div>
              <div style={{ fontWeight: 'bold', color: '#1E40AF', fontSize: '0.9rem' }}>Phân tích 4 bước (XGBoost &amp; SHAP)</div>
              <div style={{ fontSize: '0.75rem', color: '#3B82F6' }}>Đa chủ thể, 5 trụ cột, XGBoost &amp; What-If</div>
            </div>
            <ArrowRight size={18} color="#1E40AF" />
          </Link>

          <Link to={isAllSurveys ? '/clustering' : `/clustering?surveyId=${selectedSurvey?.id || selectedSurveyId}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', backgroundColor: '#ECFDF5', borderRadius: 'var(--radius-md)', border: '1px solid #A7F3D0', textDecoration: 'none', color: 'inherit' }}>
            <div>
              <div style={{ fontWeight: 'bold', color: '#065F46', fontSize: '0.9rem' }}>Bản đồ phân cụm (2D)</div>
              <div style={{ fontSize: '0.75rem', color: '#059669' }}>Scatter Plot &amp; Hồ sơ nhóm trường</div>
            </div>
            <ArrowRight size={18} color="#065F46" />
          </Link>

          <Link to="/surveys" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', backgroundColor: '#F8FAFC', borderRadius: 'var(--radius-md)', border: '1px solid #E2E8F0', textDecoration: 'none', color: 'inherit' }}>
            <div>
              <div style={{ fontWeight: 'bold', color: 'var(--text-main)', fontSize: '0.9rem' }}>Quản lý Bảng hỏi</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>4 bộ thang đo chuẩn hóa giáo dục</div>
            </div>
            <ArrowRight size={18} color="var(--primary)" />
          </Link>

          <Link to={isAllSurveys ? '/responses' : `/responses?surveyId=${selectedSurvey?.id || selectedSurveyId}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', backgroundColor: '#F8FAFC', borderRadius: 'var(--radius-md)', border: '1px solid #E2E8F0', textDecoration: 'none', color: 'inherit' }}>
            <div>
              <div style={{ fontWeight: 'bold', color: 'var(--text-main)', fontSize: '0.9rem' }}>Dữ liệu phản hồi</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Quét Straightlining &amp; Speeders</div>
            </div>
            <ArrowRight size={18} color="var(--primary)" />
          </Link>

        </div>
      </div>
    </div>
  );
};

export default Dashboard;
