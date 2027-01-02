/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Which field of each USCIS form prints which shared answer. Fields are named by the last part of their PDF name; a
 * name that an edition no longer has is an error, which official-forms-mocked.test.ts reports before a release.
 *
 * Every other field of a form is asked as a question of that form (see form-sheet.ts), so none is out of reach.
 * "beneficiary" is the applicant on forms somebody files for himself or herself.
 */

import type { FieldMap } from './form-sheet.js';

type Names = [family: string, given: string, middle?: string];
const EYES = (list: string) => {
  const [black, blue, brown, gray, green, hazel, maroon, pink, other] = list.split(' ');
  return { black, blue, brown, gray, green, hazel, maroon, pink, other };
};
const HAIR = (list: string) => {
  const [bald, black, blond, brown, gray, red, sandy, white, other] = list.split(' ');
  return { bald, black, blond, brown, gray, red, sandy, white, other };
};
const weight = (m: FieldMap, role: string, ...at: string[]) => at.forEach((a, i) => m.t(`${role}.weight${i + 1}`, a));
const sex = (m: FieldMap, fact: string, male: string, female: string) => m.box(fact, 'male', male).box(fact, 'female', female);
const office = (m: FieldMap, attached: string, bar: string, account: string) => m.box('filing.g28', 'yes', attached).t('attorney.barNumber', bar).t('attorney.uscisAccount', account);
const contact = (m: FieldMap, role: string, phone: string, mobile: string, email: string) => m.t(`${role}.phone`, phone).t(`${role}.mobile`, ...(mobile ? [mobile] : [])).t(`${role}.email`, email);
const statement = (m: FieldMap, role: string, english: string, interpreter: string, language?: string, prepared?: string, by?: string) => {
  m.box(`${role}.reads`, 'english', english).box(`${role}.reads`, 'interpreter', interpreter);
  if (language) m.t(`${role}.language`, language);
  if (prepared) m.box('filing.hasPreparer', 'yes', prepared);
  if (by) m.t('preparer.printed', by);
};
const helper = (m: FieldMap, role: 'interpreter' | 'preparer', names: Names, company: string, phone: string, mobile: string, email: string) => contact(m.name(role, ...names).t(`${role}.company`, company), role, phone, mobile, email);

export const IMMIGRATION_FIELDS: Record<string, (m: FieldMap) => void> = {
  'g-28': (m) => {
    m.t('attorney.uscisAccount', 'Pt1Line1_USCISOnlineAcctNumber').name('attorney', 'Pt1Line2_FamilyName', 'Pt1Line2_GivenName', 'Pt1Line2_MiddleName').addr('firm', /^Pt1Line3_/);
    contact(m, 'attorney', 'Pt1Line4_DaytimeTelephoneNumber', 'Pt1Line5_MobileTelephoneNumber', 'Pt1Line6_Email').t('attorney.fax', 'Pt1Line7_FaxNumber');
    m.box('attorney.licensed', 'yes', 'Pt2Line1a_CheckBox1').t('attorney.barState', 'Pt2Line1a_Jurisdiction1').t('attorney.barNumber', 'Pt2Line1a_BarNumber1').t('firm.name', 'Pt2Line1c_NameofFirmOrOrganization');
    m.box('attorney.discipline', 'no', 'Pt2Line1b_Checkbox_AmNot').box('attorney.discipline', 'yes', 'Pt2Line1b_Checkbox_Am');
    m.pick('filing.g28As', 'Pt3Line5_Checkbox', { applicant: 'A', petitioner: 'P', requestor: 'R', beneficiary: 'BD', respondent: 'B' });
    m.name('client', 'Pt4Line1_FamilyName', 'Pt4Line1_GivenName', 'Pt4Line1_MiddleName').t('client.company', 'Pt4Line2_NameOfEntity').t('client.uscisAccount', 'Pt4Line4_USCISOnlineAcctNumber').t('client.alienNumber', 'Pt4Line5_ANumber');
    contact(m, 'client', 'Pt4Line6_DaytimeTelephoneNumber', 'Pt4Line7_MobileTelephoneNumber', 'Pt4Line8_EMail').addr('client', /^Pt4Line9b?_/);
  },

  'i-130': (m) => {
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber');
    for (const [is, seg] of [['spouse', 'Spouse'], ['parent', 'Parent'], ['sibling', 'Siblings'], ['child', 'Child']]) m.box('filing.relationship', is, `Pt1Line1_${seg}`);
    const p = 'petitioner';
    m.t(`${p}.alienNumber`, 'Pt2Line1_AlienNumber').t(`${p}.uscisAccount`, 'Pt2Line2_USCISOnlineActNumber').t(`${p}.ssn`, 'Pt2Line11_SSN').name(p, 'Pt2Line4a_FamilyName', 'Pt2Line4b_GivenName', 'Pt2Line4c_MiddleName').name(`${p}.other1`, 'Pt2Line5a_FamilyName', 'Pt2Line5b_GivenName', 'Pt2Line5c_MiddleName');
    m.t(`${p}.birthCity`, 'Pt2Line6_CityTownOfBirth').t(`${p}.birthCountry`, 'Pt2Line7_CountryofBirth').t(`${p}.birthDate`, 'Pt2Line8_DateofBirth');
    sex(m, `${p}.sex`, 'Pt2Line9_Male', 'Pt2Line9_Female').addr(p, /^Pt2Line10_/).box(`${p}.homeSame`, 'yes', 'Pt2Line11_Yes').box(`${p}.homeSame`, 'no', 'Pt2Line11_No');
    m.addr(`${p}.at`, /^Pt2Line12_/).t(`${p}.homeFrom`, 'Pt2Line13a_DateFrom').addr(`${p}.addr2`, /^Pt2Line14_/).t(`${p}.addr2.from`, 'Pt2Line15a_DateFrom').t(`${p}.addr2.to`, 'Pt2Line15b_DateTo');
    m.t(`${p}.marriages`, 'Pt2Line16_NumberofMarriages');
    for (const s of ['single', 'married', 'divorced', 'widowed', 'separated', 'annulled']) m.box(`${p}.marital`, s, `Pt2Line17_${s[0].toUpperCase()}${s.slice(1)}`);
    m.t(`${p}.marriageDate`, 'Pt2Line18_DateOfMarriage').t(`${p}.marriageCity`, 'Pt2Line19a_CityTown').t(`${p}.marriageState`, 'Pt2Line19b_State').t(`${p}.marriageProvince`, 'Pt2Line19c_Province').t(`${p}.marriageCountry`, 'Pt2Line19d_Country');
    m.name(`${p}.mate1`, 'PtLine20a_FamilyName', 'Pt2Line20b_GivenName', 'Pt2Line20c_MiddleName').t(`${p}.mate1.ended`, 'Pt2Line21_DateMarriageEnded').name(`${p}.mate2`, 'Pt2Line22a_FamilyName', 'Pt2Line22b_GivenName', 'Pt2Line22c_MiddleName').t(`${p}.mate2.ended`, 'Pt2Line23_DateMarriageEnded');
    m.name(`${p}.parent1`, 'Pt2Line24_FamilyName', 'Pt2Line24_GivenName', 'Pt2Line24_MiddleName').t(`${p}.parent1.birthDate`, 'Pt2Line25_DateofBirth').t(`${p}.parent1.birthCountry`, 'Pt2Line27_CountryofBirth').t(`${p}.parent1.city`, 'Pt2Line28_CityTownOrVillageOfResidence').t(`${p}.parent1.country`, 'Pt2Line29_CountryOfResidence');
    sex(m, `${p}.parent1.sex`, 'Pt2Line26_Male', 'Pt2Line26_Female');
    m.name(`${p}.parent2`, 'Pt2Line30a_FamilyName', 'Pt2Line30b_GivenName', 'Pt2Line30c_MiddleName').t(`${p}.parent2.birthDate`, 'Pt2Line31_DateofBirth').t(`${p}.parent2.birthCountry`, 'Pt2Line33_CountryofBirth').t(`${p}.parent2.city`, 'Pt2Line34_CityTownOrVillageOfResidence').t(`${p}.parent2.country`, 'Pt2Line35_CountryOfResidence');
    sex(m, `${p}.parent2.sex`, 'Pt2Line32_Male', 'Pt2Line32_Female');
    m.box(`${p}.usStatus`, 'citizen', 'Pt2Line36_USCitizen').box(`${p}.usStatus`, 'lpr', 'Pt2Line36_LPR').t(`${p}.lprClass`, 'Pt2Line40a_ClassOfAdmission').t(`${p}.lprDate`, 'Pt2Line40b_DateOfAdmission').t(`${p}.lprCity`, 'Pt2Line40d_CityOrTown').t(`${p}.lprState`, 'Pt2Line40e_State');
    m.t(`${p}.work1.company`, 'Pt2Line40_EmployerOrCompName').addr(`${p}.work1`, /^Pt2Line41_/).t(`${p}.work1.occupation`, 'Pt2Line42_Occupation').t(`${p}.work1.from`, 'Pt2Line43a_DateFrom');
    m.t(`${p}.work2.company`, 'Pt2Line44_EmployerOrOrgName').addr(`${p}.work2`, /^Pt2Line45_/).t(`${p}.work2.occupation`, 'Pt2Line46_Occupation').t(`${p}.work2.from`, 'Pt2Line47a_DateFrom').t(`${p}.work2.to`, 'Pt2Line47b_DateTo');
    m.pick(`${p}.ethnicity`, 'Pt3Line1_Ethnicity', { hispanic: 'H', not: 'NH' }).box(`${p}.race.white`, 'yes', 'Pt3Line2_Race_White').box(`${p}.race.asian`, 'yes', 'Pt3Line2_Race_Asian').box(`${p}.race.black`, 'yes', 'Pt3Line2_Race_Black').box(`${p}.race.indian`, 'yes', 'Pt3Line2_Race_AmericanIndianAlaskaNative').box(`${p}.race.pacific`, 'yes', 'Pt3Line2_Race_NativeHawaiianOtherPacificIslander');
    m.t(`${p}.heightFeet`, 'Pt3Line3_HeightFeet').t(`${p}.heightInches`, 'Pt3Line3_HeightInches').pick(`${p}.eyes`, 'Pt3Line5_EyeColor', EYES('BLK BLU BRN GRAY GRN HZL MRN PNK OTH')).pick(`${p}.hair`, 'Pt3Line6_HairColor', HAIR('BLD BLK BND BRN GRY RED SDY WHT OTH'));
    weight(m, p, 'Pt3Line4_Pound1', 'Pt3Line4_Pound2', 'Pt3Line4_Pound3');

    const b = 'beneficiary';
    m.t(`${b}.alienNumber`, 'Pt4Line1_AlienNumber').t(`${b}.uscisAccount`, 'Pt4Line2_USCISOnlineActNumber').t(`${b}.ssn`, 'Pt4Line3_SSN').name(b, 'Pt4Line4a_FamilyName', 'Pt4Line4b_GivenName', 'Pt4Line4c_MiddleName').name(`${b}.other1`, 'P4Line5a_FamilyName', 'Pt4Line5b_GivenName', 'Pt4Line5c_MiddleName');
    m.t(`${b}.birthCity`, 'Pt4Line7_CityTownOfBirth').t(`${b}.birthCountry`, 'Pt4Line8_CountryOfBirth').t(`${b}.birthDate`, 'Pt4Line9_DateOfBirth').addr(`${b}.at`, /^Pt4Line11_/);
    sex(m, `${b}.sex`, 'Pt4Line9_Male', 'Pt4Line9_Female').t(`${b}.marriages`, 'Pt4Line17_NumberofMarriages').pick(`${b}.marital`, 'Pt4Line18_MaritalStatus', { widowed: 'W', annulled: 'A', separated: 'S', single: 'SNM', married: 'M', divorced: 'D' });
    contact(m, b, 'Pt4Line14_DaytimePhoneNumber', 'Pt4Line15_MobilePhoneNumber', 'Pt4Line16_EmailAddress');
    m.t(`${b}.marriageDate`, 'Pt4Line19_DateOfMarriage').t(`${b}.marriageCity`, 'Pt4Line20a_CityTown').t(`${b}.marriageState`, 'Pt4Line20b_State').t(`${b}.marriageProvince`, 'Pt4Line20c_Province').t(`${b}.marriageCountry`, 'Pt4Line20d_Country');
    m.name(`${b}.mate1`, 'Pt4Line16a_FamilyName', 'Pt4Line16b_GivenName', 'Pt4Line16c_MiddleName').t(`${b}.mate1.ended`, 'Pt4Line17_DateMarriageEnded[0]').name(`${b}.mate2`, 'Pt4Line18a_FamilyName', 'Pt4Line18b_GivenName', 'Pt4Line18c_MiddleName').t(`${b}.mate2.ended`, 'Pt4Line17_DateMarriageEnded[1]');
    [[30, 31, 32, '49_CountryOfBirth[0]'], [34, 35, 36, '37_CountryOfBirth'], [38, 39, 40, '41_CountryOfBirth'], [42, 43, 44, '45_CountryOfBirth'], [46, 47, 48, '49_CountryOfBirth[1]']].forEach(([n, r, d, c], i) => {
      m.name(`${b}.kin${i + 1}`, `Pt4Line${n}a_FamilyName`, `Pt4Line${n}b_GivenName`, `Pt4Line${n}c_MiddleName`).t(`${b}.kin${i + 1}.relationship`, `Pt4Line${r}_Relationship`).t(`${b}.kin${i + 1}.birthDate`, `Pt4Line${d}_DateOfBirth`).t(`${b}.kin${i + 1}.birthCountry`, `Pt4Line${c}`);
    });
    m.box(`${b}.everInUS`, 'yes', 'Pt4Line20_Yes').box(`${b}.everInUS`, 'no', 'Pt4Line20_No').t(`${b}.admissionClass`, 'Pt4Line21a_ClassOfAdmission').t(`${b}.i94`, 'Pt4Line21b_ArrivalDeparture').t(`${b}.entryDate`, 'Pt4Line21c_DateOfArrival').t(`${b}.stayUntil`, 'Pt4Line21d_DateExpired');
    m.t(`${b}.passport`, 'Pt4Line22_PassportNumber').t(`${b}.travelDoc`, 'Pt4Line23_TravelDocNumber').t(`${b}.passportCountry`, 'Pt4Line24_CountryOfIssuance').t(`${b}.passportExpires`, 'Pt4Line25_ExpDate');
    m.t(`${b}.work1.company`, 'Pt4Line26_NameOfCompany').addr(`${b}.work1`, /^Pt4Line26_/, 0, /NameOfCompany/).t(`${b}.work1.from`, 'Pt4Line27_DateEmploymentBegan');
    contact(m, p, 'Pt6Line3_DaytimePhoneNumber', 'Pt6Line4_MobileNumber', 'Pt6Line5_Email');
    statement(m, p, 'Pt6Line1Checkbox[0]', 'Pt6Line1Checkbox[1]', 'Pt6Line1b_Language', 'Pt6Line2_Checkbox', 'Pt6Line2_RepresentativeName');
    helper(m, 'interpreter', ['Pt7Line1a_InterpreterFamilyName', 'Pt7Line1b_InterpreterGivenName'], 'Pt7Line2_InterpreterBusinessorOrg', 'Pt7Line4_InterpreterDaytimeTelephone', 'Pt4Line53_DaytimePhoneNumber', 'Pt7Line5_Email').addr('interpreter', /^Pt7Line3_/).t('interpreter.language', 'Pt7_NameofLanguage');
    helper(m, 'preparer', ['Pt8Line1a_PreparerFamilyName', 'Pt8Line1b_PreparerGivenName'], 'Pt8Line2_BusinessName', 'Pt8Line4_DaytimePhoneNumber', 'Pt8Line5_PreparerFaxNumber', 'Pt8Line6_Email').addr('preparer', /^Pt8Line3_/).box('preparer.isAttorney', 'no', 'Pt8Line7_Checkbox[0]').box('preparer.isAttorney', 'yes', 'Pt8Line7_Checkbox[1]');
    m.more(`${p}.other`, 2, 'Other name used by the petitioner', '1', '2', '5').more(`${p}.addr`, 3, 'Earlier address of the petitioner', '2', '2', '14').more(`${p}.mate`, 3, 'Earlier spouse of the petitioner', '3', '2', '22').more(`${p}.work`, 3, 'Earlier employment of the petitioner', '4', '2', '46');
    m.more(`${b}.other`, 2, 'Other name used by the beneficiary', '5', '4', '5').more(`${b}.mate`, 3, 'Earlier spouse of the beneficiary', '6', '4', '23').more(`${b}.kin`, 6, 'Spouse or child of the beneficiary', '7', '4', '41');
  },

  'i-130a': (m) => {
    const b = 'beneficiary';
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber');
    m.t(`${b}.alienNumber`, 'Pt1Line1_AlienNumber').t(`${b}.uscisAccount`, 'Pt2Line3_USCISELISActNumber').name(b, 'Pt1Line3a_FamilyName', 'Pt1Line3b_GivenName', 'Pt1Line3c_MiddleName');
    m.addr(`${b}.at`, /^Pt1Line4[a-h]_/).t(`${b}.homeFrom`, 'Pt1Line5a_DateFrom').addr(`${b}.addr2`, /^Pt1Line6[a-h]_/).t(`${b}.addr2.from`, 'Pt1Line7a_DateFrom').t(`${b}.addr2.to`, 'Pt1Line7b_DateTo');
    m.addr(`${b}.abroad`, /^Pt1Line8[a-f]_/).t(`${b}.abroad.from`, 'Pt1Line9a_DateFrom').t(`${b}.abroad.to`, 'Pt1Line9b_DateTo');
    m.name(`${b}.parent1`, 'Pt1Line10_FamilyName', 'Pt1Line10_GivenName', 'Pt1Line10_MiddleName').t(`${b}.parent1.birthDate`, 'Pt1Line11_DateofBirth').t(`${b}.parent1.birthCity`, 'Pt1Line12CityTownOfBirth').t(`${b}.parent1.birthCountry`, 'Pt1Line13_CountryofBirth').t(`${b}.parent1.city`, 'Pt1Line14_CountryofBirth').t(`${b}.parent1.country`, 'Pt1Line15_CountryofResidence');
    m.name(`${b}.parent2`, 'Pt1Line16_FamilyName', 'Pt1Line16_GivenName', 'Pt1Line16_MiddleName').t(`${b}.parent2.birthDate`, 'Pt1Line17_DateofBirth').t(`${b}.parent2.birthCity`, 'Pt1Line18_CityTownOfBirth').t(`${b}.parent2.birthCountry`, 'Pt1Line19_CountryofBirth').t(`${b}.parent2.city`, 'Pt1Line20_CityTownVillageofRes').t(`${b}.parent2.country`, 'Pt1Line21_CountryofResidence');
    sex(m, `${b}.parent1.sex`, 'Pt1Line12_Male', 'Pt1Line12_Female');
    sex(m, `${b}.parent2.sex`, 'Pt1Line19_Male', 'Pt1Line19_Female');
    m.t(`${b}.work1.company`, 'Pt2Line1_EmployerOrCompName').addr(`${b}.work1`, /^Pt2Line2[a-h]_/).t(`${b}.work1.occupation`, 'Pt2Line3_Occupation').t(`${b}.work1.from`, 'Pt2Line4a_DateFrom');
    m.t(`${b}.work2.company`, 'Pt2Line5_EmployerOrCompName').addr(`${b}.work2`, /^Pt2Line6_/).t(`${b}.work2.occupation`, 'Pt2Line7_Occupation').t(`${b}.work2.from`, 'Pt2Line8a_DateFrom').t(`${b}.work2.to`, 'Pt2Line8b_DateTo');
    m.t(`${b}.workAbroad.company`, 'Pt3Line1_EmployerOrCompName').addr(`${b}.workAbroad`, /^Pt3Line2[a-h]_/).t(`${b}.workAbroad.occupation`, 'Pt3Line3_Occupation').t(`${b}.workAbroad.from`, 'Pt3Line4a_DateFrom').t(`${b}.workAbroad.to`, 'Pt3Line4b_DateTo');
    contact(m, b, 'Pt4Line3_DaytimePhoneNumber1', 'Pt4Line4_MobileNumber1', 'Pt4Line5_Email');
    statement(m, b, 'Pt4Line1Checkbox[1]', 'Pt4Line1Checkbox[0]', 'Pt4Line1b_Language', 'Pt4_Checkbox', 'Pt4Line2_RepresentativeName');
    helper(m, 'interpreter', ['Pt5Line1a_InterpreterFamilyName', 'Pt5Line1b_InterpreterGivenName'], 'Pt5Line2_InterpreterBusinessorOrg', 'Pt5Line4_InterpreterDaytimeTelephone[0]', 'Pt5Line4_InterpreterDaytimeTelephone[1]', 'Pt5Line5_Email').addr('interpreter', /^Pt5Line3[a-h]_/).t('interpreter.language', 'Pt5_NameofLanguage');
    helper(m, 'preparer', ['Pt6Line1a_PreparerFamilyName', 'Pt6Line1b_PreparerGivenName'], 'Pt6Line2_BusinessName', 'Pt6Line4_DaytimePhoneNumber', 'Pt6Line5_PreparerFaxNumber', 'Pt6Line6_Email').addr('preparer', /^Pt6Line3[a-h]_/).box('preparer.isAttorney', 'no', 'Pt6Line7_Checkbox[0]').box('preparer.isAttorney', 'yes', 'Pt6Line7_Checkbox[1]');
    m.more(`${b}.addr`, 3, 'Earlier address', '1', '1', '6').more(`${b}.work`, 3, 'Earlier employment', '2', '2', '5');
  },

  'i-485': (m) => {
    const b = 'beneficiary';
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber').again(`${b}.alienNumber`, /^Pt1Line4_AlienNumber\[/).name(b, 'Pt1Line1_FamilyName', 'Pt1Line1_GivenName', 'Pt1Line1_MiddleName');
    m.name(`${b}.other1`, 'Pt1Line2_FamilyName', 'Pt1Line2_GivenName', 'Pt1Line2_MiddleName').name(`${b}.other2`, 'Pt1Line2a_FamilyName', 'Pt1Line2a_GivenName', 'Pt1Line2a_MiddleName').t(`${b}.birthDate`, 'Pt1Line3_DOB').box(`${b}.hasAlien`, 'yes', 'Pt1Line4_YN[0]').box(`${b}.hasAlien`, 'no', 'Pt1Line4_YN[1]');
    m.pick(`${b}.sex`, 'Pt1Line6_CB_Sex', { male: 'M', female: 'F' }).t(`${b}.birthCity`, 'Pt1Line7_CityTownOfBirth').t(`${b}.birthCountry`, 'Pt1Line7_CountryOfBirth').t(`${b}.citizenship`, 'Pt1Line8_CountryofCitizenshipNationality').t(`${b}.uscisAccount`, 'Pt1Line9_USCISAccountNumber');
    m.t(`${b}.passportOrTravelDoc`, 'Pt1Line10_PassportNum').t(`${b}.passportExpires`, 'Pt1Line10_ExpDate').t(`${b}.passportCountry`, 'Pt1Line10_Passport').t(`${b}.visaNumber`, 'Pt1Line10_VisaNum').t(`${b}.visaDate`, 'Pt1Line10_NonImmDate').t(`${b}.entryCity`, 'Pt1Line10_CityTown').t(`${b}.entryState`, 'Pt1Line10_State').t(`${b}.entryDate`, 'Pt1Line10_DateofArrival');
    m.t(`${b}.stayUntil`, 'Pt1Line12_Date').t(`${b}.admissionClass`, 'Pt1Line12_Status').t(`${b}.i94`, 'P1Line12_I94').t(`${b}.currentStatus`, 'Pt1Line14_Status').t(`${b}.statusUntil`, 'Pt1Line15_Date');
    m.addr(`${b}.at`, /^(?:Pt1Line18US_|Pt1Line18_(?=CityOrTown|State|ZipCode|StreetNumberName))/).t(`${b}.homeFrom`, 'Pt1Line18_Date').box(`${b}.homeSame`, 'yes', 'Pt1Line18_YN[0]').box(`${b}.homeSame`, 'no', 'Pt1Line18_YN[1]').addr(`${b}.mail`, /^Pt1Line18_Current/);
    m.box(`${b}.home5`, 'yes', 'Pt1Line18_last5yrs_YN[0]').box(`${b}.home5`, 'no', 'Pt1Line18_last5yrs_YN[1]').addr(`${b}.addr2`, /^Pt1Line18_Prior(?:Address)?/).t(`${b}.addr2.from`, 'Pt1Line18_PriorDateFrom').t(`${b}.addr2.to`, 'Pt1Line18PriorDateTo');
    m.addr(`${b}.abroad`, /^Pt1Line18_Recent/).t(`${b}.abroad.from`, 'Pt1Line18_RecentDateFrom').t(`${b}.abroad.to`, 'Pt1Line18_RecentDateTo').t(`${b}.ssn`, 'Pt1Line19_SSN');
    m.pick('filing.adjustCategory', 'Pt2Line3a_CB', { spouse: '3a0', child: '3a1', parent: '3a2' });
    m.t(`${b}.work1.company`, 'Pt4Line7_EmployerName[0]').t(`${b}.work1.occupation`, 'Pt4Line7_EmployerName[1]').t(`${b}.work1.company`, 'Pt4Line7_EmployerName[2]').t(`${b}.work1.street`, 'Part4Line7_StreetName[0]').addr(`${b}.work1`, /^P4Line7_/).t(`${b}.work1.from`, 'Pt4Line7_DateFrom').t(`${b}.work1.until`, 'Pt4Line7_DateTo');
    m.t(`${b}.workAbroad.occupation`, 'Pt4Line8_Occupation').t(`${b}.workAbroad.company`, 'Pt4Line8_EmployerName').addr(`${b}.workAbroad`, /^P4Line8_/).t(`${b}.workAbroad.from`, 'Pt4Line8_DateFrom').t(`${b}.workAbroad.to`, 'Pt4Line8_DateTo');
    m.name(`${b}.parent1`, 'Pt5Line1_FamilyName', 'Pt5Line1_GivenName', 'Pt5Line1_MiddleName').t(`${b}.parent1.birthDate`, 'Pt5Line3_DateofBirth').t(`${b}.parent1.birthCountry`, 'Pt5Line5_CityTownOfBirth').name(`${b}.parent2`, 'Pt5Line6_FamilyName', 'Pt5Line6_GivenName', 'Pt5Line6_MiddleName').t(`${b}.parent2.birthDate`, 'Pt5Line8_DateofBirth[0]').t(`${b}.parent2.birthCountry`, 'Pt5Line10_CityTownOfBirth');
    m.pick(`${b}.marital`, 'Pt6Line1_MaritalStatus', { single: '1', married: '2', divorced: '3', widowed: '4', annulled: '5', separated: '7' }).t(`${b}.marriages`, 'Pt6Line3_TimesMarried');
    m.name(`${b}.spouse`, 'Pt6Line4_FamilyName', 'Pt6Line4_GivenName', 'Pt6Line4_MiddleName').t(`${b}.spouse.alienNumber`, 'Pt6Line5_AlienNumber').t(`${b}.spouse.birthDate`, 'Pt5Line8_DateofBirth[1]').t(`${b}.spouse.birthCountry`, 'Pt6Line7_Country').addr(`${b}.spouseAt`, /^(?:P6|Part6)Line8_/);
    m.t(`${b}.marriageCity`, 'Pt6Line10_CityTownOfBirth[0]').t(`${b}.marriageRegion`, 'Pt6Line10_State[0]').t(`${b}.marriageCountry`, 'Pt6Line10_Country[0]').t(`${b}.marriageDate`, 'Pt5Line8_DateofBirth[2]');
    m.name(`${b}.prior1`, 'Pt6Line12_FamilyName', 'Pt6Line12_GivenName', 'Pt6Line12_MiddleName').t(`${b}.prior1.birthDate`, 'Pt5Line8_DateofBirth[3]').t(`${b}.prior1.birthCountry`, 'Pt6Line14_Country').t(`${b}.prior1.citizenship`, 'Pt6Line15_Country').t(`${b}.prior1.married`, 'Pt6Line16_DateofBirth[0]').t(`${b}.prior1.ended`, 'Pt6Line16_DateofBirth[1]');
    m.t(`${b}.children`, 'Pt6Line1_TotalChildren');
    for (const [i, line] of [[1, 'Pt7Line2'], [2, 'Pt7Line3']] as Array<[number, string]>) {
      const c = `${b}.child${i}`;
      m.name(c, `${line}_FamilyName`, `${line}_GivenName`, `${line}_MiddleName`).t(`${c}.alienNumber`, `${line}_AlienNumber`).t(`${c}.birthDate`, `${line}_DateofBirth`).t(`${c}.birthCountry`, `${line}_Country`).t(`${c}.relationship`, `${line}_Relationship`).pick(`${c}.applying`, `${line}_YN`, { yes: 'Y', no: 'N' });
    }
    m.pick(`${b}.ethnicity`, 'Pt7Line1_Ethnicity', { hispanic: 'H', not: 'N' });
    for (const [is, box] of [['white', 'WH'], ['asian', 'AS'], ['black', 'BL'], ['indian', 'AI'], ['pacific', 'HW']]) m.pick(`${b}.race.${is}`, 'Pt7Line2_Race', { yes: box });
    m.t(`${b}.heightFeet`, 'Pt7Line3_HeightFeet').t(`${b}.heightInches`, 'Pt7Line3_HeightInches').pick(`${b}.eyes`, 'Pt7Line5_Eyecolor', EYES('BL BU BN GR GN HA MA PN UN')).pick(`${b}.hair`, 'Pt7Line6_Haircolor', HAIR('NH BL BN BR GR RD SA WH OT'));
    weight(m, b, 'Pt7Line4_Weight1', 'Pt7Line4_Weight2', 'Pt7Line4_Weight3');
    contact(m, b, 'Pt3Line3_DaytimePhoneNumber1', 'Pt3Line4_MobileNumber1', 'Pt3Line5_Email');
    helper(m, 'interpreter', ['Pt11Line1a_FamilyName', 'Pt11Line1b_GivenName'], 'Pt11Line2_OrgName', 'P3_Line4_DaytimeTelePhoneNumber', 'P3_Line5_MobileTelePhoneNumber', 'P3_Line6_Email').t('interpreter.language', 'Part11_NameofLanguage');
    helper(m, 'preparer', ['Pt12Line1_PreparerFamilyName', 'Pt12Line1a_PreparerGivenName'], 'Pt12Line2_BusinessName', 'Pt12Line3_PreparerDaytimePhoneNumber1', 'Pt12Line4_PreparerMobileNumber', 'Pt12Line5_PreparerEmail');
    m.more(`${b}.other`, 3, 'Other name used', '1', '1', '2').more(`${b}.addr`, 3, 'Earlier address', '4', '1', '18').more(`${b}.work`, 2, 'Earlier employment or school', '8', '4', '7').more(`${b}.prior`, 2, 'Prior spouse', '11', '6', '11').more(`${b}.child`, 3, 'Child', '12', '7', '3');
  },

  'i-765': (m) => {
    const b = 'beneficiary';
    office(m, 'CheckBox1', 'attorneyBarNumber', 'USCISELISAcctNumber').pick('filing.eadReason', 'Part1_Checkbox', { initial: '1', replacement: '2', renewal: '3' });
    m.name(b, '1:Line1a_FamilyName', '1:Line1b_GivenName', '1:Line1c_MiddleName').name(`${b}.other1`, 'Line2a_FamilyName', 'Line2b_GivenName', 'Line2c_MiddleName').name(`${b}.other2`, 'Line3a_FamilyName[1]', 'Line3b_GivenName[1]', 'Line3c_MiddleName[1]').name(`${b}.other3`, 'Line3a_FamilyName[0]', 'Line3b_GivenName[0]', 'Line3c_MiddleName[0]');
    m.t(`${b}.careOf`, 'Line4a_InCareofName').t(`${b}.street`, 'Line4b_StreetNumberName').addr(b, /^Pt2Line5_/).pick(`${b}.homeSame`, 'Part2Line5_Checkbox', { yes: 'Y', no: 'N' }).addr(`${b}.home`, /^Pt2Line7_/);
    m.t(`${b}.alienNumber`, '2:Line7_AlienNumber').t(`${b}.uscisAccount`, 'Line8_ElisAccountNumber').t(`${b}.ssn`, 'Line12b_SSN');
    sex(m, `${b}.sex`, 'Line9_Checkbox[1]', 'Line9_Checkbox[0]').pick(`${b}.marital`, 'Line10_Checkbox', { single: 'Single', married: 'Married', divorced: 'Divorced', widowed: 'Widowed' });
    m.t(`${b}.citizenship`, 'Line17a_CountryOfBirth').t(`${b}.citizenship2`, 'Line17b_CountryOfBirth').t(`${b}.birthCity`, 'Line18a_CityTownOfBirth').t(`${b}.birthState`, 'Line18b_CityTownOfBirth').t(`${b}.birthCountry`, 'Line18c_CountryOfBirth').t(`${b}.birthDate`, 'Line19_DOB');
    m.t(`${b}.i94`, 'Line20a_I94Number').t(`${b}.passport`, 'Line20b_Passport').t(`${b}.travelDoc`, 'Line20c_TravelDoc').t(`${b}.passportCountry`, 'Line20d_CountryOfIssuance').t(`${b}.passportExpires`, 'Line20e_ExpDate').t(`${b}.entryDate`, 'Line21_DateOfLastEntry').t(`${b}.entryPlace`, 'place_entry').t(`${b}.admissionClass`, 'Line23_StatusLastEntry').t(`${b}.currentStatus`, 'Line24_CurrentStatus').t(`${b}.sevis`, 'Line26_SEVISnumber');
    m.t('filing.ead1', 'section_1').t('filing.ead2', 'section_2').t('filing.ead3', 'section_3');
    contact(m, b, 'Pt3Line3_DaytimePhoneNumber1', 'Pt3Line4_MobileNumber1', 'Pt3Line5_Email');
    statement(m, b, 'Pt3Line1Checkbox[1]', 'Pt3Line1Checkbox[0]', 'Pt3Line1b_Language', 'Part3_Checkbox', 'Pt3Line2_RepresentativeName');
    helper(m, 'interpreter', ['Pt4Line1a_InterpreterFamilyName', 'Pt4Line1b_InterpreterGivenName'], 'Pt4Line2_InterpreterBusinessorOrg', 'Pt4Line4_InterpreterDaytimeTelephone', 'Pt4Line5_MobileNumber', 'Pt4Line6_Email').addr('interpreter', /^Pt5Line3[a-h]_/).t('interpreter.language', 'Part4_NameofLanguage');
    helper(m, 'preparer', ['Pt5Line1a_PreparerFamilyName', 'Pt5Line1b_PreparerGivenName'], 'Pt5Line2_BusinessName', 'Pt5Line4_DaytimePhoneNumber1', 'Pt5Line5_PreparerFaxNumber', 'Pt5Line6_Email').addr('preparer', /^Pt6Line3[a-h]_/, 5).box('preparer.isAttorney', 'no', 'Part5Line7_Checkbox[0]').box('preparer.isAttorney', 'yes', 'Part5Line7_Checkbox[1]');
    m.more(`${b}.other`, 4, 'Other name used', '1', '2', '4');
  },

  'i-131': (m) => {
    const b = 'beneficiary';
    m.box('filing.g28', 'yes', 'G28_Attached').name(b, '4:Part2_Line1_FamilyName', '4:Part2_Line1_GivenName', '4:Part2_Line1_MiddleName');
    for (const n of [1, 2, 3]) m.name(`${b}.other${n}`, `Part2_Line2_FamilyName${n}`, `Part2_Line2_GivenName${n}`, `Part2_Line2_MiddleName${n}`);
    m.addr(b, /^Part2_Line3_/).addr(`${b}.home`, /^Part2_Line4_/).t(`${b}.alienNumber`, '6:Part2_Line5_AlienNumber').t(`${b}.birthCountry`, 'Part2_Line6_CountryOfBirth').t(`${b}.citizenship`, 'Part2_Line7_CountryOfCitizenshiporNationality').pick(`${b}.sex`, 'Part2_Line8_Gender', { male: 'M', female: 'F' }).t(`${b}.birthDate`, 'Part2_Line9_DateOfBirth').t(`${b}.ssn`, 'Part2_Line10_SSN').t(`${b}.uscisAccount`, 'Part2_Line11_USCISOnlineAcctNumber');
    m.t(`${b}.admissionClass`, 'Part2_Line12_ClassofAdmission').t(`${b}.i94`, 'Part2_Line13_I94RecordNo').t(`${b}.stayUntil`, 'Part2_Line14_I94ExpDate');
    m.pick(`${b}.ethnicity`, 'P3_Line1_Ethnicity', { hispanic: 'H', not: 'NH' }).box(`${b}.race.white`, 'yes', 'P3_Line2_Race_White').box(`${b}.race.asian`, 'yes', 'P3_Line2_Race_Asian').box(`${b}.race.black`, 'yes', 'P3_Line2_Race_Black').box(`${b}.race.indian`, 'yes', 'P3_Line2_Race_American').box(`${b}.race.pacific`, 'yes', 'P3_Line2_Race_Hawaiian');
    m.t(`${b}.heightFeet`, 'P3_Line3_HeightFeet').t(`${b}.heightInches`, 'P3_Line3_HeightInches').pick(`${b}.eyes`, 'P3_Line5_EyeColor', EYES('BLK BLU BRN GRY GRN HZL MRN PNK OTH')).pick(`${b}.hair`, 'P3_Line6_HairColor', HAIR('BLD BLK BND BRN GRY RED SDY WHT OTH'));
    weight(m, b, 'P3_Line4_Pound1', 'P3_Line4_Pound2', 'P3_Line4_Pound3');
    contact(m, b, 'Part9_Line1_DayPhone', 'Part9_Line2_MobilePhone', 'Part9_Line3_Email');
    helper(m, 'interpreter', ['Part10_Line1_InterpreterFamilyName', 'Part10_Line1_InterpreterGivenName'], 'Part10_Line2_NameofBusinessorOrgName', 'Part10_Line3_DayPhone', 'Part10_Line4_MobilePhone', 'Part10_Line5_Email').t('interpreter.language', 'P10_Language');
    helper(m, 'preparer', ['Part11_Line1_FamilyName', 'Part11_Line1_GivenName'], 'Part11_Line2_NameofBusinessorOrgName', 'Part11_Line3_DayPhone', 'Part11_Line4_MobilePhone', 'Part11_Line5_Email');
    m.more(`${b}.other`, 4, 'Other name used', '5', '2', '2');
  },

  'i-864': (m) => {
    const s = 'sponsor';
    const b = 'beneficiary';
    office(m, 'G28-CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber').pick(`${s}.basis`, 'P1_Line1a-f_CB', { petitioner: '1A', worker: '1B', owner: '1C', joint: '1D', joint2: '1E', substitute: '1F' });
    m.name(s, 'P4_Line1a_FamilyName', 'P4_Line1b_GivenName', 'P4_Line1c_MiddleName').addr(s, /^P4_Line2[a-j]_/).pick(`${s}.homeSame`, 'P1_Line3_Checkbox', { yes: 'Y', no: 'N' }).addr(`${s}.home`, /^P4_Line4[a-i]_/).t(`${s}.domicile`, 'P4_Line5_CountryOfDomicile').t(`${s}.birthDate`, 'P4_Line6_DateOfBirth').t(`${s}.birthCountry`, 'P4_Line7_CityofBirth').t(`${s}.ssn`, 'P4_Line10_SocialSecurityNumber');
    m.box(`${s}.usStatus`, 'citizen', 'P4_Line11a_Checkbox').box(`${s}.usStatus`, 'national', 'P4_Line11b_Checkbox').box(`${s}.usStatus`, 'lpr', 'P4_Line11c_Checkbox').t(`${s}.alienNumber`, 'P4_Line12_AlienNumber').t(`${s}.uscisAccount`, 'P4_Line13_AcctIdentifier').pick(`${s}.military`, 'P4_Line14_Checkboxes', { yes: 'Y', no: 'N' });
    m.name(b, 'P2_Line1a_FamilyName', 'P2_Line1b_GivenName', 'P2_Line1c_MiddleName').addr(b, /^P2_Line2_/).t(`${b}.citizenship`, 'P2_Line3_CountryCitizenship').t(`${b}.birthDate`, 'P2_Line4_DateOfBirth').t(`${b}.alienNumber`, 'P2_Line5_AlienNumber[0]').t(`${b}.uscisAccount`, 'Pt2_Line6_USCISOnlineAcctNumber').t(`${b}.phone`, 'P2_Line7_DaytimePhoneNumber').box('sponsor.principal', 'yes', 'P3_Line1_Checkbox[0]').box('sponsor.principal', 'no', 'P3_Line1_Checkbox[1]').box('filing.hasAlong', 'yes', 'P3_Line2_SponsoringFamily[0]');
    const family: Array<[number, string, string, string, string]> = [[3, '4', '_DateOfBirth', 'P2_Line5_AlienNumber[1]', '7'], [8, '9', '10_DateOfBirth', 'P3_Line11_AlienNumber', '12'], [13, '14', '15_DateOfBirth', 'P2_Line5_AlienNumber[2]', '17'], [18, '19', '20_DateOfBirth', 'P3_Line21_AlienNumber', '22']];
    family.forEach(([n, relation, born, alien, account], i) => {
      const a = `${b}.along${i + 1}`;
      m.name(a, `P3_Line${n}a_FamilyName`, `P3_Line${n}b_GivenName`, `P3_Line${n}c_MiddleName`).t(`${a}.relationship`, `P3_Line${relation}_Relationship`).t(`${a}.birthDate`, `P3_Line${born}`).t(`${a}.alienNumber`, alien).t(`${a}.uscisAccount`, `P3_Line${account}_AcctIdentifier`);
    });
    m.t('filing.immigrants', 'P3_Line28_TotalNumberofImmigrants').t(`${s}.countSpouse`, 'P5_Line3_Married').t(`${s}.dependents`, 'P5_Line4_DependentChildren').t(`${s}.otherDependents`, 'P5_Line5_OtherDependents').t(`${s}.sponsored`, 'P5_Line6_Sponsors').t(`${s}.householdIncome`, 'P5_Line7_SameResidence').t(`${s}.size`, 'Override');
    m.box(`${s}.employment`, 'employed', 'P6_Line1_Checkbox[0]').box(`${s}.employment`, 'self', 'P6_Line4_Checkbox').box(`${s}.employment`, 'retired', 'P6_Line5_Checkbox').box(`${s}.employment`, 'unemployed', 'P6_Line6_Checkbox');
    m.t(`${s}.employedAs`, 'P6_Line1a_NameofEmployer').t(`${s}.employer`, 'P6_Line1a1_NameofEmployer').t(`${s}.employer2`, 'P6_Line1a2_NameofEmployer').t(`${s}.selfAs`, 'P6_Line4a_SelfEmployedAs').t(`${s}.retiredSince`, 'P6_Line5a_DateRetired').t(`${s}.unemployedSince`, 'P6_Line6a_DateofUnemployment').t(`${s}.income`, 'P6_Line2_TotalIncome');
    m.t('household.counted', 'P6_Line3_Name').t('household.countedAs', 'P6_Line4_Relationship').t('household.combined', 'P6_Line5_CurrentIncome').t(`${s}.totalIncome`, 'P6_Line15_TotalHouseholdIncome').pick(`${s}.filedTaxes`, 'P6_Line18a_Checkbox', { yes: 'Y', no: 'N' });
    ['a', 'b', 'c'].forEach((l, i) => m.t(`${s}.taxYear${i + 1}`, `P6_Line19${l}_TaxYear`).t(`${s}.taxIncome${i + 1}`, `P6_Line19${l}_TotalIncome`));
    m.t(`${s}.cash`, 'P7_Line1_BalanceofAccounts').t(`${s}.realEstate`, 'P7_Line2_RealEstate').t(`${s}.stocks`, 'P7_Line3_StocksBonds').t(`${s}.assets`, 'P7_Line4_Total');
    contact(m, s, 'P8_Line3_DaytimeTelephoneNumber', 'P8_Line4_MobileTelephoneNumber', 'P7Line7_EmailAddress');
    statement(m, s, 'P6_Line1_Checkbox[1]', 'P6_Line1_Checkbox[2]', 'P8_Line1b_language', 'P8_Line2_Checkbox', 'P8_Line2_Attorney');
    helper(m, 'interpreter', ['P9_Line1a_InterpretersFamilyName', 'P9_Line1b_InterpretersGivenName'], 'P8Line2_InterpretersBusinessName', 'P9_Line4_InterpretersDaytimePhoneNumber[0]', 'P9_Line4_InterpretersDaytimePhoneNumber[1]', 'P9_Line5_InterpretersEmailAddress').t('interpreter.language', 'P9_Language');
    helper(m, 'preparer', ['P10_Line1a_PreparersFamilyName', 'P10_Line1b_PreparersGivenName'], 'P10_Line2_PreparersBusinessName', 'P10_Line4_PreparersDaytimePhoneNumber', 'P10_Line5_PreparersFaxNumber', 'P10_Line6_PreparersEmailAddress');
    m.more(`${b}.along`, 5, 'Family member immigrating with the principal', '4', '3', '7');
  },

  'i-864a': (m) => {
    const h = 'household';
    const b = 'beneficiary';
    office(m, 'G28-CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAccountNumber').name(h, 'P1_Line1a_FamilyName', 'P1_Line1b_GivenName', 'P1_Line1c_MiddleName').addr(h, /^P1_Line2_/).pick(`${h}.homeSame`, 'P1_Line3_CB', { yes: 'Y', no: 'N' }).addr(`${h}.home`, /^P1_Line4_/);
    m.t(`${h}.birthDate`, 'P1_Line5_DateOfBirth').t(`${h}.birthCountry`, 'P1_Line6_CountryofBirth').t(`${h}.ssn`, 'P1_Line7_SSN').t(`${h}.alienNumber`, 'P1_Line8_AlienNumber').t(`${h}.uscisAccount`, 'P1_Line9_USCISOnlineAcctNumber');
    m.pick(`${h}.basis`, 'P2_Line1-3_Checkbox', { immigrant: 'A', immigrantMember: 'B', member: 'C' }).pick(`${h}.relation`, 'P2_Line3_A_Relationship', { Spouse: '1', 'Son or daughter': '2', Parent: '3', 'Brother or sister': '4', 'Other dependent': '5' });
    m.box(`${h}.employment`, 'employed', 'P3_Line1_Employment').box(`${h}.employment`, 'self', 'P3_Line4_Employment').box(`${h}.employment`, 'retired', 'P3_Line5_Employment').box(`${h}.employment`, 'unemployed', 'P3_Line6_Employment');
    m.t(`${h}.employedAs`, 'P3_Line1a_Employed').t(`${h}.employer`, 'P3_Line2_Employed').t(`${h}.employer2`, 'P3_Line3_Employed').t(`${h}.selfAs`, 'P3_Line4a_SelfEmployedDescription').t(`${h}.retiredSince`, 'P3_Line5a_EmployedDate').t(`${h}.unemployedSince`, 'P3_Line6a_EmployedDate').t(`${h}.income`, 'P3_Line2_CurrentIncome').pick(`${h}.filedTaxes`, 'P4_Line1_CB', { yes: 'Y', no: 'N' });
    ['a', 'b', 'c'].forEach((l, i) => m.t(`${h}.taxYear${i + 1}`, `P4_Line2${l}_TaxYear`).t(`${h}.taxIncome${i + 1}`, `P4_Line2${l}_TotalIncome`));
    m.t(`${h}.cash`, 'P4_Line3_Assets').t(`${h}.realEstate`, 'P4_Line4_Assets').t(`${h}.stocks`, 'P4_Line5_Assets').t(`${h}.assets`, 'P4_Line6_TotalAssets').t('sponsor.printed', 'P5_SponsorName').t('filing.immigrants', 'P5_IntendingMigrants').t(`${h}.printed`, 'Part9_Iamfluent[0]');
    [1, 2, 3].map((n) => `${b}.cover${n}`).forEach((e, i) => m.name(e, `P5_Line${i + 1}a_FamilyName`, `P5_Line${i + 1}b_GivenName`, `P5_Line${i + 1}c_MiddleName`).t(`${e}.birthDate`, `P5_Line${i + 1}d_DateOfBirth`).t(`${e}.alienNumber`, `P5_Line${i + 1}e_ANumber`).t(`${e}.uscisAccount`, `P5_Line${i + 1}f_USCISAcctNumber`));
    m.name(`${b}.cover4`, 'Part2Line4a_FamilyName', 'Part2Line4a_GivenName', 'Part2Line4a_MiddleName').t(`${b}.cover4.alienNumber`, 'P2_Line5_SSN').t(`${b}.cover4.uscisAccount`, 'P2_Line6_USCISELISAcctNumber').t(`${b}.cover4.birthDate`, 'P2_Line8_DateOfBirth');
    contact(m, 'sponsor', 'Pt2Line3_DaytimePhone', 'Pt2Line4_Mobilephone', 'Pt2Line5_EmailAddress');
    statement(m, 'sponsor', 'P5Line5_Checkbox[1]', 'P5Line5_Checkbox[0]', 'P5Line5b_language', 'P5Line5_Checkbox[2]', 'P5Line5c_language');
    contact(m, h, 'P7Line5_DaytimeTelephoneNumber', 'P7Line6_MobileTelephoneNumber', 'P7Line7_EmailAddress');
    statement(m, h, 'Part6_Line1_Checkbox[1]', 'Part6_Line1_Checkbox[0]', 'P6Line1b_language', 'Part6_Line2_Checkbox', 'P6Line2_Attorney');
    helper(m, 'interpreter', ['P8Line1a_InterpretersFamilyName', 'P8Line1b_InterpretersGivenName'], 'P8Line2_InterpretersBusinessName', 'P8Line4_InterpretersDaytimePhoneNumber[0]', 'P8Line4_InterpretersDaytimePhoneNumber[1]', 'P8Line5_InterpretersEmailAddress').t('interpreter.language', 'P8_Language');
    helper(m, 'preparer', ['P9Line1a_PreparersFamilyName', 'P9Line1b_PreparersGivenName'], 'P9Line2_PreparersBusinessName', 'P9Line4_PreparersDaytimePhoneNumber', 'P9Line5_PreparersFaxNumber', 'P9Line6_PreparersEmailAddress');
    m.more(`${b}.cover`, 5, 'Intending immigrant', '4', '5', '4');
  },

  'i-129': (m) => {
    const p = 'petitioner';
    const b = 'beneficiary';
    m.name(p, '1:Line1_FamilyName', '1:Line1_GivenName', '1:Line1_MiddleName').t(`${p}.company`, 'Line3_CompanyorOrgName[0]').addr(p, /^(?:P1_Line3_|Line3_(?=Unit|AptSte)|Line7[ab]_|Line_(?=CityTown))/, 1);
    contact(m, p, 'Line2_DaytimePhoneNumber1_Part8', 'Line3_MobilePhoneNumber1_Part8', 'Line9_EmailAddress').t(`${p}.ein`, 'TextField1').t(`${p}.ssn`, 'Line4_SSN');
    m.name(b, 'Part3_Line2_FamilyName', 'Part3_Line2_GivenName', 'Part3_Line2_MiddleName');
    for (const n of [1, 2, 3]) m.name(`${b}.other${n}`, `Line3_FamilyName${n}`, `Line3_GivenName${n}`, `Line3_MiddleName${n}`);
    m.t(`${b}.birthDate`, 'Line6_DateOfBirth').t(`${b}.ssn`, 'Line5_SSN').t(`${b}.alienNumber`, 'Line1_AlienNumber').pick(`${b}.sex`, 'Line1_Gender_P3', { male: 'M', female: 'F' }).t(`${b}.birthCountry`, 'Part3Line4_CountryOfBirth').t(`${b}.birthState`, 'Part4Line3_DProvince').t(`${b}.citizenship`, 'Part3Line4_CountryOfCitizenship');
    m.t(`${b}.entryDate`, 'Part3Line5_DateofArrival').t(`${b}.i94`, 'Part3Line5_ArrivalDeparture').t(`${b}.passportOrTravelDoc`, 'Part3Line5_PassportorTravDoc').t(`${b}.passportCountry`, 'Line_CountryOfIssuance').t(`${b}.passportExpires`, 'Line11e_ExpDate[0]').t(`${b}.passportIssued`, 'Line11e_ExpDate[1]').t(`${b}.currentStatus`, 'Line11g_CurrentNon').t(`${b}.statusUntil`, 'Line11h_DateStatusExpires').t(`${b}.sevis`, 'Line5_SEVIS');
    m.addr(`${b}.at`, /^(?:Line6_(?=Unit|AptSte)|Line8[a-f]_)/, 3);
    helper(m, 'preparer', ['Line_PreparerFamilyName[0]', 'Line_PreparerGivenName[0]'], 'Line_BusinessName[0]', 'Pt8Line4_DaytimePhoneNumber1[0]', '', '7:EmailAddress').t('preparer.fax', 'Pt8Line4_DaytimePhoneNumber1[1]').addr('preparer', /^(?:P8_Line3_|Part8Line3_|Line7b_|Line_(?=CityTown))/, 7);
    m.more(`${b}.other`, 4, 'Other name used by the beneficiary', '3', '3', '3');
  },

  'i-140': (m) => {
    const p = 'petitioner';
    const b = 'beneficiary';
    office(m, 'G28CheckBox', 'attyStateBarNumber', 'attyUSCISOnlineNum').name(p, 'Pt1Line1a_FamilyName', 'Pt1Line1b_GivenName', 'Pt1Line1c_MiddleName').t(`${p}.company`, 'Line2_CompanyName').t(`${p}.ein`, 'Pt1Line3_TaxNumber').t(`${p}.ssn`, 'Line7_SSN').t(`${p}.uscisAccount`, 'Pt1Line8_USCISOnlineActNumber').addr(p, /^Line6[a-i]_/, 1);
    m.name(b, 'Pt3Line1a_FamilyName', 'Pt3Line1b_GivenName', 'Pt3Line1c_MiddleName').addr(b, /^Line2[a-i]_/, 2, /Receipt/).t(`${b}.birthDate`, 'Line5_DateOfBirth').t(`${b}.birthCity`, 'Line6_CityTownOfBirth').t(`${b}.birthState`, 'Line7_StateProvinceOfBirth').t(`${b}.birthCountry`, 'Line8_Country').t(`${b}.citizenship`, 'Line9_Country').t(`${b}.alienNumber`, 'Pt3Line8_AlienNumber').t(`${b}.ssn`, 'Line12_SSN');
    m.t(`${b}.entryDate`, 'Line13_DateOArrival').t(`${b}.i94`, 'Line14a_ArrivalDeparture').t(`${b}.passport`, 'Line14b_Passport').t(`${b}.travelDoc`, 'Line14c_TravelDoc').t(`${b}.passportCountry`, 'Line14d_CountryOfIssuance').t(`${b}.stayUntil`, 'Line14e_ExpDate[1]').t(`${b}.passportExpires`, 'Line14e_ExpDate[0]').t(`${b}.admissionClass`, 'Line15_CurrentNon').addr(`${b}.abroad`, /^Line2[a-f]_/, 3, /InCare|Type|Date|Number(?:of)|Income|Code$|NAICS/);
    const person = (i: number, x: string, n: number, rel: string, born: string, country: string) => m.name(`${b}.kin${i}`, `Line${x}a_Person${x}FamilyName[${n}]`, `Line${x}b_Person${x}GivenName[${n}]`, `Line${x}c_Person${x}MiddleName[${n}]`).t(`${b}.kin${i}.relationship`, rel).t(`${b}.kin${i}.birthDate`, born).t(`${b}.kin${i}.birthCountry`, country);
    person(1, '1', 0, 'Line1f_Relationship', 'Line1d_Person1DateOfBirth', 'Line1e_CountryOfBirth');
    [0, 1, 2, 3, 4].forEach((n) => person(n + 2, '2', n, `Line2f_Relationship[${[0, 1, 4, 2, 3][n]}]`, `Line2d_DateOfBirth[${n}]`, `Line2e_CountryOfBirth[${[0, 1, 4, 2, 3][n]}]`));
    contact(m, p, 'Part7_Item5_DayPhone', 'Part7_Item6_MobilePhone', 'Part7_Item7_Email');
    helper(m, 'interpreter', ['Part8_Item1a_FamilyName', 'Part8_Item1b_GivenName'], 'Part8_Item2_OrgName', 'Part8_Item4_DayPhone', 'Part8_Item5_MobilePhone', 'Part8_Item6_Email').t('interpreter.language', 'Part8_Item6_Language');
    helper(m, 'preparer', ['Part10_Item1_FamilyName', 'Part10_Item1_GivenName'], 'Part10_Item2_OrgName', 'Part10_Item3_DayPhone', 'Part10_Item4_MobilePhone', 'Part10_Item5_Email');
    m.more(`${b}.kin`, 7, 'Spouse or child of the beneficiary', '5', '7', '31');
  },

  'i-539': (m) => {
    const b = 'beneficiary';
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber').name(b, 'P1Line1a_FamilyName[0]', 'P1_Line1b_GivenName[0]', 'P1_Line1c_MiddleName[0]').t(`${b}.alienNumber`, 'Pt1Line2_AlienNumber[0]').t(`${b}.uscisAccount`, 'Pt1Line2_USCISOnlineAcctNumber');
    m.addr(b, /^(?:Part2_Item11_|Part1_Item4_)/, 1).pick(`${b}.homeSame`, 'P1_checkbox5', { yes: 'Y', no: 'N' }).addr(`${b}.home`, /^Part1_Item6_/);
    m.t(`${b}.birthCountry`, 'P1_Line6_CountryOfBirth').t(`${b}.citizenship`, 'P1_Line7_CountryOfCitizenship').t(`${b}.birthDate`, 'P1_Line8_DateOfBirth').t(`${b}.ssn`, 'P1_Line9_SSN').t(`${b}.entryDate`, 'SupA_Line1i_DateOfArrival').t(`${b}.i94`, 'SupA_Line1j_ArrivalDeparture').t(`${b}.passport`, 'SupA_Line1k_Passport[0]', 'P4_Line1a_CountryOfIssuance[1]').t(`${b}.travelDoc`, 'SupA_Line1l_TravelDoc').t(`${b}.passportCountry`, 'SupA_Line1m_CountryOfIssuance', 'P4_Line1a_CountryOfIssuance[0]').t(`${b}.passportExpires`, 'SupA_Line1n_ExpDate', 'P4_Line1b_ExpirationDate').t(`${b}.currentStatus`, 'Pt1Line15a_NewStatus').t(`${b}.statusUntil`, 'SupA_Line1p_DateExpires').box(`${b}.statusUntil`, 'D/S', 'P1_Checkbox12c');
    m.addr(`${b}.abroad`, /^P2_Line10_/, 3);
    contact(m, b, 'P5_Line3_DaytimePhoneNumber', 'P5_Line4_MobilePhoneNumber', 'P5_Line5_EmailAddress');
    helper(m, 'interpreter', ['P7_Line1_PreparerFamilyName', 'P7_Line1_PreparerGivenName'], 'P7_Line2_PreparerNameofBusinessorOrgName', 'P6_Line4_DaytimePhoneNumber[0]', 'P6_Line4_DaytimePhoneNumber[1]', 'P6_Line5_EmailAddress').t('interpreter.language', 'P7_Line6_Language');
    helper(m, 'preparer', ['P7_Line1a_PreparerFamilyName', 'P7_Line1b_PreparerGivenName'], 'P7_Line2_BusinessName', 'P7_Line4_PreparerDaytimePhoneNumber', 'P7_Line5_FaxPhoneNumber', 'P7_Line6_EmailAddress');
  },

  'i-751': (m) => {
    const b = 'beneficiary';
    office(m, 'G28', 'AttorneyStateBarNumber', 'USCISELISAcctNumber').name(b, 'Pt1Line1a_FamilyName[0]', 'Pt1Line1b_GivenName[0]', 'Pt1Line1c_MiddleName[0]').name(`${b}.other1`, 'P1_Line2a_FamilyName', 'P1_Line2b_GivenName', 'P1_Line2c_MiddleName').name(`${b}.other2`, 'P1_Line3a_FamilyName', 'P1_Line3b_GivenName', 'P1_Line3c_MiddleName');
    m.t(`${b}.birthDate`, 'P1_Line4_DateOfBirth').t(`${b}.birthCountry`, 'P1_Line5_CountryOfBirth').t(`${b}.citizenship`, 'P1_Line6_CountryOfCitizenship').t(`${b}.alienNumber`, 'P1_Line7_AlienNumber[0]').t(`${b}.ssn`, 'P1_Line8_SSN').t(`${b}.uscisAccount`, 'P1_Line9_AcctIdentifier').pick(`${b}.marital`, 'Part1_Line10_MaritalStatus', { single: 'S', married: 'M', divorced: 'D', widowed: 'W' }).t(`${b}.marriageDate`, 'P1_Line11_DateOfMarriage').t(`${b}.marriagePlace`, 'P1_Line12_PlaceOfMarriage');
    m.addr(b, /^(?:Line17[a-d]_|Pt1Line15[ef]_)/, 2).pick(`${b}.homeSame`, 'Line16_Checkbox', { yes: 'N', no: 'Y' }).addr(`${b}.home`, /^Pt1Line17_/);
    m.pick(`${b}.ethnicity`, 'P3_checkbox6', { hispanic: 'H', not: 'N' }).box(`${b}.race.white`, 'yes', 'P3_checkbox7_White').box(`${b}.race.asian`, 'yes', 'P3_checkbox7_Asian').box(`${b}.race.black`, 'yes', 'P3_checkbox7_Black').box(`${b}.race.indian`, 'yes', 'P3_checkbox7_Indian').box(`${b}.race.pacific`, 'yes', 'P3_checkbox7_Hawaiian');
    m.t(`${b}.heightFeet`, 'P3_Line8_HeightFeet').t(`${b}.heightInches`, 'P3_Line8_HeightInches').pick(`${b}.eyes`, 'P3_checkbox10', EYES('BLK BLU BRO GRY GRN HAZ MAR PNK UNK')).pick(`${b}.hair`, 'P3_checkbox11', HAIR('BAL BLK BLN BRO GRY RED SDY WHI UNK'));
    weight(m, b, 'P3_Line9_HeightInches1', 'P3_Line9_HeightInches2', 'P3_Line9_HeightInches3');
    m.name(`${b}.spouse`, 'Pt4Line2a_FamilyName2', 'Pt4Line2b_GivenName2', 'Pt4Line2c_MiddleName2').t(`${b}.spouse.birthDate`, 'Line3_DateOfBirth').t(`${b}.spouse.alienNumber`, 'Line5_AlienNumber').addr(`${b}.spouseAt`, /^Pt4Line6_/);
    m.name(`${b}.child1`, 'Line1a_FamilyName3', 'Line1b_GivenName3', 'Line1c_MiddleName3').t(`${b}.child1.birthDate`, 'Line2_DateOfBirth2').t(`${b}.child1.alienNumber`, 'Line3_AlienNumber');
    [0, 1, 2, 3].forEach((n) => m.name(`${b}.child${n + 2}`, `Line13a_FamilyName[${n}]`, `Line13b_GivenName[${n}]`, `Line13c_MiddleName[${n}]`).t(`${b}.child${n + 2}.birthDate`, `Line14_DateOfBirth[${n}]`).t(`${b}.child${n + 2}.alienNumber`, `Line15_AlienNumber[${n}]`));
    contact(m, b, 'P5_Line3_DaytimePhoneNumber[0]', 'P5_Line4_MobilePhoneNumber[0]', 'P5_Line5_EmailAddress[0]');
    statement(m, b, 'P5_Checkbox1[0]', 'P5_Checkbox1[1]', 'Pt5Line1b_Language', 'P5_Checkbox2[0]', 'P5_Line2_NameofRepresentative');
    m.name('interpreter', 'P6_Line1a_InterpretersFamilyName', 'P6_Line1b_InterpretersGivenName').t('interpreter.company', 'P6_Line2_NameofBusinessor').t('interpreter.phone', 'P6_Line4_InterpretersDaytimePhoneNumber').t('interpreter.email', 'P6_Line5_InterpretersEmailAddress').t('interpreter.street', 'P6_Line3a_StreetNumberName').addr('interpreter', /^Pt9Line3_/, 8).t('interpreter.language', 'P6_Language');
    m.name('preparer', 'P7_Line1a_FamilyName', 'P7_Line1b_PreparersGivenName').t('preparer.company', 'P7_Line2_NameofBusinessor').t('preparer.phone', 'P7_Line4_PreparersDaytimePhoneNumber').t('preparer.email', 'P7_Line6_PreparersEmailAddress').addr('preparer', /^(?:Pt10Line3_|P7_Line3[c-h]_|Pt9Line3_)/, 9).box('preparer.isAttorney', 'no', 'P7_checkbox7[0]').box('preparer.isAttorney', 'yes', 'P7_checkbox7[1]');
    m.more(`${b}.other`, 3, 'Other name used', '1', '1', '3').more(`${b}.child`, 6, 'Child', '5', '5', '25');
  },

  'n-400': (m) => {
    const b = 'beneficiary';
    m.again(`${b}.alienNumber`, /^Line1_AlienNumber\[/).name(b, 'P2_Line1_FamilyName[0]', 'P2_Line1_GivenName[0]', 'P2_Line1_MiddleName[0]').name(`${b}.other1`, 'Line2_FamilyName1', 'Line2_GivenName1', 'Line2_MiddleName1').name(`${b}.other2`, 'Line2_FamilyName2', 'Line3_GivenName2', 'Line3_MiddleName2');
    m.pick(`${b}.sex`, 'P2_Line5_Gender', { male: 'M', female: 'F' }).t(`${b}.lprDate`, 'P2_Line6_DateBecamePermanentResident').t(`${b}.uscisAccount`, 'P2_Line4_USCISOnlineNumber').t(`${b}.birthCity`, 'P2_Line7a_CountryOfBirth').t(`${b}.birthState`, 'P2_Line7b_StateProvinceofBirth').t(`${b}.birthCountry`, 'P2_Line7c_CountryOfBirth').t(`${b}.citizenship`, 'P2_Line8_CountryOfNationality').t(`${b}.birthDate`, 'P2_Line14_DateOfBirth').t(`${b}.ssn`, 'Line15b_SSNumber');
    m.t(`${b}.passport`, 'P2_Line10a_CurrentPassport').t(`${b}.passportExpires`, 'P2_Line10a_ExpirationDate').t(`${b}.passportCountry`, 'P2_Line10a_CountryOfIssuance').t(`${b}.travelDoc`, 'P2_Line10b_CurrentTravelDocument').t(`${b}.phone`, 'P13_Line1_Telephone').t(`${b}.mobile`, 'P13_Line2_Mobile').t(`${b}.email`, 'P13_Line3_Email');
    m.pick(`${b}.ethnicity`, 'P3_Line1_Ethnicity', { hispanic: 'Y', not: 'N' }).box(`${b}.race.indian`, 'yes', 'P3_Line2_Race[0]').box(`${b}.race.asian`, 'yes', 'P3_Line2_Race[1]').box(`${b}.race.black`, 'yes', 'P3_Line2_Race[2]').box(`${b}.race.pacific`, 'yes', 'P3_Line2_Race[3]').box(`${b}.race.white`, 'yes', 'P3_Line2_Race[4]');
    m.t(`${b}.heightFeet`, 'P3_Line3_HeightFeet').t(`${b}.heightInches`, 'P3_Line3_HeightInches').pick(`${b}.eyes`, 'P3_Line5_Eye', EYES('BLK BLU BRO GRY GRN HAZ MAR PNK XXX')).box(`${b}.hair`, 'bald', 'P7_Line6_Hair');
    for (const [is, box] of [['black', 'BLK'], ['blond', 'BLN'], ['brown', 'BRO'], ['gray', 'GRY'], ['red', 'RED'], ['sandy', 'SDY'], ['white', 'WHI'], ['other', 'XXX']]) m.pick(`${b}.hair`, 'P3_Line6_Hair', { [is]: box });
    weight(m, b, 'P3_Line4_Pounds1', 'P3_Line4_Pounds2', 'P3_Line4_Pounds3');
    m.addr(`${b}.at`, /^P4_Line1_/).t(`${b}.homeFrom`, 'P4_Line1_DatesofResidence[1]').addr(`${b}.addr2`, /^P4_Line1P_/).t(`${b}.addr2.from`, 'P4_Line1_DatesofResidence[3]').t(`${b}.addr2.to`, 'P4_Line1_DatesofResidence[2]');
    for (const [n, x] of [[3, 'P2'], [4, 'P3']]) m.addr(`${b}.addr${n}`, new RegExp(`^P4_Line1${x}_`)).t(`${b}.addr${n}.from`, `P4_Line1${x}_DatesofResidenceFrom`).t(`${b}.addr${n}.to`, `P4_Line1${x}_DatesofResidenceTo`);
    m.pick(`${b}.homeSame`, 'P4_Line2_Checkbox', { yes: 'Y', no: 'N' }).addr(`${b}.mail`, /^P4_Line3_/);
    m.pick(`${b}.marital`, 'P7_Line1_MaritalStatus', { divorced: 'D', single: 'S', widowed: 'W', married: 'M', annulled: 'A', separated: 'E' }).t(`${b}.marriages`, 'Part7Line3_TimesMarried').name(`${b}.spouse`, 'P5_Line4a_FamilyName', 'P5_Line4a_GivenName', 'P5_Line4a_MiddleName').t(`${b}.spouse.birthDate`, 'P5_Line4b_DateofBirth').t(`${b}.spouse.birthCountry`, 'Part5_Item4d_CountryofBirth').t(`${b}.marriageDate`, 'P5_Line4e_DateEnterMarriage').t(`${b}.spouse.alienNumber`, 'ANumber').pick(`${b}.spouseSame`, 'P5_Line4f_PhysicalAddress', { yes: 'Y', no: 'N' });
    m.t(`${b}.children`, 'P6_Line1_TotalChildren').name(`${b}.child1`, 'Part6_Item3_FamilyName', 'Part6_Item3_GivenName', 'Part6_Item3_MiddleName').t(`${b}.child1.birthDate`, 'Part6_Item4_DOB').t(`${b}.child1.birthCity`, 'Part6_Item6a_CityTownVillageofBirth').t(`${b}.child1.birthCountry`, 'Part6_Item6c_CountryofBirth');
    m.name(`${b}.child2`, 'Part6_Item9_FamilyName', 'Part6_Item9_GivenName', 'Part6_Item9_MiddleName').t(`${b}.child2.birthDate`, 'Part6_Line10_Child2DOB').t(`${b}.child2.birthCity`, 'Part6_Item12a_CityTownVillageofBirth').t(`${b}.child2.birthCountry`, 'Part6_Item12c_CountryofBirth');
    m.name(`${b}.parent1`, 'Part7_Item1_FamilyName', 'Part7_Item1_GivenName', 'Part7_Item1_MiddleName').t(`${b}.parent1.birthDate`, 'Part7_tem2_Parent1DOB').t(`${b}.parent1.birthCity`, 'Part7_Item4a_CityTownVillageofBirth').t(`${b}.parent1.birthCountry`, 'Part7_Item4c_CountryofBirth');
    m.name(`${b}.parent2`, '11:Part7_Item7_FamilyName', '11:Part7_Item7_GivenName', '11:Part7_Item7_MiddleName').t(`${b}.parent2.birthDate`, 'P7_Line8_DateFrom').t(`${b}.parent2.birthCity`, 'Part7_Item10a_CityTownVillageofBirth').t(`${b}.parent2.birthCountry`, 'Part7_Item10c_CountryofBirth');
    m.t(`${b}.work1.company`, 'Part9_Line2_EmployerBusinessName').addr(`${b}.work1`, /^P9_Line2_/, 15, /Country\[1\]/).t(`${b}.work1.occupation`, 'P9_Line2_Occupation').t(`${b}.work2.company`, 'P9_LineE2_EmployerBusinessName').addr(`${b}.work2`, /^(?:P9_LineE2_|LineE2_)/, 16);
    helper(m, 'interpreter', ['P14_Line1_nterpreterFamilyName', 'P14_Line1_nterpreterGivenName'], 'P14_Line2_NameofBusinessorOrgName', 'P14_Line3_InterpreterTelephone', 'P14_Line4_InterpreterMobile', 'P14_Line5_EmailAddress').t('interpreter.language', 'P14_NameOfLanguage');
    helper(m, 'preparer', ['P15_Line1_PreparerFamilyName', 'P15_Line1_PreparerGivenName'], 'P15_Line2_NameofBusinessorOrgName', 'P15_Line3_DaytimeTelephone', 'P15_Line4_MobilePreparer', 'P15_Line5_EmailPreparer');
    m.more(`${b}.other`, 3, 'Other name used', '1', '2', '2').more(`${b}.addr`, 5, 'Earlier address', '6', '4', '1').more(`${b}.child`, 3, 'Child', '9', '6', '9').more(`${b}.work`, 3, 'Earlier employment or school', '16', '9', '2');
  },

  'i-589': (m) => {
    const b = 'beneficiary';
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber').again(`${b}.alienNumber`, /^PtAILine1_ANumber\[/).t(`${b}.ssn`, '1:TextField1[0]').t(`${b}.uscisAccount`, 'TextField1[8]').name(b, 'PtAILine4_LastName', 'PtAILine5_FirstName', 'PtAILine6_MiddleName').t(`${b}.otherNames`, 'TextField1[1]');
    m.t(`${b}.at.street`, 'PtAILine8_StreetNumandName').t(`${b}.at.unit`, 'PtAILine8_AptNumber').t(`${b}.at.city`, 'TextField1[2]').t(`${b}.at.state`, 'PtAILine8_State').t(`${b}.at.zip`, 'PtAILine8_Zipcode').t(`${b}.phoneArea`, 'PtAILine8_AreaCode').t(`${b}.phoneRest`, 'PtAILine8_TelephoneNumber');
    m.t(`${b}.mail.careOf`, 'PtAILine9_InCareOf').t(`${b}.mail.street`, 'PtAILine9_StreetNumandName').t(`${b}.mail.unit`, 'PtAILine9_AptNumber').t(`${b}.mail.city`, 'PtAILine9_City').t(`${b}.mail.state`, 'PtAILine9_State').t(`${b}.mail.zip`, 'PtAILine9_ZipCode');
    sex(m, `${b}.sex`, 'PartALine9Sex[0]', 'PartALine9Sex[1]').pick(`${b}.marital`, 'Marital', { single: 'S', married: 'M', divorced: 'D', widowed: 'W' }).t(`${b}.birthDate`, 'DateTimeField1').t(`${b}.birthPlace`, 'TextField1[4]').t(`${b}.citizenship`, 'TextField1[3]');
    m.t(`${b}.i94`, 'TextField3').t(`${b}.entryDate`, 'DateTimeField2[0]').t(`${b}.entryPlace`, 'TextField4[0]').t(`${b}.admissionClass`, 'TextField4[1]').t(`${b}.stayUntil`, 'DateTimeField2[1]').t(`${b}.passportCountry`, 'TextField5[0]').t(`${b}.passport`, 'TextField5[1]').t(`${b}.travelDoc`, 'TextField5[2]').t(`${b}.passportExpires`, 'DateTimeField2[2]');
    m.t(`${b}.spouse.alienNumber`, 'PtAIILine1_ANumber').name(`${b}.spouse`, 'PtAIILine5_LastName', 'PtAIILine6_FirstName', 'PtAIILine7_MiddleName').t(`${b}.spouse.birthDate`, 'DateTimeField7').t(`${b}.marriageDate`, 'DateTimeField8').t(`${b}.marriagePlace`, 'TextField10[4]');
    for (const n of [1, 2, 3, 4]) m.name(`${b}.child${n}`, `ChildLast${n}`, `ChildFirst${n}`, `ChildMiddle${n}`).t(`${b}.child${n}.alienNumber`, `ChildAlien${n}`).t(`${b}.child${n}.birthDate`, `ChildDOB${n}`).t(`${b}.child${n}.birthPlace`, `ChildCity${n}`).t(`${b}.child${n}.citizenship`, `ChildNat${n}`);
    m.t(`${b}.children`, 'TotalChild').box(`${b}.hasChildren`, 'yes', 'ChildrenCheckbox[0]').box(`${b}.hasChildren`, 'no', 'ChildrenCheckbox[1]').box(`${b}.marital`, 'single', 'CheckBox5');
    // The residence table gives its dates no row, so the row is read from their place on the page.
    const rows: Array<[string, number[]]> = [[`${b}.at`, [8, 10, 12, 14]], [`${b}.addr2`, [9, 11, 13, 15]], [`${b}.addr3`, [16, 17, 18, 19]], [`${b}.addr4`, [20, 21, 22, 23]], [`${b}.addr5`, [24, 25, 26, 27]]];
    for (const [e, at] of rows) {
      ['street', 'city', 'region', 'country'].forEach((part, i) => m.t(`${e}.${part}`, `TextField13[${at[i]}]`));
      m.beside(`${e}.fromMonth`, /^DateTimeField(?:24|25|28|30|32)\[/, `TextField13[${at[0]}]`).beside(`${e}.toMonth`, /^DateTimeField(?:26|27|29|31|33)\[/, `TextField13[${at[0]}]`);
    }
    [[40, 42], [41, 43], [44, 45]].forEach(([at, job], i) => {
      const w = `${b}.work${i + 1}`;
      m.t(`${w}.nameAddress`, `TextField13[${at}]`).t(`${w}.occupation`, `TextField13[${job}]`).beside(`${w}.fromMonth`, /^DateTimeField(?:42|43|46)\[/, `TextField13[${at}]`).beside(`${w}.toMonth`, /^DateTimeField(?:44|45|47)\[/, `TextField13[${at}]`);
    });
    [0, 10].forEach((n, i) => {
      const c = `${b}.child${i + 5}`;
      const at = (k: number) => `TextField12[${n + k}]`;
      m.name(c, at(0), at(2), at(3)).t(`${c}.birthPlace`, at(1)).t(`${c}.citizenship`, at(4)).t(`${c}.alienNumber`, at(6)).t(`${c}.birthDate`, `DateTimeField14[${i}]`);
    });
    m.t(`${b}.mother.name`, 'TextField13[46]').t(`${b}.father.name`, 'TextField13[47]').t(`${b}.mother.birthPlace`, 'TextField13[49]').t(`${b}.father.birthPlace`, 'TextField13[50]').t(`${b}.mother.place`, 'TextField35[0]').t(`${b}.father.place`, 'TextField35[1]');
    m.t('preparer.printed', 'PtE_PreparerName').t('preparer.street', 'PtE_StreetNumAndName').t('preparer.unit', 'PtE_AptNumber').t('preparer.city', 'PtE_City').t('preparer.state', 'PtE_State').t('preparer.zip', 'PtE_ZipCode');
    m.more(`${b}.child`, 7, 'Child', '11', 'A.II', 'Children').more(`${b}.addr`, 6, 'Earlier residence', '4', 'A.III', '2').more(`${b}.work`, 4, 'Earlier employment', '4', 'A.III', '4');
  },

  'i-918': (m) => {
    const b = 'beneficiary';
    office(m, 'G28_CheckBox1', 'AttorneyStateBarNumber', 'USCISELISAcctNumber').name(b, 'Pt1Line1a_FamilyName[0]', 'Pt1Line1b_GivenName[0]', 'Pt1Line1c_MiddleName[0]').name(`${b}.other1`, 'P1_Line2a_OtherFamilyName', 'P1_Line2b_OtherGivenName', 'P1_Line2c_OtherMiddleName').addr(`${b}.at`, /^P1_Line3[a-h]_/).addr(`${b}.mail`, /^P1_Line4[a-i]_/);
    m.t(`${b}.alienNumber`, 'P1_Line5_AlienNumber[0]').t(`${b}.ssn`, 'P1_Line6_SSN').t(`${b}.uscisAccount`, 'P1_Line7_USCISELISAcctNumber').pick(`${b}.marital`, 'P1_Line8_checkboxes', { single: 'Single', married: 'Married', divorced: 'Divorced', widowed: 'Widowed' }).pick(`${b}.sex`, 'P1_Line9_checkboxes', { male: 'Male', female: 'Female' });
    m.t(`${b}.birthDate`, 'P1_Line10_DateOfBirth').t(`${b}.birthCountry`, 'P1_Line11_CountryOfBirth').t(`${b}.citizenship`, 'P1_Line12_CountryOfCitizenship').t(`${b}.i94`, 'Pt2Line14b_ArrivalDeparture').t(`${b}.passport`, 'P1_Line14_PassportNumber').t(`${b}.travelDoc`, 'P1_Line15_TravelDoc').t(`${b}.passportCountry`, 'P1_Line16_CountryOfIssuance').t(`${b}.passportIssued`, 'P1_Line17_DateOfBirth').t(`${b}.passportExpires`, 'P1_Line18_ExpDate').t(`${b}.entryCity`, 'P1_Line19a_PlaceOfLastEntry').t(`${b}.entryState`, 'Pt1Line19b_State').t(`${b}.entryDate`, 'P1_Line20_DateOfLastEntry').t(`${b}.stayUntil`, 'P1_Line21_DateOfLastEntry').t(`${b}.currentStatus`, 'P1_Line22_CurrentImmigration');
    m.name(`${b}.spouse`, 'P4_Line1a_FamilyName', 'P4_Line1b_GivenName', 'P4_Line1c_MiddleName').t(`${b}.spouse.birthDate`, 'P4_Line2_DateOfBirth').t(`${b}.spouse.birthCountry`, 'P4_Line3_CountryOfBirth').t(`${b}.spouse.relationship`, 'P4_Line4_Relationship');
    const child = (n: number, line: number, i: number, country: number, relation: number, born: number) => m.name(`${b}.child${n}`, `P4_Line${line}a_FamilyName[${i}]`, `P4_Line${line}b_GivenName[${i}]`, `P4_Line${line}c_MiddleName[${i}]`).t(`${b}.child${n}.birthDate`, `P4_Line${born}_DateOfBirth[${i}]`).t(`${b}.child${n}.birthCountry`, `P4_Line${country}_CountryOfBirth[${i}]`).t(`${b}.child${n}.relationship`, `P4_Line${relation}_Relationship[${i}]`);
    child(1, 6, 0, 8, 9, 7); child(2, 11, 0, 13, 14, 12); child(3, 6, 1, 8, 9, 7); child(4, 11, 1, 13, 14, 12);
    contact(m, b, 'P5_Line3_DaytimePhoneNumber3', 'P5_Line5_SafePhoneNumber3', 'P5_Line6_EmailAddress');
    statement(m, b, 'P5_Line1_ReadCheckbox[1]', 'P5_Line1_ReadCheckbox[0]', 'P5_Line1b_Language', 'P5_Line2_ReqServCheckbox', 'P5_Line2_Attorney');
    helper(m, 'interpreter', ['P6_Line1a_InterpretersFamilyName', 'P6_Line1b_InterpretersGivenName'], 'P6_Line2_IntrpretersBusinessName', 'P6_Line4_InterpretersDaytimeTelephoneNumber3[0]', 'P6_Line4_InterpretersDaytimeTelephoneNumber3[1]', 'P6_Line5_EmailAddress').addr('interpreter', /^Pt6Line3_/).t('interpreter.language', 'Part7_Line6_Language');
    helper(m, 'preparer', ['P7_Line1a_PreparersFamilyName', 'P7_Line1b_PreparersGivenName'], 'P7_Line2_PreparersBusinessName', 'P7_Line4_PreparersDaytimeTelephoneNumber3', 'P7_Line5_PreparersFaxNumber3', 'P7_Line6_EmailAddress').addr('preparer', /^Pt7Line3_/).box('preparer.isAttorney', 'no', 'P7_Line7_Checkbox[0]').box('preparer.isAttorney', 'yes', 'P7_Line7_Checkbox[1]');
    m.more(`${b}.other`, 2, 'Other name used', '1', '1', '2').more(`${b}.child`, 5, 'Child', '7', '4', '21');
  },

  'i-360': (m) => {
    const f = 'filer';
    const b = 'beneficiary';
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber').name(f, 'Pt1Line1_FamilyName[0]', 'Pt1Line1_GivenName[0]', 'Pt1Line1_MiddleName[0]').t(`${f}.uscisAccount`, 'Pt1Line2_OnlineAcctNumber').t(`${f}.ssn`, 'Pt1Line3_SSN').t(`${f}.alienNumber`, 'Pt1Line4_AlienNumber[0]').t(`${f}.ein`, 'Pt1Line5_IRSTaxNumber').t(`${f}.company`, 'Pt1Line6_OrganizationName').addr(f, /^Pt1Line6_/, 0, /Organization/);
    m.name(b, 'Pt3Line1_FamilyName', 'Pt3Line1_GivenName', 'Pt3Line1_MiddleName').addr(b, /^Pt3Line2_/).t(`${b}.birthDate`, 'Pt3Line3_DateOfBirth').t(`${b}.birthCountry`, 'Pt3Line4_CountryOfBirth').t(`${b}.ssn`, 'Pt3Line5_SSN').t(`${b}.alienNumber`, 'Pt3Line6_AlienNumber').pick(`${b}.marital`, 'Pt3Line7_MaritalStatus', { single: 'S', married: 'M', divorced: 'D', widowed: 'W' });
    m.t(`${b}.entryDate`, 'Pt3Line8_DateOfLastArrival').t(`${b}.i94`, 'Pt3Line9_I94').t(`${b}.passport`, 'Pt3Line10_Passport').t(`${b}.travelDoc`, 'Pt3Line11_TravelDoc').t(`${b}.passportCountry`, 'Pt3Line12_CountryOfIssuanceDocument').t(`${b}.passportExpires`, 'Pt3Line13_ExpDate').t(`${b}.currentStatus`, 'Pt3Line14_CurrentUSCISStatus').t(`${b}.statusUntil`, 'Pt3Line15_DateOfExpired').pick(`${b}.sex`, 'Pt4Line3_Sex', { male: 'M', female: 'F' });
    for (let n = 1; n <= 9; n++) {
      const line = `Pt5Line${n + 1}`;
      m.name(`${b}.kin${n}`, `${line}_FamilyName`, `${line}_GivenName`, `${line}_MiddleName`).t(`${b}.kin${n}.birthDate`, `${line}_DateOfBirth`).t(`${b}.kin${n}.birthCountry`, `${line}_CountryOfBirth`).t(`${b}.kin${n}.alienNumber`, `${line}_AlienNumber`);
    }
    m.pick(`${b}.kin1.kind`, 'Pt5Line2_Relationship', { spouse: 'S', child: 'C' });
    for (let n = 2; n <= 9; n++) m.box(`${b}.kin${n}.kind`, 'child', `Pt5Line${n + 1}_Relationship`);
    contact(m, f, 'Pt11Line3_DaytimePhoneNumber1', 'Pt11Line4_MobileNumber1', 'Pt11Line5_Email');
    statement(m, f, 'Pt11Line1_Checkbox[0]', 'Pt11Line1_Checkbox[1]', 'Pt11Line1b_Language', 'Pt11Line2_Checkbox', 'Pt11Line2_RepresentativeName');
    helper(m, 'interpreter', ['Pt13Line1_InterpreterFamilyName', 'Pt13Line1_InterpreterGivenName'], 'Pt13Line2_InterpreterBusinessorOrg', 'Pt12Line4_InterpreterDaytimeTelephone', 'Pt12Line5_InterpreterMobileTelephone', 'Pt12Line5_Email').addr('interpreter', /^Pt13Line3_/).t('interpreter.language', 'Pt12_NameofLanguage');
    helper(m, 'preparer', ['Pt13Line1_PreparerFamilyName', 'Pt13Line1_PreparerGivenName'], 'Pt13Line2_BusinessName', 'Pt13Line4_DaytimePhoneNumber1', 'Pt13ine5_PreparerFaxNumber', 'Pt13Line6_Email').addr('preparer', /^Pt14Line3_/).box('preparer.isAttorney', 'no', 'Pt13Line7_Checkbox[0]').box('preparer.isAttorney', 'yes', 'Pt13Line7_Checkbox[1]');
    m.more(`${b}.kin`, 10, 'Spouse or child of the beneficiary', '6', '5', '10');
  },

  'i-539a': (m) => {
    office(m, 'CheckBox1', 'AttorneyStateBarNumber', 'USCISOnlineAcctNumber');
  },

  'i-918supa': (m) => {
    office(m, 'G28_CheckBox1', 'AttorneyStateBarNumber', 'USCISELISAcctNumber');
  },

  'i-918supb': (m) => {
    // The victim's part. The agency's part, its address and the certification are not ours: see NOT_OURS in form-sheet.ts.
    const b = 'beneficiary';
    m.name(b, 'Pt1Line2a_FamilyName[0]', 'Pt1Line2a_GivenName[0]', 'Pt1Line2a_MiddleName[0]').t(`${b}.alienNumber`, 'Part1_Line1_AlienNumber[0]');
  },

  'i-601': (m) => {
    const b = 'beneficiary';
    office(m, 'G28CheckBox', 'attyStateBarNumber', 'attyUSCISOnlineNum').t(`${b}.alienNumber`, 'p1Line1ANum[0]').t(`${b}.uscisAccount`, 'p1Line2USCISOnlineNum').name(b, 'p1Line3aFamilyName[0]', 'p1Line3bGivenName[0]', 'p1Line3cMiddleName[0]').name(`${b}.other1`, 'p1Line4aFamilyName', 'p1Line4bGivenName', 'p1Line4cMiddleName');
    m.addr(b, /^p1Line5/).pick(`${b}.homeSame`, 'p1Line6YesNo', { yes: 'Y', no: 'N' }).addr(`${b}.home`, /^p1Line7/).t(`${b}.ssn`, 'p1Line8SSN').pick(`${b}.sex`, 'p1Line9Gender', { male: 'M', female: 'F' }).t(`${b}.birthDate`, 'p1Line10DateofBirth').t(`${b}.birthCity`, 'p1Line11CityOrTownOfBirth').t(`${b}.birthState`, 'p1Line12ProvinceOfBirth').t(`${b}.birthCountry`, 'p1Line13CountryOfBirth').t(`${b}.citizenship`, 'p1Line14CountryOfCitzOrNat');
    m.t(`${b}.entryDate`, 'p2Line1aDateEntered').t(`${b}.admissionClass`, 'p2Line1bImmigrationStatus').t(`${b}.entryPlace`, 'p2Line1cLocation');
    m.pick(`${b}.ethnicity`, 'p3Line1Ethnicity', { hispanic: 'H', not: 'N' }).t(`${b}.heightFeet`, 'p3Line3HeightFeet').t(`${b}.heightInches`, 'p3Line3HeightInches').pick(`${b}.eyes`, 'p3Line5EyeColor', EYES('BLK BLU BRO GRY GRN HAZ MAR PNK UNK')).pick(`${b}.hair`, 'p3Line6HairColor', HAIR('BAL BLK BLN BRO GRY RED SDY WHI UNK'));
    weight(m, b, 'p3Line4Weight1', 'p3Line4Weight2', 'p3Line4Weight3');
    for (const [is, word] of [['white', /white\.?\s*$/i], ['asian', /asian\.?\s*$/i], ['black', /black or/i], ['indian', /american indian/i], ['pacific', /hawaiian/i]] as Array<[string, RegExp]>) m.saying(`${b}.race.${is}`, 'yes', 'p3Line2Race', word);
    contact(m, b, 'p7Line1DayPhone', 'p7Line2MobilePhone', 'p7Line3Email');
    helper(m, 'interpreter', ['p8Line1aFamilyName', 'p8Line1bGivenName'], 'p8Line2OrgName', 'p8Line3DayPhone', 'p8Line4MobilePhone', 'p8Line5Email').t('interpreter.language', 'P8Language');
    helper(m, 'preparer', ['p9Line1aFamilyName', 'p9Line1bGivenName'], 'p9Line2BusinessName', 'p9Line3DayPhone', 'p9Line4MobilePhone', 'p9Line5Email');
    m.more(`${b}.other`, 2, 'Other name used', '1', '1', '4');
  },
};
