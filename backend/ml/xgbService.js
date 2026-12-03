const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ML_DIR = __dirname;
const PREDICT_SCRIPT = path.join(ML_DIR, 'predict_shap.py');
const MODEL_PATH = path.join(ML_DIR, 'xgboost_at_model.json');
const META_PATH = path.join(ML_DIR, 'model_metadata.json');
const FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS'];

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
  getModelMetadata,
  runXGBoostAndSHAP,
  evaluateXGBoostJsonFallback,
};
