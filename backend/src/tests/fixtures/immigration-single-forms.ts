/** One made-up case for each immigration form that is filed by itself. Nobody here exists and nothing is filed. */
type Facts = Record<string, string>;
export interface SingleCase {
  /** The history the forms share, where it differs from the family matter. */
  profile: Facts;
  /** Answers to the questions of this form. Text with a pattern in its name answers every question whose name matches. */
  own: Facts;
  /** Yes/No questions the made-up person answers with yes; `skip` belongs to a part that does not apply. */
  yes?: RegExp;
  skip?: RegExp;
  /** One answer of the form itself that is changed for the third version. */
  change: [fact: string, to: string];
}
const at = (p: string, v: Facts): Facts => Object.fromEntries(Object.entries(v).map(([k, x]) => [`${p}${k}`, x]));
const none = { 'preparer.family': '~na', 'preparer.given': '~na', 'preparer.company': '~na', 'preparer.street': '~na', 'preparer.city': '~na', 'preparer.state': '~na', 'preparer.zip': '~na', 'preparer.country': '~na', 'preparer.phone': '~na', 'preparer.email': '~na', 'preparer.isAttorney': '~na' };
const all: Facts = { ...none, 'filing.g28': 'yes', 'filing.preparedBy': 'attorney', 'beneficiary.birthState': '~na', 'beneficiary.ssn': '~na', 'petitioner.ssn': '~na', 'petitioner.phone': '8015550103', 'beneficiary.phone': '8015550104', 'beneficiary.email': 'applicant@example.test', 'beneficiary.passportIssued': '08/10/2020' };
const wed: Facts = at('beneficiary.', { marriageDate: '07/04/2024', marriageCity: 'Ogden', marriageState: 'UT', marriageCountry: 'United States' });
/** The husband or wife, a U.S. citizen at the same address. */
const spouse = (family: string): Facts => at('beneficiary.spouse.', { family, given: 'Pascal', middle: '~na', birthDate: '04/05/1985', birthCountry: 'United States', alienNumber: '~na', together: 'yes' });
const single: Facts = { 'beneficiary.marital': 'single', 'beneficiary.marriages': '0' };
const employer: Facts = { 'petitioner.company': 'Example Robotics LLC', 'petitioner.ein': '000000001' };
const job = 'Designs, writes and tests control software for warehouse robots.';

export const singleCases: Record<string, SingleCase> = {
  // H-1B, new employment, change of status, subject to the cap. The other supplements (E, trade agreement, H-2A, H-2B, H-3, L, O, P, Q, R) do not apply.
  'i-129': {
    profile: { ...all, ...employer, ...single, 'beneficiary.admissionClass': 'F-1', 'beneficiary.currentStatus': 'F1', 'beneficiary.statusUntil': 'D/S', 'beneficiary.stayUntil': 'D/S' },
    own: {
      'Part2_ClassificationSymbol[0]': 'H-1B', new: 'tick', P2Checkbox4: 'P2Checkbox4[1]', 'TtlNumbersofWorker[0]': '1', 'Line1_ReceiptNumber[0]': 'None', P3Line1_Checkbox: 'yes', P1Line6: 'no',
      TypeofOffice: 'TypeofOffice[0]', 'OfficeAddressCity[0]': 'Madrid', 'Part4_1c_State_or_Country[0]': 'Spain',
      'Line2b_StreetNumberName[0]': 'Calle Mayor 7', 'Line2c_CityTown[0]': 'Madrid', 'Line2g2_Province[1]': 'Madrid', 'Line3f_PostalCode[0]': '28013', 'Line_Country[0]': 'Spain',
      P4Line8: 'P4Line8[0]', 'P4Line11a': 'no', 'P4Line5': 'no', 'P4Line3': 'no', P4Line4: 'no', P4Line6: 'no', P4Line7: 'no', P4Line8a: 'no', P4Line8b: 'no', P4Line9: 'no',
      'Part5_Q1_JobTitle[0]': 'Software Engineer', 'Part5_Q2_LCAorETA[0]': 'I-200-00000-000000', 'P5Line3a_StreetNumberName[0]': '400 Main St', 'P5Line3a_CityTown[0]': 'Ogden', 'P5Line3a_State[0]': 'UT', 'P5Line3a_ZipCode[0]': '84401',
      P5Line3: 'no', P5Line4: 'no', P5Line5: 'no', P5Line6: 'no', 'Line8_Wages[0]': '98000', 'Line8_Per[0]': 'year', 'Line10_Explanation[0]': 'Health insurance', 'Part5_Q10_DateFrom[0]': '10/01/2027', 'Part5_Q10_DateTo[0]': '09/30/2030',
      'Part5Line12_TypeofBusiness[0]': 'Robotics', 'P5Line13_YearEstablished[0]': '2012', 'P5Line14_NumberofEmployees[0]': '42', 'Line15_GrossAnnualIncome[0]': '8400000', 'Line16_NetAnnualIncome[0]': '610000', P5Line15: 'no', NoDeemed: 'tick',
      'Line1a_PetitionerLastName[0]': 'Arroyo-Employer', 'Line1b_PetitionerFirstName[0]': 'Ramona', 'Line1a_PetitionerLastName[1]': 'President', 'Pt7Line3_DaytimePhoneNumber1[0]': '8015550103', 'Pt7Line3_EmailAddress[0]': 'petitioner@example.test',
      'Line1_PetitionerName[0]': 'Example Robotics LLC', 'Line2_BeneficiaryName[0]': 'Elisa Arroyo', SubHLine4_class: 'SubHLine4_class[0]', 'SubHLine5_ConfirmationNum[0]': 'FICTIONAL-0001',
      'ClassHLine5b_PassportorTravDoc[0]': 'XDA123456', 'ClassHLine5b_CountryOfIssuance[0]': 'Spain', 'ClassHLine5b_ExpDate[0]': '08/09/2030', 'SupHLine5#14#2': 'tick', SupHLine5: 'no', Line8a_Check: 'no',
      'Line1_Duties[0]': job, 'Line2_SummaryofWorkExperience[0]': 'Student. Two years as a junior programmer in Madrid.', 'Sect1_PetitionerPrintedName[0]': 'Ramona Arroyo-Employer',
      'Line1_FamilyName[2]': 'Elisa Arroyo', 'Line1_FamilyName[3]': 'Example Robotics LLC', f_BachelorDegree: 'tick', H1BSecALine1a: 'no', H1BSecALine1b: 'no', H1BSecALine1c: 'no', H1BSecALine1d: 'no',
      'PartA_q3_Field_of_Study[0]': 'Computer Science', 'Line6_NAICSCode[0]': '333248', 'Line4_RateofPayPerYear[0]': '98000', 'Line7_Education[0]': 'Bachelor’s degree', 'Line8_FieldofStudy[0]': 'Computer Science', 'Line9_YearsofExperience[0]': '2', 'Line10_SpecialSkills[0]': 'Robot control software', 'Line4_BeneficiarySupervisePositionTitles[0]': 'None', 'Line5_SOCCode1[0]': '15', 'Line5_SOCCode2[0]': '1252',
      '/^H1BSec2Line[1-8]$/': 'no', H1BSec2Line9: 'H1BSec2Line9_No[0]', Cap: 'Cap[0]', WageLevelBox: 'WageLevelBox[2]', H1BSec4Line1a: 'H1BSec4Line1a_No[0]',
    },
    yes: /^(P4Line2_Checkbox|P5Line7)$/, skip: /./, change: ['Line8_Wages[0]', '99500'],
  },
  // EB-2 with an approved labor certification; the worker is in the United States.
  'i-140': {
    profile: { ...all, ...employer, ...wed, ...spouse('Baranda-Relative') },
    own: {
      prt2PetitionType: 'prt2PetitionType[4]', Line1b_Status: 'tick', 'Line1b_Country[0]': 'Spain', Line1a_Employer: 'tick', 'Line2a_TypeofBusiness[0]': 'Robotics', 'Line2b_DateEstablished[0]': '03/15/2012', 'Line2c_NumberofEmployees[0]': '42', 'Line2d_GrossAnnualIncome[0]': '8400000', 'Line2e_NetAnnualIncome[0]': '610000',
      'Line2f_NAICSCode[0]': '333248', 'Line2g_LaborCertification[0]': 'G-100-00000-000', 'Line2h_LaborCertification[0]': '01/15/2026', 'Line2i_LaborCertificationDate[0]': '05/30/2027', 'Line1_JobTitle[0]': 'Senior Software Engineer', 'Line2_SOCCode1[0]': '15', 'Line2_SOCCode2[0]': '1252', 'Line3_JobDescription[0]': job, Line4_Yes1: 'tick', Line6_Yes1: 'tick', Line7_Yes1: 'tick', 'Line8_Wages[0]': '126000', 'Line8_Per[0]': 'year',
      'Line9a_StreetNumberName[0]': '400 Main St', 'Line9c_CityOrTown[0]': 'Ogden', 'Line9d_State[0]': 'UT', 'Line9e_ZipCode[0]': '84401', 'Part7_Item3a_FamilyName[0]': 'Baranda-Employer', 'Part7_Item3b_GivenName[0]': 'Ramona', 'Part7_Item4_Title[0]': 'President', Line6: 'Line6_No[0]',
    },
    skip: /^Pt7ItemNumber(29|30|35|36)_/, change: ['Line8_Wages[0]', '128000'],
  },
  // A visitor asks for six more months.
  'i-539': {
    profile: { ...all, ...single, 'beneficiary.entryDate': '08/10/2026', 'beneficiary.stayUntil': '02/09/2027', 'beneficiary.statusUntil': '02/09/2027' },
    own: {
      P2_checkbox4: 'P2_checkbox4[0]', P2_checkbox: 'P2_checkbox[0]', 'P3_Line1a_DateExtended[0]': '08/09/2027', P4_checkbox19: 'P4_checkbox19_No[0]', P3_checkbox1: 'no',
      'more1.page': '4', 'more1.part': '4', 'more1.item': '14', 'more1.text': 'I live on savings of $14,000 in a bank in Madrid. I stay with a relative in Ogden and pay no rent.',
    },
    change: ['P3_Line1a_DateExtended[0]', '07/31/2027'],
  },
  // Joint petition of a married couple, three children at home.
  'i-751': {
    profile: { ...all, ...wed, ...spouse('Duarte-Relative'), 'beneficiary.entryDate': '03/15/2025', 'beneficiary.admissionClass': 'CR1', 'beneficiary.child1.applying': 'no' },
    own: {
      'P1_Line14_CRExpiresOn[0]': '03/15/2027', Pt3Line1: 'tick', Part4_Relationship: 'Part4_Relationship[1]',
      ...[6, 12, 18].reduce((o, n) => ({ ...o, ...at(`Pt5Line${n}_`, { 'StreetNumberName[0]': '5 Elm St', 'CityOrTown[0]': 'Ogden', 'State[0]': 'UT', 'ZipCode[0]': '84401', 'Country[0]': 'United States' }) }), {}),
      'P7_Name[0]': 'Iria Duarte', P8_Checkbox1: 'P8_Checkbox1[0]', P5_Checkbox2: 'tick', 'P7Line2_NameofRepresentative[0]': 'Alex Sampleton', 'P5_Line5_EmailAddress[1]': 'spouse@example.test', 'P5_Line4_MobilePhoneNumber[1]': '8015550108', 'P5_Line3_DaytimePhoneNumber[1]': '8015550109', 'Pt8_Name[0]': 'Pascal Duarte-Relative', Pt10Item7b_Extends: 'tick',
    },
    yes: /^(Part5Line(5|11|17)|P5_Checkbox2_Who|P7_Checkbox2_Who)$/, skip: /^Part5Line(23|24|29|30)$/, change: ['P1_Line14_CRExpiresOn[0]', '03/16/2027'],
  },
  // Five years a permanent resident.
  'n-400': {
    profile: { ...all, ...wed, ...spouse('Escala-Relative'), 'beneficiary.sex': 'male', 'beneficiary.entryDate': '03/15/2021', 'beneficiary.admissionClass': 'IR1', 'beneficiary.lprDate': '03/15/2021', 'beneficiary.currentStatus': 'Lawful permanent resident' },
    own: {
      Part1_Eligibility: 'Part1_Eligibility[2]', 'DropDownList1[0]': 'Utah - USCIS Salt Lake City Field Office', 'P2_Line10a_IssueDate[0]': '08/10/2020', P2_L13a_Checkbox: 'yes', 'TotalNumber[0]': '1', 'P2_L13c_Dropdownlist1[0]': 'Instagram', 'P2_L13c_Identifier1[0]': 'escala.example', 'P2_L13c_AccountType1[0]': 'Personal',
      ...at('p4.', { 'PhoneNumber_1[0]': '8015550104', 'DD_PhoneML_1[0]': 'Mobile', 'DD_PersonalBusiness_1[0]': 'Personal', 'StartDate_1[0]': '04/01/2021', 'DD_PersonalBusiness_1[0]#2': 'Personal', 'StartDate_1[0]#2': '04/01/2021' }), 'EmailAddress_1[0]': 'applicant@example.test',
      'Part2_Item18_FamilyName[0]': 'Sampleton', 'Part2_Item18_GivenName[0]': 'Alex', 'P2_Line19_POCTelePhoneNumber[0]': '8015550101', 'P2_Line20_POCEmail[0]': 'contact@example.test',
      'Part5_Item4d_StateorProvinceofBirth[0]': 'Utah', 'Part5_Item4d_CityTownVillageofBirth[0]': 'Ogden', 'P5_Line5_StreetNumberName[0]': '5 Elm St', 'P5_Line5_CityOrTown[0]': 'Ogden', 'P5_Line5_State[0]': 'UT', 'P5_Line5_ZipCode[0]': '84401', 'P5_Line5_Country[0]': 'United States', P5_Line6a_WhenB: 'P5_Line6a_WhenB[0]',
      ...at('p7.', { 'PhoneNumber_1[0]': '8015550103', 'DD_PhoneML_1[0]': 'Mobile', 'StartDate_1[0]': '01/01/2019' }), 'P7_Line8_Number[0]': '2', 'P5_Line10_CurrentSpouseEmployer[0]': 'Test Mill Inc.',
      'P6_Line6b_StateProvinceofBirth[0]': 'Madrid', 'P6_Line12b_StateProvinceofBirth[0]': 'Madrid',
      ...['P6_Line8_', 'P6_Line14_'].reduce((o, p) => ({ ...o, ...at(p, { 'StreetNumberName[0]': '5 Elm St', 'CityOrTown[0]': 'Ogden', 'State[0]': 'UT', 'ZipCode[0]': '84401', 'Country[0]': 'United States' }) }), {}),
      'P7_Line4b_StateProvinceofBirth[0]': 'Madrid', 'P7_Line10b_StateProvinceofBirth[0]': 'Toledo',
      ...['P7_Line6_', 'P7_Line12_'].reduce((o, p) => ({ ...o, ...at(p, { 'StreetNumberName[0]': 'Calle Mayor 7', 'CityOrTown[0]': 'Madrid', 'Province[0]': 'Madrid', 'PostalCode[0]': '28013', 'Country[0]': 'Spain' }) }), {}),
      ...['p10.', 'p11.', 'p12.'].reduce((o, p, i) => ({ ...o, ...at(p, { 'PhoneNumber_1[0]': `3491555010${i}`, 'DD_PhoneML_1[0]': 'Landline', 'StartDate_1[0]': '01/01/2015' }) }), {}),
      'Part8_Item1_FamilyName[0]': 'Escala', 'Part8_Item1_GivenName[0]': 'Berta', 'Part8_Item2_DateofBirths[0]': '05/06/1993', 'Part8_Item4a_CityTownVillageofBirth[0]': 'Madrid', 'P8_Line4b_StateProvinceofBirth[0]': 'Madrid', 'Part8_Item7_CountryofBirth[0]': 'Spain',
      ...at('P8_Line6_', { 'StreetNumberName[0]': 'Calle Luna 2', 'CityOrTown[0]': 'Madrid', 'Province[0]': 'Madrid', 'PostalCode[0]': '28004', 'Country[0]': 'Spain' }),
      'P10_Line1_DateLeft1[0]': '12/18/2024', 'P10_Line1_DateReturn1[0]': '01/04/2025', 'P10_Line1_Countries1[0]': 'Spain', 'P8_Line1_DateLeft2[0]': '07/10/2023', 'P10_Line1_DateReturn2[0]': '07/24/2023', 'P10_Line1_Countries2[0]': 'Spain, Portugal',
    },
    yes: /^P12_Line(31|32|34|35|36|37)$/, skip: /^(Line15c_Checkbox|P11_Line(10b|10c|16|26b|26c)|Pt11_Line22b|P11_Line30b|P12_Line5a)$/, change: ['P10_Line1_DateReturn1[0]', '01/06/2025'],
  },
  // Arrived six months ago; political opinion.
  'i-589': {
    profile: { ...all, ...wed, ...spouse('Ferrer-Relative'), 'beneficiary.citizenship': 'Nicaragua', 'beneficiary.birthCountry': 'Nicaragua', 'beneficiary.birthCity': 'Managua', 'beneficiary.passportCountry': 'Nicaragua', 'beneficiary.entryDate': '06/10/2026', 'beneficiary.stayUntil': '12/09/2026', 'beneficiary.statusUntil': '12/09/2026' },
    own: {
      'TextField1[5]': 'Nicaraguan', 'TextField1[6]': 'Mestizo', 'TextField1[7]': 'None', CheckBox3: 'CheckBox3[0]', 'DateTimeField6[0]': '06/10/2026', CheckBox31: 'tick', 'TextField7[0]': 'Spanish', CheckBox4: 'no', 'TextField7[1]': 'None',
      'TextField10[0]': 'U.S. citizen', 'PtAIILine16_PlaceofLastEntry[0]': 'Born in Ogden, Utah', 'PtAIILine20_SpouseCurrentStatus[0]': 'U.S. citizen', 'TextField10[5]': 'Ogden, United States', 'TextField10[6]': 'White', CheckBox14_Sex: 'CheckBox14_Sex[0]', PtAIILine15_CheckBox15: 'yes',
      ...[['ChildPassport1[0]', 'XDB100001'], ['ChildPassport2[0]', 'XDB100002'], ['ChildPassport3[0]', 'XDB100003']].reduce((o, [k, v]) => ({ ...o, [k]: v }), {}),
      '/^ChildMarital[123]/': 'Single', '/^ChildRace[123]/': 'Mestizo', '/^PtAIILine13_Specify[23]?\\[/': 'Madrid, Spain', CheckBox12_Sex: 'CheckBox12_Sex[1]', CheckBox26_Sex: 'CheckBox26_Sex[0]', CheckBox36_Sex: 'CheckBox36_Sex[1]', '/^CheckBox(17|27|37)$/': 'no',
      'TextField13[0]': 'Calle Mayor 7', 'TextField13[2]': 'Madrid', 'TextField13[4]': 'Madrid', 'TextField13[6]': 'Spain', 'DateTimeField21[0]': '03/2012', 'DateTimeField20[0]': '06/2026',
      'TextField13[28]': 'Instituto Ejemplo', 'TextField13[30]': 'High school', 'TextField13[32]': 'Managua', 'DateTimeField41[0]': '02/2003', 'DateTimeField40[0]': '11/2007', 'TextField13[48]': 'Bruno Ferrer', 'TextField13[51]': 'Managua, Nicaragua', 'TextField35[2]': 'Managua, Nicaragua',
      CheckBoxpolitics: 'tick', CheckBoxtorture: 'tick', 'TextField14[0]': 'In March 2026 two men in uniform stopped me after a public meeting and threatened me because I had written about the local elections.', 'TextField15[0]': 'I fear that the same men would detain and beat me because of what I wrote.',
      'PBL3A_TextField[0]': 'I was a member of a student newspaper from 2008 to 2012. I wrote articles and held no office.', 'PB4_TextField[0]': 'I fear beatings in detention by the local police, because of my articles.',
      'PCL2B_TextField[0]': 'Spain, from March 2012 to June 2026, as a temporary worker. I did not apply for asylum there.', 'TextField20[0]': 'Abril Ferrer', 'TextField20[1]': 'Abril Ferrer', PtD_ckboxynd1: 'no',
    },
    yes: /^(ckboxyn1a|ckboxyn1b|ckboxyn3a|ckboxyn4|ckboxync2a|ckboxync2b|ckboxynd2|ckboxynd3)$/, skip: /^(CheckBox47|SuppA|SuppAL|CheckBox57|PtAIILine2[0124]$)/, change: ['TextField13[28]', 'Instituto Ejemplo Norte'],
  },
  // Victim of an assault in Utah, in the United States, with a certification.
  'i-918': {
    profile: { ...all, ...wed, ...spouse('Galán-Relative'), 'beneficiary.child1.applying': 'no' },
    own: {
      'P2_Line8a_DateOfEntry[0]': '05/06/2024', 'P2_Line8b_CityOrTown[0]': 'Salt Lake City', 'Pt2Line8c_State[0]': 'UT', 'P2_Line8d_StatusOfTimeEntry[0]': 'B-2 visitor', P7_Line7_Extend: 'yes',
      'P4_Line5_CurrentLocation[0]': 'Ogden, Utah', 'P4_Line10_CurrentLocation[0]': 'Madrid, Spain', 'P4_Line15_CurrentLocation[0]': 'Madrid, Spain', 'P4_Line10_CurrentLocation[1]': 'Madrid, Spain',
    },
    yes: /^P2_Line[1-5]_chbxyes$/, change: ['P2_Line8b_CityOrTown[0]', 'Denver'],
  },
  // Widow of a U.S. citizen, two years after the death at most, in the United States.
  'i-360': {
    profile: { ...all, 'beneficiary.marital': 'widowed', 'petitioner.usStatus': '~na' },
    own: {
      Pt2Line1: 'Pt2Line1[1]', 'Part4Line1b_Country[0]': 'Spain', 'Pt4Line1a_CityOrTown[0]': 'Madrid', 'Pt4Line4b_HowMany[0]': '1',
      'Pt7Line1_FamilyName[0]': 'Huertas-Relative', 'Pt7Line1_GivenName[0]': 'Pascal', 'Pt7Line2_DateOfBirth[0]': '04/05/1985', 'Pt7Line3_CountryOfBirth[0]': 'United States', 'Pt7Line4_DateOfDeath[0]': '02/11/2026', Pt7Line5a_USCitizen: 'tick', 'Pt7Line6_NumberofMarriages[0]': '1', 'Pt7Line7_NumberofSpouseMarriages[0]': '2', 'Pt7Line8a_DateofMarriage[0]': '07/04/2024', 'Pt7Line8b_PlaceOfMarriage[0]': 'Ogden, Utah',
      Pt12Line1_Checkbox: 'Pt12Line1_Checkbox[1]', 'Pt12Line1b_Language[0]': 'Spanish', Pt12Line2_Checkbox: 'tick', 'Pt12Line2_RepresentativeName[0]': 'Alex Sampleton', Pt13Line7b_extends: 'yes',
    },
    yes: /^(Pt4Line4a|Pt4Line7)$/, skip: /^(Pt2Line1d1|Pt5Line1_Checkbox|Pt[689]Line|Pt10Line)/, change: ['Pt7Line4_DateOfDeath[0]', '02/12/2026'],
  },
  // Misrepresentation at an earlier entry; the qualifying relative is the spouse.
  'i-601': {
    profile: { ...all, ...wed, ...spouse('Iborra-Relative') },
    own: {
      p1Line16aYes: 'yes', 'p1Line16bReceiptNumber[0]': 'IOE0000000000', 'p1Line1dCityOrTown[0]': 'Ogden', p4Line12CB: 'tick', 'p4Line40Explanation[0]': 'At an entry in 2011 I said that I had never been refused a visa. I had been refused one in 2010. I was 20 years old and corrected the statement at my next application.',
      ...at('p5Line', { '1aFamilyName[0]': 'Iborra-Relative', '1bGivenName[0]': 'Pascal', '2StreetNumberName[0]': '5 Elm St', '2CityOrTown[0]': 'Ogden', '2State[0]': 'UT', '2ZipCode[0]': '84401', '2Country[0]': 'United States', '3DayPhone[0]': '8015550103', '4Email[0]': 'spouse@example.test', '5Relationship[0]': 'Husband', '6ImmigrationStatus[0]': 'U.S. citizen', '8DateofBirth[0]': '04/05/1985', '9ApplicantStatement[0]': 'My husband has an illness of the back and depends on my help at home and on my income.' }),
      'p6Line1aFamilyName[0]': 'Miller', 'Pt6Line1b_GivenName[0]': 'Ruth', ...at('p6Line', { '2StreetNumberName[0]': '9 Oak Ave', '2CityOrTown[0]': 'Ogden', '2State[0]': 'UT', '2ZipCode[0]': '84401', '2Country[0]': 'United States', '3DayPhone[0]': '8015550110', '4Email[0]': 'ruth@example.test', '5Relationship[0]': 'Mother-in-law', '6ImmigrationStatus[0]': 'U.S. citizen', '8DateofBirth[0]': '03/04/1957', '9ApplicantStatement[0]': 'My mother-in-law lives alone and I drive her to her doctors.' }),
    },
    change: ['p6Line9ApplicantStatement[0]', 'My mother-in-law lives alone and I drive her to her doctors each week.'],
  },
};

/** Fields that only a hand may fill: dates of signing. They stay open and the program names them. */
export const byHand = /date ?(?:of )?(?:your )?signature|date of signature|DateSigned|Item8b_Date|Item7b_Date|Item6__Date|P5_Line7b_Date|DateTimeField(?:48|57|58)|^Date\[0\]$/i;

/** The answers of a case to every question of its form. A question the case does not meet is marked as not applicable. */
export function answersOf(key: string, questions: Array<{ fact: string; label: string; private?: true; options?: Array<[string, string]> }>): { answers: Facts; given: string[]; notApplicable: string[]; left: string[]; unknown: string[] } {
  const c = singleCases[key];
  const patterns = Object.entries(c.own).filter(([k]) => k.startsWith('/')).map(([k, v]): [RegExp, string] => [new RegExp(k.slice(1, -1)), v]);
  const out = { answers: {} as Facts, given: [] as string[], notApplicable: [] as string[], left: [] as string[], unknown: [] as string[] };
  const names = new Set(questions.map((q) => q.fact.slice(key.length + 1)));
  for (const q of questions) {
    const name = q.fact.slice(key.length + 1);
    const yesNo = q.options?.length === 2 && q.options.every(([, shown]) => /^(?:yes|no)$/i.test(shown));
    const say = (word: string) => q.options!.find(([, shown]) => shown.toLowerCase() === word)![0];
    let value = c.own[name] ?? patterns.find(([p]) => p.test(name))?.[1];
    if (value === undefined && yesNo && c.yes?.test(name)) value = say('yes');
    if (value === undefined && yesNo && !c.skip?.test(name)) value = say('no');
    if (value === undefined && !q.options && (byHand.test(name) || byHand.test(q.label))) { out.left.push(name); continue; }
    out.answers[q.fact] = value ?? '~na';
    (value === undefined || value === '~na' ? out.notApplicable : out.given).push(name);
  }
  for (const [k, v] of Object.entries(c.own)) {
    if (k.startsWith('more')) out.answers[`${key}/${k}`] = v;
    else if (!k.startsWith('/') && !names.has(k)) out.unknown.push(k);
  }
  return out;
}
