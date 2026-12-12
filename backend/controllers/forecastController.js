const db = require('../config/db');
const { getRidgeModelOverview, runRidgePredictAndSHAP, FEATURES } = require('../ml/ridgeService');
const { runSmartDataCleaning } = require('../services/statisticsEngine');

const isPostgres = !!process.env.DATABASE_URL;
let tableReady = false;

function ensureForecastTable(cb) {
  if (tableReady) return cb(null);
  const idCol = isPostgres ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const tsCol = isPostgres ? 'TIMESTAMPTZ DEFAULT NOW()' : 'TEXT DEFAULT CURRENT_TIMESTAMP';
  const sql = `
    CREATE TABLE IF NOT EXISTS forecast_runs (
      id ${idCol},
      survey_id INTEGER,
      dataset_name TEXT NOT NULL,
      institution TEXT NOT NULL,
      data_source TEXT NOT NULL,
      model_name TEXT NOT NULL,
      model_version TEXT NOT NULL,
      sp REAL NOT NULL,
      ld REAL NOT NULL,
      dx REAL NOT NULL,
      ro REAL NOT NULL,
      cs REAL NOT NULL,
      predicted_at REAL NOT NULL,
      local_shap_json TEXT,
      created_at ${tsCol}
    )
  `;
  db.run(sql, [], (err) => {
    if (!err) tableReady = true;
    cb(err);
  });
}

function mapVarToPillar(varCode) {
  const v = String(varCode || '').toUpperCase().trim();
  if (v === 'STR' || v === 'SP') return 'SP';
  if (v === 'LEA' || v === 'LD') return 'LD';
  if (v === 'CAP' || v === 'DX') return 'DX';
  if (v === 'RES' || v === 'RO') return 'RO';
  if (v === 'SER' || v === 'CS') return 'CS';
  return null;
}

function meanArr(arr) {
  if (!arr || arr.length === 0) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

exports.getOverview = (req, res) => {
  ensureForecastTable((tErr) => {
    if (tErr) return res.status(500).json({ error: tErr.message });

    const surveysSql = `
      SELECT
        s.id, s.title, s.institution, s.audience, s.scale, s.status, s.created_at,
        COUNT(r.id) AS responses_count,
        MIN(r.date) AS min_date,
        MAX(r.date) AS max_date
      FROM surveys s
      LEFT JOIN responses r ON r.survey_id = s.id
      GROUP BY s.id
      ORDER BY s.id ASC
    `;
    db.all(surveysSql, [], (sErr, surveyRows) => {
      if (sErr) return res.status(500).json({ error: sErr.message });

      const datasets = (surveyRows || []).map((s) => {
        const count = parseInt(s.responses_count, 10) || 0;
        let dataStatus = 'Chưa có dữ liệu';
        if (count >= 10) dataStatus = 'Hợp lệ';
        else if (count > 0) dataStatus = 'Cần kiểm tra';

        return {
          id: s.id,
          title: s.title,
          institution: s.institution || 'Cơ sở giáo dục đại học',
          audience: s.audience,
          scale: s.scale || 'Likert 5',
          responsesCount: count,
          minDate: s.min_date || s.created_at,
          maxDate: s.max_date || s.created_at,
          dataStatus,
          source: 'Khảo sát trên EduResearch',
        };
      });

      db.all(
        `SELECT id, survey_id, dataset_name, institution, data_source, model_name, model_version, sp, ld, dx, ro, cs, predicted_at, created_at FROM forecast_runs ORDER BY id DESC LIMIT 5`,
        [],
        (hErr, recentRows) => {
          if (hErr) return res.status(500).json({ error: hErr.message });
          res.json({
            modelOverview: getRidgeModelOverview(),
            datasets,
            recentRuns: (recentRows || []).map((r) => ({
              ...r,
              analysisCode: `AT-${String(r.id).padStart(4, '0')}`,
            })),
          });
        }
      );
    });
  });
};

exports.prepareInputs = (req, res) => {
  const { surveyId, uploadedRows, datasetName, institution } = req.body || {};

  // Trường hợp 1: Tải tệp CSV/JSON lên
  if (Array.isArray(uploadedRows) && uploadedRows.length > 0) {
    const buckets = { SP: [], LD: [], DX: [], RO: [], CS: [] };
    const outOfRangeVars = new Set();

    uploadedRows.forEach((row) => {
      FEATURES.forEach((p) => {
        const rawVal = row[p] ?? row[p.toLowerCase()];
        if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
          const num = parseFloat(rawVal);
          if (!Number.isNaN(num)) {
            if (num < 1 || num > 5) outOfRangeVars.add(p);
            buckets[p].push(Math.max(1, Math.min(5, num)));
          }
        }
      });

      // Hỗ trợ cột mã câu hỏi Likert (STR1, LEA1, CAP1, RES1, SER1...)
      Object.entries(row).forEach(([col, val]) => {
        const prefix = col.replace(/[0-9_]/g, '').toUpperCase();
        const pillar = mapVarToPillar(prefix);
        if (pillar && !FEATURES.includes(col.toUpperCase())) {
          const num = parseFloat(val);
          if (!Number.isNaN(num)) {
            if (num < 1 || num > 5) outOfRangeVars.add(pillar);
            buckets[pillar].push(Math.max(1, Math.min(5, num)));
          }
        }
      });
    });

    const missingVars = FEATURES.filter((p) => buckets[p].length === 0);
    const availableMeans = FEATURES.map((p) => meanArr(buckets[p])).filter((v) => v !== null);
    const fallback = availableMeans.length > 0 ? meanArr(availableMeans) : 3.5;

    const inputs = {};
    FEATURES.forEach((p) => {
      const m = meanArr(buckets[p]);
      inputs[p] = Number((m !== null ? m : fallback).toFixed(3));
    });

    const warnings = [];
    if (missingVars.length > 0) {
      warnings.push(`Tệp thiếu biến: ${missingVars.join(', ')} (tạm nội suy theo trung bình các biến hiện có).`);
    }
    if (outOfRangeVars.size > 0) {
      warnings.push(`Phát hiện giá trị ngoài phạm vi [1, 5] ở: ${Array.from(outOfRangeVars).join(', ')} (đã chuẩn hóa biên).`);
    }

    return res.json({
      datasetMeta: {
        surveyId: null,
        datasetName: datasetName || 'Tệp dữ liệu tải lên',
        institution: institution || 'Đơn vị nhập liệu',
        dataSource: 'Tệp nhập vào',
        rawCount: uploadedRows.length,
        cleanCount: uploadedRows.length,
        flaggedCount: 0,
      },
      inputs,
      validation: {
        isValid: missingVars.length === 0 && outOfRangeVars.size === 0,
        missingVars,
        outOfRangeVars: Array.from(outOfRangeVars),
        warnings,
      },
    });
  }

  // Trường hợp 2: Chọn bộ dữ liệu khảo sát đã lưu trên EduResearch
  if (!surveyId) {
    return res.status(400).json({ error: 'Vui lòng chọn bộ dữ liệu khảo sát hoặc tải tệp lên.' });
  }

  db.get(`SELECT * FROM surveys WHERE id = ?`, [surveyId], (sErr, survey) => {
    if (sErr) return res.status(500).json({ error: sErr.message });
    if (!survey) return res.status(404).json({ error: 'Không tìm thấy bộ khảo sát.' });

    db.all(`SELECT * FROM responses WHERE survey_id = ? ORDER BY id ASC`, [surveyId], (rErr, responses) => {
      if (rErr) return res.status(500).json({ error: rErr.message });
      if (!responses || responses.length === 0) {
        return res.status(400).json({ error: 'Bộ khảo sát này chưa có dữ liệu phản hồi.' });
      }

      let questions = [];
      try {
        questions = typeof survey.questions === 'string' ? JSON.parse(survey.questions) : (survey.questions || []);
      } catch {
        questions = [];
      }
      const likertQuestions = questions.filter((q) => !q.type || q.type === 'likert');

      const cleaning = runSmartDataCleaning(responses, likertQuestions);
      const activeSet = cleaning.cleanedResponses.length > 0 ? cleaning.cleanedResponses : responses;

      const buckets = { SP: [], LD: [], DX: [], RO: [], CS: [] };
      const outOfRangeVars = new Set();

      activeSet.forEach((resp) => {
        let answers = resp.parsedAnswers || resp.answers || {};
        if (typeof answers === 'string') {
          try { answers = JSON.parse(answers); } catch { answers = {}; }
        }

        const respBuckets = { SP: [], LD: [], DX: [], RO: [], CS: [] };
        likertQuestions.forEach((q) => {
          const val = parseFloat(answers[q.code]);
          if (!Number.isNaN(val)) {
            const pillar = mapVarToPillar(q.variable) || mapVarToPillar(q.code.replace(/[0-9]/g, ''));
            if (pillar) {
              if (val < 1 || val > 5) outOfRangeVars.add(pillar);
              respBuckets[pillar].push(Math.max(1, Math.min(5, val)));
            }
          }
        });

        FEATURES.forEach((p) => {
          const m = meanArr(respBuckets[p]);
          if (m !== null) buckets[p].push(m);
        });
      });

      const missingVars = FEATURES.filter((p) => buckets[p].length === 0);
      const availableMeans = FEATURES.map((p) => meanArr(buckets[p])).filter((v) => v !== null);
      const fallback = availableMeans.length > 0 ? meanArr(availableMeans) : 3.5;

      const inputs = {};
      FEATURES.forEach((p) => {
        const m = meanArr(buckets[p]);
        inputs[p] = Number((m !== null ? m : fallback).toFixed(3));
      });

      const warnings = [];
      if (cleaning.flaggedCount > 0) {
        warnings.push(`Đã tự động loại ${cleaning.flaggedCount} phiếu không hợp lệ (Speeders/Straightlining/Thiếu dữ liệu) trên tổng ${cleaning.rawCount} phiếu.`);
      }
      if (missingVars.length > 0) {
        warnings.push(`Bộ câu hỏi chưa có biến ${missingVars.join(', ')} (tạm tổng hợp theo trung bình các yếu tố hiện có).`);
      }
      if (outOfRangeVars.size > 0) {
        warnings.push(`Phát hiện giá trị ngoài phạm vi [1, 5] ở: ${Array.from(outOfRangeVars).join(', ')}.`);
      }

      res.json({
        datasetMeta: {
          surveyId: survey.id,
          datasetName: survey.title,
          institution: survey.institution || 'Cơ sở giáo dục đại học',
          dataSource: 'Khảo sát trên EduResearch',
          rawCount: cleaning.rawCount,
          cleanCount: cleaning.cleanCount,
          flaggedCount: cleaning.flaggedCount,
          speedersCount: cleaning.speedersCount || 0,
          straightliningCount: cleaning.straightliningCount || 0,
          missingCount: cleaning.missingCount || 0,
        },
        inputs,
        validation: {
          isValid: missingVars.length === 0 && outOfRangeVars.size === 0 && cleaning.cleanCount > 0,
          missingVars,
          outOfRangeVars: Array.from(outOfRangeVars),
          warnings,
        },
      });
    });
  });
};

exports.runPredict = async (req, res) => {
  try {
    const rawInputs = req.body?.inputs || {};
    const inputs = {};
    FEATURES.forEach((p) => {
      const val = parseFloat(rawInputs[p]);
      inputs[p] = Number.isNaN(val) ? 3.5 : Math.max(1.0, Math.min(5.0, val));
    });

    const pred = await runRidgePredictAndSHAP(inputs);
    res.json({
      inputs,
      predictedAT: pred.predicted_at,
      rawPredictedAT: pred.raw_predicted_at,
      expectedValue: pred.expected_value,
      localShap: pred.local_shap,
      modelInfo: pred.model_info,
      globalImportance: pred.global_importance,
      beeswarmSample: pred.beeswarm_sample,
      dependenceLd: pred.dependence_ld,
      engineMode: pred.engine_mode,
    });
  } catch (err) {
    console.error('[FORECAST PREDICT ERROR]', err);
    res.status(500).json({ error: `Lỗi dự báo Ridge: ${err.message}` });
  }
};

exports.saveHistory = (req, res) => {
  ensureForecastTable((tErr) => {
    if (tErr) return res.status(500).json({ error: tErr.message });

    const {
      surveyId = null,
      datasetName = 'Khảo sát',
      institution = 'Cơ sở giáo dục đại học',
      dataSource = 'Khảo sát trên EduResearch',
      inputs = {},
      predictedAT,
      modelVersion = 'ridge-v1.0',
      localShap = [],
    } = req.body || {};

    if (typeof predictedAT !== 'number') {
      return res.status(400).json({ error: 'Thiếu giá trị dự báo AT.' });
    }

    const sql = `
      INSERT INTO forecast_runs (
        survey_id, dataset_name, institution, data_source, model_name, model_version,
        sp, ld, dx, ro, cs, predicted_at, local_shap_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ${isPostgres ? 'RETURNING id' : ''}
    `;
    const params = [
      surveyId,
      datasetName,
      institution,
      dataSource,
      'Ridge',
      modelVersion,
      Number(inputs.SP ?? 0),
      Number(inputs.LD ?? 0),
      Number(inputs.DX ?? 0),
      Number(inputs.RO ?? 0),
      Number(inputs.CS ?? 0),
      Number(predictedAT),
      JSON.stringify(localShap),
    ];

    db.run(sql, params, function (err) {
      if (err) return res.status(500).json({ error: err.message });
      const insertedId = this.lastID;
      res.status(201).json({
        id: insertedId,
        analysisCode: `AT-${String(insertedId).padStart(4, '0')}`,
        message: 'Đã lưu kết quả dự báo AT vào lịch sử.',
      });
    });
  });
};

exports.getHistory = (req, res) => {
  ensureForecastTable((tErr) => {
    if (tErr) return res.status(500).json({ error: tErr.message });
    db.all(
      `SELECT id, survey_id, dataset_name, institution, data_source, model_name, model_version, sp, ld, dx, ro, cs, predicted_at, created_at FROM forecast_runs ORDER BY id DESC LIMIT 100`,
      [],
      (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json((rows || []).map((r) => ({
          ...r,
          analysisCode: `AT-${String(r.id).padStart(4, '0')}`,
        })));
      }
    );
  });
};

exports.getHistoryDetail = (req, res) => {
  ensureForecastTable((tErr) => {
    if (tErr) return res.status(500).json({ error: tErr.message });
    db.get(`SELECT * FROM forecast_runs WHERE id = ?`, [req.params.id], (err, row) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!row) return res.status(404).json({ error: 'Không tìm thấy bản ghi lịch sử.' });
      let localShap = [];
      try {
        localShap = row.local_shap_json ? JSON.parse(row.local_shap_json) : [];
      } catch {
        localShap = [];
      }
      res.json({
        ...row,
        analysisCode: `AT-${String(row.id).padStart(4, '0')}`,
        inputs: { SP: row.sp, LD: row.ld, DX: row.dx, RO: row.ro, CS: row.cs },
        localShap,
      });
    });
  });
};
