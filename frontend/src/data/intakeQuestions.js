/**
 * Questions asked at intake for each practice area. Every name is a field of that area's case record, so the answers
 * are copied there when the intake becomes a matter. Personal injury has its own questionnaire.
 *
 * `needed`: the case record cannot be started without it. It does not stop the intake from being saved.
 */
const yesNo = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
const notes = { name: 'notes', label: 'Anything else', type: 'textarea' };

export const INTAKE_QUESTIONS = {
  'pa-civ': {
    heading: 'Civil Litigation',
    fields: [
      { name: 'courtName', label: 'Court (if a case is filed)' },
      { name: 'caseDocketNumber', label: 'Case number' },
      { name: 'presidingJudge', label: 'Judge' },
      { name: 'filingDate', label: 'Date the case was filed', type: 'date' },
      { name: 'discoveryCutoffDate', label: 'Discovery cutoff', type: 'date' },
      { name: 'trialDate', label: 'Trial date', type: 'date' },
      { name: 'juryDemand', label: 'Was a jury demanded?', type: 'select', options: yesNo },
      notes,
    ],
  },
  'pa-fam': {
    heading: 'Family Law',
    fields: [
      { name: 'caseType', label: 'Type of case', needed: true, placeholder: 'e.g. Divorce, custody, modification' },
      { name: 'courtDocketNumber', label: 'Case number (if filed)' },
      { name: 'marriageDate', label: 'Date of marriage', type: 'date' },
      { name: 'separationDate', label: 'Date of separation', type: 'date' },
      { name: 'hasMinorChildren', label: 'Are there minor children?', type: 'select', options: yesNo },
      { name: 'custodyArrangement', label: 'Current custody arrangement' },
      { name: 'monthlyChildSupport', label: 'Child support now paid per month ($)', type: 'money' },
      { name: 'monthlyAlimony', label: 'Alimony now paid per month ($)', type: 'money' },
      { name: 'mediationDate', label: 'Mediation date', type: 'date' },
      notes,
    ],
  },
  'pa-crim': {
    heading: 'Criminal Defense',
    fields: [
      { name: 'defendantName', label: 'Name of the accused', needed: true },
      { name: 'custodyStatus', label: 'In custody or released?', needed: true, placeholder: 'e.g. In custody, released on bail' },
      { name: 'status', label: 'Where does the case stand?', needed: true, placeholder: 'e.g. Arrested, charged, arraigned' },
      { name: 'caseDocketNumber', label: 'Case or citation number' },
      { name: 'courtJurisdiction', label: 'Court' },
      { name: 'prosecutingAgency', label: 'Prosecuting office' },
      { name: 'bailAmount', label: 'Bail ($)', type: 'money' },
      { name: 'arraignmentDate', label: 'Arraignment', type: 'date' },
      { name: 'preliminaryHearingDate', label: 'Preliminary hearing', type: 'date' },
      { name: 'trialDate', label: 'Trial date', type: 'date' },
      notes,
    ],
  },
  'pa-prob': {
    heading: 'Probate and Estates',
    fields: [
      { name: 'decedentName', label: 'Name of the person who died', needed: true },
      { name: 'dateOfDeath', label: 'Date of death', type: 'date', needed: true },
      { name: 'hasWill', label: 'Is there a will?', type: 'select', options: yesNo, needed: true },
      { name: 'countyJurisdiction', label: 'County' },
      { name: 'personalRepName', label: 'Proposed personal representative' },
      { name: 'personalRepRole', label: 'Relationship to the person who died' },
      { name: 'inventoryValue', label: 'Estimated value of the estate ($)', type: 'money' },
      { name: 'courtCaseNumber', label: 'Case number (if filed)' },
      notes,
    ],
  },
  'pa-bk': {
    heading: 'Bankruptcy',
    fields: [
      { name: 'chapter', label: 'Chapter being considered', type: 'select', options: ['Chapter 7', 'Chapter 13'], needed: true },
      { name: 'householdSize', label: 'People in the household', type: 'number', min: 1 },
      { name: 'monthlyGrossIncome', label: 'Gross income per month ($)', type: 'money' },
      { name: 'totalAssets', label: 'Property, total value ($)', type: 'money' },
      { name: 'totalSecuredDebt', label: 'Secured debt ($)', type: 'money' },
      { name: 'totalPriorityDebt', label: 'Taxes and support owed ($)', type: 'money' },
      { name: 'totalUnsecuredDebt', label: 'Unsecured debt ($)', type: 'money' },
      { ...notes, label: 'Garnishment, foreclosure, repossession or earlier bankruptcy' },
    ],
  },
  'pa-evict': {
    heading: 'Eviction',
    fields: [
      { name: 'propertyAddress', label: 'Property address', needed: true, wide: true },
      { name: 'unitNumber', label: 'Unit' },
      { name: 'landlordName', label: 'Landlord', needed: true },
      { name: 'tenantName', label: 'Tenant', needed: true },
      { name: 'monthlyRent', label: 'Rent per month ($)', type: 'money', needed: true },
      { name: 'outstandingBalance', label: 'Rent owed ($)', type: 'money' },
      { name: 'leaseStartDate', label: 'Lease start', type: 'date' },
      { name: 'noticeType', label: 'Notice already given', placeholder: 'Type of notice, if any' },
      { name: 'noticeServedDate', label: 'Date the notice was served', type: 'date' },
      notes,
    ],
  },
  'pa-imm': {
    heading: 'Immigration',
    fields: [
      { name: 'visaCategory', label: 'Visa or petition sought' },
      { name: 'beneficiaryName', label: 'Beneficiary' },
      { name: 'beneficiaryDob', label: 'Beneficiary date of birth', type: 'date' },
      { name: 'countryOfCitizenship', label: 'Country of citizenship' },
      { name: 'countryOfBirth', label: 'Country of birth' },
      { name: 'currentImmigrationStatus', label: 'Current status' },
      { name: 'classOfAdmission', label: 'Class of admission' },
      { name: 'alienRegistrationNum', label: 'A-Number' },
      { name: 'i94Number', label: 'I-94 number' },
      { name: 'priorityDate', label: 'Priority date', type: 'date' },
      notes,
    ],
  },
  'pa-app': {
    heading: 'Appeal',
    fields: [
      { name: 'appellateCourt', label: 'Court of appeal', needed: true },
      { name: 'appellantRole', label: 'Client is the', type: 'select', options: ['Appellant', 'Appellee', 'Petitioner', 'Respondent'], needed: true },
      { name: 'status', label: 'Where does the appeal stand?', needed: true, placeholder: 'e.g. Not yet filed, notice filed' },
      { name: 'lowerCourtName', label: 'Lower court' },
      { name: 'lowerCourtDocketNumber', label: 'Lower court case number' },
      { name: 'noticeOfAppealDate', label: 'Notice of appeal filed on', type: 'date' },
      { name: 'appellateDocketNumber', label: 'Appeal case number' },
      { ...notes, label: 'Date of the order appealed from, and anything else' },
    ],
  },
};
