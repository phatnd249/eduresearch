import json
import os
import sys
import math
import numpy as np
import pandas as pd
import xgboost as xgb
import shap

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, 'xgboost_at_model.json')
META_PATH = os.path.join(BASE_DIR, 'model_metadata.json')
FEATURES = ['SP', 'LD', 'DX', 'RO', 'CS']

# Ngưỡng quyết định dùng thống nhất trong toàn bộ engine.
BREAK_EVEN = 4.0          # Ngưỡng hòa vốn (mục tiêu tối thiểu)
TARGET_AT = 4.5           # Mục tiêu tham vọng cho kịch bản đồng bộ
MAX_PILLAR = 5.0
QUICK_WIN_STEP = 0.25     # Kịch bản tối thiểu: +0.25 điểm
BALANCED_BUDGET = 0.80    # Kịch bản cân bằng: tổng mức nâng <= 0.80
BALANCED_STEP = 0.10
BALANCED_MAX_PER_PILLAR = 0.40
MAX_SYNC_UPLIFT = 1.00    # Giới hạn nâng đồng bộ để tránh kịch bản phi thực tế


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


def predict_y_hat(model, vec_dict):
    row = pd.DataFrame([[float(vec_dict.get(k, 3.5)) for k in FEATURES]], columns=FEATURES)
    return float(np.clip(model.predict(row)[0], 1.0, 5.0))


def analyze_pillar_sensitivity(model, unit_vec):
    """Độ nhạy biên của từng trụ cột tại vector hiện trạng.

    intervention_priority = mức tăng ŷ_AT kỳ vọng khi thực hiện một can thiệp
    tối thiểu (ít nhất +0.25 điểm, hoặc đủ để chạm ngưỡng hòa vốn 4.0).
    Đây là cơ sở chọn điểm nghẽn can thiệp, thay vì chỉ nhìn điểm thấp nhất.
    """
    base_vec = {k: round(float(unit_vec.get(k, 3.5)), 3) for k in FEATURES}
    base_y = predict_y_hat(model, base_vec)
    rows = []

    for k in FEATURES:
        current = base_vec[k]
        evaluation_delta = max(0.0, min(
            MAX_PILLAR - current,
            max(QUICK_WIN_STEP, BREAK_EVEN - current),
        ))
        if evaluation_delta > 1e-9:
            cand = dict(base_vec)
            cand[k] = round(min(MAX_PILLAR, current + evaluation_delta), 2)
            actual_delta = cand[k] - current
            gain = predict_y_hat(model, cand) - base_y
            slope = (gain / actual_delta) if actual_delta > 1e-9 else 0.0
        else:
            actual_delta = 0.0
            gain = 0.0
            slope = 0.0

        rows.append({
            'variable': k,
            'input_score': round(current, 3),
            'deficit_to_break_even': round(max(0.0, BREAK_EVEN - current), 3),
            'evaluation_delta': round(actual_delta, 3),
            'gain_at_evaluation': round(gain, 4),
            'marginal_gain_per_point': round(slope, 4),
            # Chỉ nhận can thiệp có tác động dương; mô hình monotonic không nên âm.
            'intervention_priority': round(max(0.0, gain), 4),
        })

    return rows


def _quick_win_vector(model, base_vec, base_y):
    """Chọn 1 trụ cột có mức tăng ŷ_AT trên mỗi đơn vị nâng cao nhất."""
    best = None
    for k in FEATURES:
        step = min(QUICK_WIN_STEP, MAX_PILLAR - base_vec[k])
        if step <= 1e-9:
            continue
        cand = dict(base_vec)
        cand[k] = round(min(MAX_PILLAR, base_vec[k] + step), 2)
        actual_step = cand[k] - base_vec[k]
        if actual_step <= 1e-9:
            continue
        gain = predict_y_hat(model, cand) - base_y
        if gain <= 1e-9:
            continue
        efficiency = gain / actual_step
        if (
            best is None
            or efficiency > best['efficiency'] + 1e-9
            or (abs(efficiency - best['efficiency']) <= 1e-9 and gain > best['gain'])
        ):
            best = {'vector': cand, 'gain': gain, 'efficiency': efficiency}

    return dict(best['vector']) if best else dict(base_vec)


def _balanced_vector(model, base_vec, base_y):
    """Tối ưu tham lam: phân bổ tổng mức nâng <= 0.80, tối đa +0.40/trụ cột."""
    vec = dict(base_vec)
    cur_y = base_y
    budget_steps = int(round(BALANCED_BUDGET / BALANCED_STEP))

    for _ in range(budget_steps):
        best_k = None
        best_cand = None
        best_gain = 1e-6
        total_used = sum(vec[k] - base_vec[k] for k in FEATURES)
        remaining_total = BALANCED_BUDGET - total_used
        if remaining_total <= 1e-9:
            break

        for k in FEATURES:
            used = vec[k] - base_vec[k]
            if vec[k] >= MAX_PILLAR - 1e-9 or used >= BALANCED_MAX_PER_PILLAR - 1e-9:
                continue
            step = min(
                BALANCED_STEP,
                MAX_PILLAR - vec[k],
                BALANCED_MAX_PER_PILLAR - used,
                remaining_total,
            )
            if step <= 1e-9:
                continue
            cand = dict(vec)
            cand[k] = round(min(MAX_PILLAR, vec[k] + step), 2)
            actual_step = cand[k] - vec[k]
            # Làm tròn 2 chữ số có thể đẩy tổng vượt ngân sách; bỏ qua bước gây vượt.
            if actual_step <= 1e-9 or actual_step > remaining_total + 1e-9:
                continue
            if used + actual_step > BALANCED_MAX_PER_PILLAR + 1e-9:
                continue
            gain = predict_y_hat(model, cand) - cur_y
            if gain > best_gain:
                best_gain = gain
                best_k = k
                best_cand = cand

        if best_k is None or best_cand is None:
            break
        vec = best_cand
        cur_y = predict_y_hat(model, vec)

    return vec


def _ambitious_vector(model, base_vec, base_y):
    """Nâng đồng bộ cả 5 trụ cột với mức nâng nhỏ nhất để chạm TARGET_AT.

    Trả về (vector, target_reached, sync_uplift). Nếu không thể đạt mục tiêu
    trong giới hạn MAX_SYNC_UPLIFT, trả về phương án tối đa kèm cảnh báo.
    """
    if base_y >= TARGET_AT - 1e-9:
        return dict(base_vec), True, 0.0

    max_uplift = min(
        MAX_SYNC_UPLIFT,
        min(MAX_PILLAR - base_vec[k] for k in FEATURES),
    )
    if max_uplift <= 1e-9:
        return dict(base_vec), False, 0.0

    def vector_at(uplift):
        return {
            k: round(min(MAX_PILLAR, base_vec[k] + uplift), 2)
            for k in FEATURES
        }

    max_vec = vector_at(max_uplift)
    max_y = predict_y_hat(model, max_vec)
    if max_y <= base_y + 1e-9:
        # Mô hình phẳng tại vùng hiện tại: không nên đề xuất mức nâng vô ích.
        return dict(base_vec), False, 0.0
    if max_y < TARGET_AT - 1e-9:
        return max_vec, False, max_uplift

    lo, hi = 0.0, max_uplift
    for _ in range(50):
        mid = (lo + hi) / 2.0
        if predict_y_hat(model, vector_at(mid)) >= TARGET_AT - 1e-9:
            hi = mid
        else:
            lo = mid

    uplift = min(max_uplift, math.ceil(hi * 100.0) / 100.0)
    vec = vector_at(uplift)
    while predict_y_hat(model, vec) < TARGET_AT - 1e-9 and uplift < max_uplift - 1e-9:
        uplift = min(max_uplift, round(uplift + 0.01, 2))
        vec = vector_at(uplift)

    return vec, predict_y_hat(model, vec) >= TARGET_AT - 1e-9, uplift


def optimize_scenarios(model, explainer, unit_vec):
    # Làm tròn vector gốc về 2 chữ số thập phân để mọi mức nâng hiển thị
    # (from, to, delta, tổng) khớp nhau và ngân sách 0.80 không bị vượt do làm tròn.
    base_vec = {k: round(float(unit_vec.get(k, 3.5)), 2) for k in FEATURES}
    base_y = predict_y_hat(model, base_vec)

    qw_vec = _quick_win_vector(model, base_vec, base_y)
    bal_vec = _balanced_vector(model, base_vec, base_y)
    amb_vec, amb_target_reached, amb_uplift = _ambitious_vector(model, base_vec, base_y)

    specs = [
        ('quick_win', qw_vec, {'target_reached': None, 'sync_uplift': None}),
        ('balanced_opt', bal_vec, {'target_reached': None, 'sync_uplift': None}),
        ('ambitious_sync', amb_vec, {
            'target_reached': bool(amb_target_reached),
            'sync_uplift': round(float(amb_uplift), 2),
        }),
    ]

    out = []
    for sc_id, vec, extra in specs:
        pred = predict_single(model, explainer, vec)
        pred['id'] = sc_id
        pred['vector'] = vec
        # Vector gốc đã dùng để tối ưu (đã làm tròn 2 chữ số) — giúp frontend
        # hiển thị from/to/delta khớp tuyệt đối với vector kịch bản.
        pred['base_vector'] = dict(base_vec)
        pred['break_even_reached'] = bool(pred['y_hat_at'] >= BREAK_EVEN - 1e-9)
        pred['target_reached'] = bool(
            pred['y_hat_at'] >= TARGET_AT - 1e-9
            if extra['target_reached'] is None
            else extra['target_reached']
        )
        pred['target_at'] = TARGET_AT
        pred['sync_uplift'] = extra['sync_uplift']
        out.append(pred)

    return out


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
        if payload.get('optimize_scenarios'):
            result['scenario_predictions'] = optimize_scenarios(model, explainer, payload['unit_vector'])
            result['pillar_sensitivity'] = analyze_pillar_sensitivity(model, payload['unit_vector'])
            result['scenario_target_at'] = TARGET_AT
            result['break_even_threshold'] = BREAK_EVEN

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
