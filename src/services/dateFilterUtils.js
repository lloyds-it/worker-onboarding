// Pure timezone-safe date-range helpers shared across UI stage views & automated tests

export const toLocalDateKey = (rawVal) => {
  if (!rawVal) return '';
  const str = String(rawVal).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) {
    const prefix = str.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : '';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const resolveWorkerDateValue = (worker, dateBasis = 'CREATED', role = '') => {
  if (!worker) return '';
  if (dateBasis === 'UPDATED') {
    return worker.updatedAt || worker.createdAt || '';
  }
  if (dateBasis === 'STAGE') {
    const r = String(role || '').toUpperCase();
    if (r === 'CONTRACTOR') return worker.hr?.submittedAt || worker.createdAt || '';
    if (r === 'HR') return worker.hr?.hrReviewedAt || worker.stageTimestamps?.hrAt || worker.createdAt || '';
    if (r === 'MEDICAL') return worker.medical?.examinedAt || worker.stageTimestamps?.medicalAt || worker.createdAt || '';
    if (r === 'SAFETY') return worker.safety?.inductedAt || worker.safety?.safetyDate || worker.stageTimestamps?.safetyAt || worker.createdAt || '';
    if (r === 'CWMS') return worker.cwms?.submittedAt || worker.hr?.cwmsEnteredAt || worker.stageTimestamps?.cwmsAt || worker.createdAt || '';
    if (r === 'IT') return worker.it?.cwmsSyncedAt || worker.it?.enrolledAt || worker.it?.itDate || worker.stageTimestamps?.itAt || worker.createdAt || '';
    if (r === 'CAMP') return worker.camp?.allocatedAt || worker.camp?.allocationDate || worker.stageTimestamps?.campAt || worker.createdAt || '';
    return (
      worker.completedAt ||
      worker.camp?.allocatedAt ||
      worker.it?.enrolledAt ||
      worker.cwms?.submittedAt ||
      worker.safety?.inductedAt ||
      worker.medical?.examinedAt ||
      worker.hr?.hrReviewedAt ||
      worker.createdAt ||
      ''
    );
  }
  return worker.createdAt || '';
};

export const filterRecordsByDateRange = (records = [], fromDate = '', toDate = '', getDateFn = (r) => r?.timestamp || r?.createdAt) => {
  const safeFrom = typeof fromDate === 'string' ? fromDate.trim() : '';
  const safeTo = typeof toDate === 'string' ? toDate.trim() : '';
  if (!safeFrom && !safeTo) return Array.isArray(records) ? records : [];
  const extractor = typeof getDateFn === 'function' ? getDateFn : (r) => r?.timestamp || r?.createdAt;
  return (Array.isArray(records) ? records : []).filter(item => {
    const key = toLocalDateKey(extractor(item));
    if (!key) return false;
    if (safeFrom && key < safeFrom) return false;
    if (safeTo && key > safeTo) return false;
    return true;
  });
};

export const filterWorkersByDateRange = (workers = [], fromDate = '', toDate = '', options = {}) => {
  const safeFrom = typeof fromDate === 'string' ? fromDate.trim() : '';
  const safeTo = typeof toDate === 'string' ? toDate.trim() : '';
  if (!safeFrom && !safeTo) return Array.isArray(workers) ? workers : [];
  const { dateBasis = 'CREATED', role = '' } = options && typeof options === 'object' ? options : {};
  return filterRecordsByDateRange(workers, safeFrom, safeTo, (w) => resolveWorkerDateValue(w, dateBasis, role));
};
