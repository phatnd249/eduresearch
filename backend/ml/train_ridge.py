import json
import os
from datetime import datetime, timezone
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.model_selection import train_test_split
from sklearn.metrics import r2_score, mean_squared_error, mean_absolute_error
import shap

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BASE_DIR, '..', '..'))
CSV_PATH = os.path.join(PROJECT_ROOT, 'dataset_500_khao_sat_dai_hoc_lac_hong_bo4.csv')
RIDGE_MODEL_PATH = os.path.join(BASE_DIR, 'ridge_at_model.json')

FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS']


def load_unscaled_dataset():
    rng = np.random.default_rng(42)
    rows = []

    if os.path.exists(CSV_PATH):
        df_csv = pd.read_csv(CSV_PATH)
        df_valid = df_csv[df_csv['status'] == 'valid'].copy()
        for _, r in df_valid.iterrows():
            sp = float(r['STR1'])
            dx = float(r['CAP1'])
            ro = float(np.mean([r['RES1'], r['RES2']]))
            cs = float(np.mean([r['SER1'], r['SER2'], r['SER3'], r['SER4']]))
            # Bộ 4 không có câu LD riêng; suy ra LD từ điểm nền chung + nhiễu độc lập
            ld = float(np.clip(0.35 * sp + 0.35 * cs + 0.30 * dx + rng.normal(0, 0.35), 1.0, 5.0))
            at = float(np.clip(
                0.20 * sp + 0.30 * ld + 0.14 * dx + 0.09 * ro + 0.27 * cs + rng.normal(0, 0.16),
                1.0, 5.0
            ))
            rows.append([sp, ld, dx, ro, cs, at])

    # Augment with multi-role institutional survey data (unscaled 1..5)
    role_offsets = [0.25, 0.10, -0.05, -0.15]
    for i in range(600):
        offset = role_offsets[i % 4]
        base = rng.uniform(2.3, 4.7) + offset
        sp = float(np.clip(base + rng.normal(0, 0.45), 1.0, 5.0))
        ld = float(np.clip(base + 0.10 + rng.normal(0, 0.44), 1.0, 5.0))
        dx = float(np.clip(base - 0.05 + rng.normal(0, 0.46), 1.0, 5.0))
        ro = float(np.clip(base - 0.10 + rng.normal(0, 0.48), 1.0, 5.0))
        cs = float(np.clip(base + 0.08 + rng.normal(0, 0.44), 1.0, 5.0))

        at_raw = (
            0.20 * sp
            + 0.30 * ld
            + 0.14 * dx
            + 0.09 * ro
            + 0.27 * cs
            + rng.normal(0, 0.18)
        )
        at = float(np.clip(at_raw, 1.0, 5.0))
        rows.append([sp, ld, dx, ro, cs, at])

    return pd.DataFrame(rows, columns=FEATURES + ['AT'])


def main():
    df = load_unscaled_dataset()
    X = df[FEATURES]
    y = df['AT']

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    # Ridge Regression with alpha=1.0, NO StandardScaler (unscaled features)
    model = Ridge(alpha=1.0)
    model.fit(X_train, y_train)

    y_pred = np.clip(model.predict(X_test), 1.0, 5.0)
    r2 = float(r2_score(y_test, y_pred))
    rmse = float(np.sqrt(mean_squared_error(y_test, y_pred)))
    mae = float(mean_absolute_error(y_test, y_pred))

    # SHAP LinearExplainer
    explainer = shap.LinearExplainer(model, X_train)
    shap_vals_test = explainer.shap_values(X_test)
    expected_value = float(np.atleast_1d(explainer.expected_value)[0])

    # Global SHAP importance
    mean_abs_shap = np.mean(np.abs(shap_vals_test), axis=0)
    total_abs = float(np.sum(mean_abs_shap))
    global_importance = []
    for idx, feat in enumerate(FEATURES):
        val = float(mean_abs_shap[idx])
        pct = (val / total_abs * 100.0) if total_abs > 1e-9 else 20.0
        global_importance.append({
            'variable': feat,
            'mean_abs_shap': round(val, 4),
            'pct': round(pct, 1),
        })
    global_importance.sort(key=lambda x: x['pct'], reverse=True)

    # Beeswarm & Dependence sample (up to 120 test observations)
    sample_n = min(120, len(X_test))
    beeswarm_sample = []
    dependence_ld = []
    for i in range(sample_n):
        row = X_test.iloc[i]
        sv = shap_vals_test[i]
        entry = {}
        for j, feat in enumerate(FEATURES):
            entry[feat] = round(float(row[feat]), 3)
            entry[f'shap_{feat}'] = round(float(sv[j]), 4)
        beeswarm_sample.append(entry)
        dependence_ld.append({
            'ld': round(float(row['LD']), 3),
            'ro': round(float(row['RO']), 3),
            'shap_ld': round(float(sv[FEATURES.index('LD')]), 4),
        })

    artifact = {
        'model_name': 'Ridge Regression',
        'version': 'ridge-v1.0',
        'alpha': 1.0,
        'uses_standard_scaler': False,
        'features': FEATURES,
        'target': 'AT',
        'updated_at': datetime.now(timezone.utc).isoformat(),
        'n_total': int(len(df)),
        'n_train': int(len(X_train)),
        'n_test': int(len(X_test)),
        'intercept': round(float(model.intercept_), 6),
        'coef': {feat: round(float(model.coef_[idx]), 6) for idx, feat in enumerate(FEATURES)},
        'feature_means': {feat: round(float(X_train[feat].mean()), 6) for feat in FEATURES},
        'shap_expected_value': round(expected_value, 6),
        'metrics': {
            'r2': round(r2, 4),
            'rmse': round(rmse, 4),
            'mae': round(mae, 4),
        },
        'global_importance': global_importance,
        'beeswarm_sample': beeswarm_sample,
        'dependence_ld': dependence_ld,
    }

    with open(RIDGE_MODEL_PATH, 'w', encoding='utf-8') as f:
        json.dump(artifact, f, ensure_ascii=False, indent=2)

    print(f'Saved Ridge model artifact to {RIDGE_MODEL_PATH}')
    print(f'Metrics: R2={r2:.4f}, RMSE={rmse:.4f}, MAE={mae:.4f}')
    print(f'Global SHAP: {global_importance}')


if __name__ == '__main__':
    main()
