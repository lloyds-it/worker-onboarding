-- ============================================================================
-- MICROSOFT FABRIC SQL DATABASE / DATA WAREHOUSE DDL SCRIPT
-- Project: Lloyds Metals & Energy / Lloyds Infra - Worker Onboarding System
-- Server: 2xv4ddeoefeuhhgixzuzuy3udm-27j34hcgadaudjerknvakpsfle.database.fabric.microsoft.com
-- Database: Worker_onboarding-44af8b36-2300-4f9e-a591-53248d3d454e
-- Compliance: Microsoft Fabric T-SQL Engine (NONCLUSTERED NOT ENFORCED)
-- ============================================================================

-- 1. Create Workers Master Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'WorkersMaster' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.WorkersMaster (
        id VARCHAR(50) NOT NULL,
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
    ALTER TABLE dbo.WorkersMaster ADD CONSTRAINT PK_WorkersMaster PRIMARY KEY NONCLUSTERED (id) NOT ENFORCED;
END;

-- 2. Create Worker HR Intake (Step 1)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'WorkerHRData' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.WorkerHRData (
        workerId VARCHAR(50) NOT NULL,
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
    ALTER TABLE dbo.WorkerHRData ADD CONSTRAINT PK_WorkerHRData PRIMARY KEY NONCLUSTERED (workerId) NOT ENFORCED;
END;

-- 3. Create Worker Medical Fitness (Step 2)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'WorkerMedicalVitals' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.WorkerMedicalVitals (
        workerId VARCHAR(50) NOT NULL,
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
    ALTER TABLE dbo.WorkerMedicalVitals ADD CONSTRAINT PK_WorkerMedicalVitals PRIMARY KEY NONCLUSTERED (workerId) NOT ENFORCED;
END;

-- 4. Create Worker Safety Induction (Step 3)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'WorkerSafetyInduction' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.WorkerSafetyInduction (
        workerId VARCHAR(50) NOT NULL,
        briefingDone BIT NULL,
        topicsCovered VARCHAR(2000) NULL,
        ppeIssued VARCHAR(2000) NULL,
        ppeNotes VARCHAR(500) NULL,
        safetyOfficerName VARCHAR(200) NULL,
        safetyDate VARCHAR(50) NULL,
        inductedAt VARCHAR(50) NULL
    );
    ALTER TABLE dbo.WorkerSafetyInduction ADD CONSTRAINT PK_WorkerSafetyInduction PRIMARY KEY NONCLUSTERED (workerId) NOT ENFORCED;
END;

-- 5. Create Worker IT Biometrics (Step 4)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'WorkerITBiometrics' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.WorkerITBiometrics (
        workerId VARCHAR(50) NOT NULL,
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
        enrolledAt VARCHAR(50) NULL
    );
    ALTER TABLE dbo.WorkerITBiometrics ADD CONSTRAINT PK_WorkerITBiometrics PRIMARY KEY NONCLUSTERED (workerId) NOT ENFORCED;
END;

-- 6. Create Worker Camp Accommodation (Step 5)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'WorkerCampAllocation' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.WorkerCampAllocation (
        workerId VARCHAR(50) NOT NULL,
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
    ALTER TABLE dbo.WorkerCampAllocation ADD CONSTRAINT PK_WorkerCampAllocation PRIMARY KEY NONCLUSTERED (workerId) NOT ENFORCED;
END;

-- 7. Create Audit Trail Log Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AuditTrailLogs' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.AuditTrailLogs (
        logId VARCHAR(50) NOT NULL,
        role VARCHAR(50) NOT NULL,
        action VARCHAR(100) NOT NULL,
        workerId VARCHAR(50) NULL,
        workerName VARCHAR(200) NULL,
        details VARCHAR(2000) NULL,
        timestamp VARCHAR(50) NULL
    );
    ALTER TABLE dbo.AuditTrailLogs ADD CONSTRAINT PK_AuditTrailLogs PRIMARY KEY NONCLUSTERED (logId) NOT ENFORCED;
END;

-- 8. Create System Users Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SystemUsers' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.SystemUsers (
        id VARCHAR(50) NOT NULL,
        name VARCHAR(200) NOT NULL,
        email VARCHAR(200) NOT NULL,
        role VARCHAR(50) NOT NULL,
        designation VARCHAR(200) NULL,
        department VARCHAR(200) NULL,
        status VARCHAR(20) NOT NULL
    );
    ALTER TABLE dbo.SystemUsers ADD CONSTRAINT PK_SystemUsers PRIMARY KEY NONCLUSTERED (id) NOT ENFORCED;
END;

-- Seed Sole Default Administrative Staff Credential (hmk@lloyds.in)
IF NOT EXISTS (SELECT 1 FROM dbo.SystemUsers WHERE id = 'USR-ADMIN-01')
BEGIN
    INSERT INTO dbo.SystemUsers (id, name, email, role, designation, department, status) VALUES
    ('USR-ADMIN-01', 'Kolli Hemanth', 'hmk@lloyds.in', 'ADMIN', 'Site Administrator & Chief Director', 'Site Administration & Master Control', 'ACTIVE');
END;

-- 9. Create Contractors Master Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ContractorsMaster' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.ContractorsMaster (
        id VARCHAR(50) NOT NULL,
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
    ALTER TABLE dbo.ContractorsMaster ADD CONSTRAINT PK_ContractorsMaster PRIMARY KEY NONCLUSTERED (id) NOT ENFORCED;
END;

-- 10. Create Locations Master Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'LocationsMaster' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.LocationsMaster (
        id VARCHAR(50) NOT NULL,
        locationCode VARCHAR(20) NOT NULL,
        locationName VARCHAR(200) NOT NULL,
        status VARCHAR(30) NOT NULL,
        createdAt VARCHAR(50) NULL
    );
    ALTER TABLE dbo.LocationsMaster ADD CONSTRAINT PK_LocationsMaster PRIMARY KEY NONCLUSTERED (id) NOT ENFORCED;
END;

-- 11. Create Configurable Stage Dropdown Masters Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'DropdownMastersConfig' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.DropdownMastersConfig (
        masterKey VARCHAR(80) NOT NULL,
        configJson VARCHAR(MAX) NOT NULL,
        updatedAt VARCHAR(50) NULL
    );
    ALTER TABLE dbo.DropdownMastersConfig ADD CONSTRAINT PK_DropdownMastersConfig PRIMARY KEY NONCLUSTERED (masterKey) NOT ENFORCED;
END;
