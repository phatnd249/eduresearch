const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ML_DIR = __dirname;
const PREDICT_SCRIPT = path.join(ML_DIR, 'predict_shap.py');
const MODEL_PATH = path.join(ML_DIR, 'xgboost_at_model.json');
const META_PATH = path.join(ML_DIR, 'model_metadata.json');
const FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS'];

// Ngưỡng và tham số kịch bản dùng thống nhất với predict_shap.py.
const BREAK_EVEN = 4.0;
const TARGET_AT = 4.5;
const MAX_PILLAR = 5.0;
const QUICK_WIN_STEP = 0.25;
const BALANCED_BUDGET = 0.80;
const BALANCED_STEP = 0.10;
const BALANCED_MAX_PER_PILLAR = 0.40;
const MAX_SYNC_UPLIFT = 1.00;

let cachedMeta = null;
function getModelMetadata() {
  if (cachedMeta) return cachedMeta;
  try {
    if (fs.existsSync(META_PATH)) {
      cachedMeta = JSON.parse(fs.readFileSync(META_PATH, 'utf-8'));
      return cachedMeta;
    }
  } catch (err) {
    console.warn('Could not read model_metadata.json:', err.message);
  }
  return {
    model_name: 'XGBoost Regressor (Engine Tối Ưu)',
    features: FEATURES,
    target: 'AT',
    metrics: { r2: 0.89, rmse: 0.24, mae: 0.19 },
    shap_base_value: 3.55,
    break_even_threshold: 4.0,
  };
}

/**
 * Pure-JS fallback evaluator for xgboost_at_model.json if Python is unavailable.
 */
function evaluateXGBoostJsonFallback(vec) {
  const meta = getModelMetadata();
  const baseScore = meta.shap_base_value || 3.55;
  let modelJson = null;
  try {
    if (fs.existsSync(MODEL_PATH)) {
      modelJson = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf-8'));
    }
  } catch {
    modelJson = null;
  }

  const featureVals = FEATURES.map((f) => Number(vec[f] ?? 3.5));

  if (modelJson?.learner?.gradient_booster?.model?.trees) {
    const trees = modelJson.learner.gradient_booster.model.trees;
    const baseScoreRaw = modelJson?.learner?.learner_model_param?.base_score;
    let initPred = 0.5;
    if (baseScoreRaw !== undefined) {
      const cleaned = String(baseScoreRaw).replace(/[\[\]]/g, '');
      const parsed = parseFloat(cleaned);
      if (!Number.isNaN(parsed)) initPred = parsed;
    }

    let sumLeaves = 0;
    const featureImpacts = { SP: 0, LD: 0, DX: 0, RO: 0, CS: 0 };

    for (const tree of trees) {
      let node = 0;
      const left = tree.left_children;
      const right = tree.right_children;
      const splitIndices = tree.split_indices;
      const splitConds = tree.split_conditions;
      const baseWeights = tree.base_weights;

      while (left[node] !== -1 && right[node] !== -1) {
        const featIdx = splitIndices[node];
        const threshold = splitConds[node];
        const nextNode = featureVals[featIdx] < threshold ? left[node] : right[node];
        const parentWeight = baseWeights ? baseWeights[node] : 0;
        const childWeight = baseWeights ? baseWeights[nextNode] : 0;
        const featName = FEATURES[featIdx];
        if (featName) {
          featureImpacts[featName] += childWeight - parentWeight;
        }
        node = nextNode;
      }
      sumLeaves += splitConds[node];
    }

    const rawPred = initPred + sumLeaves;
    const yHat = Math.max(1.0, Math.min(5.0, rawPred));
    const totalDiff = yHat - baseScore;
    const rawImpactSum = FEATURES.reduce((acc, f) => acc + featureImpacts[f], 0);
    const shapVals = FEATURES.map((f) => {
      const val = Math.abs(rawImpactSum) > 1e-6
        ? (featureImpacts[f] / rawImpactSum) * totalDiff
        : totalDiff / FEATURES.length;
      return val;
    });
    const absSum = shapVals.reduce((acc, v) => acc + Math.abs(v), 0);

    return {
      y_hat_at: Number(yHat.toFixed(3)),
      raw_y_hat: Number(rawPred.toFixed(4)),
      dri_100: Number((yHat * 20).toFixed(1)),
      base_value: Number(baseScore.toFixed(4)),
      shap_details: FEATURES.map((f, idx) => {
        const phi = shapVals[idx];
        const pct = absSum > 1e-9 ? (Math.abs(phi) / absSum) * 100 : 20;
        return {
          variable: f,
          input_score: Number(featureVals[idx].toFixed(3)),
          shap_value: Number(phi.toFixed(4)),
          abs_shap: Number(Math.abs(phi).toFixed(4)),
          pct: Number(pct.toFixed(1)),
          direction: phi >= 0 ? 'positive' : 'negative',
        };
      }),
    };
  }

  // Ultimate linear fallback
  const weights = { SP: 0.22, LD: 0.18, DX: 0.21, RO: 0.15, CS: 0.24 };
  const yHat = Math.max(
    1.0,
    Math.min(5.0, FEATURES.reduce((s, f) => s + (vec[f] ?? 3.5) * weights[f], 0))
  );
  const phis = FEATURES.map((f) => ((vec[f] ?? 3.5) - baseScore) * weights[f]);
  const absSum = phis.reduce((a, b) => a + Math.abs(b), 0);
  return {
    y_hat_at: Number(yHat.toFixed(3)),
    raw_y_hat: Number(yHat.toFixed(4)),
    dri_100: Number((yHat * 20).toFixed(1)),
    base_value: Number(baseScore.toFixed(4)),
    shap_details: FEATURES.map((f, idx) => {
      const phi = phis[idx];
      const pct = absSum > 1e-9 ? (Math.abs(phi) / absSum) * 100 : 20;
      return {
        variable: f,
        input_score: Number(Number(vec[f] ?? 3.5).toFixed(3)),
        shap_value: Number(phi.toFixed(4)),
        abs_shap: Number(Math.abs(phi).toFixed(4)),
        pct: Number(pct.toFixed(1)),
        direction: phi >= 0 ? 'positive' : 'negative',
      };
    }),
  };
}

function predictFallbackY(vec) {
  return evaluateXGBoostJsonFallback(vec).y_hat_at;
}

function analyzePillarSensitivityFallback(unitVec) {
  const baseVec = {};
  FEATURES.forEach((k) => {
    baseVec[k] = Number((unitVec[k] ?? 3.5).toFixed(3));
  });
  const baseY = predictFallbackY(baseVec);

  return FEATURES.map((k) => {
    const current = baseVec[k];
    const evaluationDelta = Math.max(
      0,
      Math.min(
        MAX_PILLAR - current,
        Math.max(QUICK_WIN_STEP, BREAK_EVEN - current)
      )
    );

    let actualDelta = 0;
    let gain = 0;
    let slope = 0;
    if (evaluationDelta > 1e-9) {
      const cand = {
        ...baseVec,
        [k]: Number(Math.min(MAX_PILLAR, current + evaluationDelta).toFixed(2)),
      };
      actualDelta = cand[k] - current;
      gain = predictFallbackY(cand) - baseY;
      slope = actualDelta > 1e-9 ? gain / actualDelta : 0;
    }

    return {
      variable: k,
      input_score: Number(current.toFixed(3)),
      deficit_to_break_even: Number(Math.max(0, BREAK_EVEN - current).toFixed(3)),
      evaluation_delta: Number(actualDelta.toFixed(3)),
      gain_at_evaluation: Number(gain.toFixed(4)),
      marginal_gain_per_point: Number(slope.toFixed(4)),
      intervention_priority: Number(Math.max(0, gain).toFixed(4)),
    };
  });
}

function quickWinVector(baseVec, baseY) {
  let best = null;
  FEATURES.forEach((k) => {
    const step = Math.min(QUICK_WIN_STEP, MAX_PILLAR - baseVec[k]);
    if (step <= 1e-9) return;
    const cand = { ...baseVec, [k]: Number(Math.min(MAX_PILLAR, baseVec[k] + step).toFixed(2)) };
    const actualStep = cand[k] - baseVec[k];
    if (actualStep <= 1e-9) return;
    const gain = predictFallbackY(cand) - baseY;
    if (gain <= 1e-9) return;
    const efficiency = gain / actualStep;
    if (
      !best ||
      efficiency > best.efficiency + 1e-9 ||
      (Math.abs(efficiency - best.efficiency) <= 1e-9 && gain > best.gain)
    ) {
      best = { vector: cand, gain, efficiency };
    }
  });
  return best ? best.vector : { ...baseVec };
}

function balancedVector(baseVec, baseY) {
  const vec = { ...baseVec };
  let curY = baseY;
  const budgetSteps = Math.round(BALANCED_BUDGET / BALANCED_STEP);

  for (let i = 0; i < budgetSteps; i++) {
    let bestCand = null;
    let bestGain = 1e-6;
    const totalUsed = FEATURES.reduce((sum, k) => sum + (vec[k] - baseVec[k]), 0);
    const remainingTotal = BALANCED_BUDGET - totalUsed;
    if (remainingTotal <= 1e-9) break;

    FEATURES.forEach((k) => {
      const used = vec[k] - baseVec[k];
      if (vec[k] >= MAX_PILLAR - 1e-9 || used >= BALANCED_MAX_PER_PILLAR - 1e-9) return;
      const step = Math.min(
        BALANCED_STEP,
        MAX_PILLAR - vec[k],
        BALANCED_MAX_PER_PILLAR - used,
        remainingTotal
      );
      if (step <= 1e-9) return;
      const cand = { ...vec, [k]: Number(Math.min(MAX_PILLAR, vec[k] + step).toFixed(2)) };
      const actualStep = cand[k] - vec[k];
      // Làm tròn 2 chữ số có thể đẩy tổng vượt ngân sách; bỏ qua bước gây vượt.
      if (actualStep <= 1e-9 || actualStep > remainingTotal + 1e-9) return;
      if (used + actualStep > BALANCED_MAX_PER_PILLAR + 1e-9) return;
      const gain = predictFallbackY(cand) - curY;
      if (gain > bestGain) {
        bestGain = gain;
        bestCand = cand;
      }
    });

    if (!bestCand) break;
    Object.assign(vec, bestCand);
    curY = predictFallbackY(vec);
  }

  return vec;
}

function ambitiousVector(baseVec, baseY) {
  if (baseY >= TARGET_AT - 1e-9) {
    return { vector: { ...baseVec }, reached: true, uplift: 0 };
  }

  const maxUplift = Math.min(
    MAX_SYNC_UPLIFT,
    Math.min(...FEATURES.map((k) => MAX_PILLAR - baseVec[k]))
  );
  if (maxUplift <= 1e-9) {
    return { vector: { ...baseVec }, reached: false, uplift: 0 };
  }

  const vectorAt = (uplift) => {
    const vec = {};
    FEATURES.forEach((k) => {
      vec[k] = Number(Math.min(MAX_PILLAR, baseVec[k] + uplift).toFixed(2));
    });
    return vec;
  };

  const maxVec = vectorAt(maxUplift);
  const maxY = predictFallbackY(maxVec);
  if (maxY <= baseY + 1e-9) {
    // Mô hình phẳng tại vùng hiện tại: không nên đề xuất mức nâng vô ích.
    return { vector: { ...baseVec }, reached: false, uplift: 0 };
  }
  if (maxY < TARGET_AT - 1e-9) {
    return { vector: maxVec, reached: false, uplift: maxUplift };
  }

  let lo = 0;
  let hi = maxUplift;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (predictFallbackY(vectorAt(mid)) >= TARGET_AT - 1e-9) hi = mid;
    else lo = mid;
  }

  let uplift = Math.min(maxUplift, Math.ceil(hi * 100) / 100);
  let vec = vectorAt(uplift);
  while (predictFallbackY(vec) < TARGET_AT - 1e-9 && uplift < maxUplift - 1e-9) {
    uplift = Math.min(maxUplift, Number((uplift + 0.01).toFixed(2)));
    vec = vectorAt(uplift);
  }

  return { vector: vec, reached: predictFallbackY(vec) >= TARGET_AT - 1e-9, uplift };
}

function optimizeScenariosFallback(unitVec) {
  const baseVec = {};
  FEATURES.forEach((k) => {
    // Làm tròn 2 chữ số thập phân để mức nâng hiển thị và ngân sách khớp nhau.
    baseVec[k] = Number((unitVec[k] ?? 3.5).toFixed(2));
  });
  const baseY = predictFallbackY(baseVec);

  const qwVec = quickWinVector(baseVec, baseY);
  const balVec = balancedVector(baseVec, baseY);
  const amb = ambitiousVector(baseVec, baseY);

  return [
    { id: 'quick_win', vector: qwVec, target_at: TARGET_AT, sync_uplift: null },
    { id: 'balanced_opt', vector: balVec, target_at: TARGET_AT, sync_uplift: null },
    { id: 'ambitious_sync', vector: amb.vector, target_at: TARGET_AT, sync_uplift: Number(amb.uplift.toFixed(2)) },
  ].map((sc) => {
    const pred = evaluateXGBoostJsonFallback(sc.vector);
    return {
      ...sc,
      ...pred,
      // Vector gốc đã dùng để tối ưu (làm tròn 2 chữ số) để frontend hiển thị khớp.
      base_vector: { ...baseVec },
      break_even_reached: pred.y_hat_at >= BREAK_EVEN - 1e-9,
      target_reached: pred.y_hat_at >= TARGET_AT - 1e-9,
    };
  });
}

/**
 * Call Python XGBoost + SHAP TreeExplainer engine via stdin/stdout,
 * falling back cleanly to JS tree evaluator if Python is not available.
 */
async function runXGBoostAndSHAP(payload) {
  return new Promise((resolve) => {
    const pyCmd = process.env.PYTHON_PATH || 'python';
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finishFallback = (reason) => {
      if (settled) return;
      settled = true;
      if (reason) console.warn('[xgbService] Using JS fallback:', reason);
      const out = { metadata: getModelMetadata(), engine_mode: 'js-fallback' };
      if (payload.unit_vector) {
        out.unit_prediction = evaluateXGBoostJsonFallback(payload.unit_vector);
        if (payload.optimize_scenarios) {
          out.scenario_predictions = optimizeScenariosFallback(payload.unit_vector);
          out.pillar_sensitivity = analyzePillarSensitivityFallback(payload.unit_vector);
          out.scenario_target_at = TARGET_AT;
          out.break_even_threshold = BREAK_EVEN;
        }
      }
      if (payload.what_if) {
        out.what_if_prediction = evaluateXGBoostJsonFallback(payload.what_if);
      }
      if (Array.isArray(payload.scenarios)) {
        out.scenario_predictions = payload.scenarios.map((sc) => ({
          id: sc.id,
          ...evaluateXGBoostJsonFallback(sc.vector || {}),
        }));
      }
      if (Array.isArray(payload.rows) && payload.rows.length > 0) {
        out.row_predictions = payload.rows.map((r) => evaluateXGBoostJsonFallback(r).y_hat_at);
      }
      resolve(out);
    };

    let child;
    try {
      child = spawn(pyCmd, [PREDICT_SCRIPT], {
        cwd: ML_DIR,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });
    } catch (err) {
      return finishFallback(err.message);
    }

    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finishFallback('Python process timeout');
    }, 12000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf-8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf-8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      finishFallback(err.message);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code !== 0 || !stdout.trim()) {
        return finishFallback(stderr || `Exit code ${code}`);
      }
      try {
        const parsed = JSON.parse(stdout);
        parsed.engine_mode = 'python-xgboost-shap';
        settled = true;
        resolve(parsed);
      } catch (parseErr) {
        finishFallback(`Invalid JSON from Python: ${parseErr.message}`);
      }
    });

    try {
      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    } catch (err) {
      clearTimeout(timer);
      finishFallback(err.message);
    }
  });
}

module.exports = {
  FEATURES,
  BREAK_EVEN,
  TARGET_AT,
  getModelMetadata,
  runXGBoostAndSHAP,
  evaluateXGBoostJsonFallback,
  analyzePillarSensitivityFallback,
  optimizeScenariosFallback,
};
