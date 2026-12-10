// ============================================================================
// CWMS (AtTrackPlusAPI) EMPLOYEE MASTER PUSH SERVICE
// Authenticates per Site Code and pushes worker Employee Master records
// ============================================================================

const CWMS_BASE_URL = (process.env.CWMS_BASE_URL || 'https://cwms.lloyds.in/AtTrackPlusAPI').replace(/\/$/, '');

const tokenCache = new Map();
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

export const getSiteCredentials = (siteCode) => {
  const cleanSite = String(siteCode || '').trim();
  if (!cleanSite) return null;

  const siteUser = String(process.env[`CWMS_USER_${cleanSite}`] || '').trim();
  const sitePass = String(process.env[`CWMS_PASS_${cleanSite}`] || '');
  if (siteUser && sitePass) {
    return { userid: siteUser, password: sitePass };
  }

  const globalUser = String(process.env.CWMS_USER || process.env.CWMS_DEFAULT_USER || '').trim();
  const globalPass = String(process.env.CWMS_PASS || process.env.CWMS_DEFAULT_PASS || '');
  if (globalUser && globalPass) {
    return { userid: globalUser, password: globalPass };
  }

  return null;
};

export const authenticateCwmsSite = async (siteCode, forceRefresh = false) => {
  const cleanSite = String(siteCode || '').trim();
  const cached = tokenCache.get(cleanSite);
  if (!forceRefresh && cached && cached.token && Date.now() - cached.fetchedAt < TOKEN_TTL_MS) {
    return cached;
  }

  const creds = getSiteCredentials(cleanSite);
  if (!creds) {
    throw new Error(`CWMS API credentials are not configured for Site Code "${cleanSite}".`);
  }

  const res = await fetch(`${CWMS_BASE_URL}/user/validateUser/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userid: creds.userid, password: creds.password }),
    signal: AbortSignal.timeout(15000)
  });

  const data = await res.json().catch(() => ({}));
  const token = data?.result?.token;
  if (!res.ok || data?.status !== 200 || !token) {
    throw new Error(data?.message || `CWMS authentication failed for Site ${cleanSite} (HTTP ${res.status}).`);
  }

  const rawReturnedSite = data?.result?.site;
  const resolvedReturnedSite = rawReturnedSite && String(rawReturnedSite).trim().toUpperCase() !== 'NULL'
    ? String(rawReturnedSite).trim()
    : '';

  const session = {
    token,
    userId: data.result.user_id || creds.userid,
    siteCode: resolvedReturnedSite || cleanSite,
    fetchedAt: Date.now()
  };
  tokenCache.set(cleanSite, session);
  return session;
};

export const validateWorkerForCwms = (worker) => {
  const hr = worker?.hr || {};
  const missing = [];

  if (!String(worker?.assignedWorkerId || '').trim()) missing.push('Employee ID (emp_code)');
  if (!String(hr.contractorCode || '').trim()) missing.push('Contractor Code (cont_code)');
  if (!String(hr.fullName || '').trim()) missing.push('Worker Full Name (name)');
  if (!String(hr.cwmsSite || '').trim()) missing.push('CWMS Site Code (site)');
  if (!String(hr.deptCode || '').trim()) missing.push('Department Code (dept_code)');
  if (!String(hr.designationCode || '').trim()) missing.push('Designation Code (designation_code)');
  if (!String(hr.categoryCode || '').trim()) missing.push('Category Code (category_code)');
  if (!String(hr.divisionCode || '').trim()) missing.push('Division Code (division_code)');
  if (!String(hr.mobileNumber || '').trim()) missing.push('Mobile Number (mobile_no)');
  if (!String(hr.dob || '').trim()) missing.push('Date of Birth (dob)');
  if (!String(hr.idProofRef || '').trim()) missing.push('Aadhaar / ID Number (id_no)');

  return missing;
};

const formatDateYMD = (rawDate, fallbackIso = null) => {
  const val = String(rawDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
  if (fallbackIso) {
    const d = new Date(fallbackIso);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
};

export const buildCwmsEmployeePayload = (worker, authSession) => {
  const hr = worker?.hr || {};
  const med = worker?.medical || {};

  const empCode = String(worker.assignedWorkerId || '').trim().toUpperCase();
  const siteCode = String(hr.cwmsSite || authSession?.siteCode || '').trim();
  const mobile = String(hr.mobileNumber || '').replace(/\D/g, '').trim();
  const dob = formatDateYMD(hr.dob);
  const doj = formatDateYMD(hr.doj, worker.createdAt || worker.hr?.submittedAt);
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
    l1_manager: process.env.CWMS_L1_MANAGER || '71002255',
    l2_manager: process.env.CWMS_L2_MANAGER || '71002961',
    l3_manager: null,
    present_address1: String(hr.address || '').trim().slice(0, 120) || 'NA',
    present_address2: 'NA',
    present_city: String(hr.workingLocation || '').trim().slice(0, 50) || 'NA',
    present_district: 'NA',
    present_state: 'NA',
    present_pin_code: 'NA',
    permanent_address1: String(hr.address || '').trim().slice(0, 120) || 'NA',
    permanent_address2: 'NA',
    permanent_city: String(hr.workingLocation || '').trim().slice(0, 50) || 'NA',
    permanent_district: 'NA',
    permanent_state: 'NA',
    permanent_pin_code: String(process.env.CWMS_DEFAULT_PIN || '442704'),
    mobile_no: mobile,
    alternate_mobile_no: mobile,
    email_id: String(hr.emailId || '').trim() || null,
    dob,
    doj,
    photo: '',
    shift_type: 'AUT',
    shift_code: 'AA,BB,CC,GG',
    shift_relay: '',
    shift_applicable_date: '',
    week_off_1: null,
    week_off_2: null,
    week_off_2_week: '',
    id_type: 'Aadhar Card',
    id_no: idNo,
    id_image: '',
    left_status: '0',
    left_date: null,
    ot_applicable: '0',
    bank_name: null,
    bank_account_type: null,
    bank_account_no: null,
    bank_branch_code: null,
    bank_ifsc_code: null,
    user_id: authSession?.userId || getSiteCredentials(siteCode)?.userid || '',
    site_code: siteCode
  };
};

export const pushWorkerToCwms = async (worker) => {
  const missing = validateWorkerForCwms(worker);
  if (missing.length > 0) {
    return {
      success: false,
      status: 400,
      error: `Missing mandatory CWMS field(s): ${missing.join(', ')}`
    };
  }

  const siteCode = String(worker.hr.cwmsSite).trim();

  try {
    let session = await authenticateCwmsSite(siteCode, false);
    let payload = buildCwmsEmployeePayload(worker, session);

    const callSave = async (authSession, bodyPayload) => {
      const res = await fetch(`${CWMS_BASE_URL}/employee/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(20000)
      });
      const json = await res.json().catch(() => ({}));
      return { httpStatus: res.status, ok: res.ok, json };
    };

    let resp = await callSave(session, payload);
    if (resp.httpStatus === 401 || resp.httpStatus === 403) {
      session = await authenticateCwmsSite(siteCode, true);
      payload = buildCwmsEmployeePayload(worker, session);
      resp = await callSave(session, payload);
    }

    const apiStatus = resp.json?.status;
    const isSaved = resp.ok && (apiStatus === 200 || apiStatus === undefined);

    if (!isSaved) {
      return {
        success: false,
        status: resp.httpStatus || apiStatus || 502,
        apiStatus: apiStatus ?? resp.httpStatus,
        error: resp.json?.message || resp.json?.error || `CWMS rejected employee save (HTTP ${resp.httpStatus}).`,
        payload,
        rawResponse: resp.json
      };
    }

    return {
      success: true,
      status: 200,
      apiStatus: apiStatus ?? 200,
      message: resp.json?.message || 'Employee Record Saved.',
      result: resp.json?.result || null,
      rawResponse: resp.json || { status: apiStatus ?? 200, message: resp.json?.message || 'Employee Record Saved.' },
      payload
    };
  } catch (err) {
    const causeDetail = err?.cause?.message || err?.cause?.code || '';
    const detailMsg = causeDetail ? `${err.message} (${causeDetail})` : err?.message;
    return {
      success: false,
      status: 502,
      apiStatus: 502,
      error: detailMsg || `Failed to connect to CWMS API (${CWMS_BASE_URL}).`
    };
  }
};
