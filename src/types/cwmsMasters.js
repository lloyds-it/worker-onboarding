// CWMS (AtTrackPlusAPI) Masters Configuration

export const CWMS_SITES = [
  { value: '5500', label: 'Hedri Plant (5500)' },
  { value: '2207', label: 'Aldandi Site (2207)' },
  { value: '2050', label: 'Mallampahadi (2050)' }
];

export const CWMS_AREA_CODES = [
  { value: '601', label: '601 — Default Plant Area' }
];

export const CWMS_CATEGORIES = [
  // Site 2050
  { site: '2050', value: '901', label: 'Skilled' },
  { site: '2050', value: '902', label: 'Semi-Skilled' },
  { site: '2050', value: '903', label: 'Unskilled' },
  // Site 5500
  { site: '5500', value: '601', label: 'Skilled' },
  { site: '5500', value: '602', label: 'Semi-Skilled' },
  { site: '5500', value: '603', label: 'Unskilled' },
  // Site 2207
  { site: '2207', value: '701', label: 'Skilled' },
  { site: '2207', value: '702', label: 'Semi-Skilled' },
  { site: '2207', value: '703', label: 'Unskilled' }
];

export const CWMS_DEPTS = [
  // Site 2050
  { site: '2050', value: '901', label: 'civil' },
  { site: '2050', value: '902', label: 'Electrical' },
  { site: '2050', value: '903', label: 'MECHANICAL' },
  { site: '2050', value: '904', label: 'Supply Manpower' },
  { site: '2050', value: '905', label: 'Fabrication & Erection' },
  { site: '2050', value: '907', label: 'CAMP' },
  { site: '2050', value: '908', label: 'HOUSE KEEPING' },
  { site: '2050', value: '909', label: 'EQUIPMENT SUPPLIER' },
  { site: '2050', value: '910', label: 'TECHNICAL' },
  { site: '2050', value: '911', label: 'WATER PIPELINE' },
  { site: '2050', value: '912', label: 'SAFETY' },
  { site: '2050', value: '913', label: 'PAINTING' },

  // Site 5500
  { site: '5500', value: '601', label: 'civil' },
  { site: '5500', value: '602', label: 'Electrical' },
  { site: '5500', value: '603', label: 'MECHANICAL' },
  { site: '5500', value: '604', label: 'Supply Manpower' },
  { site: '5500', value: '605', label: 'Fabrication & Erection' },
  { site: '5500', value: '607', label: 'CAMP' },
  { site: '5500', value: '608', label: 'HOUSE KEEPING' },
  { site: '5500', value: '609', label: 'EQUIPMENT SUPPLIER' },
  { site: '5500', value: '610', label: 'WATER PIPELINE' },
  { site: '5500', value: '611', label: 'TECHNICAL' },
  { site: '5500', value: '612', label: 'SAFETY' },
  { site: '5500', value: '613', label: 'PAINTING' },
  { site: '5500', value: '614', label: 'CPP O/M' },
  { site: '5500', value: '615', label: 'DRI O/M' },
  { site: '5500', value: '616', label: 'ENVIRONMENT' },
  { site: '5500', value: '617', label: 'STORE' },
  { site: '5500', value: '618', label: 'BRICKS' },
  { site: '5500', value: '619', label: 'CANTEEN' },
  { site: '5500', value: '620', label: 'VISITOR' },
  { site: '5500', value: '621', label: 'DRI FABRICATION & ERECTION' },
  { site: '5500', value: '622', label: 'TIME OFFICE' },
  { site: '5500', value: '623', label: 'Bolt Fixing' },
  { site: '5500', value: '624', label: 'Refractory' },
  { site: '5500', value: '625', label: 'Human Resource' },
  { site: '5500', value: '626', label: 'Transport' },
  { site: '5500', value: '627', label: 'Logistics' },
  { site: '5500', value: '628', label: 'IT' },
  { site: '5500', value: '629', label: 'FABRICATION' },
  { site: '5500', value: '630', label: 'ERECTION' },
  { site: '5500', value: '631', label: 'Admin - Camp' },
  { site: '5500', value: '632', label: 'HEMM' },
  { site: '5500', value: '633', label: 'Pellet Plant 1' },
  { site: '5500', value: '634', label: 'Pellet Plant 2' },
  { site: '5500', value: '635', label: 'BHQ Fabrication Yard' },

  // Site 2207
  { site: '2207', value: '701', label: 'civil' },
  { site: '2207', value: '702', label: 'Electrical' },
  { site: '2207', value: '703', label: 'MECHANICAL' },
  { site: '2207', value: '704', label: 'Supply Manpower' },
  { site: '2207', value: '705', label: 'Fabrication & Erection' },
  { site: '2207', value: '707', label: 'CAMP' },
  { site: '2207', value: '708', label: 'HOUSE KEEPING' },
  { site: '2207', value: '709', label: 'EQUIPMENT SUPPLIER' },
  { site: '2207', value: '710', label: 'WATER PIPELINE' },
  { site: '2207', value: '711', label: 'TECHNICAL' },
  { site: '2207', value: '712', label: 'SAFETY' },
  { site: '2207', value: '713', label: 'PAINTING' },
  { site: '2207', value: '714', label: 'CPP O/M' },
  { site: '2207', value: '715', label: 'DRI O/M' },
  { site: '2207', value: '716', label: 'ENVIRONMENT' },
  { site: '2207', value: '717', label: 'STORE' },
  { site: '2207', value: '718', label: 'BRICKS' },
  { site: '2207', value: '719', label: 'CANTEEN' },
  { site: '2207', value: '720', label: 'VISITOR' },
  { site: '2207', value: '721', label: 'DRI FABRICATION & ERECTION' },
  { site: '2207', value: '722', label: 'TIME OFFICE' },
  { site: '2207', value: '723', label: 'Bolt Fixing' },
  { site: '2207', value: '724', label: 'Refractory' },
  { site: '2207', value: '725', label: 'Human Resource' },
  { site: '2207', value: '726', label: 'Transport' },
  { site: '2207', value: '727', label: 'Logistics' },
  { site: '2207', value: '728', label: 'IT' },
  { site: '2207', value: '729', label: 'FABRICATION' },
  { site: '2207', value: '730', label: 'ERECTION' },
  { site: '2207', value: '731', label: 'Admin - Camp' },
  { site: '2207', value: '732', label: 'HEMM' },
  { site: '2207', value: '733', label: 'Pellet Plant 1' },
  { site: '2207', value: '734', label: 'Pellet Plant 2' },
  { site: '2207', value: '735', label: 'BHQ Fabrication Yard' },
  { site: '2207', value: '736', label: 'SLURRY PIPELINE' }
];

export const CWMS_DIVISIONS = [
  { value: '101', label: 'Plant' },
  { value: '102', label: 'CAMP' },
  { value: '103', label: 'IOGU' },
  { value: '105', label: 'GURUPALLI' },
  { value: '106', label: 'EQUIPMENT SUPPLIER' },
  { value: '107', label: 'Out Door' },
  { value: '108', label: 'BHQ Fabrication' },
  { value: '109', label: 'BHQ Painting' },
  { value: '201', label: 'DRI' },
  { value: '202', label: 'CPP' },
  { value: '203', label: 'Project' },
  { value: '204', label: 'Colony' },
  { value: '601', label: 'Aldandi' },
  { value: '602', label: 'CSR' },
  { value: '603', label: 'IOGU' },
  { value: '604', label: 'Garotary' },
  { value: '605', label: 'Gurupalli' },
  { value: '606', label: 'Gondwana Phase 3 & 4' },
  { value: '607', label: 'Batching Plant' },
  { value: '608', label: 'MALLAMPAHADI' },
  { value: '609', label: 'Precast Yard' },
  { value: '1018', label: 'PROJECT & ISP' },
  { value: '1020', label: 'Power' },
  { value: '1021', label: 'BLAST FURNACE' },
  { value: '1022', label: 'WRM' },
  { value: '1024', label: 'ILLUR' },
  { value: '1027', label: 'Gyratory' },
  { value: '1049', label: 'Coke Oven (ISP)' },
  { value: '5001', label: 'CIVILPROJECT' }
];

export const CWMS_DESIGNATIONS = [
  { value: '101', label: '1ST CLASS BOILER OPERATOR' },
  { value: '102', label: '2ND CLASS BOILER OPERATOR' },
  { value: '103', label: 'ASST. OFFICER' },
  { value: '104', label: 'BAR BENDER/BINDER' },
  { value: '105', label: 'BARBER' },
  { value: '108', label: 'BOILER OPERATOR' },
  { value: '109', label: 'BOLERO DRIVER' },
  { value: '110', label: 'BOOM PRESSURE OPERATOR' },
  { value: '111', label: 'BROOMING' },
  { value: '112', label: 'BUS HELPER' },
  { value: '113', label: 'CARPENTER' },
  { value: '114', label: 'CLEANER' },
  { value: '115', label: 'COOK' },
  { value: '116', label: 'CUTTER' },
  { value: '117', label: 'DAY BIN OPERATOR' },
  { value: '118', label: 'DCS ENGINEER' },
  { value: '119', label: 'DIGGER' },
  { value: '120', label: 'DISPACHED' },
  { value: '121', label: 'DM PLANT OPERATOR' },
  { value: '122', label: 'DOZER OPERATOR' },
  { value: '123', label: 'DRIVER' },
  { value: '124', label: 'ELECTRICAL ENGINEER' },
  { value: '125', label: 'ELECTRICAL TECHNICIAN' },
  { value: '126', label: 'ELECTRICIAN' },
  { value: '127', label: 'ENGINEER' },
  { value: '128', label: 'FABRICATOR' },
  { value: '129', label: 'FITTER' },
  { value: '131', label: 'GARDENER' },
  { value: '132', label: 'GAS CUTTER' },
  { value: '133', label: 'GENERATOR OPERATOR' },
  { value: '134', label: 'GRINDER' },
  { value: '135', label: 'HELPER' },
  { value: '136', label: 'KHALASI, Helper' },
  { value: '137', label: 'KILN OPERATOR' },
  { value: '138', label: 'LABOUR' },
  { value: '139', label: 'MASON' },
  { value: '140', label: 'MECHANIC' },
  { value: '141', label: 'OFFICE BOY' },
  { value: '142', label: 'OPERATOR' },
  { value: '143', label: 'PAINTER' },
  { value: '144', label: 'PLUMBER' },
  { value: '145', label: 'PRUDUCT CIRCUIT OPERATOR' },
  { value: '146', label: 'PUMP OPERATOR' },
  { value: '147', label: 'RIGGER' },
  { value: '148', label: 'RMHS OPERATOR' },
  { value: '149', label: 'CHAPATI MEKAR' },
  { value: '150', label: 'SERVICE BOY' },
  { value: '151', label: 'SHOESHINER' },
  { value: '152', label: 'SHUTTERING CARPENTER' },
  { value: '153', label: 'SHUTTERING FITTER' },
  { value: '154', label: 'SLIPFORM OPERATOR' },
  { value: '155', label: 'STORE KEEPER' },
  { value: '156', label: 'STP OPERATOR' },
  { value: '157', label: 'SUPERVISORY STAFF' },
  { value: '158', label: 'TECHNICIAN' },
  { value: '159', label: 'TRACTOR DRIVER' },
  { value: '160', label: 'TURBINE FIELD' },
  { value: '161', label: 'WATER TANKER DRIVER' },
  { value: '162', label: 'WELDER' },
  { value: '163', label: 'WASHERMAN' },
  { value: '164', label: 'MILLER OPERATOR' },
  { value: '165', label: 'JCB OPERATOR' },
  { value: '166', label: 'DRILLER' },
  { value: '167', label: 'HOUSEKEEPER' },
  { value: '168', label: 'TRANSIT MIXER DRIVER' },
  { value: '169', label: 'MST' },
  { value: '170', label: 'PANTRY BOY' },
  { value: '171', label: 'MANLIFT OPERATOR' },
  { value: '172', label: 'EXCAVATOR OPERATOR' },
  { value: '173', label: 'CRANE OPERATOR' },
  { value: '174', label: 'Trainee' },
  { value: '175', label: 'Scaffolder' },
  { value: '176', label: 'Hydra operator' },
  { value: '177', label: 'Lifting Expert' },
  { value: '178', label: 'Computer Operator' },
  { value: '179', label: 'Blaster' },
  { value: '180', label: 'LMV Driver' },
  { value: '181', label: 'Bus Driver' },
  { value: '182', label: 'AC MECHANIC' },
  { value: '183', label: 'Waterproofing' },
  { value: '184', label: 'EDP' },
  { value: '185', label: 'Gunner' },
  { value: '186', label: 'Project Incharge' },
  { value: '187', label: 'Contractor' },
  { value: '188', label: 'Manager' },
  { value: '189', label: 'Glass Installation' },
  { value: '190', label: 'Safety officer' },
  { value: '191', label: 'Site Incharge' },
  { value: '192', label: 'Project Coordinator' },
  { value: '193', label: 'Store Incharge' },
  { value: '194', label: 'Warden' },
  { value: '195', label: 'Logo installer' },
  { value: '196', label: 'Trailer Operator' },
  { value: '197', label: 'Lagger' },
  { value: '198', label: 'Vice President' },
  { value: '199', label: 'Nozzleman' },
  { value: '200', label: 'Sr. Manager' },
  { value: '201', label: 'Roller Blinds Installer' },
  { value: '203', label: 'Road Premises Cleaners' },
  { value: '204', label: 'Temple Priest' },
  { value: '205', label: 'Store Manager' },
  { value: '206', label: 'Asst. Manager' },
  { value: '207', label: 'Co-Owner' },
  { value: '208', label: 'CABLE PULLER' },
  { value: '209', label: 'Director' },
  { value: '210', label: 'Sr. OFFICER' },
  { value: '211', label: 'Jr. Officer' },
  { value: '212', label: 'Cable Jointer' },
  { value: '213', label: 'Wooden Polisher' },
  { value: '214', label: 'Sub Contractor' },
  { value: '215', label: 'Biogas Operator' },
  { value: '216', label: 'Ironer/ Presser' },
  { value: '217', label: 'LAUNDRY MAN' },
  { value: '218', label: 'SR STEWARD' },
  { value: '219', label: 'GENERAL MANAGER' },
  { value: '220', label: 'Deputy Manager' },
  { value: '221', label: 'Accountant' },
  { value: '222', label: 'Time Keeper' },
  { value: '224', label: 'Roti Maker' },
  { value: '225', label: 'Pantry VIP Steward' },
  { value: '226', label: 'Steward' },
  { value: '227', label: 'Associate' },
  { value: '228', label: 'WIREMAN' },
  { value: '229', label: 'Consultant' },
  { value: '230', label: 'Laundry BOY' },
  { value: '231', label: 'LADISE' },
  { value: '232', label: 'PEST CONTROL' },
  { value: '290', label: 'Officer' },
  { value: '291', label: 'Lead Cable Puller' },
  { value: '401', label: 'ITI Machinist' },
  { value: '402', label: 'ITI ELECTRICIAN' },
  { value: '404', label: 'ITI - ELECTRICIAN' },
  { value: '405', label: 'ITI - ELECTRONICS' },
  { value: '406', label: 'ITI - FITTER' },
  { value: '407', label: 'ITI - Instrument' },
  { value: '408', label: 'ITI - WELDER' },
  { value: '409', label: 'ITI - Diesel Mech' },
  { value: '410', label: 'ITI - Turner' },
  { value: '411', label: 'Security Supervisor' },
  { value: '412', label: 'Security Guard' },
  { value: '413', label: 'Truck Driver' },
  { value: '414', label: 'LOADER OPERATOR' },
  { value: '415', label: 'DCPO' },
  { value: '416', label: 'FIREMAN' },
  { value: '417', label: 'Beautician' },
  { value: '418', label: 'Survey Helper' },
  { value: '419', label: 'Surveyor' },
  { value: '420', label: 'Assistant Surveyor' },
  { value: '421', label: 'Project Manager' },
  { value: '422', label: 'FITTER-(M L)' },
  { value: '423', label: 'BLOWING -OPE' },
  { value: '424', label: 'FOREMAN (HYD)' },
  { value: '425', label: 'Sr. Foreman' },
  { value: '436', label: 'HOPPER-OPE.' },
  { value: '437', label: 'HOUSE KEEPING' },
  { value: '438', label: 'HYD.TEST FITTER' },
  { value: '439', label: 'HYD.TEST HELPER' },
  { value: '440', label: 'HYD.TEST SUPRENTENDENT' },
  { value: '441', label: 'INSULATOR' },
  { value: '442', label: 'Jr Officer Safety' },
  { value: '443', label: 'RIGGER (HYD)' },
  { value: '444', label: 'RIGGER (Store)' },
  { value: '445', label: 'SAND BLASTOR' },
  { value: '446', label: 'SUPERVISOR' },
  { value: '447', label: 'HOUSEKEEPING SUPERVISOR' },
  { value: '448', label: 'WATCHMAN' },
  { value: '449', label: 'WATCHMAN SUPERVISOR' },
  { value: '450', label: 'Admin Assistant' },
  { value: '1009', label: 'Forman' },
  { value: '1010', label: 'Khalasi' },
  { value: '1011', label: 'Man Ironing' },
  { value: '1012', label: '116' },
  { value: '1013', label: '123' },
  { value: '1014', label: '126' },
  { value: '1015', label: '127' },
  { value: '1016', label: '129' },
  { value: '1017', label: '130' },
  { value: '1018', label: '132' },
  { value: '1019', label: '134' },
  { value: '1020', label: '135' },
  { value: '1021', label: '136' },
  { value: '1022', label: '139' },
  { value: '1023', label: '142' },
  { value: '1024', label: '144' },
  { value: '1025', label: '147' },
  { value: '1026', label: '152' },
  { value: '1027', label: '153' },
  { value: '1028', label: '157' },
  { value: '1029', label: '158' },
  { value: '1030', label: '159' },
  { value: '1031', label: '162' },
  { value: '1032', label: '173' },
  { value: '1033', label: '179' },
  { value: '1034', label: '190' },
  { value: '1035', label: '191' },
  { value: '1036', label: '211' },
  { value: '1037', label: '221' },
  { value: '1038', label: 'SAFETY STEWARD' },
  { value: '1039', label: 'HR /ADMIN' },
  { value: '1040', label: 'Site Surveyor' },
  { value: '1041', label: 'Housekeeping' },
  { value: '1042', label: 'Supeervisor' },
  { value: '1043', label: 'MESON' },
  { value: '1044', label: 'SAFETY INCHARGE' },
  { value: '1045', label: 'fabricatar' },
  { value: '1047', label: 'PROJECT ENG' },
  { value: '1048', label: 'Barbender' },
  { value: '1049', label: 'Fiter' },
  { value: '1050', label: 'FOREMAN' },
  { value: '1051', label: 'CARPETER' },
  { value: '1052', label: 'HELPER' },
  { value: '1053', label: 'GRAINDER' },
  { value: '1054', label: 'ASSISTANT' },
  { value: '1055', label: 'HELPAR' },
  { value: '1056', label: 'OWNER' },
  { value: '1057', label: 'SECURTY' },
  { value: '5001', label: 'RMC Plant Asst. Operator' },
  { value: '5002', label: 'Boom Operator' },
  { value: '5003', label: 'Boom Helper' },
  { value: '5004', label: 'RMC Plant Operator' },
  { value: '5005', label: 'RMC Plant Helper' },
  { value: '5006', label: 'TM Driver' },
  { value: '5007', label: 'TM Helper' },
  { value: '5008', label: 'Operator Backhoe Lodar (JCB)' },
  { value: '5009', label: 'Wheel Loader Driver' },
  { value: '5010', label: 'Tower Crane Operator' },
  { value: '5011', label: 'Tower Crane Helper' },
  { value: '5012', label: 'SLM Driver' },
  { value: '5013', label: 'SLM Helper' },
  { value: '5014', label: 'Bolero Car Driver' },
  { value: '5015', label: 'Cruiser Car Driver' },
  { value: '5017', label: 'Automobile Mechanics' },
  { value: '5018', label: 'Auto Electrican' },
  { value: '5019', label: 'Workshop Helpers' },
  { value: '123546', label: 'SCAF HOLDER' },
  { value: '3468798', label: 'Senior Supervisor' },
  { value: '3546656', label: 'GET' },
  { value: '3657687464', label: 'PROJECT HEAD' }
];

export const TRADE_TO_CWMS_DESIGNATION = {
  Mason: '139',
  Barbender: '104',
  Carpenter: '113',
  Welder: '162',
  Fitter: '129',
  Electrician: '126',
  Plumber: '144',
  Painter: '143',
  Scaffolder: '175',
  'Crane / Rigging Operator': '173',
  'Unskilled Helper': '135',
  'Supervisor / Site Engineer': '446'
};

export const resolveCwmsSiteFromLocation = (locationCode = '', locationName = '', workingLocation = '') => {
  const code = String(locationCode || '').trim().toUpperCase();
  const text = `${locationName || ''} ${workingLocation || ''}`.trim().toUpperCase();
  if (code === '703' || code === '703-' || text.includes('MALLAMPAHADI') || text.includes('PRECAST') || text.includes('2050')) {
    return '2050';
  }
  if (code === '2207' || code === '601' || text.includes('ALDANDI') || text.includes('2207')) {
    return '2207';
  }
  return '5500';
};

export const resolveCwmsCategorySkilled = (siteCode = '5500', categories = CWMS_CATEGORIES) => {
  const cleanSite = String(siteCode || '').trim() || '5500';
  const list = Array.isArray(categories) && categories.length > 0 ? categories : CWMS_CATEGORIES;
  const siteCats = list.filter(c => !c.site || String(c.site).trim() === cleanSite);
  const pool = siteCats.length > 0 ? siteCats : list;
  const skilled = pool.find(c => String(c.label || '').trim().toLowerCase() === 'skilled');
  return String(skilled?.value || pool[0]?.value || (cleanSite === '2050' ? '901' : (cleanSite === '2207' ? '701' : '601')));
};

export const resolveCwmsDeptFromContractor = (contractorDepartment = '', siteCode = '5500', depts = CWMS_DEPTS) => {
  const cleanSite = String(siteCode || '').trim() || '5500';
  const list = Array.isArray(depts) && depts.length > 0 ? depts : CWMS_DEPTS;
  const siteDepts = list.filter(d => !d.site || String(d.site).trim() === cleanSite);
  const pool = siteDepts.length > 0 ? siteDepts : list;

  const rawDept = String(contractorDepartment || '').trim().toLowerCase();
  if (rawDept) {
    // 1. Exact case-insensitive label match
    const exact = pool.find(d => String(d.label || '').trim().toLowerCase() === rawDept);
    if (exact) return String(exact.value);
    // 2. Partial match (skipping 'other' which falls back to site default civil/general code matching live CWMS pushes)
    if (rawDept !== 'other') {
      const partial = pool.find(d => String(d.label || '').trim().toLowerCase().includes(rawDept));
      if (partial) return String(partial.value);
    }
  }
  // Default site base dept (901 for 2050, 601 for 5500, 701 for 2207) verified across live synced pushes
  const civil = pool.find(d => String(d.label || '').trim().toLowerCase() === 'civil');
  return String(civil?.value || pool[0]?.value || (cleanSite === '2050' ? '901' : (cleanSite === '2207' ? '701' : '601')));
};

export const resolveCwmsDivisionFromHr = ({ divisionCode = '', locationCode = '', locationName = '', workingLocation = '' } = {}, divisions = CWMS_DIVISIONS) => {
  const explicit = String(divisionCode || '').trim();
  if (explicit) return explicit;
  const loc = String(locationCode || '').trim().toUpperCase();
  const text = `${locationName || ''} ${workingLocation || ''}`.trim().toUpperCase();
  const mapByLoc = {
    '601': '601',
    '602': '602',
    '603': '603',
    '604': '604',
    '605': '605',
    '606': '606',
    '607': '607',
    '703': '608',
    '703-': '609',
    '15': '101'
  };
  if (mapByLoc[loc]) return mapByLoc[loc];
  const divList = Array.isArray(divisions) && divisions.length > 0 ? divisions : CWMS_DIVISIONS;
  if (text) {
    const matched = divList.find(d => text.includes(String(d.label || '').trim().toUpperCase()));
    if (matched) return String(matched.value);
  }
  return loc === '703' ? '608' : '101';
};

export const resolveCwmsDesignationFromTrade = (rawTrade = '', existingDesignationCode = '', designations = CWMS_DESIGNATIONS) => {
  const explicit = String(existingDesignationCode || '').trim();
  if (explicit) return explicit;
  const tradeStr = String(rawTrade || '').trim();
  if (tradeStr && TRADE_TO_CWMS_DESIGNATION[tradeStr]) {
    return TRADE_TO_CWMS_DESIGNATION[tradeStr];
  }
  const list = Array.isArray(designations) && designations.length > 0 ? designations : CWMS_DESIGNATIONS;
  const upper = tradeStr.toUpperCase();
  if (upper) {
    const exact = list.find(d => String(d.label || '').trim().toUpperCase() === upper);
    if (exact) return String(exact.value);
    const partial = list.find(d => {
      const lbl = String(d.label || '').trim().toUpperCase();
      return lbl && (upper.includes(lbl) || lbl.includes(upper));
    });
    if (partial) return String(partial.value);
    if (upper.includes('MASON') || upper.includes('MESON')) return '139';
    if (upper.includes('HELPER') || upper.includes('HELPAR')) return '135';
    if (upper.includes('KHALASI')) return '136';
    if (upper.includes('SUPERVISOR')) return '446';
    if (upper.includes('ENGINEER')) return '127';
    if (upper.includes('FOREMAN') || upper.includes('FORMAN')) return '1050';
    if (upper.includes('DRIVER')) return '123';
    if (upper.includes('FITTER')) return '129';
    if (upper.includes('WELDER')) return '162';
    if (upper.includes('ELECTRIC')) return '126';
    if (upper.includes('CARPENTER')) return '113';
    if (upper.includes('BARBENDER') || upper.includes('BAR BENDER')) return '104';
    if (upper.includes('HOUSEKEEP')) return '167';
    if (upper.includes('SAFETY')) return '190';
    if (upper.includes('SURVEY')) return '419';
    if (upper.includes('CRANE')) return '173';
    if (upper.includes('RIGGER')) return '147';
    if (upper.includes('OPERATOR')) return '142';
    if (upper.includes('LABOUR') || upper === 'OTHER') return '138';
  }
  return '138';
};

/**
 * Resolves full HR CWMS mapping (Site, Contractor-based Department, Skilled default Category, Division, Designation).
 */
export const resolveWorkerCwmsFields = (worker = {}, contractors = [], masters = {}) => {
  const hr = worker?.hr || {};
  const cwms = worker?.cwms || {};
  const ctrCode = String(hr.contractorCode || '').trim().toUpperCase();
  const ctrName = String(hr.contractorName || '').trim().toUpperCase();
  const matchedCtr = (Array.isArray(contractors) ? contractors : []).find(c =>
    (ctrCode && String(c?.contractorCode || '').trim().toUpperCase() === ctrCode) ||
    (ctrName && String(c?.companyName || '').trim().toUpperCase() === ctrName)
  );

  const cwmsSite = String(
    hr.cwmsSite ||
    cwms.cwmsSite ||
    resolveCwmsSiteFromLocation(hr.locationCode || matchedCtr?.locationCode, hr.locationName || matchedCtr?.locationName, hr.workingLocation)
  ).trim();

  const categoryList = Array.isArray(masters?.cwmsCategories) && masters.cwmsCategories.length > 0
    ? masters.cwmsCategories
    : CWMS_CATEGORIES;
  const deptList = Array.isArray(masters?.cwmsDepts) && masters.cwmsDepts.length > 0
    ? masters.cwmsDepts
    : CWMS_DEPTS;
  const divList = Array.isArray(masters?.cwmsDivisions) && masters.cwmsDivisions.length > 0
    ? masters.cwmsDivisions
    : CWMS_DIVISIONS;
  const desigList = Array.isArray(masters?.cwmsDesignations) && masters.cwmsDesignations.length > 0
    ? masters.cwmsDesignations
    : CWMS_DESIGNATIONS;

  const contractorDepartment = String(matchedCtr?.department || hr.contractorDepartment || '').trim();
  const deptCode = String(
    hr.deptCode ||
    cwms.deptCode ||
    resolveCwmsDeptFromContractor(contractorDepartment, cwmsSite, deptList)
  ).trim();

  const categoryCode = String(
    hr.categoryCode ||
    cwms.categoryCode ||
    resolveCwmsCategorySkilled(cwmsSite, categoryList)
  ).trim();

  const divisionCode = resolveCwmsDivisionFromHr({
    divisionCode: hr.divisionCode || cwms.divisionCode || '',
    locationCode: hr.locationCode || matchedCtr?.locationCode || '',
    locationName: hr.locationName || matchedCtr?.locationName || '',
    workingLocation: hr.workingLocation || ''
  }, divList);

  const designationCode = resolveCwmsDesignationFromTrade(
    hr.trade || cwms.trade || '',
    hr.designationCode || cwms.designationCode || '',
    desigList
  );

  const areaCode = String(hr.areaCode || cwms.areaCode || '601').trim() || '601';

  return {
    cwmsSite,
    deptCode,
    categoryCode,
    divisionCode,
    designationCode,
    areaCode,
    contractorDepartment
  };
};
