import json
import os
import sys
import numpy as np
import pandas as pd
import xgboost as xgb
import shap

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, 'xgboost_at_model.json')
META_PATH = os.path.join(BASE_DIR, 'model_metadata.json')
FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS']


def load_engine():
    model = xgb.XGBRegressor()
    model.load_model(MODEL_PATH)
    explainer = shap.TreeExplainer(model)
    meta = {}
    if os.path.exists(META_PATH):
        with open(META_PATH, 'r', encoding='utf-8') as f:
            meta = json.load(f)
    return model, explainer, meta


def predict_single(model, explainer, vec_dict):
    row = pd.DataFrame([[float(vec_dict.get(k, 3.5)) for k in FEATURES]], columns=FEATURES)
    raw_pred = float(model.predict(row)[0])
    y_hat = float(np.clip(raw_pred, 1.0, 5.0))
    dri_100 = round(y_hat * 20.0, 1)

    shap_vals = explainer.shap_values(row)[0]
    base_value = float(np.atleast_1d(explainer.expected_value)[0])

    abs_sum = float(np.sum(np.abs(shap_vals)))
    shap_details = []
    for idx, feat in enumerate(FEATURES):
        phi = float(shap_vals[idx])
        pct = (abs(phi) / abs_sum * 100.0) if abs_sum > 1e-9 else (100.0 / len(FEATURES))
        shap_details.append({
            'variable': feat,
            'input_score': round(float(row.iloc[0][feat]), 3),
            'shap_value': round(phi, 4),
            'abs_shap': round(abs(phi), 4),
            'pct': round(pct, 1),
            'direction': 'positive' if phi >= 0 else 'negative',
        })

    return {
        'y_hat_at': round(y_hat, 3),
        'raw_y_hat': round(raw_pred, 4),
        'dri_100': dri_100,
        'base_value': round(base_value, 4),
        'shap_details': shap_details,
    }


def main():
    raw_input = sys.stdin.read().strip()
    if not raw_input:
        print(json.dumps({'error': 'Empty input'}))
        sys.exit(1)

    payload = json.loads(raw_input)
    model, explainer, meta = load_engine()

    result = {
        'metadata': meta,
    }

    if 'unit_vector' in payload and payload['unit_vector']:
        result['unit_prediction'] = predict_single(model, explainer, payload['unit_vector'])

    if 'what_if' in payload and payload['what_if']:
        result['what_if_prediction'] = predict_single(model, explainer, payload['what_if'])

    if 'scenarios' in payload and isinstance(payload['scenarios'], list):
        scenario_preds = []
        for sc in payload['scenarios']:
            sc_id = sc.get('id')
            sc_vec = sc.get('vector') or {}
            pred = predict_single(model, explainer, sc_vec)
            pred['id'] = sc_id
            scenario_preds.append(pred)
        result['scenario_predictions'] = scenario_preds

    if 'rows' in payload and isinstance(payload['rows'], list) and len(payload['rows']) > 0:
        df_rows = pd.DataFrame(
            [[float(r.get(k, 3.5)) for k in FEATURES] for r in payload['rows']],
            columns=FEATURES,
        )
        preds = np.clip(model.predict(df_rows), 1.0, 5.0)
        result['row_predictions'] = [round(float(p), 3) for p in preds]

    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
