import React, { useState, useEffect, useMemo } from 'react';
import { Download, Upload, Filter, MessageSquare, CheckCircle, XCircle, Trash2, Eye, X, ExternalLink, Sparkles, AlertTriangle, FileSpreadsheet, Building2, School, Hash, RotateCcw, Star, BarChart3, ChevronDown, ChevronUp, Database, FileJson, Edit3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { responsesAPI, surveysAPI } from '../services/api';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import Toast from '../components/Toast';
import { SkeletonStatCard, SkeletonChart, SkeletonTableRows } from '../components/Skeleton';
import {
  extractResponseVotes,
  computeAggregateVoteStats,
  buildTrainingRecords,
  serializeTrainingData,
  downloadTrainingFile
} from '../utils/voteMetrics';

const COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EF4444', '#6B7280'];

const Responses = () => {
  const { currentUser } = useAuth();
  const [surveys, setSurveys] = useState([]);
  const [selectedSurveyId, setSelectedSurveyId] = useState('');
  const [data, setData] = useState({ list: [], stats: { total: 0, valid: 0, invalid: 0 }, charts: { roleData: [], genderData: [] } });
  const [loading, setLoading] = useState(true);

  // Status & Institution Filters
  const [statusFilter, setStatusFilter] = useState('all'); // all, valid, invalid
  const [institutionFilter, setInstitutionFilter] = useState('all');

  // Bulk Selection & Pagination
  const [selectedIds, setSelectedIds] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Helper hiển thị ngày tháng
  const formatDisplayDate = (val) => {
    if (!val) return '';
    if (typeof val === 'string' && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(val)) return val;
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  };

  // Modals
  const [viewResponse, setViewResponse] = useState(null);
  const [editResponse, setEditResponse] = useState(null);
  const [editForm, setEditForm] = useState({
    institution: '',
    role: '',
    unit: '',
    gender: 'Nam',
    time_taken: '',
    date: '',
    status: 'valid',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const toInputDate = (val) => {
    if (!val) return new Date().toISOString().slice(0, 10);
    if (typeof val === 'string') {
      const dmy = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (dmy) {
        return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
    }
    const d = new Date(val);
    return isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
  };

  const handleOpenEditResponse = (res) => {
    setEditResponse(res);
    setEditForm({
      institution: res.institution || '',
      role: res.role || '',
      unit: res.unit || '',
      gender: res.gender || 'Nam',
      time_taken: res.time_taken || '',
      date: toInputDate(res.date),
      status: res.status || 'valid',
    });
  };

  const handleSaveEditResponse = async (e) => {
    e.preventDefault();
    if (!editResponse || savingEdit) return;
    try {
      setSavingEdit(true);
      const updated = await responsesAPI.update(editResponse.id, editForm);
      showToast(`Đã cập nhật thông số phiếu #${editResponse.id}!`);
      setEditResponse(null);
      if (viewResponse && viewResponse.id === updated.id) {
        setViewResponse({ ...viewResponse, ...updated });
      }
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi khi cập nhật phản hồi.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };
  const [showCleanModal, setShowCleanModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showTrainExportModal, setShowTrainExportModal] = useState(false);
  const [showQuestionBreakdown, setShowQuestionBreakdown] = useState(true);

  // Training Export Config
  const [trainExportConfig, setTrainExportConfig] = useState({
    scope: 'valid', // valid | filtered | selected | all
    format: 'jsonl', // jsonl | csv | json
    onlyWithVotes: true,
    anonymize: false
  });

  // Import State
  const [parsedImportData, setParsedImportData] = useState([]);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importSurveyId, setImportSurveyId] = useState('');
  const [bulkProcessing, setBulkProcessing] = useState(false);

  // Toast
  const [toast, setToast] = useState({ message: '', type: 'success' });
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: 'success' }), 3000);
  };

  // Load surveys list
  useEffect(() => {
    const fetchSurveysList = async () => {
      try {
        const sList = await surveysAPI.getAll();
        setSurveys(sList);
        if (sList.length > 0) {
          setSelectedSurveyId(sList[0].id.toString());
        }
      } catch (err) {
        console.error('Error fetching surveys for responses:', err);
      }
    };
    fetchSurveysList();
  }, []);

  // Fetch responses when selected survey changes
  const fetchResponses = async (surveyId = selectedSurveyId) => {
    try {
      setLoading(true);
      const result = await responsesAPI.getBySurvey(surveyId);
      setData(result);
    } catch (error) {
      console.error('Error fetching responses:', error);
      showToast('Không thể tải dữ liệu phản hồi', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchResponses();
  }, [selectedSurveyId]);

  const handleDeleteResponse = async (id) => {
    try {
      await responsesAPI.delete(id);
      showToast('Đã xóa phản hồi thành công!');
      fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi khi xóa phản hồi', 'error');
    }
  };

  // Export to Excel / CSV with UTF-8 BOM (including question vote columns)
  const handleExportExcel = () => {
    const exportList = filteredList.length > 0 ? filteredList : data.list;
    if (exportList.length === 0) {
      showToast('Không có dữ liệu để xuất', 'error');
      return;
    }

    const questionCodes = [];
    const codeSet = new Set();

    // Ưu tiên thứ tự câu hỏi Likert của khảo sát đang chọn
    if (selectedSurvey?.questions) {
      let qs = selectedSurvey.questions;
      if (typeof qs === 'string') {
        try { qs = JSON.parse(qs); } catch { qs = []; }
      }
      if (Array.isArray(qs)) {
        qs.filter(q => (!q.type || q.type === 'likert') && q.code).forEach(q => {
          if (!codeSet.has(q.code)) {
            codeSet.add(q.code);
            questionCodes.push(q.code);
          }
        });
      }
    }

    // Bổ sung các mã câu hỏi vote thực tế có trong answers
    const extractedMap = new Map();
    exportList.forEach(r => {
      const vInfo = extractResponseVotes(r, scaleMaxHint);
      extractedMap.set(r.id, vInfo);
      Object.keys(vInfo.numericVotes).forEach(code => {
        if (!codeSet.has(code)) {
          codeSet.add(code);
          questionCodes.push(code);
        }
      });
    });

    const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    const headers = [
      'Mã phản hồi',
      'Khảo sát ID',
      'Trường / Cơ sở',
      'Đối tượng / Chức vụ',
      'Khoa / Đơn vị',
      'Giới tính',
      'Thời gian làm bài',
      'Trạng thái',
      'Ngày nhận',
      ...questionCodes,
      'Điểm TB Vote',
      'Ý kiến đóng góp'
    ];

    const rows = exportList.map(r => {
      const vInfo = extractedMap.get(r.id);
      const voteCells = questionCodes.map(code =>
        vInfo?.numericVotes?.[code] !== undefined ? vInfo.numericVotes[code] : ''
      );
      const textCombined = Object.values(vInfo?.textResponses || {}).join(' | ');

      return [
        `#${r.id}`,
        r.survey_id,
        r.institution || 'Cơ sở giáo dục',
        r.role,
        r.unit,
        r.gender,
        r.time_taken,
        r.status === 'valid' ? 'Hợp lệ' : 'Không hợp lệ',
        formatDisplayDate(r.date),
        ...voteCells,
        vInfo?.voteMean ?? '',
        textCombined
      ].map(escapeCell);
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCell).join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `danh_sach_phan_hoi_khao_sat_${selectedSurveyId || 'all'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Đã xuất ${exportList.length} phiếu (${questionCodes.length} cột câu hỏi) ra file CSV (Excel)!`);
  };

  // Smart Data Cleaning: phát hiện straightlining hoặc speeders
  const detectSuspectResponses = (list) => {
    return list.filter(r => {
      const timeStr = (r.time_taken || '').toLowerCase();
      const isFast = (timeStr.includes('giây') && parseInt(timeStr) < 25) || timeStr.includes('15s') || timeStr.includes('10s');
      
      let isStraightlining = false;
      if (r.answers && typeof r.answers === 'object') {
        const numericValues = Object.values(r.answers).filter(v => typeof v === 'number' || (!isNaN(Number(v)) && typeof v !== 'boolean')).map(Number);
        if (numericValues.length >= 4) {
          const first = numericValues[0];
          const allSame = numericValues.every(v => v === first);
          if (allSame) isStraightlining = true;
        }
      }
      return isFast || isStraightlining || r.status === 'invalid';
    });
  };

  const suspectResponses = detectSuspectResponses(data.list);

  // Bulk selection handlers
  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(filteredList.map(r => r.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleToggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleBulkStatus = async (status) => {
    if (selectedIds.length === 0 || bulkProcessing) return;
    try {
      setBulkProcessing(true);
      await responsesAPI.bulkStatus(selectedIds, status);
      showToast(`Đã cập nhật trạng thái ${selectedIds.length} phiếu thành "${status === 'valid' ? 'Hợp lệ' : 'Không hợp lệ'}"!`);
      setSelectedIds([]);
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi cập nhật hàng loạt', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0 || bulkProcessing) return;
    if (!window.confirm(`Bạn có chắc chắn muốn xóa vĩnh viễn ${selectedIds.length} phiếu đã chọn?`)) return;
    try {
      setBulkProcessing(true);
      await responsesAPI.bulkDelete(selectedIds, selectedSurveyId && selectedSurveyId !== 'all' ? selectedSurveyId : null);
      showToast(`Đã xóa thành công ${selectedIds.length} phiếu phản hồi!`);
      setSelectedIds([]);
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi xóa hàng loạt', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  // Đánh số lại ID toàn bộ phản hồi từ #1 đến #N
  const handleReindexIds = async () => {
    if (bulkProcessing) return;
    if (!window.confirm('Bạn có muốn đánh số lại toàn bộ ID của các phiếu phản hồi từ #1 đến #N theo thứ tự chuẩn không? Chuỗi ID mới tiếp theo cũng sẽ tự động tính từ N + 1.')) return;
    try {
      setBulkProcessing(true);
      const res = await responsesAPI.reindexIds();
      showToast(res?.message || 'Đã đánh số lại ID toàn bộ phản hồi thành công!');
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi khi đánh số lại ID', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  // Xóa toàn bộ phản hồi và khởi tạo chuỗi ID về 1
  const handleClearAllResponses = async () => {
    if (bulkProcessing) return;
    const surveyLabel = selectedSurveyId && selectedSurveyId !== 'all' ? `của Khảo sát #${selectedSurveyId}` : 'toàn bộ hệ thống';
    if (!window.confirm(`CẢNH BÁO: Bạn có chắc chắn muốn XÓA SẠCH tất cả phiếu phản hồi ${surveyLabel}? Chuỗi ID sẽ được khởi tạo lại về #1 cho các phiếu nộp mới sau này!`)) return;
    try {
      setBulkProcessing(true);
      const res = await responsesAPI.clearAll(selectedSurveyId && selectedSurveyId !== 'all' ? selectedSurveyId : null);
      showToast(res?.message || 'Đã xóa sạch dữ liệu và khởi tạo lại chuỗi ID về 1!');
      setSelectedIds([]);
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi khi xóa sạch phản hồi', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  // 1-Click loại trừ phiếu nghi vấn (Đánh dấu không hợp lệ)
  const handleExcludeSuspects = async () => {
    if (bulkProcessing) return;
    try {
      setBulkProcessing(true);
      const suspectIds = suspectResponses.map(r => r.id);
      if (suspectIds.length === 0) {
        showToast('Không có phiếu lỗi nào cần xử lý!');
        return;
      }
      await responsesAPI.bulkStatus(suspectIds, 'invalid');
      showToast(`Đã loại trừ ${suspectIds.length} phiếu nghi vấn (chuyển Không hợp lệ)!`);
      setShowCleanModal(false);
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi khi loại trừ phiếu nghi vấn', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  // Xóa vĩnh viễn toàn bộ phiếu nghi vấn khỏi cơ sở dữ liệu
  const handlePermanentDeleteSuspects = async () => {
    if (bulkProcessing) return;
    const suspectIds = suspectResponses.map(r => r.id);
    if (suspectIds.length === 0) {
      showToast('Không có phiếu lỗi nào cần xử lý!');
      return;
    }
    if (!window.confirm(`Bạn có chắc chắn muốn XÓA VĨNH VIỄN ${suspectIds.length} phiếu lỗi khỏi cơ sở dữ liệu?`)) return;
    try {
      setBulkProcessing(true);
      await responsesAPI.bulkDelete(suspectIds, selectedSurveyId && selectedSurveyId !== 'all' ? selectedSurveyId : null);
      showToast(`Đã xóa vĩnh viễn ${suspectIds.length} phiếu lỗi khỏi hệ thống!`);
      setShowCleanModal(false);
      await fetchResponses();
    } catch (err) {
      showToast(err.message || 'Lỗi khi xóa phiếu lỗi', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  // Tải file mẫu CSV theo đúng khảo sát đang chọn
  const handleDownloadTemplate = () => {
    const targetId = importSurveyId || selectedSurveyId;
    const currentSurvey = surveys.find(s => s.id.toString() === targetId?.toString()) || surveys[0];
    
    let likertCodes = [];
    let hasQualitative = false;
    if (currentSurvey && currentSurvey.questions) {
      const qs = typeof currentSurvey.questions === 'string' ? JSON.parse(currentSurvey.questions) : currentSurvey.questions;
      likertCodes = qs.filter(q => !q.type || q.type === 'likert').map(q => q.code);
      hasQualitative = qs.some(q => q.type === 'textarea');
    }
    if (likertCodes.length === 0) {
      likertCodes = ['SER1', 'SER2', 'SER3', 'SER4', 'RES1', 'RES2', 'CAP1', 'STR1', 'REA1', 'REA2'];
    }

    const extraCols = hasQualitative ? ['TXT_BARRIER', 'TXT_SUGGESTION'] : [];
    const headers = ['role', 'unit', 'institution', 'gender', 'time_taken', 'status', ...likertCodes, ...extraCols].join(',');
    const sampleScores1 = likertCodes.map(() => 4).join(',');
    const sampleScores2 = likertCodes.map(() => 5).join(',');
    const instName = currentSurvey?.institution || 'Trường Đại học';
    const extraRow1 = hasQualitative ? ',"Cần nâng cấp hạ tầng mạng Wifi","Tăng cường tọa đàm với chuyên gia"' : '';
    const extraRow2 = hasQualitative ? ',"Hệ thống LMS cần đồng bộ nhanh hơn","Mở rộng không gian tự học 24/7"' : '';
    const sampleRow1 = `Sinh viên đang theo học (Năm 1 - 2),Khoa Công nghệ Thông tin,"${instName}",Nam,4 phút 20 giây,valid,${sampleScores1}${extraRow1}`;
    const sampleRow2 = `Sinh viên đang theo học (Năm 3 - 4),Khoa Quản trị - Kinh tế Quốc tế,"${instName}",Nữ,5 phút 10 giây,valid,${sampleScores2}${extraRow2}`;
    
    const csvContent = '\uFEFF' + [headers, sampleRow1, sampleRow2].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mau_nhap_lieu_khao_sat_${currentSurvey?.id || 'eduresearch'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Đã tải xuống file CSV mẫu theo chuẩn câu hỏi của khảo sát!');
  };

  // Parse CSV text sang danh sách đối tượng (hỗ trợ cả cột chuẩn lẫn cột tiếng Việt từ file Xuất Excel)
  const parseCSVText = (text) => {
    const cleanText = text.replace(/^\uFEFF/, '');
    const lines = cleanText.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) return [];
    
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const rows = [];

    const META_ALIAS = {
      role: 'role',
      'Đối tượng / Chức vụ': 'role',
      unit: 'unit',
      'Khoa / Đơn vị': 'unit',
      institution: 'institution',
      'Trường / Cơ sở': 'institution',
      gender: 'gender',
      'Giới tính': 'gender',
      time_taken: 'time_taken',
      'Thời gian làm bài': 'time_taken',
      status: 'status',
      label_status: 'status',
      'Trạng thái': 'status',
      date: 'date',
      'Ngày nhận': 'date',
    };
    const IGNORE_EXPORT_COLS = new Set([
      'id', 'survey_id', 'Mã phản hồi', 'Khảo sát ID',
      'Điểm TB Vote', 'Ý kiến đóng góp',
      'vote_count', 'vote_sum', 'vote_mean', 'vote_min', 'vote_max', 'text_feedback', 'quality_tier'
    ]);
    
    for (let i = 1; i < lines.length; i++) {
      const regex = /(?:,|\n|^)("(?:(?:"")*[^"]*)*"|[^",\n]*|(?:\n|$))/g;
      const values = [];
      let match;
      while ((match = regex.exec(lines[i])) !== null) {
        if (match.index === regex.lastIndex) regex.lastIndex++;
        let val = match[1] || '';
        val = val.trim().replace(/^"|"$/g, '').replace(/""/g, '"');
        values.push(val);
        if (regex.lastIndex >= lines[i].length) break;
      }
      
      const rowObj = {};
      const answersObj = {};
      
      headers.forEach((h, idx) => {
        const val = values[idx] || '';
        if (!h || IGNORE_EXPORT_COLS.has(h)) return;
        const metaKey = META_ALIAS[h];
        if (metaKey) {
          if (metaKey === 'status') {
            rowObj.status = /không hợp lệ|invalid/i.test(val) ? 'invalid' : 'valid';
          } else {
            rowObj[metaKey] = val;
          }
        } else {
          const num = Number(val);
          answersObj[h] = isNaN(num) || val === '' ? val : num;
        }
      });
      
      rowObj.answers = answersObj;
      const targetSurvey = surveys.find(s => s.id.toString() === selectedSurveyId?.toString());
      if (!rowObj.role) rowObj.role = 'Người tham gia';
      if (!rowObj.unit) rowObj.unit = 'Đơn vị khảo sát';
      if (!rowObj.institution) rowObj.institution = targetSurvey?.institution || 'Cơ sở giáo dục đại học';
      if (!rowObj.status) rowObj.status = 'valid';
      if (!rowObj.time_taken) rowObj.time_taken = '3 phút';
      
      rows.push(rowObj);
    }
    return rows;
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target.result;
      const parsed = parseCSVText(text);
      setParsedImportData(parsed);
      setImportText(text);
      showToast(`Đã đọc thành công ${parsed.length} dòng dữ liệu từ file!`);
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = async () => {
    const targetSurveyId = importSurveyId || (selectedSurveyId && selectedSurveyId !== 'all' ? selectedSurveyId : '');
    if (!targetSurveyId) {
      showToast('Vui lòng chọn khảo sát đích trước khi nhập dữ liệu', 'error');
      return;
    }
    if (parsedImportData.length === 0) {
      showToast('Chưa có dữ liệu nào để nhập', 'error');
      return;
    }
    try {
      setImporting(true);
      const res = await responsesAPI.import(targetSurveyId, parsedImportData);
      const importedCount = res?.count ?? parsedImportData.length;

      // Đóng popup và xóa dữ liệu tạm ngay khi nhập thành công
      setShowImportModal(false);
      setParsedImportData([]);
      setImportText('');
      showToast(res?.message || `Đã nhập thành công ${importedCount} phiếu phản hồi vào hệ thống!`);

      // Cập nhật lại danh sách phản hồi ngay sau khi thêm
      const targetIdStr = String(targetSurveyId);
      if (!selectedSurveyId || selectedSurveyId === 'all') {
        await fetchResponses(selectedSurveyId);
      } else if (selectedSurveyId !== targetIdStr) {
        setSelectedSurveyId(targetIdStr);
      } else {
        await fetchResponses(targetIdStr);
      }
    } catch (err) {
      showToast(err.message || 'Lỗi khi nhập dữ liệu', 'error');
    } finally {
      setImporting(false);
    }
  };

  const uniqueInstitutions = Array.from(new Set(data.list.map(r => r.institution).filter(Boolean)));

  const filteredList = data.list.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (institutionFilter !== 'all' && (r.institution || '') !== institutionFilter) return false;
    return true;
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedSurveyId, statusFilter, institutionFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredList.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedList = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredList.slice(start, start + pageSize);
  }, [filteredList, safePage, pageSize]);

  const surveysMap = useMemo(() => {
    const map = {};
    surveys.forEach(s => {
      map[String(s.id)] = s;
    });
    return map;
  }, [surveys]);

  const getQuestionText = (surveyId, qCode) => {
    const survey = surveysMap[String(surveyId)];
    if (!survey?.questions) return '';
    let qs = survey.questions;
    if (typeof qs === 'string') {
      try { qs = JSON.parse(qs); } catch { qs = []; }
    }
    if (!Array.isArray(qs)) return '';
    const found = qs.find(q => q.code === qCode);
    return found?.text || '';
  };

  const selectedSurvey = selectedSurveyId && selectedSurveyId !== 'all' ? surveysMap[String(selectedSurveyId)] : null;
  const scaleMaxHint = selectedSurvey?.scale === 'Likert 7' ? 7 : 5;

  const voteStats = useMemo(
    () => computeAggregateVoteStats(filteredList, scaleMaxHint),
    [filteredList, scaleMaxHint]
  );

  const trainScopeResponses = useMemo(() => {
    switch (trainExportConfig.scope) {
      case 'valid':
        return filteredList.filter(r => r.status === 'valid');
      case 'selected':
        return filteredList.filter(r => selectedIds.includes(r.id));
      case 'all':
        return data.list;
      case 'filtered':
      default:
        return filteredList;
    }
  }, [trainExportConfig.scope, filteredList, selectedIds, data.list]);

  const trainRecords = useMemo(
    () =>
      buildTrainingRecords(trainScopeResponses, surveysMap, {
        onlyWithVotes: trainExportConfig.onlyWithVotes,
        anonymize: trainExportConfig.anonymize
      }),
    [trainScopeResponses, surveysMap, trainExportConfig.onlyWithVotes, trainExportConfig.anonymize]
  );

  const trainPreviewText = useMemo(() => {
    if (trainRecords.length === 0) return '// Không có bản ghi nào phù hợp với cấu hình xuất hiện tại.';
    const sample = trainRecords.slice(0, 1);
    const { content } = serializeTrainingData(sample, trainExportConfig.format, {
      anonymize: trainExportConfig.anonymize,
      surveyTitle: selectedSurvey?.title || 'Tất cả khảo sát'
    });
    const cleanContent = content.replace(/^\uFEFF/, '');
    return cleanContent.length > 750 ? `${cleanContent.slice(0, 750)}\n...` : cleanContent;
  }, [trainRecords, trainExportConfig.format, trainExportConfig.anonymize, selectedSurvey]);

  const handleExportTrainingData = () => {
    if (trainRecords.length === 0) {
      showToast('Không có bài vote nào phù hợp để xuất dữ liệu train!', 'error');
      return;
    }
    const { mimeType, extension, content } = serializeTrainingData(
      trainRecords,
      trainExportConfig.format,
      {
        anonymize: trainExportConfig.anonymize,
        surveyTitle: selectedSurvey?.title || 'Tất cả khảo sát'
      }
    );
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = `eduresearch_vote_train_${selectedSurveyId || 'all'}_${dateSlug}.${extension}`;
    downloadTrainingFile(content, mimeType, filename);
    setShowTrainExportModal(false);
    showToast(`Đã xuất ${trainRecords.length} bài vote (${extension.toUpperCase()}) để train!`);
  };

  const getStatusBadge = (status) => {
    return status === 'valid' 
      ? <span className="badge" style={{ backgroundColor: '#D1FAE5', color: '#10B981', border: '1px solid #A7F3D0' }}><CheckCircle size={14} style={{ marginRight: '4px' }}/> Hợp lệ</span>
      : <span className="badge" style={{ backgroundColor: '#FEE2E2', color: '#EF4444', border: '1px solid #FECACA' }}><XCircle size={14} style={{ marginRight: '4px' }}/> Không hợp lệ</span>;
  };

  return (
    <div>
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'success' })} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>Phản hồi khảo sát</h1>
          <p style={{ color: 'var(--text-muted)' }}>Dữ liệu phiếu thu thập trực tuyến theo trường/đơn vị &amp; Quản lý làm sạch dữ liệu</p>
        </div>
        <div className="responses-filter-toolbar page-toolbar" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <select 
            className="input select-filter" 
            style={{ backgroundColor: '#F9FAFB', border: '1px solid var(--border-color)', minWidth: '220px' }}
            value={selectedSurveyId}
            onChange={(e) => setSelectedSurveyId(e.target.value)}
          >
            <option value="">Tất cả khảo sát</option>
            {surveys.map(s => (
              <option key={s.id} value={s.id}>
                #{s.id} - {s.title}
              </option>
            ))}
          </select>

          {/* LỌC THEO TRƯỜNG / CƠ SỞ */}
          <select 
            className="input select-filter"
            style={{ backgroundColor: '#F9FAFB', border: '1px solid var(--border-color)', minWidth: '180px' }}
            value={institutionFilter}
            onChange={(e) => setInstitutionFilter(e.target.value)}
          >
            <option value="all">Tất cả Trường / Đơn vị</option>
            {uniqueInstitutions.map(inst => (
              <option key={inst} value={inst}>{inst}</option>
            ))}
          </select>

          <select 
            className="input"
            style={{ backgroundColor: '#F9FAFB', border: '1px solid var(--border-color)', width: '150px' }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="valid">Hợp lệ</option>
            <option value="invalid">Không hợp lệ</option>
          </select>

          {/* NÚT LỌC SẠCH DỮ LIỆU THÔNG MINH */}
          <button 
            className="btn btn-outline"
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', backgroundColor: '#EFF6FF', borderColor: '#BFDBFE', color: '#2563EB', fontWeight: '600' }}
            onClick={() => setShowCleanModal(true)}
            title="Quét và xử lý các phiếu bất thường (Straightlining, Speeders)"
          >
            <Sparkles size={16} />
            Lọc sạch dữ liệu ({suspectResponses.length})
          </button>

          {/* CHUYỂN SANG PHÂN TÍCH 5 KHÂU */}
          <Link 
            to={`/analytics?surveyId=${selectedSurveyId || ''}`}
            className="btn btn-outline"
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', backgroundColor: '#F0FDF4', borderColor: '#BBF7D0', color: '#166534', fontWeight: '600', textDecoration: 'none' }}
            title="Chuyển sang phân tích thống kê 5 khâu chuẩn APA 7th Edition"
          >
            <Sparkles size={16} />
            Phân tích 5 khâu APA 7
          </Link>

          {/* NÚT ĐÁNH SỐ LẠI ID */}
          {currentUser?.role !== 'viewer' && (
            <button 
              className="btn btn-outline"
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', backgroundColor: '#F8FAFC', borderColor: '#CBD5E1', color: '#334155', fontWeight: '600', opacity: (loading || data.list.length === 0) ? 0.5 : 1 }}
              onClick={handleReindexIds}
              disabled={bulkProcessing || loading || data.list.length === 0}
              title="Đánh số lại toàn bộ ID từ #1 đến #N và reset chuỗi sinh mã tự động"
            >
              <Hash size={16} />
              {bulkProcessing ? 'Đang xử lý...' : 'Đánh số lại ID (1...N)'}
            </button>
          )}

          {/* NÚT ĐẶT LẠI DỮ LIỆU / XÓA SẠCH */}
          {currentUser?.role !== 'viewer' && (
            <button 
              className="btn btn-outline"
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', backgroundColor: '#FFF1F2', borderColor: '#FECDD3', color: '#BE123C', fontWeight: '600', opacity: (loading || data.list.length === 0) ? 0.5 : 1 }}
              onClick={handleClearAllResponses}
              disabled={bulkProcessing || loading || data.list.length === 0}
              title="Xóa toàn bộ phản hồi và reset ID về 1 cho các phiếu mới"
            >
              <RotateCcw size={15} />
              Xóa sạch (Reset về 1)
            </button>
          )}

          {/* NÚT NHẬP EXCEL / CSV */}
          {currentUser?.role !== 'viewer' && (
            <button 
              className="btn btn-outline"
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              onClick={() => {
                const initId = (selectedSurveyId && selectedSurveyId !== 'all')
                  ? selectedSurveyId
                  : (surveys.length > 0 ? surveys[0].id.toString() : '');
                setImportSurveyId(initId);
                setShowImportModal(true);
              }}
            >
              <Upload size={16} /> 
              Nhập Excel/CSV
            </button>
          )}

          <button 
            className="btn btn-outline" 
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', backgroundColor: '#EEF2FF', borderColor: '#C7D2FE', color: '#4338CA', fontWeight: '600', opacity: loading ? 0.5 : 1 }}
            onClick={() => setShowTrainExportModal(true)}
            disabled={loading}
            title="Xuất các bài vote kèm nhãn & điểm chi tiết (JSONL / CSV / JSON) để train AI/ML"
          >
            <Database size={16} />
            Xuất dữ liệu Train
          </button>

          <button
            className="btn btn-primary"
            style={{ opacity: loading ? 0.5 : 1 }}
            onClick={handleExportExcel}
            disabled={loading}
          >
            <Download size={18} /> 
            Xuất Excel
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ animation: 'fadeIn 0.3s ease' }}>
          {/* 4 Stat Cards Skeleton */}
          <div className="responses-stat-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.25rem', marginBottom: '2rem' }}>
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
          </div>

          {/* 2 Charts Skeleton */}
          <div className="responses-chart-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '1.5rem', marginBottom: '2rem' }}>
            <SkeletonChart height="240px" />
            <SkeletonChart height="240px" />
          </div>

          {/* Table Skeleton */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-container">
              <table className="table" style={{ fontSize: '0.875rem' }}>
                <thead style={{ backgroundColor: '#F9FAFB' }}>
                  <tr>
                    <th style={{ width: '40px' }}></th>
                    <th style={{ width: '60px' }}>Mã #</th>
                    <th>Trường / Cơ sở</th>
                    <th>Đối tượng</th>
                    <th>Đơn vị</th>
                    <th>Giới tính</th>
                    <th>Thời gian</th>
                    <th>Ngày gửi</th>
                    <th>Chỉ số Vote</th>
                    <th>Trạng thái</th>
                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <SkeletonTableRows columns={11} rows={5} />
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="responses-stat-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.25rem', marginBottom: '2rem' }}>
            <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', padding: '1.25rem' }}>
              <div style={{ padding: '0.875rem', backgroundColor: '#EFF6FF', borderRadius: 'var(--radius-lg)', color: '#3B82F6' }}>
                <MessageSquare size={28} />
              </div>
              <div>
                <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>{data.stats.total}</div>
                <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>Tổng số phản hồi</div>
              </div>
            </div>
            
            <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', padding: '1.25rem' }}>
              <div style={{ padding: '0.875rem', backgroundColor: '#D1FAE5', borderRadius: 'var(--radius-lg)', color: '#10B981' }}>
                <CheckCircle size={28} />
              </div>
              <div>
                <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>{data.stats.valid}</div>
                <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>Phản hồi hợp lệ</div>
              </div>
            </div>

            <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', padding: '1.25rem' }}>
              <div style={{ padding: '0.875rem', backgroundColor: '#FEE2E2', borderRadius: 'var(--radius-lg)', color: '#EF4444' }}>
                <XCircle size={28} />
              </div>
              <div>
                <div style={{ fontSize: '1.75rem', fontWeight: 'bold' }}>{data.stats.invalid}</div>
                <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>Phản hồi không hợp lệ</div>
              </div>
            </div>

            <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', padding: '1.25rem' }}>
              <div style={{ padding: '0.875rem', backgroundColor: '#FEF3C7', borderRadius: 'var(--radius-lg)', color: '#D97706' }}>
                <Star size={28} />
              </div>
              <div>
                <div style={{ fontSize: '1.75rem', fontWeight: 'bold', display: 'flex', alignItems: 'baseline', gap: '0.25rem' }}>
                  <span>{voteStats.totalVotes > 0 ? voteStats.overallMean : '—'}</span>
                  {voteStats.totalVotes > 0 && (
                    <span style={{ fontSize: '0.9rem', fontWeight: '600', color: 'var(--text-muted)' }}>/{voteStats.scaleMax}</span>
                  )}
                </div>
                <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>Điểm Vote trung bình</div>
                <div style={{ fontSize: '0.72rem', color: '#059669', fontWeight: '600', marginTop: '0.15rem' }}>
                  {voteStats.totalVotes.toLocaleString()} lượt • {voteStats.positiveRate}% tích cực
                </div>
              </div>
            </div>
          </div>

          {/* CHỈ SỐ VOTE & PHÂN BỐ ĐIỂM ĐÁNH GIÁ */}
          {voteStats.totalVotes > 0 && (
            <div className="card" style={{ marginBottom: '2rem', padding: '1.25rem 1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <div style={{ padding: '0.45rem', backgroundColor: '#EEF2FF', color: '#4F46E5', borderRadius: '8px' }}>
                    <BarChart3 size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1rem', fontWeight: '700', margin: 0 }}>Chỉ số Vote &amp; Phân bố thang đo (Likert {voteStats.scaleMax})</h3>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      Tính trên {voteStats.responsesWithVotes} bài có vote ({voteStats.totalVotes.toLocaleString()} lượt đánh giá • {voteStats.questionStats.length} tiêu chí)
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-outline"
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                    onClick={() => setShowQuestionBreakdown(prev => !prev)}
                  >
                    {showQuestionBreakdown ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    {showQuestionBreakdown ? 'Ẩn chi tiết câu hỏi' : `Chi tiết theo câu hỏi (${voteStats.questionStats.length})`}
                  </button>
                  <button
                    className="btn btn-outline"
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', backgroundColor: '#EEF2FF', borderColor: '#C7D2FE', color: '#4338CA', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                    onClick={() => setShowTrainExportModal(true)}
                  >
                    <Database size={14} />
                    Xuất dữ liệu Train
                  </button>
                </div>
              </div>

              {/* Thanh phân bố tỉ lệ vote */}
              <div style={{ display: 'flex', height: '14px', borderRadius: '999px', overflow: 'hidden', backgroundColor: '#F3F4F6', marginBottom: '0.85rem' }}>
                {voteStats.distribution.map((d) =>
                  d.percent > 0 ? (
                    <div
                      key={d.level}
                      style={{ width: `${d.percent}%`, backgroundColor: d.color, transition: 'width 0.3s ease' }}
                      title={`${d.label}: ${d.count} lượt (${d.percent}%)`}
                    />
                  ) : null
                )}
              </div>

              {/* Chú thích từng mức vote */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem 1.25rem' }}>
                {voteStats.distribution.map((d) => (
                  <div key={d.level} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem' }}>
                    <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: d.color, display: 'inline-block' }} />
                    <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>Mức {d.level}:</span>
                    <span style={{ color: 'var(--text-muted)' }}>{d.count} ({d.percent}%)</span>
                  </div>
                ))}
              </div>

              {/* Bảng chi tiết chỉ số vote theo từng câu hỏi */}
              {showQuestionBreakdown && voteStats.questionStats.length > 0 && (
                <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', maxHeight: '300px', overflowY: 'auto' }}>
                  <table className="table" style={{ fontSize: '0.8rem', margin: 0 }}>
                    <thead style={{ backgroundColor: '#F9FAFB', position: 'sticky', top: 0 }}>
                      <tr>
                        <th>Mã câu hỏi / Tiêu chí</th>
                        <th style={{ textAlign: 'center' }}>Lượt vote</th>
                        <th style={{ textAlign: 'center' }}>Điểm TB</th>
                        <th style={{ textAlign: 'center' }}>Min – Max</th>
                        <th style={{ minWidth: '180px' }}>Phân bố mức (1 → {voteStats.scaleMax})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {voteStats.questionStats.map((q) => {
                        const qText = selectedSurvey ? getQuestionText(selectedSurvey.id, q.code) : '';
                        return (
                        <tr key={q.code}>
                          <td>
                            <div style={{ fontWeight: '700', color: 'var(--primary)' }}>{q.code}</div>
                            {qText && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', maxWidth: '320px', lineHeight: '1.35', marginTop: '0.15rem' }}>
                                {qText}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>{q.count}</td>
                          <td style={{ textAlign: 'center' }}>
                            <span
                              style={{
                                fontWeight: '700',
                                padding: '0.15rem 0.5rem',
                                borderRadius: '999px',
                                fontSize: '0.75rem',
                                backgroundColor: q.mean >= 4 ? '#D1FAE5' : q.mean >= 3 ? '#FEF3C7' : '#FEE2E2',
                                color: q.mean >= 4 ? '#065F46' : q.mean >= 3 ? '#92400E' : '#991B1B'
                              }}
                            >
                              {q.mean} / {voteStats.scaleMax}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{q.min} – {q.max}</td>
                          <td>
                            <div style={{ display: 'flex', height: '8px', borderRadius: '4px', overflow: 'hidden', backgroundColor: '#F3F4F6', marginBottom: '0.25rem' }}>
                              {Array.from({ length: voteStats.scaleMax }, (_, i) => i + 1).map((lvl) => {
                                const pct = q.count > 0 ? (q.dist[lvl] / q.count) * 100 : 0;
                                return pct > 0 ? (
                                  <div
                                    key={lvl}
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: voteStats.distribution[lvl - 1]?.color || '#3B82F6'
                                    }}
                                    title={`Mức ${lvl}: ${q.dist[lvl]} lượt (${pct.toFixed(1)}%)`}
                                  />
                                ) : null;
                              })}
                            </div>
                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                              {Array.from({ length: voteStats.scaleMax }, (_, i) => i + 1).map((lvl) => (
                                <span key={lvl}>M{lvl}: <strong>{q.dist[lvl] || 0}</strong></span>
                              ))}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {data.list.length > 0 && (
            <div className="responses-chart-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '1.5rem', marginBottom: '2rem' }}>
              <div className="card">
                <h3 style={{ fontSize: '1.125rem', fontWeight: 'bold', marginBottom: '1.5rem', textAlign: 'center' }}>Phân bố Giới tính</h3>
                <div style={{ height: '240px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data.charts.genderData} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                        {data.charts.genderData?.map((entry, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                  {data.charts.genderData?.map((item, index) => (
                    <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: COLORS[index % COLORS.length] }}></span>
                      {item.name}: {item.value}
                    </div>
                  ))}
                </div>
              </div>

              <div className="card">
                <h3 style={{ fontSize: '1.125rem', fontWeight: 'bold', marginBottom: '1.5rem' }}>Phân bố Đối tượng tham gia</h3>
                <div style={{ height: '240px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart layout="vertical" data={data.charts.roleData} margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="#E5E7EB" />
                      <XAxis type="number" axisLine={false} tickLine={false} tick={{fill: '#6B7280', fontSize: 12}} />
                      <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{fill: '#4B5563', fontSize: 12, fontWeight: 500}} width={100} />
                      <Tooltip cursor={{fill: '#F3F4F6'}} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }} />
                      <Bar dataKey="value" fill="#8B5CF6" radius={[0, 4, 4, 0]} barSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {filteredList.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <MessageSquare size={28} />
              </div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: '600', marginBottom: '0.5rem' }}>Chưa có phản hồi nào</h3>
              <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem', maxWidth: '420px' }}>
                Khảo sát này chưa có phiếu trả lời nào. Bạn có thể mở biểu mẫu trực tuyến để điền thử nghiệm hoặc chia sẻ đường dẫn cho đối tượng nghiên cứu.
              </p>
              <Link 
                to={selectedSurveyId && selectedSurveyId !== 'all' ? `/survey/${selectedSurveyId}` : (surveys[0]?.id ? `/survey/${surveys[0].id}` : '/survey')} 
                className="btn btn-primary" 
                target="_blank"
              >
                <ExternalLink size={16} />
                Mở khảo sát trực tuyến
              </Link>
            </div>
          ) : (
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              {/* THANH THAO TÁC HÀNG LOẠT KHI CÓ CHỌN PHIẾU */}
              {selectedIds.length > 0 && (
                <div style={{
                  backgroundColor: '#EEF2FF',
                  borderBottom: '1px solid #C7D2FE',
                  padding: '0.75rem 1.25rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontWeight: '700', color: 'var(--primary)', fontSize: '0.875rem' }}>
                      Đã chọn {selectedIds.length} / {filteredList.length} phiếu
                    </span>
                    <button 
                      className="btn-outline" 
                      style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem', borderRadius: '4px', backgroundColor: 'white' }}
                      onClick={() => setSelectedIds([])}
                    >
                      Bỏ chọn tất cả
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button 
                      className="btn btn-outline"
                      style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', backgroundColor: '#D1FAE5', color: '#065F46', borderColor: '#A7F3D0' }}
                      onClick={() => handleBulkStatus('valid')}
                      disabled={bulkProcessing}
                    >
                      <CheckCircle size={14} /> {bulkProcessing ? 'Đang lưu...' : 'Đánh dấu Hợp lệ'}
                    </button>
                    <button 
                      className="btn btn-outline"
                      style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', backgroundColor: '#FEF3C7', color: '#92400E', borderColor: '#FDE68A' }}
                      onClick={() => handleBulkStatus('invalid')}
                      disabled={bulkProcessing}
                    >
                      <XCircle size={14} /> {bulkProcessing ? 'Đang lưu...' : 'Đánh dấu Nghi vấn / Loại trừ'}
                    </button>
                    {currentUser?.role !== 'viewer' && (
                      <button 
                        className="btn btn-outline"
                        style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', backgroundColor: '#FEE2E2', color: '#991B1B', borderColor: '#FECACA' }}
                        onClick={handleBulkDelete}
                        disabled={bulkProcessing}
                      >
                        <Trash2 size={14} /> {bulkProcessing ? 'Đang xóa...' : `Xóa ${selectedIds.length} phiếu`}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="table-container">
                <table className="table" style={{ fontSize: '0.875rem' }}>
                  <thead style={{ backgroundColor: '#F9FAFB' }}>
                    <tr>
                      <th style={{ width: '40px', textAlign: 'center' }}>
                        <input 
                          type="checkbox" 
                          checked={paginatedList.length > 0 && paginatedList.every(r => selectedIds.includes(r.id))}
                          onChange={(e) => {
                            const pageIds = paginatedList.map(r => r.id);
                            if (e.target.checked) {
                              setSelectedIds(prev => Array.from(new Set([...prev, ...pageIds])));
                            } else {
                              setSelectedIds(prev => prev.filter(id => !pageIds.includes(id)));
                            }
                          }}
                          style={{ cursor: 'pointer' }}
                        />
                      </th>
                      <th style={{ width: '60px' }}>Mã #</th>
                      <th>Trường / Cơ sở</th>
                      <th>Đối tượng</th>
                      <th>Đơn vị</th>
                      <th className="table-hide-mobile">Giới tính</th>
                      <th className="table-hide-mobile">Thời gian hoàn thành</th>
                      <th className="table-hide-mobile">Ngày gửi</th>
                      <th>Chỉ số Vote</th>
                      <th>Trạng thái</th>
                      <th style={{ textAlign: 'right' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedList.map((res) => {
                      const rSurveyScale = surveysMap[String(res.survey_id)]?.scale === 'Likert 7' ? 7 : 5;
                      const rVote = extractResponseVotes(res, rSurveyScale);
                      const rScaleMax = rVote.maxObserved > 5 ? 7 : rSurveyScale;
                      return (
                      <tr key={res.id} style={{ backgroundColor: selectedIds.includes(res.id) ? '#F5F3FF' : 'inherit' }}>
                        <td style={{ textAlign: 'center' }}>
                          <input 
                            type="checkbox" 
                            checked={selectedIds.includes(res.id)}
                            onChange={() => handleToggleSelect(res.id)}
                            style={{ cursor: 'pointer' }}
                          />
                        </td>
                        <td style={{ fontWeight: '600', color: 'var(--text-muted)' }}>#{res.id}</td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', fontWeight: '600', padding: '0.15rem 0.45rem', backgroundColor: '#F3E8FF', color: '#6B21A8', borderRadius: '4px' }}>
                            <Building2 size={12} />
                            {res.institution || 'Cơ sở giáo dục'}
                          </span>
                        </td>
                        <td style={{ fontWeight: '600' }}>{res.role}</td>
                        <td>{res.unit}</td>
                        <td className="table-hide-mobile">{res.gender}</td>
                        <td className="table-hide-mobile" style={{ color: 'var(--text-muted)' }}>{res.time_taken}</td>
                        <td className="table-hide-mobile" style={{ color: 'var(--text-muted)' }}>{formatDisplayDate(res.date)}</td>
                        <td>
                          {rVote.voteCount > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem',
                                  width: 'fit-content',
                                  fontSize: '0.75rem',
                                  fontWeight: '700',
                                  padding: '0.15rem 0.45rem',
                                  borderRadius: '4px',
                                  backgroundColor: rVote.voteMean >= 4 ? '#ECFDF5' : rVote.voteMean >= 3 ? '#FFFBEB' : '#FEF2F2',
                                  color: rVote.voteMean >= 4 ? '#047857' : rVote.voteMean >= 3 ? '#B45309' : '#B91C1C',
                                  border: `1px solid ${rVote.voteMean >= 4 ? '#A7F3D0' : rVote.voteMean >= 3 ? '#FDE68A' : '#FECACA'}`
                                }}
                              >
                                <Star size={11} fill="currentColor" />
                                {rVote.voteMean}/{rScaleMax}
                              </span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                                {rVote.voteCount} câu{rVote.textCount > 0 ? ` • +${rVote.textCount} text` : ''}
                              </span>
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Chưa vote</span>
                          )}
                        </td>
                        <td>{getStatusBadge(res.status)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                            <button 
                              className="btn-outline" 
                              style={{ padding: '0.35rem 0.6rem', borderRadius: 'var(--radius-md)', color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', fontWeight: '600', whiteSpace: 'nowrap' }}
                              title="Xem chi tiết phiếu & danh sách vote"
                              onClick={() => setViewResponse(res)}
                            >
                              <Eye size={15} />
                              Xem chi tiết
                            </button>
                            {currentUser?.role !== 'viewer' && (
                              <>
                                <button 
                                  className="btn-outline" 
                                  style={{ padding: '0.375rem', borderRadius: 'var(--radius-md)', color: '#2563EB' }}
                                  title="Chỉnh sửa thông số (Ngày gửi, Trường, Trạng thái...)"
                                  onClick={() => handleOpenEditResponse(res)}
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button 
                                  className="btn-outline" 
                                  style={{ padding: '0.375rem', borderRadius: 'var(--radius-md)', color: 'var(--danger)' }}
                                  title="Xóa phản hồi"
                                  onClick={() => handleDeleteResponse(res.id)}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* THANH PHÂN TRANG */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  padding: '0.85rem 1.25rem',
                  borderTop: '1px solid var(--border-color)',
                  backgroundColor: '#F9FAFB',
                  fontSize: '0.82rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', color: 'var(--text-muted)' }}>
                  <span>
                    Hiển thị <strong>{(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredList.length)}</strong> trong tổng số <strong>{filteredList.length.toLocaleString()}</strong> phiếu
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span>Số phiếu/trang:</span>
                    <select
                      className="input"
                      style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', backgroundColor: 'white', width: 'auto' }}
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}
                    >
                      {[25, 50, 100, 200, 500].map((size) => (
                        <option key={size} value={size}>{size} phiếu</option>
                      ))}
                    </select>
                  </div>
                </div>

                {totalPages > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.78rem', backgroundColor: 'white' }}
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage(1)}
                    >
                      Đầu
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.78rem', backgroundColor: 'white' }}
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    >
                      Trước
                    </button>
                    <span style={{ padding: '0 0.5rem', fontWeight: '600', color: 'var(--text-main)' }}>
                      Trang {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.78rem', backgroundColor: 'white' }}
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Sau
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.78rem', backgroundColor: 'white' }}
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage(totalPages)}
                    >
                      Cuối
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal Chỉnh sửa thông số phiếu phản hồi */}
      {editResponse && (
        <div className="modal-backdrop" onClick={() => setEditResponse(null)}>
          <div className="modal-content" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Chỉnh sửa thông số phiếu #{editResponse.id}</h2>
              <button className="modal-close-btn" onClick={() => setEditResponse(null)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveEditResponse}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-grid-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Ngày gửi phiếu</label>
                    <input
                      type="date"
                      className="input"
                      value={editForm.date}
                      onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Trạng thái phiếu</label>
                    <select
                      className="input"
                      value={editForm.status}
                      onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    >
                      <option value="valid">Hợp lệ (Valid)</option>
                      <option value="invalid">Không hợp lệ (Invalid)</option>
                    </select>
                  </div>
                  <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                    <label className="form-label">Trường / Cơ sở đào tạo</label>
                    <input
                      type="text"
                      className="input"
                      value={editForm.institution}
                      onChange={(e) => setEditForm({ ...editForm, institution: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Đối tượng / Chức vụ</label>
                    <input
                      type="text"
                      className="input"
                      value={editForm.role}
                      onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Đơn vị / Khoa phòng</label>
                    <input
                      type="text"
                      className="input"
                      value={editForm.unit}
                      onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Giới tính</label>
                    <select
                      className="input"
                      value={editForm.gender}
                      onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                    >
                      <option value="Nam">Nam</option>
                      <option value="Nữ">Nữ</option>
                      <option value="Khác">Khác</option>
                      <option value="Không nêu">Không nêu</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Thời gian hoàn thành</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="VD: 3 phút 45 giây"
                      value={editForm.time_taken}
                      onChange={(e) => setEditForm({ ...editForm, time_taken: e.target.value })}
                      required
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setEditResponse(null)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Xem chi tiết phản hồi */}
      {viewResponse && (
        <div className="modal-backdrop" onClick={() => setViewResponse(null)}>
          <div className="modal-content" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Chi tiết phiếu phản hồi #{viewResponse.id}</h2>
              <button className="modal-close-btn" onClick={() => setViewResponse(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Trường / Cơ sở đào tạo</div>
                  <div style={{ fontWeight: '700', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Building2 size={14} />
                    {viewResponse.institution || 'Cơ sở giáo dục đại học'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Trạng thái</div>
                  <div>{getStatusBadge(viewResponse.status)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Khảo sát ID</div>
                  <div style={{ fontWeight: '600' }}>Khảo sát #{viewResponse.survey_id}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Đối tượng / Chức vụ</div>
                  <div style={{ fontWeight: '600' }}>{viewResponse.role}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Đơn vị / Khoa phòng</div>
                  <div style={{ fontWeight: '600' }}>{viewResponse.unit}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Giới tính</div>
                  <div style={{ fontWeight: '600' }}>{viewResponse.gender}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Thời gian thực hiện</div>
                  <div style={{ fontWeight: '600' }}>{viewResponse.time_taken}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>Thời điểm nhận phiếu</div>
                  <div style={{ fontWeight: '600' }}>{formatDisplayDate(viewResponse.date)}</div>
                </div>
              </div>

              {/* CÂU TRẢ LỜI CỤ THỂ (LIKERT & Ý KIẾN VĂN BẢN) */}
              {viewResponse.answers && Object.keys(viewResponse.answers).length > 0 && (() => {
                const detailVote = extractResponseVotes(viewResponse, surveysMap[String(viewResponse.survey_id)]?.scale === 'Likert 7' ? 7 : 5);
                return (
                <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                    <div style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--text-main)' }}>
                      Chi tiết câu trả lời thu thập được:
                    </div>
                    {detailVote.voteCount > 0 && (
                      <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem', fontWeight: '600' }}>
                        <span style={{ padding: '0.2rem 0.55rem', backgroundColor: '#FEF3C7', color: '#92400E', borderRadius: '999px' }}>
                          TB: {detailVote.voteMean}/{detailVote.maxObserved}
                        </span>
                        <span style={{ padding: '0.2rem 0.55rem', backgroundColor: '#EFF6FF', color: '#1D4ED8', borderRadius: '999px' }}>
                          {detailVote.voteCount} câu vote ({detailVote.voteMin}–{detailVote.voteMax})
                        </span>
                      </div>
                    )}
                  </div>

                  {/* THANG ĐO LIKERT */}
                  {Object.entries(detailVote.numericVotes).length > 0 && (
                    <div style={{ marginBottom: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                        Chi tiết điểm vote từng câu hỏi (Likert {detailVote.maxObserved}):
                      </div>
                      <div style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', overflow: 'hidden', maxHeight: '350px', overflowY: 'auto' }}>
                        <table className="table" style={{ fontSize: '0.8rem', margin: 0 }}>
                          <thead style={{ backgroundColor: '#F9FAFB', position: 'sticky', top: 0 }}>
                            <tr>
                              <th style={{ width: '90px' }}>Mã câu</th>
                              <th>Nội dung câu hỏi</th>
                              <th style={{ width: '110px', textAlign: 'center' }}>Điểm Vote</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Object.entries(detailVote.numericVotes).map(([key, val]) => {
                              const qText = getQuestionText(viewResponse.survey_id, key);
                              return (
                                <tr key={key}>
                                  <td style={{ fontWeight: '700', color: 'var(--primary)' }}>{key}</td>
                                  <td style={{ color: 'var(--text-main)', fontSize: '0.78rem', lineHeight: '1.4' }}>
                                    {qText || 'Chỉ báo khảo sát'}
                                  </td>
                                  <td style={{ textAlign: 'center' }}>
                                    <span
                                      style={{
                                        display: 'inline-block',
                                        fontSize: '0.75rem',
                                        fontWeight: '700',
                                        padding: '0.15rem 0.55rem',
                                        borderRadius: '999px',
                                        backgroundColor: val >= 4 ? '#D1FAE5' : val >= 3 ? '#FEF3C7' : '#FEE2E2',
                                        color: val >= 4 ? '#065F46' : val >= 3 ? '#92400E' : '#991B1B'
                                      }}
                                    >
                                      {val} / {detailVote.maxObserved}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Ý KIẾN ĐỊNH TÍNH VĂN BẢN (TEXT/TEXTAREA) */}
                  {Object.entries(detailVote.textResponses).length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: '600', color: 'var(--text-muted)' }}>
                        Ý kiến đóng góp &amp; Nhận xét tự luận (Định tính):
                      </div>
                      {Object.entries(detailVote.textResponses).map(([key, val]) => {
                        const qText = getQuestionText(viewResponse.survey_id, key);
                        const label =
                          qText ||
                          (/^TXT_BARRIER/i.test(key)
                            ? 'Rào cản / Khó khăn gặp phải'
                            : /^TXT_SUGGESTION/i.test(key)
                              ? 'Đề xuất / Kiến nghị cải tiến'
                              : /^TXT_/i.test(key)
                                ? 'Ý kiến đóng góp'
                                : key);
                        return (
                          <div 
                            key={key} 
                            style={{ 
                              padding: '0.85rem 1rem', 
                              backgroundColor: '#F8FAFC', 
                              borderRadius: 'var(--radius-md)', 
                              border: '1px solid #E2E8F0',
                              borderLeft: '3px solid #6366F1'
                            }}
                          >
                            <div style={{ fontSize: '0.78rem', fontWeight: '600', color: '#475569', lineHeight: '1.45', marginBottom: '0.4rem' }}>
                              {label}
                            </div>
                            <div style={{ fontSize: '0.875rem', color: '#1E293B', lineHeight: '1.55' }}>
                              “{val}”
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                );
              })()}

              <div style={{ padding: '1rem', backgroundColor: '#F9FAFB', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', marginTop: '1rem' }}>
                <div style={{ fontSize: '0.875rem', fontWeight: '600', marginBottom: '0.5rem' }}>Đánh giá chất lượng dữ liệu:</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {viewResponse.status === 'valid' 
                    ? '✓ Phiếu trả lời đầy đủ 100% câu hỏi, thời gian điền đạt chuẩn kiểm tra độ tin cậy.'
                    : '⚠ Phiếu có thời gian điền quá nhanh hoặc phát hiện câu trả lời cùng 1 đáp án (straightlining).'}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setViewResponse(null)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL LỌC SẠCH DỮ LIỆU THÔNG MINH (SMART DATA CLEANING) */}
      {showCleanModal && (
        <div className="modal-backdrop" onClick={() => setShowCleanModal(false)}>
          <div className="modal-content" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ padding: '6px', backgroundColor: '#EFF6FF', color: '#2563EB', borderRadius: '8px' }}>
                  <Sparkles size={20} />
                </div>
                <h2 className="modal-title">Lọc sạch dữ liệu thông minh (Data Cleaning)</h2>
              </div>
              <button className="modal-close-btn" onClick={() => setShowCleanModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ padding: '1rem', backgroundColor: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 'var(--radius-md)', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                  <AlertTriangle size={20} color="#D97706" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <div style={{ fontWeight: '700', color: '#92400E', fontSize: '0.875rem', marginBottom: '0.25rem' }}>
                      Phát hiện {suspectResponses.length} phiếu có nguy cơ làm nhiễu dữ liệu khoa học
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#78350F', lineHeight: '1.5' }}>
                      Theo chuẩn phân tích thống kê EFA &amp; hồi quy, các phiếu trả lời kiểu <b>Straightlining</b> (đánh cùng 1 điểm cho toàn bộ thang đo) hoặc <b>Speeders</b> (điền dưới 20 giây) sẽ làm sai lệch phương sai và giả định đa biến.
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ fontSize: '0.875rem', fontWeight: '700', marginBottom: '0.75rem' }}>
                Danh sách phiếu nghi vấn ({suspectResponses.length}):
              </div>

              {suspectResponses.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                  <CheckCircle size={32} color="#10B981" style={{ margin: '0 auto 0.5rem auto' }} />
                  <div>Tập dữ liệu sạch hoàn hảo! Không phát hiện dấu hiệu bất thường nào.</div>
                </div>
              ) : (
                <div style={{ maxHeight: '240px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', marginBottom: '1rem' }}>
                  <table className="table" style={{ fontSize: '0.8rem', margin: 0 }}>
                    <thead style={{ backgroundColor: '#F9FAFB' }}>
                      <tr>
                        <th>Mã</th>
                        <th>Đối tượng</th>
                        <th>Thời gian làm</th>
                        <th>Dấu hiệu nhận diện</th>
                        <th>Trạng thái hiện tại</th>
                      </tr>
                    </thead>
                    <tbody>
                      {suspectResponses.map(s => {
                        const isStraightlining = s.answers && Object.values(s.answers).filter(v => typeof v === 'number').length >= 4 && Object.values(s.answers).filter(v => typeof v === 'number').every((val, _, arr) => val === arr[0]);
                        const isFast = (s.time_taken || '').toLowerCase().includes('giây') && parseInt(s.time_taken) < 25;
                        return (
                          <tr key={s.id}>
                            <td style={{ fontWeight: 'bold' }}>#{s.id}</td>
                            <td>{s.role}</td>
                            <td>{s.time_taken}</td>
                            <td>
                              {isStraightlining && <span className="badge badge-warning" style={{ marginRight: '4px' }}>Straightlining (Đều nhau)</span>}
                              {isFast && <span className="badge badge-danger">Làm quá nhanh (&lt; 25s)</span>}
                              {!isStraightlining && !isFast && <span className="badge badge-warning">Đã đánh dấu lỗi</span>}
                            </td>
                            <td>{getStatusBadge(s.status)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
              <button className="btn btn-outline" onClick={() => setShowCleanModal(false)}>
                Đóng
              </button>
              {suspectResponses.length > 0 && currentUser?.role !== 'viewer' && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button 
                    className="btn btn-outline"
                    style={{ borderColor: '#F59E0B', color: '#D97706' }}
                    onClick={handleExcludeSuspects}
                    disabled={bulkProcessing}
                    title="Chuyển trạng thái sang Không hợp lệ để loại khỏi phân tích thống kê"
                  >
                    <XCircle size={16} />
                    {bulkProcessing ? 'Đang xử lý...' : `Đánh dấu Không hợp lệ (${suspectResponses.length})`}
                  </button>
                  <button 
                    className="btn btn-primary"
                    style={{ backgroundColor: '#DC2626', borderColor: '#DC2626' }}
                    onClick={handlePermanentDeleteSuspects}
                    disabled={bulkProcessing}
                    title="Xóa hoàn toàn các dòng dữ liệu này khỏi cơ sở dữ liệu"
                  >
                    <Trash2 size={16} />
                    {bulkProcessing ? 'Đang xóa...' : `Xóa vĩnh viễn (${suspectResponses.length})`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL NHẬP EXCEL / CSV */}
      {showImportModal && (
        <div className="modal-backdrop" onClick={() => setShowImportModal(false)}>
          <div className="modal-content" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ padding: '6px', backgroundColor: '#ECFDF5', color: '#10B981', borderRadius: '8px' }}>
                  <FileSpreadsheet size={20} />
                </div>
                <h2 className="modal-title">Nhập dữ liệu phản hồi từ CSV / Excel</h2>
              </div>
              <button className="modal-close-btn" onClick={() => setShowImportModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ marginBottom: '1.25rem', padding: '1rem', backgroundColor: '#F8FAFC', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: '600', fontSize: '0.875rem' }}>Mẫu định dạng bảng dữ liệu:</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Sử dụng các cột chuẩn: role, unit, gender, SP1..SP4, LD1..LD4, DX1..DX4, AT1..AT4</div>
                  </div>
                  <button 
                    className="btn btn-outline" 
                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', backgroundColor: 'white' }}
                    onClick={handleDownloadTemplate}
                  >
                    <Download size={14} /> Tải file mẫu .csv
                  </button>
                </div>
              </div>

              {/* CHỌN KHẢO SÁT TIẾP NHẬN DỮ LIỆU */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', marginBottom: '0.5rem' }}>
                  Khảo sát tiếp nhận dữ liệu phản hồi: <span style={{ color: '#EF4444' }}>*</span>
                </label>
                <select 
                  className="input" 
                  style={{ width: '100%', padding: '0.6rem 0.75rem', backgroundColor: '#F8FAFC' }}
                  value={importSurveyId}
                  onChange={(e) => setImportSurveyId(e.target.value)}
                >
                  <option value="" disabled>-- Vui lòng chọn khảo sát đích --</option>
                  {surveys.map(s => (
                    <option key={s.id} value={s.id}>
                      #{s.id} - {s.title} ({s.institution || 'Chung'})
                    </option>
                  ))}
                </select>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                  Tất cả các câu trả lời trong file CSV sẽ được nhập vào khảo sát này.
                </div>
              </div>

              {/* KHUNG TẢI FILE */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', marginBottom: '0.5rem' }}>Chọn file CSV từ máy tính:</label>
                <input 
                  type="file" 
                  accept=".csv,text/csv" 
                  className="input" 
                  onChange={handleFileUpload}
                  style={{ padding: '0.5rem', cursor: 'pointer' }}
                />
              </div>

              {/* PREVIEW DỮ LIỆU ĐÃ PARSE */}
              {parsedImportData.length > 0 && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: '700', color: '#059669' }}>
                      ✓ Đã phân tích sẵn sàng {parsedImportData.length} phản hồi:
                    </span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Xem trước 3 dòng đầu</span>
                  </div>
                  <div style={{ maxHeight: '160px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                    <table className="table" style={{ fontSize: '0.75rem', margin: 0 }}>
                      <thead style={{ backgroundColor: '#F1F5F9' }}>
                        <tr>
                          <th>#</th>
                          <th>Đối tượng</th>
                          <th>Đơn vị</th>
                          <th>Giới tính</th>
                          <th>Số câu Likert</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedImportData.slice(0, 3).map((r, i) => (
                          <tr key={i}>
                            <td>{i + 1}</td>
                            <td style={{ fontWeight: '600' }}>{r.role}</td>
                            <td>{r.unit}</td>
                            <td>{r.gender}</td>
                            <td>{Object.keys(r.answers || {}).length} điểm đo</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setShowImportModal(false)}>
                Hủy bỏ
              </button>
              <button 
                className="btn btn-primary"
                disabled={parsedImportData.length === 0 || importing || !importSurveyId}
                onClick={handleConfirmImport}
              >
                {importing ? 'Đang nhập...' : `Xác nhận nhập (${parsedImportData.length} phiếu)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL XUẤT DỮ LIỆU VOTE ĐỂ TRAIN MODEL */}
      {showTrainExportModal && (
        <div className="modal-backdrop" onClick={() => setShowTrainExportModal(false)}>
          <div className="modal-content" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ padding: '6px', backgroundColor: '#EEF2FF', color: '#4338CA', borderRadius: '8px' }}>
                  <Database size={20} />
                </div>
                <h2 className="modal-title">Xuất các bài Vote để lấy dữ liệu Train</h2>
              </div>
              <button className="modal-close-btn" onClick={() => setShowTrainExportModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }} className="form-grid-2col">
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', marginBottom: '0.4rem' }}>
                    Phạm vi bài vote:
                  </label>
                  <select
                    className="input"
                    style={{ width: '100%', backgroundColor: '#F8FAFC' }}
                    value={trainExportConfig.scope}
                    onChange={(e) => setTrainExportConfig(prev => ({ ...prev, scope: e.target.value }))}
                  >
                    <option value="valid">Chỉ bài hợp lệ (Valid) — Khuyên dùng</option>
                    <option value="filtered">Theo bộ lọc hiện tại ({filteredList.length} bài)</option>
                    <option value="selected" disabled={selectedIds.length === 0}>
                      Các bài đang chọn ({selectedIds.length} bài)
                    </option>
                    <option value="all">Toàn bộ bài đã tải ({data.list.length} bài)</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', marginBottom: '0.4rem' }}>
                    Định dạng dữ liệu Train:
                  </label>
                  <select
                    className="input"
                    style={{ width: '100%', backgroundColor: '#F8FAFC' }}
                    value={trainExportConfig.format}
                    onChange={(e) => setTrainExportConfig(prev => ({ ...prev, format: e.target.value }))}
                  >
                    <option value="jsonl">JSONL (.jsonl) — Chuẩn LLM / PyTorch / HuggingFace</option>
                    <option value="csv">CSV đầy đủ cột Vote (.csv) — Chuẩn Scikit-learn / Pandas</option>
                    <option value="json">JSON (.json) — Cấu trúc đầy đủ kèm Metadata</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.25rem', padding: '0.85rem 1rem', backgroundColor: '#F8FAFC', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={trainExportConfig.onlyWithVotes}
                    onChange={(e) => setTrainExportConfig(prev => ({ ...prev, onlyWithVotes: e.target.checked }))}
                  />
                  <span>Chỉ xuất các bài có dữ liệu vote (bỏ qua phiếu rỗng chưa đánh giá)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={trainExportConfig.anonymize}
                    onChange={(e) => setTrainExportConfig(prev => ({ ...prev, anonymize: e.target.checked }))}
                  />
                  <span>Ẩn danh thông tin Trường / Đơn vị / Đối tượng (thay bằng mã hash ẩn danh)</span>
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: '700', color: trainRecords.length > 0 ? '#059669' : '#DC2626' }}>
                  {trainRecords.length > 0
                    ? `✓ Sẵn sàng xuất ${trainRecords.length} bài vote (${trainRecords.reduce((s, r) => s + r.vote_stats.count, 0).toLocaleString()} điểm vote)`
                    : trainScopeResponses.length > 0 && trainExportConfig.onlyWithVotes
                      ? `⚠ ${trainScopeResponses.length} phiếu đang chọn chưa có điểm vote (0 câu Likert). Bỏ chọn mục lọc trên để xuất kèm phiếu rỗng.`
                      : '⚠ Không có bài vote nào khớp với tùy chọn hiện tại'}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <FileJson size={13} /> Xem trước 1 mẫu
                </span>
              </div>

              <pre
                style={{
                  backgroundColor: '#0F172A',
                  color: '#E2E8F0',
                  padding: '0.85rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.74rem',
                  lineHeight: '1.5',
                  maxHeight: '210px',
                  overflow: 'auto',
                  margin: 0
                }}
              >
                {trainPreviewText}
              </pre>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setShowTrainExportModal(false)}>
                Đóng
              </button>
              <button
                className="btn btn-primary"
                disabled={trainRecords.length === 0}
                onClick={handleExportTrainingData}
              >
                <Download size={16} />
                Tải xuống ({trainRecords.length} bài • .{trainExportConfig.format})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Responses;
