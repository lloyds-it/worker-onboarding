import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (relPath) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

const collectFiles = (dir, ext = '.jsx') => {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
};

test('Design CSS preserves layering tokens, dvh fallbacks, dark-mode errors, and touch targets', () => {
  const css = readSrc('src/index.css');
  assert.match(css, /--z-modal:\s*1100;/);
  assert.match(css, /--z-toast:\s*1300;/);
  assert.match(css, /min-height:\s*100dvh;/);
  assert.match(css, /height:\s*100dvh;/);
  assert.match(css, /max-height:\s*90dvh;/);
  assert.match(css, /\[data-theme="dark"\]\s+\.form-input\.error/);
  assert.match(css, /@media\s*\(pointer:\s*coarse\),\s*\(max-width:\s*1024px\)/);
  assert.match(css, /min-height:\s*44px;/);
  assert.doesNotMatch(css, /\.form-input:focus,\s*\n\.form-select:focus[\s\S]*?outline:\s*none;/);
});

test('ModalDialog primitive enforces accessible dialog attributes, Escape close, and focus trap', () => {
  const dialogSrc = readSrc('src/components/common/ModalDialog.jsx');
  assert.match(dialogSrc, /role="dialog"/);
  assert.match(dialogSrc, /aria-modal="true"/);
  assert.match(dialogSrc, /e\.key === 'Escape'/);
  assert.match(dialogSrc, /e\.key === 'Tab'/);
  assert.match(dialogSrc, /document\.body\.style\.overflow = 'hidden'/);
});

test('Frontend components contain no raw modal overlays or focus-removing inline outlines', () => {
  const jsxFiles = collectFiles(path.resolve(process.cwd(), 'src/components'), '.jsx');
  for (const file of jsxFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file);
    assert.doesNotMatch(src, /className="modal-overlay"/, `Raw modal-overlay found in ${rel}`);
    assert.doesNotMatch(src, /className="candidate-drawer-overlay"/, `Raw drawer overlay found in ${rel}`);
    assert.doesNotMatch(src, /outline:\s*['"]none['"]/, `Focus-removing inline outline found in ${rel}`);
  }
});

test('StageProcessModal awaits stage save completion and WorkerTable uses semantic mobile card buttons', () => {
  const modalSrc = readSrc('src/components/dashboard/StageProcessModal.jsx');
  assert.match(modalSrc, /const handleStageSave = async/);
  assert.match(modalSrc, /await updater\(worker\.id, data\)/);

  const tableSrc = readSrc('src/components/dashboard/WorkerTable.jsx');
  assert.match(tableSrc, /className="mobile-worker-card"/);
  assert.match(tableSrc, /Clear Search &amp; Filters/);

  const ctrSrc = readSrc('src/components/admin/ContractorMaster.jsx');
  assert.doesNotMatch(ctrSrc, /<td[^>]*onClick=/);
});

test('CwmsPushCenter executes sequential one-by-one push and IT stage + backend persist API logs', () => {
  const pushPageSrc = readSrc('src/components/stages/CwmsPushCenter.jsx');
  assert.match(pushPageSrc, /for\s*\(let i = 0; i < orderedTargets\.length; i\+\+\)/);
  assert.match(pushPageSrc, /await pushWorkerToCwms\(target\.id/);
  assert.doesNotMatch(pushPageSrc, /Promise\.all\(/);

  const step4Src = readSrc('src/components/stages/Step4IT.jsx');
  assert.match(step4Src, /fetchCwmsLogs/);
  assert.match(step4Src, /id="cwms-worker-api-history"/);

  const appSrc = readSrc('src/App.jsx');
  assert.match(appSrc, /cwms_push:\s*'cwms-push'/);
  assert.match(appSrc, /stageAllowed\.add\('cwms_push'\)/);

  const serverSrc = readSrc('server/server.js');
  assert.match(serverSrc, /app\.get\('\/api\/cwms\/logs'/);
  assert.match(serverSrc, /cwmsPushLimiter/);
  assert.match(serverSrc, /dbLogCwmsPushResult/);

  const schemaSql = readSrc('database/fabric_schema.sql');
  assert.match(schemaSql, /CREATE TABLE dbo\.CwmsPushLogs/);
  assert.match(schemaSql, /cwmsLastResponseJson/);
});

test('All stage record views include DateFilterBar date range filtering', () => {
  for (const file of [
    'src/components/dashboard/WorkerTable.jsx',
    'src/components/stages/ContractorPortalPage.jsx',
    'src/components/stages/ContractorReviewPage.jsx',
    'src/components/stages/CwmsPushCenter.jsx',
    'src/components/stages/WorkerTransferPage.jsx',
    'src/components/stages/HrPhotoDownloadsPage.jsx',
    'src/components/admin/DepartmentDashboards.jsx'
  ]) {
    const src = readSrc(file);
    assert.match(src, /<DateFilterBar/, `${file} missing DateFilterBar`);
    assert.match(src, /onFromDateChange=/, `${file} DateFilterBar missing onFromDateChange`);
    assert.match(src, /onToDateChange=/, `${file} DateFilterBar missing onToDateChange`);
  }

  const transferSrc = readSrc('src/components/stages/WorkerTransferPage.jsx');
  assert.match(transferSrc, /filterRecordsByDateRange\(\s*allTransferEntries,\s*historyFromDate,\s*historyToDate,\s*tr\s*=>\s*tr\.transferredAt/);

  const hrPhotosSrc = readSrc('src/components/stages/HrPhotoDownloadsPage.jsx');
  assert.match(hrPhotosSrc, /filterWorkersByDateRange\(\s*workers,\s*fromDate,\s*toDate,\s*\{\s*dateBasis\s*\}/);
});

test('Registration submission, BFCache guard, and non-blocking Fabric flush regressions are preserved', () => {
  const fabricSrc = readSrc('server/fabricDb.js');
  assert.doesNotMatch(
    fabricSrc,
    /export const dbGetAllWorkers[\s\S]*?await flushPendingSyncToFabric/,
    'dbGetAllWorkers must never synchronously await flushPendingSyncToFabric'
  );
  assert.match(fabricSrc, /schedulePendingSyncFlush\(/);

  for (const stageFile of [
    'src/components/stages/Step1HR.jsx',
    'src/components/stages/Step2Medical.jsx',
    'src/components/stages/Step3Safety.jsx',
    'src/components/stages/Step4IT.jsx',
    'src/components/stages/Step5Camp.jsx'
  ]) {
    const src = readSrc(stageFile);
    assert.match(src, /useSubmitGuard/, `${stageFile} should guard submit state via useSubmitGuard`);
  }

  const step1Src = readSrc('src/components/stages/Step1HR.jsx');
  assert.match(step1Src, /btn-step1-background-next/, 'Step1HR must offer Start Next Registration escape on slow submits');

  const contractorSrc = readSrc('src/components/stages/ContractorPortalPage.jsx');
  assert.match(contractorSrc, /return saved;/, 'ContractorPortalPage handleCreateSubmit must return saved worker');
  assert.match(contractorSrc, /_pendingLocalSync/, 'ContractorPortalPage must surface pending sync state cleanly');
});

test('ID card prints Category as SKILLED, resolved Division, and Camp Bed No.', () => {
  const idCardSrc = readSrc('src/components/induction/TemporaryGatePassIdCard.jsx');
  assert.match(idCardSrc, /const catDisplay = 'SKILLED';/);
  assert.match(idCardSrc, /Division\s*:/);
  assert.match(idCardSrc, /Bed No\.\s*:/);
});

test('HR Step1 supports optional Aadhaar upload and pre-submit information review alongside Bulk Photos & Worker Transfer views', () => {
  const step1Src = readSrc('src/components/stages/Step1HR.jsx');
  assert.match(step1Src, /AadhaarDocUpload/);
  assert.match(step1Src, /isReviewing/);
  assert.match(step1Src, /btn-confirm-step1/);
  assert.match(step1Src, /btn-step1-review-back/);
  assert.match(step1Src, /SubmittedHrSummary/);
  assert.match(step1Src, /id="worker-working-location"/);
  assert.match(step1Src, /resolveAutoWorkingLocation/);

  const appSrc = readSrc('src/App.jsx');
  assert.match(appSrc, /worker_transfer:\s*'transfer'/);
  assert.match(appSrc, /hr_photos:\s*'hr-photos'/);
  assert.match(appSrc, /stageAllowed\.add\('worker_transfer'\)/);
  assert.match(appSrc, /stageAllowed\.add\('hr_photos'\)/);

  const sidebarSrc = readSrc('src/components/layout/Sidebar.jsx');
  assert.match(sidebarSrc, /'worker_transfer'/);
  assert.match(sidebarSrc, /'hr_photos'/);

  const hseSrc = readSrc('src/components/reports/HseSafetyTrainingSheet.jsx');
  assert.match(hseSrc, /BHQ\/HSE\/TD- 001- Safety Training/);
  assert.match(hseSrc, /HSE INDUCTION \/ TRAINING/);
  assert.match(hseSrc, /HSE_ROWS_PER_SHEET\s*=\s*15/);
  assert.match(hseSrc, /NAME &amp; SIGNATURE OF SAFETY OFFICER/);

  const schemaSql = readSrc('database/fabric_schema.sql');
  assert.match(schemaSql, /CREATE TABLE dbo\.WorkerTransferHistory/);
  assert.match(schemaSql, /aadhaarCardUrl/);
});

test('All portal actions are audited to Fabric SQL and full ledger is viewable without 100-row cap', () => {
  const fabricSrc = readSrc('server/fabricDb.js');
  assert.doesNotMatch(fabricSrc, /SELECT TOP 100 \* FROM dbo\.AuditTrailLogs/);
  assert.match(fabricSrc, /FROM dbo\.AuditTrailLogs ORDER BY timestamp DESC/);
  assert.match(fabricSrc, /flushPendingAuditLogsToFabric/);
  assert.match(fabricSrc, /getAuditLedgerMeta/);

  const serverSrc = readSrc('server/server.js');
  assert.match(serverSrc, /app\.post\('\/api\/auth\/logout'/);
  assert.match(serverSrc, /recordServerAudit/);
  assert.match(serverSrc, /pendingSyncCount/);

  const apiSrc = readSrc('src/services/apiService.js');
  assert.match(apiSrc, /export const apiLogout/);
  assert.match(apiSrc, /export const apiGetAuditLogsWithMeta/);

  const authSrc = readSrc('src/context/AuthContext.jsx');
  assert.match(authSrc, /apiLogout\(\)/);
  assert.match(authSrc, /apiLogAudit\(auditPayload\)/);

  const viewerSrc = readSrc('src/components/admin/AuditLogViewer.jsx');
  assert.match(viewerSrc, /apiGetAuditLogsWithMeta/);
  assert.match(viewerSrc, /<DateFilterBar/);
  assert.match(viewerSrc, /onFromDateChange/);
  assert.match(viewerSrc, /onToDateChange/);
  assert.match(viewerSrc, /exportAoaToExcelFile/);
  assert.match(viewerSrc, /Performed By/);
  assert.match(viewerSrc, /Fabric SQL Ledger/);
});

test('Employee ID search works globally in Header and across Pipeline, Induction Sheet, Dept Dashboards, and pickers', () => {
  const headerSrc = readSrc('src/components/layout/Header.jsx');
  assert.match(headerSrc, /id="worker-quick-search-results"/);
  assert.match(headerSrc, /searchAndRankWorkers/);
  assert.match(headerSrc, /getMatchedPreviousEmployeeId/);

  const tableSrc = readSrc('src/components/dashboard/WorkerTable.jsx');
  assert.match(tableSrc, /doesWorkerMatchEmployeeId/);
  assert.match(tableSrc, /doesWorkerMatchSearch/);
  assert.match(tableSrc, /isCrossTabSearchFallback/);

  const deptSrc = readSrc('src/components/admin/DepartmentDashboards.jsx');
  assert.match(deptSrc, /id="dept-dashboard-empid-search"/);
  assert.match(deptSrc, /searchAndRankWorkers/);

  const inductionSrc = readSrc('src/components/induction/PrintableInductionDoc.jsx');
  assert.match(inductionSrc, /id="worker-picker-induction"/);
  assert.match(inductionSrc, /buildWorkerSearchKeywords/);

  const selectSrc = readSrc('src/components/common/SearchableSelect.jsx');
  assert.match(selectSrc, /data-keywords/);

  const auditViewerSrc = readSrc('src/components/admin/AuditLogViewer.jsx');
  assert.match(auditViewerSrc, /id="audit-empid-search"/);
  assert.match(auditViewerSrc, /getWorkerEmployeeIds/);
  assert.match(auditViewerSrc, /getLogEmployeeMeta/);

  const serverSrc = readSrc('server/server.js');
  const driveIdx = serverSrc.indexOf('/api/admin/drive-sync/status');
  const catchAllIdx = serverSrc.indexOf("error: 'Endpoint not found'");
  assert.ok(driveIdx > 0 && catchAllIdx > driveIdx, 'Drive sync status endpoint must be registered before SPA 404 handler');
  assert.match(serverSrc, /\/api\/admin\/drive-sync\/oauth\/url/);
  assert.match(serverSrc, /\/api\/admin\/drive-sync\/oauth\/callback/);
  assert.match(serverSrc, /\/api\/admin\/drive-sync\/oauth\/exchange/);

  const adminSrc = readSrc('src/components/admin/AdminDashboard.jsx');
  assert.match(adminSrc, /id="admin-google-drive-sync-card"/);
  assert.match(adminSrc, /apiGetDriveOAuthUrl/);
});

test('CWMS Stage is consolidated into HR (Dept + Skilled Category) -> Safety auto-push -> IT Re-Push & Logs', () => {
  const step1Src = readSrc('src/components/stages/Step1HR.jsx');
  assert.match(step1Src, /id="hr-cwms-dept"/);
  assert.match(step1Src, /id="hr-cwms-category"/);
  assert.match(step1Src, /resolveCwmsDeptFromContractor/);
  assert.match(step1Src, /resolveCwmsCategorySkilled/);
  assert.ok(
    step1Src.indexOf('id="worker-form-language"') < step1Src.indexOf('id="hr-cwms-dept"') &&
    step1Src.indexOf('id="hr-cwms-dept"') < step1Src.indexOf('id="hr-cwms-category"'),
    'Department and Category must appear after Worker Form Language in HR Step 1'
  );

  const summarySrc = readSrc('src/components/stages/SubmittedHrSummary.jsx');
  assert.match(summarySrc, /CWMS Department/);
  assert.match(summarySrc, /CWMS Category/);

  const modalSrc = readSrc('src/components/dashboard/StageProcessModal.jsx');
  assert.doesNotMatch(modalSrc, /Step4CWMS/);
  assert.doesNotMatch(modalSrc, /4\. CWMS Data/);

  const dedicatedSrc = readSrc('src/components/stages/DedicatedStageProcessPage.jsx');
  assert.doesNotMatch(dedicatedSrc, /Step4CWMS/);
  assert.doesNotMatch(dedicatedSrc, /Step 4: CWMS Data/);

  const pipelineSrc = readSrc('src/components/dashboard/PipelineOverview.jsx');
  assert.doesNotMatch(pipelineSrc, /4\. CWMS Data/);
  assert.match(pipelineSrc, /5-Stage Sequential Pipeline Tracker/);

  const overrideSrc = readSrc('src/components/admin/AdminOverrideModal.jsx');
  assert.doesNotMatch(overrideSrc, /Step 4: CWMS Data Entry/);

  const step4ItSrc = readSrc('src/components/stages/Step4IT.jsx');
  assert.match(step4ItSrc, /cwmsSyncStatus === 'FAILED'/);
  assert.match(step4ItSrc, /Re-Push to CWMS API/);

  const serverSrc = readSrc('server/server.js');
  assert.match(serverSrc, /export const executeAndPersistCwmsPush/);
  assert.match(serverSrc, /batchId:\s*'SAFETY_AUTO'/);
  assert.match(serverSrc, /app\.post\('\/api\/workers\/:id\/push-cwms',\s*authenticateToken,\s*requireRole\(\['IT'\]\)/);
  const safetyRouteIdx = serverSrc.indexOf("app.patch('/api/workers/:id/safety'");
  const safetyResIdx = serverSrc.indexOf('queued: true', safetyRouteIdx);
  const safetyBgIdx = serverSrc.indexOf("batchId: 'SAFETY_AUTO'", safetyRouteIdx);
  assert.ok(
    safetyRouteIdx > 0 && safetyResIdx > safetyRouteIdx && safetyBgIdx > safetyResIdx,
    'PATCH /api/workers/:id/safety must respond immediately and execute CWMS API push in background'
  );

  const workerTableSrc = readSrc('src/components/dashboard/WorkerTable.jsx');
  assert.match(workerTableSrc, /currentRole === ROLES\.IT && \(\s*<button\s+id=\{`btn-push-cwms-row-/);
  assert.doesNotMatch(workerTableSrc, /completed by your stage/);
  assert.match(workerTableSrc, /viewPendingCount/);

  const overviewSrc = readSrc('src/components/dashboard/PipelineOverview.jsx');
  assert.match(overviewSrc, /filterWorkersByDateRange/);
  assert.match(overviewSrc, /pipelineFromDate/);

  const stageKpiSrc = readSrc('src/components/dashboard/StageKPICards.jsx');
  assert.match(stageKpiSrc, /filterWorkersByDateRange/);
  assert.match(stageKpiSrc, /pipelineFromDate/);

  const ctxSrc = readSrc('src/context/WorkerContext.jsx');
  assert.match(ctxSrc, /pipelineFromDate/);

  const pushCenterSrc = readSrc('src/components/stages/CwmsPushCenter.jsx');
  assert.match(pushCenterSrc, /const isITRole = currentRole === ROLES\.IT;/);
  assert.match(step4ItSrc, /const isITRole = currentRole === ROLES\.IT;/);
});

test('HR registration pipeline uses non-blocking chunked persistence, fast lock release, and startup outbox auto-flush', () => {
  const fabricSrc = readSrc('server/fabricDb.js');
  assert.match(fabricSrc, /writeLargeJsonArrayChunked/);
  assert.match(fabricSrc, /export const dbGetWorkersSnapshot/);
  assert.match(fabricSrc, /fastReturnTimeoutMs = 0/);

  const serverSrc = readSrc('server/server.js');
  const postIdx = serverSrc.indexOf("app.post('/api/workers'");
  const reserveIdx = serverSrc.indexOf('dbReserveWorkerHR(', postIdx);
  const persistIdx = serverSrc.indexOf('dbRegisterWorkerHR(', postIdx);
  assert.ok(
    postIdx > 0 && reserveIdx > postIdx && persistIdx > reserveIdx,
    'POST /api/workers must reserve ID inside fast lock before executing Fabric write outside lock'
  );
  assert.match(serverSrc, /fastReturnTimeoutMs:\s*6000/);

  const ctxSrc = readSrc('src/context/WorkerContext.jsx');
  assert.match(ctxSrc, /initialOutboxFlushedRef\.current = true;\s*\n\s*void flushPendingOutbox\(\{ manual: true \}\)/);
  assert.match(ctxSrc, /isOutboxItemRelevantToRole/);
});
