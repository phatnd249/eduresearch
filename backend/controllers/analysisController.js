const db = require('../config/db');
const { runFourStepXGBoostPipeline } = require('../services/statisticsEngine');
const { runXGBoostAndSHAP, FEATURES } = require('../ml/xgbService');
const { seedSurveyResponsesInDB } = require('../services/seedResponsesService');

// Phân tích thống kê 4 bước (Đa chủ thể -> 5 trụ cột -> XGBoost -> SHAP TreeExplainer) cho 1 bộ khảo sát
exports.getSurveyAnalysis = (req, res) => {
  const { id } = req.params;
  const filterOutliers = req.query.filterOutliers !== 'false';

  db.get(`SELECT * FROM surveys WHERE id = ?`, [id], (sErr, survey) => {
    if (sErr) return res.status(500).json({ error: sErr.message });
    if (!survey) return res.status(404).json({ error: 'Không tìm thấy bộ khảo sát.' });

    db.all(`SELECT * FROM responses WHERE survey_id = ? ORDER BY id ASC`, [id], async (rErr, responses) => {
      if (rErr) return res.status(500).json({ error: rErr.message });

      if (!responses || responses.length === 0) {
        return res.json({
          surveyInfo: {
            id: survey.id,
            title: survey.title,
            subtitle: survey.subtitle,
            audience: survey.audience,
            institution: survey.institution,
            target: survey.target,
            scale: survey.scale,
            variables: survey.variables ? survey.variables.split(',').map(v => v.trim()).filter(Boolean) : []
          },
          hasData: false,
          message: 'Khảo sát này chưa có phản hồi nào. Vui lòng thu thập phản hồi hoặc nhấn "Nạp dữ liệu mẫu thực tế" để chạy phân tích.'
        });
      }

      try {
        const analysisResults = await runFourStepXGBoostPipeline(survey, responses, { filterOutliers });
        res.json({
          hasData: true,
          ...analysisResults
        });
      } catch (calcErr) {
        console.error('Lỗi khi tính toán phân tích thống kê:', calcErr);
        res.status(500).json({ error: `Lỗi tính toán: ${calcErr.message}` });
      }
    });
  });
};

// Mô phỏng What-If Simulation theo thời gian thực qua mô hình XGBoost + SHAP TreeExplainer
exports.simulateWhatIf = async (req, res) => {
  try {
    const vector = {};
    FEATURES.forEach((f) => {
      const val = parseFloat(req.body?.[f]);
      vector[f] = Number.isNaN(val) ? 3.5 : Math.max(1.0, Math.min(5.0, val));
    });

    const mlResult = await runXGBoostAndSHAP({ unit_vector: vector });
    const pred = mlResult.unit_prediction;
    if (!pred) {
      return res.status(500).json({ error: 'Không thể chạy mô phỏng XGBoost.' });
    }

    const yHatAT = pred.y_hat_at;
    const dri100 = pred.dri_100;
    const dri10 = parseFloat((dri100 / 10).toFixed(2));

    res.json({
      inputVector: vector,
      yHatAT,
      dri100,
      dri10,
      baseValue: pred.base_value,
      engineMode: mlResult.engine_mode,
      shapDetails: pred.shap_details,
      reachesBreakEven: yHatAT >= 4.0,
      gapToBreakEven: parseFloat((yHatAT - 4.0).toFixed(3)),
    });
  } catch (err) {
    console.error('Lỗi What-If simulation:', err);
    res.status(500).json({ error: `Lỗi mô phỏng What-If: ${err.message}` });
  }
};

// Sinh dữ liệu mẫu thực tế cho 1 khảo sát
exports.seedSurveyResponses = (req, res) => {
  const { id } = req.params;
  const count = parseInt(req.body.count, 10) || 75;

  seedSurveyResponsesInDB(id, count, (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({
      message: `Đã sinh thành công ${result.count} phản hồi thực tế cho khảo sát #${id}.`,
      count: result.count,
      total: result.total
    });
  });
};

// Sinh dữ liệu mẫu thực tế cho tất cả các khảo sát
exports.seedAllSurveys = (req, res) => {
  db.all(`SELECT id FROM surveys`, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    let completed = 0;
    const counts = [52, 68, 95, 120];

    rows.forEach((row, idx) => {
      seedSurveyResponsesInDB(row.id, counts[idx % counts.length], () => {
        completed++;
        if (completed === rows.length) {
          res.json({ message: `Đã sinh dữ liệu mẫu thực tế cho tất cả ${rows.length} bộ khảo sát.` });
        }
      });
    });
  });
};
