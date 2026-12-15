// Shared Employee ID & Worker Search Utilities
// Supports searching workers by current Employee ID, IT/CWMS IDs, system ID,
// historical contractor-transfer Employee IDs, name, token, Aadhaar, mobile, and contractor.

export const normalizeSearchToken = (value) => String(value ?? '').trim().toLowerCase();

export const compactSearchToken = (value) => normalizeSearchToken(value).replace(/\s+/g, '');

/**
 * Collect all unique Employee IDs and reference codes associated with a worker
 * (primary assignedWorkerId, system id, IT/CWMS codes, and contractor-transfer history IDs).
 */
export const getWorkerEmployeeIds = (worker) => {
  if (!worker || typeof worker !== 'object') return [];
  const rawIds = [
    worker.assignedWorkerId,
    worker.id,
    worker.it?.assignedWorkerId,
    worker.it?.cwmsEmpCode,
    worker.cwms?.empCode,
    worker.hr?.assignedWorkerId,
    worker.hr?.empCode,
    worker.hr?.employeeId,
    ...(Array.isArray(worker.transferHistory)
      ? worker.transferHistory.flatMap(entry => [entry?.previousEmployeeId, entry?.newEmployeeId])
      : [])
  ];
  const seen = new Set();
  const out = [];
  rawIds.forEach((raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = clean.toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  });
  return out;
};

/**
 * Returns the matched historical (transferred) Employee ID if the query matched an older ID
 * rather than the worker's current primary assignedWorkerId.
 */
export const getMatchedPreviousEmployeeId = (worker, rawQuery) => {
  const qCompact = compactSearchToken(rawQuery);
  if (!qCompact) return '';
  const currentPrimary = compactSearchToken(worker?.assignedWorkerId);
  if (currentPrimary && currentPrimary.includes(qCompact)) return '';

  const history = Array.isArray(worker?.transferHistory) ? worker.transferHistory : [];
  for (const h of history) {
    const prevId = String(h?.previousEmployeeId || '').trim();
    if (prevId && compactSearchToken(prevId).includes(qCompact)) {
      return prevId;
    }
  }
  return '';
};

/**
 * Checks whether a worker matches a specific Employee ID / reference code query.
 */
export const doesWorkerMatchEmployeeId = (worker, rawQuery) => {
  const qCompact = compactSearchToken(rawQuery);
  if (!qCompact) return true;
  return getWorkerEmployeeIds(worker).some(idVal => compactSearchToken(idVal).includes(qCompact));
};

/**
 * Scores how strongly a worker matches a query (higher = better match):
 *  1000: Exact match on current assignedWorkerId / system id / CWMS empCode
 *   850: Exact match on historical transfer Employee ID
 *   700: Prefix match on current Employee ID
 *   550: Contains match on any Employee ID
 *   400: Exact match on Token Number or Aadhaar (compact) or Mobile
 *   250: Prefix match on Full Name
 *   100: Substring match on any searchable worker field
 *     0: No match
 */
export const scoreWorkerSearchMatch = (worker, rawQuery) => {
  const q = normalizeSearchToken(rawQuery);
  const qCompact = compactSearchToken(rawQuery);
  if (!q || !worker) return 0;

  const primaryIds = [
    worker.assignedWorkerId,
    worker.it?.assignedWorkerId,
    worker.it?.cwmsEmpCode,
    worker.cwms?.empCode,
    worker.id
  ]
    .map(compactSearchToken)
    .filter(Boolean);

  if (primaryIds.some(id => id === qCompact)) return 1000;

  const allIds = getWorkerEmployeeIds(worker).map(compactSearchToken);
  if (allIds.some(id => id === qCompact)) return 850;
  if (primaryIds.some(id => id.startsWith(qCompact))) return 700;
  if (allIds.some(id => id.includes(qCompact))) return 550;

  const token = compactSearchToken(worker.hr?.tokenNumber);
  const aadhaar = compactSearchToken(worker.hr?.idProofRef);
  const mobile = compactSearchToken(worker.hr?.mobileNumber);
  if ((token && token === qCompact) || (aadhaar && aadhaar === qCompact) || (mobile && mobile === qCompact)) {
    return 400;
  }

  const fullName = normalizeSearchToken(worker.hr?.fullName);
  if (fullName.startsWith(q)) return 250;

  const textFields = [
    worker.hr?.fullName,
    worker.hr?.fatherHusbandName,
    worker.hr?.tokenNumber,
    worker.hr?.mobileNumber,
    worker.hr?.contractorName,
    worker.hr?.contractorCode,
    worker.hr?.trade,
    worker.hr?.workingLocation,
    worker.hr?.submittedBy
  ]
    .filter(Boolean)
    .map(normalizeSearchToken);

  if (textFields.some(val => val.includes(q))) return 100;
  if ((aadhaar && aadhaar.includes(qCompact)) || (mobile && mobile.includes(qCompact)) || (token && token.includes(qCompact))) {
    return 100;
  }

  return 0;
};

export const doesWorkerMatchSearch = (worker, rawQuery) => {
  if (!String(rawQuery || '').trim()) return true;
  return scoreWorkerSearchMatch(worker, rawQuery) > 0;
};

/**
 * Filter and rank workers by Employee ID & general search relevance while preserving
 * relative order for equal-tier matches.
 */
export const searchAndRankWorkers = (workers = [], rawQuery = '') => {
  const list = Array.isArray(workers) ? workers : [];
  if (!String(rawQuery || '').trim()) return list;
  return list
    .map((worker, idx) => ({ worker, idx, score: scoreWorkerSearchMatch(worker, rawQuery) }))
    .filter(item => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    })
    .map(item => item.worker);
};

/**
 * Build searchable keyword string for SearchableSelect data-keywords attribute.
 */
export const buildWorkerSearchKeywords = (worker) => {
  if (!worker) return '';
  return [
    ...getWorkerEmployeeIds(worker),
    worker.hr?.fullName,
    worker.hr?.tokenNumber,
    worker.hr?.idProofRef,
    compactSearchToken(worker.hr?.idProofRef),
    worker.hr?.mobileNumber,
    worker.hr?.contractorName,
    worker.hr?.contractorCode,
    worker.hr?.trade,
    worker.hr?.workingLocation
  ]
    .filter(Boolean)
    .join(' ');
};
