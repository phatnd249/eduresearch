import json
import os
import sys

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RIDGE_MODEL_PATH = os.path.join(BASE_DIR, 'ridge_at_model.json')
FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS']


def main():
    raw_input = sys.stdin.read().strip()
    if not raw_input:
        print(json.dumps({'error': 'Empty input'}))
        sys.exit(1)

    payload = json.loads(raw_input)
    with open(RIDGE_MODEL_PATH, 'r', encoding='utf-8') as f:
        artifact = json.load(f)

    vec = payload.get('unit_vector') or {}
    intercept = float(artifact['intercept'])
    coef = artifact['coef']
    means = artifact['feature_means']
    expected_val = float(artifact['shap_expected_value'])

    raw_pred = intercept + sum(float(coef[k]) * float(vec.get(k, 3.5)) for k in FEATURES)
    y_hat = max(1.0, min(5.0, raw_pred))

    local_shap = []
    abs_sum = 0.0
    for k in FEATURES:
        x_val = float(vec.get(k, 3.5))
        phi = float(coef[k]) * (x_val - float(means[k]))
        abs_sum += abs(phi)
        local_shap.append({
            'variable': k,
            'input_score': round(x_val, 3),
            'shap_value': round(phi, 4),
            'abs_shap': round(abs(phi), 4),
            'direction': 'positive' if phi >= 0 else 'negative',
        })

    for item in local_shap:
        item['pct'] = round((item['abs_shap'] / abs_sum * 100.0) if abs_sum > 1e-9 else 20.0, 1)

    print(json.dumps({
        'predicted_at': round(y_hat, 3),
        'raw_predicted_at': round(raw_pred, 4),
        'expected_value': round(expected_val, 4),
        'local_shap': local_shap,
        'model_info': {
            'model_name': artifact['model_name'],
            'version': artifact['version'],
            'alpha': artifact['alpha'],
            'uses_standard_scaler': artifact['uses_standard_scaler'],
            'updated_at': artifact['updated_at'],
            'metrics': artifact['metrics'],
        },
        'global_importance': artifact['global_importance'],
        'beeswarm_sample': artifact['beeswarm_sample'],
        'dependence_ld': artifact['dependence_ld'],
    }, ensure_ascii=False))


if __name__ == '__main__':
    main()
