-- ============================================================================
-- MICROSOFT FABRIC SQL DATABASE DDL SCRIPT
-- Project: Lloyds Metals & Energy / Lloyds Infra - Worker Onboarding System
-- Engine: Microsoft Fabric Transactional SQL Database (Standard PRIMARY KEY)
-- ============================================================================

-- 1. Workers Master Table
IF OBJECT_ID('dbo.WorkersMaster', 'U') IS NULL
CREATE TABLE dbo.WorkersMaster (
    id VARCHAR(50) NOT NULL PRIMARY KEY,
    assignedWorkerId VARCHAR(50) NULL,
    stage INT NOT NULL,
    status VARCHAR(50) NOT NULL,
    fullName VARCHAR(200) NOT NULL,
    contractorName VARCHAR(200) NULL,
    trade VARCHAR(100) NULL,
    mobileNumber VARCHAR(20) NULL,
    createdAt VARCHAR(50) NULL,
    updatedAt VARCHAR(50) NULL,
    completedAt VARCHAR(50) NULL
);

-- 2. Worker HR Intake & CWMS Staging (Step 1 / Step 4 Fields)
IF OBJECT_ID('dbo.WorkerHRData', 'U') IS NULL
CREATE TABLE dbo.WorkerHRData (
    workerId VARCHAR(50) NOT NULL PRIMARY KEY,
    fullName VARCHAR(200) NOT NULL,
    fatherHusbandName VARCHAR(200) NULL,
    dob VARCHAR(50) NULL,
    age INT NULL,
    gender VARCHAR(10) NULL,
    mobileNumber VARCHAR(20) NULL,
    idProofType VARCHAR(100) NULL,
    idProofRef VARCHAR(100) NULL,
    contractorName VARCHAR(200) NULL,
    contractorCode VARCHAR(50) NULL,
    locationCode VARCHAR(20) NULL,
    locationName VARCHAR(200) NULL,
    contractorLicense VARCHAR(100) NULL,
    trade VARCHAR(100) NULL,
    address VARCHAR(500) NULL,
    workingLocation VARCHAR(250) NULL,
    activity VARCHAR(200) NULL,
    emergencyPerson VARCHAR(200) NULL,
    emergencyRelationship VARCHAR(100) NULL,
    emergencyMobile VARCHAR(20) NULL,
    photo VARCHAR(MAX) NULL,
    aadhaarCardUrl VARCHAR(MAX) NULL,
    aadhaarCardName VARCHAR(200) NULL,
    tokenNumber VARCHAR(50) NULL,
    formLanguage VARCHAR(30) NULL,
    declarationAccepted BIT NULL,
    submittedByRole VARCHAR(30) NULL,
    submittedBy VARCHAR(200) NULL,
    submittedByEmail VARCHAR(200) NULL,
    submittedAt VARCHAR(50) NULL,
    hrReviewedBy VARCHAR(200) NULL,
    hrReviewedAt VARCHAR(50) NULL,
    cwmsSite VARCHAR(20) NULL,
    deptCode VARCHAR(30) NULL,
    designationCode VARCHAR(30) NULL,
    areaCode VARCHAR(30) NULL,
    categoryCode VARCHAR(30) NULL,
    divisionCode VARCHAR(30) NULL,
    esicNo VARCHAR(50) NULL,
    uanNo VARCHAR(50) NULL,
    functionCode VARCHAR(50) NULL,
    leaveGroup VARCHAR(50) NULL,
    emailId VARCHAR(200) NULL,
    cwmsEnteredBy VARCHAR(200) NULL,
    cwmsEnteredAt VARCHAR(50) NULL,
    registeredAt VARCHAR(50) NULL
);

-- 3. Worker Medical Fitness & Follow-Up (Step 2)
IF OBJECT_ID('dbo.WorkerMedicalVitals', 'U') IS NULL
CREATE TABLE dbo.WorkerMedicalVitals (
    workerId VARCHAR(50) NOT NULL PRIMARY KEY,
    bloodGroup VARCHAR(20) NULL,
    heightCm INT NULL,
    weightKg INT NULL,
    bmi VARCHAR(20) NULL,
    bmiCategory VARCHAR(50) NULL,
    bpSystolic INT NULL,
    bpDiastolic INT NULL,
    spo2 INT NULL,
    pulseRate INT NULL,
    respirationRate INT NULL,
    rbs INT NULL,
    alcoholTest VARCHAR(20) NULL,
    visionTest VARCHAR(50) NULL,
    hearingTest VARCHAR(50) NULL,
    vertigoTest VARCHAR(50) NULL,
    existingIllness VARCHAR(500) NULL,
    fitnessStatus VARCHAR(50) NULL,
    examinerName VARCHAR(200) NULL,
    remarks VARCHAR(1000) NULL,
    followUpDays INT NULL,
    followUpDate VARCHAR(50) NULL,
    followUpNotified BIT NULL,
    medicalHistoryJson VARCHAR(MAX) NULL,
    examinedAt VARCHAR(50) NULL
);

-- 4. Worker EHS Safety Induction (Step 3)
IF OBJECT_ID('dbo.WorkerSafetyInduction', 'U') IS NULL
CREATE TABLE dbo.WorkerSafetyInduction (
    workerId VARCHAR(50) NOT NULL PRIMARY KEY,
    briefingDone BIT NULL,
    topicsCovered VARCHAR(2000) NULL,
    ppeIssued VARCHAR(2000) NULL,
    ppeNotes VARCHAR(500) NULL,
    safetyOfficerName VARCHAR(200) NULL,
    safetyDate VARCHAR(50) NULL,
    inductedAt VARCHAR(50) NULL
);

-- 5. Worker IT Biometrics & CWMS Sync (Step 5)
IF OBJECT_ID('dbo.WorkerITBiometrics', 'U') IS NULL
CREATE TABLE dbo.WorkerITBiometrics (
    workerId VARCHAR(50) NOT NULL PRIMARY KEY,
    assignedWorkerId VARCHAR(50) NULL,
    faceBiometricRegistered BIT NULL,
    cwmsRegistered BIT NULL,
    campusMasterUploaded BIT NULL,
    undertakingAccepted BIT NULL,
    itAdminSignature VARCHAR(200) NULL,
    itDate VARCHAR(50) NULL,
    cwmsSyncStatus VARCHAR(30) NULL,
    cwmsSyncedAt VARCHAR(50) NULL,
    cwmsLastMessage VARCHAR(500) NULL,
    cwmsLastResponseJson VARCHAR(MAX) NULL,
    enrolledAt VARCHAR(50) NULL
);

-- 6. Worker Camp Accommodation & Gate Pass (Step 6)
IF OBJECT_ID('dbo.WorkerCampAllocation', 'U') IS NULL
CREATE TABLE dbo.WorkerCampAllocation (
    workerId VARCHAR(50) NOT NULL PRIMARY KEY,
    campName VARCHAR(100) NULL,
    blockNo VARCHAR(50) NULL,
    roomNo VARCHAR(50) NULL,
    bedNo VARCHAR(50) NULL,
    gatePassActive BIT NULL,
    allocatedBy VARCHAR(200) NULL,
    allocationDate VARCHAR(50) NULL,
    contractorSupervisor VARCHAR(200) NULL,
    supervisorMobile VARCHAR(30) NULL,
    allocatedAt VARCHAR(50) NULL
);

-- 7. Compliance Audit Trail Logs
IF OBJECT_ID('dbo.AuditTrailLogs', 'U') IS NULL
CREATE TABLE dbo.AuditTrailLogs (
    logId VARCHAR(50) NOT NULL PRIMARY KEY,
    role VARCHAR(50) NULL,
    action VARCHAR(100) NULL,
    workerId VARCHAR(50) NULL,
    workerName VARCHAR(200) NULL,
    details VARCHAR(2000) NULL,
    userId VARCHAR(50) NULL,
    userEmail VARCHAR(200) NULL,
    ipAddress VARCHAR(60) NULL,
    timestamp VARCHAR(50) NULL
);

-- 8. Staff Users & RBAC Accounts
IF OBJECT_ID('dbo.SystemUsers', 'U') IS NULL
CREATE TABLE dbo.SystemUsers (
    id VARCHAR(50) NOT NULL PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    email VARCHAR(200) NOT NULL,
    role VARCHAR(50) NOT NULL,
    designation VARCHAR(200) NULL,
    department VARCHAR(200) NULL,
    status VARCHAR(20) NULL,
    aliasesJson VARCHAR(1000) NULL,
    passwordHash VARCHAR(255) NULL,
    locationCode VARCHAR(20) NULL,
    permissionsJson VARCHAR(1000) NULL,
    receiveEmails BIT NULL,
    signature VARCHAR(MAX) NULL,
    createdAt VARCHAR(50) NULL,
    updatedAt VARCHAR(50) NULL,
    passwordUpdatedAt VARCHAR(50) NULL,
    signatureUpdatedAt VARCHAR(50) NULL
);

-- 9. Contractors Master Register
IF OBJECT_ID('dbo.ContractorsMaster', 'U') IS NULL
CREATE TABLE dbo.ContractorsMaster (
    id VARCHAR(50) NOT NULL PRIMARY KEY,
    contractorCode VARCHAR(50) NULL,
    locationCode VARCHAR(20) NULL,
    locationName VARCHAR(200) NULL,
    companyName VARCHAR(200) NOT NULL,
    licenseNo VARCHAR(100) NULL,
    department VARCHAR(100) NULL,
    contactPerson VARCHAR(200) NULL,
    contactMobile VARCHAR(30) NULL,
    email VARCHAR(200) NULL,
    address VARCHAR(500) NULL,
    registrationNo VARCHAR(100) NULL,
    labourLicenseNo VARCHAR(100) NULL,
    pfCode VARCHAR(100) NULL,
    esicCode VARCHAR(100) NULL,
    gstNo VARCHAR(50) NULL,
    panNo VARCHAR(50) NULL,
    validFrom VARCHAR(50) NULL,
    validUpto VARCHAR(50) NULL,
    status VARCHAR(30) NOT NULL,
    createdAt VARCHAR(50) NULL
);

-- 10. Plant / Site Locations Master
IF OBJECT_ID('dbo.LocationsMaster', 'U') IS NULL
CREATE TABLE dbo.LocationsMaster (
    id VARCHAR(50) NOT NULL PRIMARY KEY,
    locationCode VARCHAR(20) NOT NULL,
    locationName VARCHAR(200) NOT NULL,
    status VARCHAR(30) NOT NULL,
    createdAt VARCHAR(50) NULL
);

-- 11. Configurable Stage Dropdown & Facility Masters
IF OBJECT_ID('dbo.DropdownMastersConfig', 'U') IS NULL
CREATE TABLE dbo.DropdownMastersConfig (
    masterKey VARCHAR(80) NOT NULL PRIMARY KEY,
    configJson VARCHAR(MAX) NOT NULL,
    updatedAt VARCHAR(50) NULL
);

-- 12. Normalized Camp Facilities Summary
IF OBJECT_ID('dbo.CampFacilities', 'U') IS NULL
CREATE TABLE dbo.CampFacilities (
    campName VARCHAR(120) NOT NULL PRIMARY KEY,
    blockCount INT NOT NULL,
    roomCount INT NOT NULL,
    totalCapacity INT NOT NULL,
    updatedAt VARCHAR(50) NULL
);

-- 13. Normalized Camp Rooms & Bed Capacities
IF OBJECT_ID('dbo.CampRoomsMaster', 'U') IS NULL
CREATE TABLE dbo.CampRoomsMaster (
    id VARCHAR(160) NOT NULL PRIMARY KEY,
    campName VARCHAR(120) NOT NULL,
    blockNo VARCHAR(50) NOT NULL,
    roomNo VARCHAR(50) NOT NULL,
    bedQty VARCHAR(50) NULL,
    capacity INT NOT NULL,
    updatedAt VARCHAR(50) NULL
);

-- 14. Persistent Application Config Store (User Configs, Daily Report Config)
IF OBJECT_ID('dbo.AppConfigStore', 'U') IS NULL
CREATE TABLE dbo.AppConfigStore (
    configKey VARCHAR(100) NOT NULL PRIMARY KEY,
    configJson VARCHAR(MAX) NOT NULL,
    updatedAt VARCHAR(50) NULL
);

-- 15. Email Notification & EOD Dispatch Audit Logs
IF OBJECT_ID('dbo.EmailNotificationLogs', 'U') IS NULL
CREATE TABLE dbo.EmailNotificationLogs (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    timestamp VARCHAR(50) NULL,
    transitionKey VARCHAR(80) NULL,
    workerId VARCHAR(50) NULL,
    assignedWorkerId VARCHAR(50) NULL,
    workerName VARCHAR(200) NULL,
    nextRolesJson VARCHAR(300) NULL,
    recipientsJson VARCHAR(2000) NULL,
    ccRecipientsJson VARCHAR(2000) NULL,
    subject VARCHAR(500) NULL,
    status VARCHAR(40) NULL,
    messageId VARCHAR(200) NULL,
    error VARCHAR(1000) NULL
);

-- 16. CWMS AtTrackPlusAPI Push Result Logs (Single & Sequential Batch Queue)
IF OBJECT_ID('dbo.CwmsPushLogs', 'U') IS NULL
CREATE TABLE dbo.CwmsPushLogs (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    timestamp VARCHAR(50) NOT NULL,
    batchId VARCHAR(80) NULL,
    workerId VARCHAR(50) NOT NULL,
    assignedWorkerId VARCHAR(50) NULL,
    workerName VARCHAR(200) NULL,
    contractorName VARCHAR(200) NULL,
    contractorCode VARCHAR(50) NULL,
    siteCode VARCHAR(20) NULL,
    deptCode VARCHAR(30) NULL,
    divisionCode VARCHAR(30) NULL,
    designationCode VARCHAR(30) NULL,
    categoryCode VARCHAR(30) NULL,
    status VARCHAR(30) NOT NULL,
    apiStatus INT NULL,
    message VARCHAR(1000) NULL,
    rawResponseJson VARCHAR(MAX) NULL,
    pushedBy VARCHAR(200) NULL,
    pushedByEmail VARCHAR(200) NULL,
    pushedByRole VARCHAR(30) NULL
);

-- 17. Worker Contractor Transfer History Audit Table
IF OBJECT_ID('dbo.WorkerTransferHistory', 'U') IS NULL
CREATE TABLE dbo.WorkerTransferHistory (
    transferId VARCHAR(80) NOT NULL PRIMARY KEY,
    workerId VARCHAR(50) NOT NULL,
    previousEmployeeId VARCHAR(50) NULL,
    newEmployeeId VARCHAR(50) NULL,
    previousContractorCode VARCHAR(50) NULL,
    previousContractorName VARCHAR(200) NULL,
    previousContractorLicense VARCHAR(100) NULL,
    previousLocationCode VARCHAR(20) NULL,
    previousLocationName VARCHAR(200) NULL,
    previousWorkingLocation VARCHAR(250) NULL,
    previousDivisionCode VARCHAR(30) NULL,
    previousCwmsSite VARCHAR(20) NULL,
    newContractorCode VARCHAR(50) NULL,
    newContractorName VARCHAR(200) NULL,
    newContractorLicense VARCHAR(100) NULL,
    newLocationCode VARCHAR(20) NULL,
    newLocationName VARCHAR(200) NULL,
    newWorkingLocation VARCHAR(250) NULL,
    newDivisionCode VARCHAR(30) NULL,
    newCwmsSite VARCHAR(20) NULL,
    carriedForwardStage INT NULL,
    carriedForwardStatus VARCHAR(50) NULL,
    retainedRecordsJson VARCHAR(1000) NULL,
    changesJson VARCHAR(MAX) NULL,
    reason VARCHAR(500) NULL,
    remarks VARCHAR(1000) NULL,
    transferredBy VARCHAR(200) NULL,
    transferredByEmail VARCHAR(200) NULL,
    transferredByRole VARCHAR(30) NULL,
    transferredAt VARCHAR(50) NOT NULL
);
