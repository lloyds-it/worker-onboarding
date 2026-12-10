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
  if (!fromDate && !toDate) return records;
  const cleanFrom = String(fromDate || '').trim();
  const cleanTo = String(toDate || '').trim();
  return records.filter(item => {
    const key = toLocalDateKey(getDateFn(item));
    if (!key) return false;
    if (cleanFrom && key < cleanFrom) return false;
    if (cleanTo && key > cleanTo) return false;
    return true;
  });
};

export const filterWorkersByDateRange = (workers = [], fromDate = '', toDate = '', options = {}) => {
  if (!fromDate && !toDate) return workers;
  const { dateBasis = 'CREATED', role = '' } = options || {};
  return filterRecordsByDateRange(workers, fromDate, toDate, (w) => resolveWorkerDateValue(w, dateBasis, role));
};
