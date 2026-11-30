/**
 * Utilities for extracting vote metrics from survey responses
 * and exporting structured datasets for ML / AI training.
 */

export const VOTE_LEVEL_COLORS = {
  1: '#EF4444',
  2: '#F97316',
  3: '#F59E0B',
  4: '#3B82F6',
  5: '#10B981',
  6: '#06B6D4',
  7: '#059669',
};

export const VOTE_LEVEL_LABELS_5 = {
  1: 'Mức 1 (Rất thấp)',
  2: 'Mức 2 (Thấp)',
  3: 'Mức 3 (Trung bình)',
  4: 'Mức 4 (Cao)',
  5: 'Mức 5 (Rất cao)',
};

export const VOTE_LEVEL_LABELS_7 = {
  1: 'Mức 1',
  2: 'Mức 2',
  3: 'Mức 3',
  4: 'Mức 4',
  5: 'Mức 5',
  6: 'Mức 6',
  7: 'Mức 7',
};

/**
 * Parse a response's answers object into numeric Likert votes and qualitative text responses.
 */
export function extractResponseVotes(response, scaleMaxHint = 5) {
  let answers = response?.answers || {};
  if (typeof answers === 'string') {
    try {
      answers = JSON.parse(answers);
    } catch {
      answers = {};
    }
  }
  if (!answers || typeof answers !== 'object') {
    answers = {};
  }

  const numericVotes = {};
  const textResponses = {};
  const values = [];
  let maxObserved = scaleMaxHint;

  Object.entries(answers).forEach(([key, rawVal]) => {
    if (rawVal === null || rawVal === undefined || rawVal === '' || typeof rawVal === 'boolean') {
      return;
    }

    const isNumericLike =
      typeof rawVal === 'number' ||
      (typeof rawVal === 'string' && rawVal.trim() !== '' && !isNaN(Number(rawVal)));

    if (isNumericLike) {
      const num = Number(rawVal);
      if (Number.isFinite(num) && num >= 1 && num <= 7) {
        numericVotes[key] = num;
        values.push(num);
        if (num > 5) maxObserved = 7;
        return;
      }
    }

    if (typeof rawVal === 'string' && rawVal.trim().length > 0) {
      textResponses[key] = rawVal.trim();
    }
  });

  const voteCount = values.length;
  const voteSum = values.reduce((acc, v) => acc + v, 0);
  const voteMean = voteCount > 0 ? Number((voteSum / voteCount).toFixed(2)) : null;
  const voteMin = voteCount > 0 ? Math.min(...values) : null;
  const voteMax = voteCount > 0 ? Math.max(...values) : null;

  return {
    numericVotes,
    textResponses,
    voteCount,
    voteSum,
    voteMean,
    voteMin,
    voteMax,
    maxObserved,
    textCount: Object.keys(textResponses).length,
  };
}

/**
 * Compute aggregate vote metrics, scale distribution, and per-question breakdown across responses.
 */
export function computeAggregateVoteStats(responses = [], scaleMaxHint = 5) {
  let detectedScaleMax = scaleMaxHint === 7 ? 7 : 5;
  let totalVotes = 0;
  let totalSum = 0;
  let positiveVotes = 0;
  let responsesWithVotes = 0;

  const distCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  const questionMap = new Map();

  responses.forEach((res) => {
    const info = extractResponseVotes(res, detectedScaleMax);
    if (info.maxObserved > detectedScaleMax) {
      detectedScaleMax = 7;
    }
    if (info.voteCount > 0) {
      responsesWithVotes += 1;
    }

    Object.entries(info.numericVotes).forEach(([qCode, val]) => {
      const rounded = Math.min(7, Math.max(1, Math.round(val)));
      totalVotes += 1;
      totalSum += val;
      distCounts[rounded] = (distCounts[rounded] || 0) + 1;

      if (!questionMap.has(qCode)) {
        questionMap.set(qCode, {
          code: qCode,
          count: 0,
          sum: 0,
          min: val,
          max: val,
          dist: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 },
        });
      }
      const qEntry = questionMap.get(qCode);
      qEntry.count += 1;
      qEntry.sum += val;
      qEntry.min = Math.min(qEntry.min, val);
      qEntry.max = Math.max(qEntry.max, val);
      qEntry.dist[rounded] = (qEntry.dist[rounded] || 0) + 1;
    });
  });

  const positiveThreshold = detectedScaleMax === 7 ? 5 : 4;
  for (let lvl = positiveThreshold; lvl <= detectedScaleMax; lvl += 1) {
    positiveVotes += distCounts[lvl] || 0;
  }

  const overallMean = totalVotes > 0 ? Number((totalSum / totalVotes).toFixed(2)) : 0;
  const positiveRate = totalVotes > 0 ? Math.round((positiveVotes / totalVotes) * 100) : 0;

  const labels = detectedScaleMax === 7 ? VOTE_LEVEL_LABELS_7 : VOTE_LEVEL_LABELS_5;
  const distribution = [];
  for (let level = 1; level <= detectedScaleMax; level += 1) {
    const count = distCounts[level] || 0;
    distribution.push({
      level,
      label: labels[level],
      count,
      percent: totalVotes > 0 ? Number(((count / totalVotes) * 100).toFixed(1)) : 0,
      color: VOTE_LEVEL_COLORS[level],
    });
  }

  const questionStats = Array.from(questionMap.values()).map((q) => ({
    ...q,
    mean: q.count > 0 ? Number((q.sum / q.count).toFixed(2)) : 0,
  }));

  return {
    totalVotes,
    responsesWithVotes,
    overallMean,
    positiveRate,
    scaleMax: detectedScaleMax,
    distribution,
    questionStats,
  };
}

/**
 * Determine quality/sentiment tier from mean vote score and scale.
 */
function getVoteTier(mean, scaleMax) {
  if (mean === null || mean === undefined) return 'unrated';
  const ratio = mean / scaleMax;
  if (ratio >= 0.8) return 'high';
  if (ratio >= 0.6) return 'medium';
  return 'low';
}

/**
 * Build clean structured records ready for ML/AI training export.
 */
export function buildTrainingRecords(responses = [], surveysMap = {}, options = {}) {
  const { onlyWithVotes = true, anonymize = false } = options;

  const records = [];
  responses.forEach((r, idx) => {
    const survey = surveysMap[String(r.survey_id)] || {};
    const scaleHint = survey.scale === 'Likert 7' ? 7 : 5;
    const voteInfo = extractResponseVotes(r, scaleHint);

    if (onlyWithVotes && voteInfo.voteCount === 0) {
      return;
    }

    const scaleMax = voteInfo.maxObserved > 5 ? 7 : scaleHint;
    const record = {
      id: r.id,
      survey_id: r.survey_id,
      survey_title: survey.title || `Khảo sát #${r.survey_id}`,
      scale: `Likert ${scaleMax}`,
      metadata: anonymize
        ? {
            respondent_hash: `anon_${r.survey_id}_${idx + 1}`,
            time_taken: r.time_taken || '',
            date: r.date || '',
          }
        : {
            institution: r.institution || 'Cơ sở giáo dục',
            role: r.role || '',
            unit: r.unit || '',
            gender: r.gender || '',
            time_taken: r.time_taken || '',
            date: r.date || '',
          },
      votes: voteInfo.numericVotes,
      text_responses: voteInfo.textResponses,
      vote_stats: {
        count: voteInfo.voteCount,
        sum: voteInfo.voteSum,
        mean: voteInfo.voteMean,
        min: voteInfo.voteMin,
        max: voteInfo.voteMax,
      },
      label: r.status || 'valid',
      quality_tier: getVoteTier(voteInfo.voteMean, scaleMax),
    };

    records.push(record);
  });

  return records;
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '""';
  const str = String(value).replace(/"/g, '""');
  return `"${str}"`;
}

/**
 * Generate serialized content (CSV, JSONL, or JSON) for training data export.
 */
export function serializeTrainingData(records, format = 'jsonl', options = {}) {
  const { anonymize = false, surveyTitle = 'all' } = options;

  if (format === 'jsonl') {
    return {
      mimeType: 'application/x-ndjson;charset=utf-8;',
      extension: 'jsonl',
      content: records.map((rec) => JSON.stringify(rec)).join('\n'),
    };
  }

  if (format === 'json') {
    const payload = {
      dataset_info: {
        source: 'EduResearch',
        exported_at: new Date().toISOString(),
        survey: surveyTitle,
        total_records: records.length,
        anonymized: anonymize,
      },
      records,
    };
    return {
      mimeType: 'application/json;charset=utf-8;',
      extension: 'json',
      content: JSON.stringify(payload, null, 2),
    };
  }

  // CSV with full vote columns
  const allQuestionCodes = [];
  const codeSet = new Set();
  records.forEach((rec) => {
    Object.keys(rec.votes || {}).forEach((code) => {
      if (!codeSet.has(code)) {
        codeSet.add(code);
        allQuestionCodes.push(code);
      }
    });
  });

  const metaHeaders = anonymize
    ? ['id', 'survey_id', 'respondent_hash', 'time_taken', 'date']
    : ['id', 'survey_id', 'institution', 'role', 'unit', 'gender', 'time_taken', 'date'];

  const headers = [
    ...metaHeaders,
    ...allQuestionCodes,
    'vote_count',
    'vote_sum',
    'vote_mean',
    'vote_min',
    'vote_max',
    'text_feedback',
    'label_status',
    'quality_tier',
  ];

  const rows = records.map((rec) => {
    const metaCells = anonymize
      ? [rec.id, rec.survey_id, rec.metadata.respondent_hash, rec.metadata.time_taken, rec.metadata.date]
      : [
          rec.id,
          rec.survey_id,
          rec.metadata.institution,
          rec.metadata.role,
          rec.metadata.unit,
          rec.metadata.gender,
          rec.metadata.time_taken,
          rec.metadata.date,
        ];

    const voteCells = allQuestionCodes.map((code) =>
      rec.votes && rec.votes[code] !== undefined ? rec.votes[code] : ''
    );

    const textCombined = Object.entries(rec.text_responses || {})
      .map(([k, v]) => `${k}: ${v}`)
      .join(' | ');

    const statCells = [
      rec.vote_stats.count,
      rec.vote_stats.sum,
      rec.vote_stats.mean ?? '',
      rec.vote_stats.min ?? '',
      rec.vote_stats.max ?? '',
      textCombined,
      rec.label,
      rec.quality_tier,
    ];

    return [...metaCells, ...voteCells, ...statCells].map(escapeCsvCell).join(',');
  });

  return {
    mimeType: 'text/csv;charset=utf-8;',
    extension: 'csv',
    content: '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\n'),
  };
}

/**
 * Trigger browser file download for serialized training data.
 */
export function downloadTrainingFile(content, mimeType, filename) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
