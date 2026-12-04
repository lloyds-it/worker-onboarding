// Reporting and Analytics Service for Administrator and Department Leads
import * as XLSX from 'xlsx';
import { STAGES, CAMPS, PPE_ITEMS } from '../types/constants';
import { formatTimestamp, formatDuration, isMedicalFitForNextStage } from './validationService';

const formatDurationMs = (ms) => {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
};

const avgDurationStats = (durationsMs, submittedCount = durationsMs.length, activeCount = 0, submittedMs = durationsMs) => {
  if (!durationsMs.length) {
    return {
      avgMs: null,
      label: '—',
      count: 0,
      submittedCount: 0,
      activeCount: 0,
      submittedLabel: '—'
    };
  }
  const sum = durationsMs.reduce((a, b) => a + b, 0);
  const avg = sum / durationsMs.length;
  const subSum = submittedMs.reduce((a, b) => a + b, 0);
  const subAvg = submittedMs.length ? subSum / submittedMs.length : null;
  return {
    avgMs: avg,
    label: formatDurationMs(avg),
    count: durationsMs.length,
    submittedCount,
    activeCount,
    submittedLabel: subAvg !== null ? formatDurationMs(subAvg) : '—'
  };
};

export const filterWorkersByDateRange = (workers = [], fromDate = '', toDate = '') => {
  if (!fromDate && !toDate) return workers;
  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
  return workers.filter(w => {
    const t = new Date(w?.createdAt || 0).getTime();
    if (Number.isNaN(t)) return false;
    if (fromMs !== null && t < fromMs) return false;
    if (toMs !== null && t > toMs) return false;
    return true;
  });
};

export const getDepartmentStats = (workers) => {
  const total = workers.length;

  // Pipeline Counts
  const hrCount = workers.filter(w => w.stage === STAGES.HR).length;
  const medicalCount = workers.filter(w => w.stage === STAGES.MEDICAL).length;
  const safetyCount = workers.filter(w => w.stage === STAGES.SAFETY).length;
  const cwmsCount = workers.filter(w => w.stage === STAGES.CWMS).length;
  const itCount = workers.filter(w => w.stage === STAGES.IT).length;
  const campCount = workers.filter(w => w.stage === STAGES.CAMP).length;
  const completedCount = workers.filter(w => w.stage === STAGES.COMPLETED).length;
  const flaggedCount = workers.filter(w => w.stage === STAGES.FLAGGED).length;

  // HR & Multi-Dimension Breakdown
  const toLocalDateStr = (rawIso) => {
    if (!rawIso) return 'Unknown';
    const d = new Date(rawIso);
    if (Number.isNaN(d.getTime())) return String(rawIso).slice(0, 10) || 'Unknown';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const todayStr = toLocalDateStr(new Date().toISOString());
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const sevenDaysAgoStr = toLocalDateStr(sevenDaysAgo.toISOString());

  const contractorDistribution = {};
  const contractorStatsMap = {};
  const tradeDistribution = {};
  const locationMap = {};
  const dateBuckets = {};
  let todayRegistrations = 0;
  let todayCompleted = 0;
  let last7DaysRegistrations = 0;
  let photoComplianceCount = 0;

  workers.forEach(w => {
    const c = w.hr?.contractorName || 'Unknown';
    contractorDistribution[c] = (contractorDistribution[c] || 0) + 1;

    if (!contractorStatsMap[c]) {
      contractorStatsMap[c] = { name: c, total: 0, completed: 0, inProgress: 0, unfit: 0 };
    }
    contractorStatsMap[c].total += 1;
    if (w.stage === STAGES.COMPLETED) contractorStatsMap[c].completed += 1;
    else if (w.stage === STAGES.FLAGGED) contractorStatsMap[c].unfit += 1;
    else contractorStatsMap[c].inProgress += 1;

    const t = w.hr?.trade || 'Unassigned';
    tradeDistribution[t] = (tradeDistribution[t] || 0) + 1;

    const locCode = String(w.hr?.locationCode || '15');
    const locLabel = w.hr?.locationName || w.hr?.workingLocation || `Site ${locCode}`;
    if (!locationMap[locCode]) {
      locationMap[locCode] = { code: locCode, name: locLabel, total: 0, completed: 0, inProgress: 0, unfit: 0 };
    }
    locationMap[locCode].total += 1;
    if (w.stage === STAGES.COMPLETED) locationMap[locCode].completed += 1;
    else if (w.stage === STAGES.FLAGGED) locationMap[locCode].unfit += 1;
    else locationMap[locCode].inProgress += 1;

    if (String(w.hr?.photo || w.photo || '').trim()) {
      photoComplianceCount += 1;
    }

    const regDate = toLocalDateStr(w.createdAt);
    if (!dateBuckets[regDate]) {
      dateBuckets[regDate] = { date: regDate, total: 0, completed: 0, inProgress: 0, flagged: 0 };
    }
    dateBuckets[regDate].total += 1;
    if (w.stage === STAGES.COMPLETED) dateBuckets[regDate].completed += 1;
    else if (w.stage === STAGES.FLAGGED) dateBuckets[regDate].flagged += 1;
    else dateBuckets[regDate].inProgress += 1;

    if (regDate === todayStr) todayRegistrations += 1;
    if (regDate !== 'Unknown' && regDate >= sevenDaysAgoStr) last7DaysRegistrations += 1;
    if (w.completedAt && toLocalDateStr(w.completedAt) === todayStr) todayCompleted += 1;
  });

  const dateWiseRegistrations = Object.values(dateBuckets).sort((a, b) => b.date.localeCompare(a.date));
  const dailyTrend = dateWiseRegistrations
    .filter(r => r.date !== 'Unknown')
    .slice(0, 14)
    .reverse();

  const topContractors = Object.values(contractorStatsMap)
    .map(c => ({
      ...c,
      completionPct: c.total ? Math.round((c.completed / c.total) * 100) : 0
    }))
    .sort((a, b) => b.total - a.total);

  const topTrades = Object.entries(tradeDistribution)
    .map(([trade, count]) => ({
      trade,
      count,
      pct: total ? ((count / total) * 100).toFixed(1) : '0.0'
    }))
    .sort((a, b) => b.count - a.count);

  const locationBreakdown = Object.values(locationMap).sort((a, b) => b.total - a.total);

  // Medical Breakdown
  const examinedWorkers = workers.filter(w => w.medical?.fitnessStatus);
  const medicalFit = examinedWorkers.filter(w => isMedicalFitForNextStage(w.medical?.fitnessStatus)).length;
  const medicalFitPrecautions = examinedWorkers.filter(w => w.medical?.fitnessStatus === 'FIT_WITH_PRECAUTIONS').length;
  const medicalFitFollowUp = examinedWorkers.filter(w => w.medical?.fitnessStatus === 'FIT_WITH_FOLLOW_UP').length;
  const medicalHold = examinedWorkers.filter(w => w.medical?.fitnessStatus === 'HOLD').length;
  const medicalUnfit = examinedWorkers.filter(w => w.medical?.fitnessStatus === 'UNFIT').length;
  const alcoholFails = examinedWorkers.filter(w => w.medical?.alcoholTest === 'Fail').length;
  const followUpsScheduled = examinedWorkers.filter(w => w.medical?.fitnessStatus === 'FIT_WITH_FOLLOW_UP').length;
  const followUpsDue = examinedWorkers.filter(
    w => w.medical?.fitnessStatus === 'FIT_WITH_FOLLOW_UP' &&
      w.medical?.followUpDate &&
      !w.medical?.followUpNotified &&
      String(w.medical.followUpDate) <= todayStr
  ).length;

  // Timing Analytics: full onboarding average + stage-wise average time stayed in each respective stage
  const nowMs = Date.now();
  const fullDurations = [];
  const stageSubmitted = { hr: [], medical: [], safety: [], cwms: [], it: [], camp: [] };
  const stageActive = { hr: [], medical: [], safety: [], cwms: [], it: [], camp: [] };

  const toMs = (iso) => {
    if (!iso) return null;
    const ms = new Date(iso).getTime();
    return Number.isNaN(ms) ? null : ms;
  };

  workers.forEach(w => {
    const submittedMs = toMs(w.stageTimestamps?.submittedAt || w.hr?.submittedAt);
    const hrDoneMs = toMs(w.stageTimestamps?.hrReviewedAt || w.hr?.hrReviewedAt || w.stageTimestamps?.hrAt || w.createdAt);
    const startMs = hrDoneMs || toMs(w.createdAt);
    const medMs = toMs(w.stageTimestamps?.medicalAt || w.medical?.examinedAt);
    const safetyMs = toMs(w.stageTimestamps?.safetyAt || w.safety?.inductedAt);
    const cwmsMs = toMs(w.stageTimestamps?.cwmsAt || w.hr?.cwmsEnteredAt || w.cwms?.submittedAt);
    const itMs = toMs(w.stageTimestamps?.itAt || w.it?.enrolledAt);
    const campMs = toMs(w.stageTimestamps?.campAt || w.camp?.allocatedAt || w.completedAt);
    const endMs = toMs(w.completedAt);

    if (startMs !== null && endMs !== null && endMs >= startMs) {
      fullDurations.push(endMs - startMs);
    }

    // Step 1 (HR Review / Intake): contractor submission -> HR acceptance (or still pending in Stage 1)
    if (w.stage === STAGES.HR && (submittedMs !== null || startMs !== null)) {
      const entry = submittedMs ?? startMs;
      if (nowMs >= entry) stageActive.hr.push(nowMs - entry);
    } else if (submittedMs !== null && hrDoneMs !== null && hrDoneMs >= submittedMs) {
      stageSubmitted.hr.push(hrDoneMs - submittedMs);
    }

    // Step 2 (Medical): stayed from HR entry until Medical submission (or now if still in Stage 2)
    if (startMs !== null) {
      if (medMs !== null && medMs >= startMs) {
        stageSubmitted.medical.push(medMs - startMs);
      } else if (w.stage === STAGES.MEDICAL && nowMs >= startMs) {
        stageActive.medical.push(nowMs - startMs);
      }
    }

    // Step 3 (EHS Safety): stayed from Medical clearance until Safety submission (or now if still in Stage 3)
    const safetyEntryMs = medMs ?? startMs;
    if (safetyEntryMs !== null) {
      if (safetyMs !== null && safetyMs >= safetyEntryMs) {
        stageSubmitted.safety.push(safetyMs - safetyEntryMs);
      } else if (w.stage === STAGES.SAFETY && nowMs >= safetyEntryMs) {
        stageActive.safety.push(nowMs - safetyEntryMs);
      }
    }

    // Step 4 (CWMS Data): stayed from Safety induction until CWMS Data submission (or now if still in Stage 4)
    const cwmsEntryMs = safetyMs ?? medMs ?? startMs;
    if (cwmsEntryMs !== null) {
      if (cwmsMs !== null && cwmsMs >= cwmsEntryMs) {
        stageSubmitted.cwms.push(cwmsMs - cwmsEntryMs);
      } else if (w.stage === STAGES.CWMS && nowMs >= cwmsEntryMs) {
        stageActive.cwms.push(nowMs - cwmsEntryMs);
      }
    }

    // Step 5 (IT Biometrics): stayed from CWMS Data submission until IT submission (or now if still in Stage 5)
    const itEntryMs = cwmsMs ?? safetyMs ?? medMs ?? startMs;
    if (itEntryMs !== null) {
      if (itMs !== null && itMs >= itEntryMs) {
        stageSubmitted.it.push(itMs - itEntryMs);
      } else if (w.stage === STAGES.IT && nowMs >= itEntryMs) {
        stageActive.it.push(nowMs - itEntryMs);
      }
    }

    // Step 6 (Camp Allocation): stayed from IT enrollment until Camp completion (or now if still in Stage 6)
    const campEntryMs = itMs ?? safetyMs ?? medMs ?? startMs;
    if (campEntryMs !== null) {
      if (campMs !== null && campMs >= campEntryMs) {
        stageSubmitted.camp.push(campMs - campEntryMs);
      } else if (w.stage === STAGES.CAMP && nowMs >= campEntryMs) {
        stageActive.camp.push(nowMs - campEntryMs);
      }
    }
  });

  const buildStageTiming = (key) => {
    const sub = stageSubmitted[key];
    const act = stageActive[key];
    return avgDurationStats([...sub, ...act], sub.length, act.length, sub);
  };

  const timing = {
    full: avgDurationStats(fullDurations),
    stages: {
      hr: buildStageTiming('hr'),
      medical: buildStageTiming('medical'),
      safety: buildStageTiming('safety'),
      cwms: buildStageTiming('cwms'),
      it: buildStageTiming('it'),
      camp: buildStageTiming('camp')
    }
  };

  // Safety Breakdown
  const safetyBriefed = workers.filter(w => w.safety?.briefingDone).length;
  const ppeTotals = {};
  PPE_ITEMS.forEach(item => { ppeTotals[item.id] = 0; });
  let totalPpeDispatched = 0;
  workers.forEach(w => {
    if (Array.isArray(w.safety?.ppeIssued)) {
      totalPpeDispatched += w.safety.ppeIssued.length;
      w.safety.ppeIssued.forEach(itemId => {
        if (ppeTotals[itemId] !== undefined) ppeTotals[itemId]++;
      });
    }
  });

  // CWMS Data & IT Breakdown
  const cwmsDataEntered = workers.filter(w => Boolean(w.hr?.cwmsSite && w.hr?.deptCode && w.hr?.designationCode)).length;
  const biometricsDone = workers.filter(w => w.it?.faceBiometricRegistered).length;
  const cwmsSynced = workers.filter(w => w.it?.cwmsRegistered).length;
  const idsGenerated = workers.filter(w => w.assignedWorkerId).length;

  // Camp Capacity & Allocation
  const campOccupancy = {
    'Gondwana Phase 3': { capacity: 120, occupied: 0 },
    'Gondwana Phase 4': { capacity: 150, occupied: 0 }
  };

  workers.forEach(w => {
    const cname = w.camp?.campName;
    if (cname) {
      if (!campOccupancy[cname]) {
        campOccupancy[cname] = { capacity: 100, occupied: 0 };
      }
      campOccupancy[cname].occupied++;
    }
  });

  const totalCampOccupied = Object.values(campOccupancy).reduce((sum, c) => sum + c.occupied, 0);
  const totalCampCapacity = Object.values(campOccupancy).reduce((sum, c) => sum + c.capacity, 0);
  const campUtilizationPct = totalCampCapacity ? ((totalCampOccupied / totalCampCapacity) * 100).toFixed(1) : '0.0';

  // Bottleneck identification across active stages 1..6
  const activeStageBacklog = [
    { stage: STAGES.HR, label: 'Step 1: HR Intake', count: hrCount },
    { stage: STAGES.MEDICAL, label: 'Step 2: Medical Exam', count: medicalCount },
    { stage: STAGES.SAFETY, label: 'Step 3: EHS Safety', count: safetyCount },
    { stage: STAGES.CWMS, label: 'Step 4: CWMS Data', count: cwmsCount },
    { stage: STAGES.IT, label: 'Step 5: IT Biometrics', count: itCount },
    { stage: STAGES.CAMP, label: 'Step 6: Camp Housing', count: campCount }
  ];
  const inProgressTotal = hrCount + medicalCount + safetyCount + cwmsCount + itCount + campCount;
  const topBottleneck = activeStageBacklog.reduce((max, cur) => (cur.count > max.count ? cur : max), activeStageBacklog[0]);
  const bottleneck = {
    ...topBottleneck,
    pctOfActive: inProgressTotal ? Math.round((topBottleneck.count / inProgressTotal) * 100) : 0
  };

  return {
    total,
    todayRegistrations,
    todayCompleted,
    last7DaysRegistrations,
    dailyTrend,
    bottleneck,
    pipeline: {
      hrCount,
      medicalCount,
      safetyCount,
      cwmsCount,
      itCount,
      campCount,
      completedCount,
      flaggedCount,
      inProgressTotal,
      completionRatePct: total ? ((completedCount / total) * 100).toFixed(1) : '0.0'
    },
    hr: {
      contractorDistribution,
      tradeDistribution,
      dateWiseRegistrations,
      topContractors,
      topTrades,
      locationBreakdown,
      photoComplianceCount,
      photoCompliancePct: total ? ((photoComplianceCount / total) * 100).toFixed(1) : '0.0',
      idCompliancePct: total ? ((idsGenerated / total) * 100).toFixed(1) : '0.0'
    },
    timing,
    medical: {
      totalExamined: examinedWorkers.length,
      medicalFit,
      medicalFitPrecautions,
      medicalFitFollowUp,
      medicalHold,
      medicalUnfit,
      fitRate: examinedWorkers.length ? ((medicalFit / examinedWorkers.length) * 100).toFixed(1) : '0.0',
      unfitOrHoldRate: examinedWorkers.length ? (((medicalUnfit + medicalHold) / examinedWorkers.length) * 100).toFixed(1) : '0.0',
      followUpsScheduled,
      followUpsDue,
      alcoholFails
    },
    safety: {
      safetyBriefed,
      safetyRatePct: total ? ((safetyBriefed / total) * 100).toFixed(1) : '0.0',
      totalPpeDispatched,
      avgPpePerWorker: safetyBriefed ? (totalPpeDispatched / safetyBriefed).toFixed(1) : '0.0',
      ppeTotals
    },
    cwms: {
      cwmsDataEntered,
      cwmsDataRatePct: total ? ((cwmsDataEntered / total) * 100).toFixed(1) : '0.0'
    },
    it: {
      biometricsDone,
      cwmsSynced,
      idsGenerated,
      biometricRatePct: total ? ((biometricsDone / total) * 100).toFixed(1) : '0.0',
      cwmsRatePct: total ? ((cwmsSynced / total) * 100).toFixed(1) : '0.0'
    },
    camp: campOccupancy,
    campSummary: {
      totalOccupied: totalCampOccupied,
      totalCapacity: totalCampCapacity,
      utilizationPct: campUtilizationPct
    }
  };
};

export const exportWorkersToCSV = (workers) => {
  const headers = [
    'System ID',
    'Assigned Worker ID',
    'Token Number',
    'Worker Full Name',
    'Father/Husband Name',
    'Age',
    'Gender',
    'Mobile',
    'Trade',
    'Contractor Agency',
    'Contractor Code',
    'Contractor License',
    'Current Stage',
    'Overall Status',
    'Blood Group',
    'Medical Fitness',
    'BP (Systolic/Diastolic)',
    'SpO2 (%)',
    'RBS (mg/dL)',
    'Safety Briefing Done',
    'Biometric Enrolled',
    'Camp Name',
    'Block',
    'Room',
    'Bed',
    'Gate Pass Active',
    'Process Started At',
    'Process Ended At',
    'Onboarding Duration',
    'Created At'
  ];

  const exportAoaToExcel = (headers, dataRows, sheetName, fileName) => {
    const cleanRows = (dataRows || []).map(r =>
      r.map(v => {
        if (v === null || v === undefined) return '';
        return v;
      })
    );
    const aoa = [headers, ...cleanRows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = headers.map((h, idx) => {
      let maxLen = String(h || '').length;
      for (let i = 0; i < Math.min(cleanRows.length, 300); i++) {
        const len = String(cleanRows[i][idx] ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(Math.max(maxLen + 2, 10), 42) };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, String(sheetName || 'Report').slice(0, 31));
    XLSX.writeFile(wb, fileName);
  };

  const rawRows = workers.map(w => [
    w.id,
    w.assignedWorkerId || 'PENDING',
    w.hr?.tokenNumber || '',
    w.hr?.fullName || '',
    w.hr?.fatherHusbandName || '',
    w.hr?.age || '',
    w.hr?.gender || '',
    w.hr?.mobileNumber || '',
    w.hr?.trade || '',
    w.hr?.contractorName || '',
    w.hr?.contractorCode || '',
    w.hr?.contractorLicense || '',
    w.stage,
    w.status,
    w.medical?.bloodGroup || 'N/A',
    w.medical?.fitnessStatus || 'PENDING',
    w.medical?.bpSystolic ? `${w.medical.bpSystolic}/${w.medical.bpDiastolic}` : 'N/A',
    w.medical?.spo2 || 'N/A',
    w.medical?.rbs || 'N/A',
    w.safety?.briefingDone ? 'YES' : 'NO',
    w.it?.faceBiometricRegistered ? 'YES' : 'NO',
    w.camp?.campName || 'N/A',
    w.camp?.blockNumber || 'N/A',
    w.camp?.roomNumber || 'N/A',
    w.camp?.bedNumber || 'N/A',
    w.camp?.gatePassActive ? 'ACTIVE' : 'INACTIVE',
    formatTimestamp(w.createdAt),
    w.completedAt ? formatTimestamp(w.completedAt) : 'In Progress',
    w.completedAt ? (formatDuration(w.createdAt, w.completedAt) || '—') : 'In Progress',
    w.createdAt
  ]);

  exportAoaToExcel(
    headers,
    rawRows,
    'Master_Onboarding_Report',
    `Lloyd_Worker_Onboarding_Report_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
};

export const exportWorkersToExcel = exportWorkersToCSV;

const exportExcelSheet = (headers, dataRows, sheetName, fileName) => {
  const cleanRows = (dataRows || []).map(r =>
    r.map(v => (v === null || v === undefined ? '' : v))
  );
  const aoa = [headers, ...cleanRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = headers.map((h, idx) => {
    let maxLen = String(h || '').length;
    for (let i = 0; i < Math.min(cleanRows.length, 300); i++) {
      const len = String(cleanRows[i][idx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 2, 10), 42) };
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheetName || 'Report').slice(0, 31));
  XLSX.writeFile(wb, fileName);
};

const csvEscape = (value) => {
  const s = value === null || value === undefined ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
};

const CWMS_SITE_USER_MAP = {
  '5500': 'Hedri-admin',
  '2207': 'admin-aldandi',
  '2050': 'mp-admin'
};

export const CWMS_EMPLOYEE_API_COLUMNS = [
  'emp_code',
  'enrollment_no',
  'cont_code',
  'name',
  'fathers_name',
  'gender',
  'esic_no',
  'uan_no',
  'blood_group',
  'height',
  'weight',
  'dept_code',
  'designation_code',
  'area_code',
  'category_code',
  'division_code',
  'establishment',
  'grade_code',
  'site',
  'function_code',
  'leave_group',
  'map',
  'l1_manager',
  'l2_manager',
  'l3_manager',
  'present_address1',
  'present_address2',
  'present_city',
  'present_district',
  'present_state',
  'present_pin_code',
  'permanent_address1',
  'permanent_address2',
  'permanent_city',
  'permanent_district',
  'permanent_state',
  'permanent_pin_code',
  'mobile_no',
  'alternate_mobile_no',
  'email_id',
  'dob',
  'doj',
  'photo',
  'shift_type',
  'shift_code',
  'shift_relay',
  'shift_applicable_date',
  'week_off_1',
  'week_off_2',
  'week_off_2_week',
  'id_type',
  'id_no',
  'id_image',
  'left_status',
  'left_date',
  'ot_applicable',
  'bank_name',
  'bank_account_type',
  'bank_account_no',
  'bank_branch_code',
  'bank_ifsc_code',
  'user_id',
  'site_code'
];

const formatReportDateYMD = (rawDate, fallbackIso = null) => {
  const val = String(rawDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
  if (fallbackIso) {
    const d = new Date(fallbackIso);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return '';
};

export const buildCwmsEmployeeMasterRow = (worker) => {
  const hr = worker?.hr || {};
  const med = worker?.medical || {};
  const empCode = String(worker?.assignedWorkerId || '').trim().toUpperCase();
  const siteCode = String(hr.cwmsSite || '').trim();
  const mobile = String(hr.mobileNumber || '').replace(/\D/g, '').trim();
  const dob = formatReportDateYMD(hr.dob);
  const doj = formatReportDateYMD(hr.doj, worker?.createdAt || hr.submittedAt);
  const idNo = String(hr.idProofRef || '').replace(/[\s-]+/g, '').trim();

  return {
    emp_code: empCode,
    enrollment_no: empCode,
    cont_code: String(hr.contractorCode || '').trim(),
    name: String(hr.fullName || '').trim(),
    fathers_name: String(hr.fatherHusbandName || '').trim() || 'NA',
    gender: String(hr.gender || 'M').trim() || 'M',
    esic_no: String(hr.esicNo || '').trim() || 'NA',
    uan_no: String(hr.uanNo || '').trim() || 'NA',
    blood_group: String(med.bloodGroup || '').trim() || 'NA',
    height: med.heightCm ? String(med.heightCm) : 'NA',
    weight: med.weightKg ? String(med.weightKg) : 'NA',
    dept_code: String(hr.deptCode || '').trim(),
    designation_code: String(hr.designationCode || '').trim(),
    area_code: String(hr.areaCode || '601').trim() || '601',
    category_code: String(hr.categoryCode || '').trim(),
    division_code: String(hr.divisionCode || '').trim(),
    establishment: '101',
    grade_code: '100',
    site: siteCode,
    function_code: String(hr.functionCode || '').trim(),
    leave_group: String(hr.leaveGroup || '').trim(),
    map: '0',
    l1_manager: '71002255',
    l2_manager: '71002961',
    l3_manager: '',
    present_address1: 'NA',
    present_address2: 'NA',
    present_city: 'NA',
    present_district: 'NA',
    present_state: 'NA',
    present_pin_code: 'NA',
    permanent_address1: 'NA',
    permanent_address2: 'NA',
    permanent_city: 'NA',
    permanent_district: 'NA',
    permanent_state: 'NA',
    permanent_pin_code: '123456',
    mobile_no: mobile,
    alternate_mobile_no: mobile,
    email_id: String(hr.emailId || '').trim(),
    dob,
    doj,
    photo: '',
    shift_type: 'AUT',
    shift_code: 'AA,BB,CC,GG',
    shift_relay: '',
    shift_applicable_date: '',
    week_off_1: '',
    week_off_2: '',
    week_off_2_week: '',
    id_type: 'Aadhar Card',
    id_no: idNo,
    id_image: '',
    left_status: '0',
    left_date: '',
    ot_applicable: '0',
    bank_name: '',
    bank_account_type: '',
    bank_account_no: '',
    bank_branch_code: '',
    bank_ifsc_code: '',
    user_id: CWMS_SITE_USER_MAP[siteCode] || '',
    site_code: siteCode
  };
};

export const getStageActivityDate = (worker, reportStage = 'ALL') => {
  if (!worker) return '';
  switch (reportStage) {
    case 'HR':
    case 'EMPLOYEE_MASTER':
      return worker.stageTimestamps?.hrAt || worker.createdAt || '';
    case 'MEDICAL':
      return worker.medical?.examinedAt || worker.stageTimestamps?.medicalAt || worker.updatedAt || '';
    case 'SAFETY':
      return worker.safety?.inductedAt || worker.safety?.safetyDate || worker.stageTimestamps?.safetyAt || worker.updatedAt || '';
    case 'CWMS':
      return worker.cwms?.submittedAt || worker.hr?.cwmsEnteredAt || worker.stageTimestamps?.cwmsAt || worker.updatedAt || '';
    case 'IT':
      return worker.it?.enrolledAt || worker.it?.itDate || worker.stageTimestamps?.itAt || worker.updatedAt || '';
    case 'CAMP':
      return worker.camp?.allocatedAt || worker.camp?.allocationDate || worker.stageTimestamps?.campAt || worker.completedAt || worker.updatedAt || '';
    default:
      return worker.createdAt || '';
  }
};

export const hasStageRecord = (worker, reportStage = 'ALL') => {
  if (!worker) return false;
  switch (reportStage) {
    case 'HR':
    case 'EMPLOYEE_MASTER':
      return Boolean(worker.hr && (worker.hr.fullName || worker.assignedWorkerId || worker.hr.idProofRef));
    case 'MEDICAL':
      return Boolean(
        worker.medical &&
        (worker.medical.fitnessStatus || worker.medical.examinedAt || worker.medical.examinerName || worker.medical.bloodGroup)
      );
    case 'SAFETY':
      return Boolean(
        worker.safety &&
        (worker.safety.briefingDone || worker.safety.safetyOfficerName || (worker.safety.ppeIssued && worker.safety.ppeIssued.length > 0))
      );
    case 'CWMS':
      return Boolean(
        worker.cwms?.submittedAt ||
        worker.hr?.cwmsEnteredAt ||
        (worker.hr?.cwmsSite && worker.hr?.deptCode)
      );
    case 'IT':
      return Boolean(
        worker.it &&
        (worker.it.faceBiometricRegistered || worker.it.cwmsRegistered || worker.it.campusMasterUploaded || worker.it.itAdminSignature || worker.it.enrolledAt)
      );
    case 'CAMP':
      return Boolean(
        worker.camp &&
        (worker.camp.campName || worker.camp.roomNumber || worker.camp.gatePassActive || worker.camp.allocatedAt)
      );
    default:
      return true;
  }
};

const parseActivityTimestampMs = (rawValue) => {
  if (!rawValue) return null;
  const s = String(rawValue).trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00` : s;
  const ms = new Date(normalized).getTime();
  return Number.isNaN(ms) ? null : ms;
};

export const filterWorkersForStageReport = (workers = [], reportStage = 'ALL', filters = {}) => {
  const {
    fromDate = '',
    toDate = '',
    searchQuery = '',
    contractor = 'ALL',
    trade = 'ALL',
    location = 'ALL',
    stageStatus = 'ALL',
    fitness = 'ALL',
    bloodGroup = 'ALL',
    alcoholTest = 'ALL',
    ppeItem = 'ALL',
    safetyOfficer = 'ALL',
    biometricStatus = 'ALL',
    cwmsStatus = 'ALL',
    cwmsSite = 'ALL',
    campName = 'ALL',
    blockNumber = 'ALL',
    gatePassStatus = 'ALL'
  } = filters || {};

  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
  const q = String(searchQuery || '').trim().toLowerCase();

  return (workers || []).filter((w) => {
    if (!hasStageRecord(w, reportStage)) return false;

    // Date range filter against the stage's recorded date/timestamp
    if (fromMs !== null || toMs !== null) {
      const actMs = parseActivityTimestampMs(getStageActivityDate(w, reportStage));
      if (actMs === null) return false;
      if (fromMs !== null && actMs < fromMs) return false;
      if (toMs !== null && actMs > toMs) return false;
    }

    // Free-text search
    if (q) {
      const hay = [
        w.id,
        w.assignedWorkerId,
        w.hr?.tokenNumber,
        w.hr?.fullName,
        w.hr?.fatherHusbandName,
        w.hr?.mobileNumber,
        w.hr?.idProofRef,
        w.hr?.contractorName,
        w.hr?.contractorCode
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (contractor !== 'ALL' && w.hr?.contractorName !== contractor) return false;
    if (trade !== 'ALL' && w.hr?.trade !== trade) return false;

    if (reportStage === 'HR') {
      if (location !== 'ALL' && String(w.hr?.locationCode || '') !== String(location)) return false;
      if (stageStatus !== 'ALL' && String(w.stage) !== String(stageStatus)) return false;
    }

    if (reportStage === 'MEDICAL' || reportStage === 'ALL') {
      if (fitness !== 'ALL') {
        if (fitness === 'PENDING' && w.medical?.fitnessStatus) return false;
        if (fitness !== 'PENDING' && w.medical?.fitnessStatus !== fitness) return false;
      }
    }

    if (reportStage === 'MEDICAL') {
      if (bloodGroup !== 'ALL' && (w.medical?.bloodGroup || '') !== bloodGroup) return false;
      if (alcoholTest !== 'ALL' && (w.medical?.alcoholTest || '') !== alcoholTest) return false;
    }

    if (reportStage === 'SAFETY') {
      if (ppeItem !== 'ALL' && !(w.safety?.ppeIssued || []).includes(ppeItem)) return false;
      if (safetyOfficer !== 'ALL' && (w.safety?.safetyOfficerName || '') !== safetyOfficer) return false;
    }

    if (reportStage === 'IT') {
      if (biometricStatus === 'ENROLLED' && !w.it?.faceBiometricRegistered) return false;
      if (biometricStatus === 'PENDING' && w.it?.faceBiometricRegistered) return false;
      if (cwmsStatus === 'SYNCED' && !w.it?.cwmsRegistered) return false;
      if (cwmsStatus === 'PENDING' && w.it?.cwmsRegistered) return false;
    }

    if (reportStage === 'CWMS') {
      if (cwmsSite !== 'ALL' && String(w.hr?.cwmsSite || '') !== String(cwmsSite)) return false;
      if (cwmsStatus === 'SYNCED' && w.it?.cwmsSyncStatus !== 'SYNCED' && !w.it?.cwmsRegistered) return false;
      if (cwmsStatus === 'FAILED' && w.it?.cwmsSyncStatus !== 'FAILED') return false;
      if (cwmsStatus === 'PENDING' && (w.it?.cwmsSyncStatus === 'SYNCED' || w.it?.cwmsRegistered || w.it?.cwmsSyncStatus === 'FAILED')) return false;
    }

    if (reportStage === 'EMPLOYEE_MASTER') {
      if (cwmsSite !== 'ALL' && String(w.hr?.cwmsSite || '') !== String(cwmsSite)) return false;
      if (cwmsStatus === 'SYNCED' && w.it?.cwmsSyncStatus !== 'SYNCED' && !w.it?.cwmsRegistered) return false;
      if (cwmsStatus === 'FAILED' && w.it?.cwmsSyncStatus !== 'FAILED') return false;
      if (cwmsStatus === 'PENDING' && (w.it?.cwmsSyncStatus === 'SYNCED' || w.it?.cwmsRegistered || w.it?.cwmsSyncStatus === 'FAILED')) return false;
    }

    if (reportStage === 'CAMP') {
      if (campName !== 'ALL' && (w.camp?.campName || '') !== campName) return false;
      if (blockNumber !== 'ALL' && (w.camp?.blockNumber || '') !== blockNumber) return false;
      if (gatePassStatus === 'ACTIVE' && !w.camp?.gatePassActive) return false;
      if (gatePassStatus === 'INACTIVE' && w.camp?.gatePassActive) return false;
    }

    return true;
  });
};

export const exportStageReportToCSV = (workers = [], reportStage = 'ALL') => {
  if (reportStage === 'ALL' || reportStage === 'ADMIN') {
    exportWorkersToCSV(workers);
    return;
  }

  let headers = [];
  let rows = [];

  if (reportStage === 'HR') {
    headers = [
      'System ID', 'Employee ID', 'Token Number', 'Worker Full Name', 'Father/Husband Name', 'DOB', 'Age', 'Gender',
      'Mobile Number', 'Govt ID Type', 'Govt ID Ref No', 'Contractor Agency', 'Contractor Code',
      'Contractor License', 'Location Code', 'Working Location', 'Trade', 'Activity',
      'Residential Address', 'Emergency Contact', 'Emergency Relation', 'Emergency Mobile',
      'Photo Uploaded', 'Current Stage', 'HR Registered At'
    ];
    rows = workers.map(w => [
      w.id,
      w.assignedWorkerId || 'PENDING',
      w.hr?.tokenNumber || '',
      w.hr?.fullName || '',
      w.hr?.fatherHusbandName || '',
      w.hr?.dob || '',
      w.hr?.age || '',
      w.hr?.gender || '',
      w.hr?.mobileNumber || '',
      w.hr?.idProofType || '',
      w.hr?.idProofRef || '',
      w.hr?.contractorName || '',
      w.hr?.contractorCode || '',
      w.hr?.contractorLicense || '',
      w.hr?.locationCode || '',
      w.hr?.workingLocation || w.hr?.locationName || '',
      w.hr?.trade || '',
      w.hr?.activity || '',
      w.hr?.address || '',
      w.hr?.emergencyPerson || '',
      w.hr?.emergencyRelationship || '',
      w.hr?.emergencyMobile || '',
      String(w.hr?.photo || w.photo || '').trim() ? 'YES' : 'NO',
      w.stage,
      formatTimestamp(getStageActivityDate(w, 'HR'))
    ]);
  } else if (reportStage === 'MEDICAL') {
    headers = [
      'System ID', 'Employee ID', 'Worker Full Name', 'Contractor Agency', 'Trade',
      'Blood Group', 'Height (cm)', 'Weight (kg)', 'BMI', 'BMI Category',
      'BP (Sys/Dia)', 'SpO2 (%)', 'Pulse (bpm)', 'Resp Rate', 'RBS (mg/dL)',
      'Alcohol Test', 'Vision Test', 'Hearing Test', 'Vertigo/Height',
      'Pre-Existing Illness', 'Fitness Verdict', 'Follow-Up Days', 'Follow-Up Date',
      'Prior Exam History Count', 'Medical Officer', 'Remarks', 'Examined At'
    ];
    rows = workers.map(w => [
      w.id,
      w.assignedWorkerId || 'PENDING',
      w.hr?.fullName || '',
      w.hr?.contractorName || '',
      w.hr?.trade || '',
      w.medical?.bloodGroup || '',
      w.medical?.heightCm || '',
      w.medical?.weightKg || '',
      w.medical?.bmi || '',
      w.medical?.bmiCategory || '',
      w.medical?.bpSystolic ? `${w.medical.bpSystolic}/${w.medical.bpDiastolic}` : '',
      w.medical?.spo2 || '',
      w.medical?.pulseRate || '',
      w.medical?.respirationRate || '',
      w.medical?.rbs || '',
      w.medical?.alcoholTest || '',
      w.medical?.visionTest || '',
      w.medical?.hearingTest || '',
      w.medical?.vertigoTest || '',
      w.medical?.existingIllness || '',
      w.medical?.fitnessStatus || '',
      w.medical?.followUpDays || '',
      w.medical?.followUpDate || '',
      Array.isArray(w.medical?.history) ? w.medical.history.length : 0,
      w.medical?.examinerName || '',
      w.medical?.remarks || '',
      formatTimestamp(getStageActivityDate(w, 'MEDICAL'))
    ]);
  } else if (reportStage === 'SAFETY') {
    headers = [
      'System ID', 'Employee ID', 'Worker Full Name', 'Contractor Agency', 'Trade',
      'Briefing Completed', 'Topics Covered Count', 'Topics Covered',
      'PPE Items Count', 'PPE Items Dispatched', 'PPE Notes',
      'Safety Officer', 'Induction Date'
    ];
    rows = workers.map(w => [
      w.id,
      w.assignedWorkerId || 'PENDING',
      w.hr?.fullName || '',
      w.hr?.contractorName || '',
      w.hr?.trade || '',
      w.safety?.briefingDone ? 'YES' : 'NO',
      Array.isArray(w.safety?.topicsCovered) ? w.safety.topicsCovered.length : 0,
      (w.safety?.topicsCovered || []).join('; '),
      Array.isArray(w.safety?.ppeIssued) ? w.safety.ppeIssued.length : 0,
      (w.safety?.ppeIssued || []).join('; '),
      w.safety?.ppeNotes || '',
      w.safety?.safetyOfficerName || '',
      w.safety?.safetyDate || formatTimestamp(getStageActivityDate(w, 'SAFETY'))
    ]);
  } else if (reportStage === 'CWMS') {
    headers = [
      'System ID', 'Employee ID', 'Token Number', 'Worker Full Name', 'Contractor Agency',
      'CWMS Site Code', 'Category Code', 'Department Code', 'Division Code', 'Designation Code',
      'Area Code', 'CWMS Operator', 'CWMS Push Status', 'CWMS Saved At'
    ];
    rows = workers.map(w => [
      w.id,
      w.assignedWorkerId || 'PENDING',
      w.hr?.tokenNumber || '',
      w.hr?.fullName || '',
      w.hr?.contractorName || '',
      w.hr?.cwmsSite || '',
      w.hr?.categoryCode || '',
      w.hr?.deptCode || '',
      w.hr?.divisionCode || '',
      w.hr?.designationCode || '',
      w.hr?.areaCode || '601',
      w.hr?.cwmsEnteredBy || w.cwms?.enteredBy || '',
      w.it?.cwmsSyncStatus || (w.it?.cwmsRegistered ? 'SYNCED' : 'PENDING'),
      formatTimestamp(getStageActivityDate(w, 'CWMS'))
    ]);
  } else if (reportStage === 'IT') {
    headers = [
      'System ID', 'Employee ID', 'Worker Full Name', 'Contractor Agency', 'Trade',
      'Face Biometric Enrolled', 'CWMS Registered', 'Campus Master Uploaded',
      'Declaration Undertaking', 'IT Admin Officer', 'Enrollment Date'
    ];
    rows = workers.map(w => [
      w.id,
      w.assignedWorkerId || 'PENDING',
      w.hr?.fullName || '',
      w.hr?.contractorName || '',
      w.hr?.trade || '',
      w.it?.faceBiometricRegistered ? 'YES' : 'NO',
      w.it?.cwmsRegistered ? 'YES' : 'NO',
      w.it?.campusMasterUploaded ? 'YES' : 'NO',
      w.it?.undertakingAccepted ? 'ACCEPTED' : 'PENDING',
      w.it?.itAdminSignature || '',
      w.it?.itDate || formatTimestamp(getStageActivityDate(w, 'IT'))
    ]);
  } else if (reportStage === 'EMPLOYEE_MASTER') {
    headers = CWMS_EMPLOYEE_API_COLUMNS;
    rows = workers.map(w => {
      const apiRow = buildCwmsEmployeeMasterRow(w);
      return CWMS_EMPLOYEE_API_COLUMNS.map(col => apiRow[col] ?? '');
    });
    exportExcelSheet(
      headers,
      rows,
      'Employee_Master_CWMS_API',
      `Lloyd_Employee_Master_CWMS_API_Report_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
    return;
  } else if (reportStage === 'CAMP') {
    headers = [
      'System ID', 'Employee ID', 'Worker Full Name', 'Contractor Agency', 'Trade',
      'Camp Facility', 'Block Number', 'Room Number', 'Bed Number',
      'Contractor Supervisor', 'Supervisor Mobile', 'Gate Pass Status',
      'Allocated By', 'Allocation Date'
    ];
    rows = workers.map(w => [
      w.id,
      w.assignedWorkerId || 'PENDING',
      w.hr?.fullName || '',
      w.hr?.contractorName || '',
      w.hr?.trade || '',
      w.camp?.campName || '',
      w.camp?.blockNumber || '',
      w.camp?.roomNumber || '',
      w.camp?.bedNumber || '',
      w.camp?.contractorSupervisor || '',
      w.camp?.supervisorMobile || '',
      w.camp?.gatePassActive ? 'ACTIVE' : 'INACTIVE',
      w.camp?.allocatedBy || '',
      w.camp?.allocationDate || formatTimestamp(getStageActivityDate(w, 'CAMP'))
    ]);
  }

  exportExcelSheet(
    headers,
    rows,
    `${reportStage}_Stage_Report`,
    `Lloyd_${reportStage}_Stage_Report_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
};

export const exportStageReportToExcel = exportStageReportToCSV;
