const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ML_DIR = __dirname;
const PREDICT_SCRIPT = path.join(ML_DIR, 'predict_ridge_shap.py');
const MODEL_PATH = path.join(ML_DIR, 'ridge_at_model.json');
const FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS'];

let cachedArtifact = null;
function getRidgeArtifact() {
  if (cachedArtifact) return cachedArtifact;
  if (fs.existsSync(MODEL_PATH)) {
    cachedArtifact = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf-8'));
    return cachedArtifact;
  }
  return null;
}

function getRidgeModelOverview() {
  const artifact = getRidgeArtifact();
  if (!artifact) {
    return {
      model_name: 'Ridge Regression',
      version: 'ridge-v1.0',
      alpha: 1.0,
      uses_standard_scaler: false,
      features: FEATURES,
      target: 'AT',
      status: 'not_ready',
      updated_at: null,
      metrics: { r2: 0, rmse: 0, mae: 0 },
    };
  }
  return {
    model_name: artifact.model_name,
    version: artifact.version,
    alpha: artifact.alpha,
    uses_standard_scaler: artifact.uses_standard_scaler,
    features: artifact.features,
    target: artifact.target,
    status: 'ready',
    updated_at: artifact.updated_at,
    metrics: artifact.metrics,
  };
}

function predictRidgeFallbackJS(vec) {
  const artifact = getRidgeArtifact();
  if (!artifact) {
    throw new Error('Ridge model artifact (ridge_at_model.json) not found.');
  }
  const intercept = Number(artifact.intercept);
  const coef = artifact.coef;
  const means = artifact.feature_means;
  const expectedVal = Number(artifact.shap_expected_value);

  const rawPred = FEATURES.reduce(
    (sum, k) => sum + Number(coef[k]) * Number(vec[k] ?? 3.5),
    intercept
  );
  const yHat = Math.max(1.0, Math.min(5.0, rawPred));

  let absSum = 0;
  const localShap = FEATURES.map((k) => {
    const xVal = Number(vec[k] ?? 3.5);
    const phi = Number(coef[k]) * (xVal - Number(means[k]));
    absSum += Math.abs(phi);
    return {
      variable: k,
      input_score: Number(xVal.toFixed(3)),
      shap_value: Number(phi.toFixed(4)),
      abs_shap: Number(Math.abs(phi).toFixed(4)),
      direction: phi >= 0 ? 'positive' : 'negative',
    };
  });

  localShap.forEach((item) => {
    item.pct = Number(((absSum > 1e-9 ? (item.abs_shap / absSum) * 100 : 20)).toFixed(1));
  });

  return {
    predicted_at: Number(yHat.toFixed(3)),
    raw_predicted_at: Number(rawPred.toFixed(4)),
    expected_value: Number(expectedVal.toFixed(4)),
    local_shap: localShap,
    model_info: getRidgeModelOverview(),
    global_importance: artifact.global_importance,
    beeswarm_sample: artifact.beeswarm_sample,
    dependence_ld: artifact.dependence_ld,
    engine_mode: 'js-ridge-linear',
  };
}

async function runRidgePredictAndSHAP(unitVector) {
  return new Promise((resolve, reject) => {
    const pyCmd = process.env.PYTHON_PATH || 'python';
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finishFallback = () => {
      if (settled) return;
      settled = true;
      try {
        resolve(predictRidgeFallbackJS(unitVector));
      } catch (err) {
        reject(err);
      }
    };

    let child;
    try {
      child = spawn(pyCmd, [PREDICT_SCRIPT], {
        cwd: ML_DIR,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });
    } catch {
      return finishFallback();
    }

    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finishFallback();
    }, 8000);

    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf-8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf-8'); });
    child.on('error', () => { clearTimeout(timer); finishFallback(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code !== 0 || !stdout.trim()) return finishFallback();
      try {
        const parsed = JSON.parse(stdout);
        parsed.engine_mode = 'python-ridge-linear-explainer';
        settled = true;
        resolve(parsed);
      } catch {
        finishFallback();
      }
    });

    try {
      child.stdin.write(JSON.stringify({ unit_vector: unitVector }));
      child.stdin.end();
    } catch {
      clearTimeout(timer);
      finishFallback();
    }
  });
}

module.exports = {
  FEATURES,
  getRidgeModelOverview,
  runRidgePredictAndSHAP,
};
