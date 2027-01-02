/** A made-up family-based matter. The petitioner and the sponsor are different people. Nobody here exists. */
const put = (role: string, v: Record<string, string>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [`${role}.${k}`, x]));
const home = (street: string, city: string, state: string, zip: string, extra: Record<string, string> = {}) => ({ street, city, state, zip, ...extra });
const entry = (name: string, v: Record<string, string>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [`${name}.${k}`, x]));

export const firm = { firmName: 'Test Firm PLLC', primaryPhone: '(801) 555-0100', address: '10 Test Street, Suite 200, Salt Lake City, UT 84101' };
export const matter: any = {
  id: 'm1', matterNumber: 'T-IMM-1', clientId: 'c1', practiceAreaId: 'pa-imm',
  responsibleAttorney: { name: 'Alex Tester', email: 'alex@example.test', phone: '801-555-0101' },
  client: { name: 'Samuel Petition', clientType: 'Individual', email: 'sam@example.test', phone: '8015550103', address: '5 Elm St, Ogden, UT 84401' },
  immigrationCase: {
    id: 'ic1', visaCategory: 'Family-Based (AOS)', beneficiaryName: 'Núñez de la Peña, María José', beneficiaryDob: new Date('1990-02-03T00:00:00Z'), alienRegistrationNum: 'A12345678', usCISOnlineAccountNum: '1234-5678-9012',
    countryOfCitizenship: 'Spain', countryOfBirth: 'Spain', classOfAdmission: 'B2', currentImmigrationStatus: 'B-2 visitor', i94Number: '123456789A1', notes: 'Call the client on Monday.',
    parties: [
      { name: 'Samuel Petition', relationshipRole: 'Petitioner', address: '5 Elm St, Ogden, UT 84401', phone: '801 555 0103' },
      { name: 'Núñez de la Peña, María José', relationshipRole: 'Principal Beneficiary', address: '5 Elm St, Ogden, UT 84401', phone: '801 555 0104', email: 'maria@example.test', entryDate: new Date('2024-05-06T00:00:00Z') },
      { name: 'Joan Sponsor', relationshipRole: 'Joint Sponsor', address: '88 Cedar Ave, Provo, UT 84601', phone: '801 555 0105', email: 'joan@example.test' },
      { name: 'Peter Sponsor', relationshipRole: 'Household Member', address: '88 Cedar Ave, Provo, UT 84601', phone: '801 555 0106' },
    ],
  },
};

export const answers: Record<string, string> = {
  ...put('filing', { relationship: 'spouse', scenario: 'adjustment', g28For: 'beneficiary', g28As: 'applicant', g28: 'yes', preparedBy: 'attorney', eadReason: 'initial', eadCategory: '(c)(9)' }),
  ...put('attorney', { barNumber: '12345', barState: 'Utah', uscisAccount: '999988887777', discipline: 'no' }),
  ...put('petitioner', {
    sex: 'male', birthDate: '04/05/1985', birthCity: 'Ogden', birthCountry: 'United States', homeSame: 'yes', homeFrom: '06/01/2024', usStatus: 'citizen', email: 'sam@example.test',
    marital: 'married', marriages: '2', marriageDate: '07/04/2024', marriageCity: 'Ogden', marriageState: 'UT', marriageCountry: 'United States',
    ethnicity: 'not', 'race.white': 'yes', heightFeet: '5', heightInches: '11', weight: '180', eyes: 'blue', hair: 'brown', reads: 'english',
    ...entry('addr2', home('12 Old Road', 'Logan', 'UT', '84321', { unitType: 'apt', unit: '4', from: '01/01/2018', to: '06/01/2024' })),
    ...entry('prior1', { family: 'Former', given: 'Anna', married: '05/01/2010', ended: '03/02/2016' }),
    ...entry('parent1', { family: 'Petition', given: 'George', birthDate: '01/02/1955', sex: 'male', birthCountry: 'United States', city: 'Ogden', country: 'United States' }),
    ...entry('parent2', { family: 'Miller', given: 'Ruth', birthDate: '03/04/1957', sex: 'female', birthCountry: 'United States', city: 'Ogden', country: 'United States' }),
    ...entry('work1', home('400 Main St', 'Ogden', 'UT', '84401', { company: 'Test Mill Inc.', occupation: 'Welder', from: '02/01/2017' })),
  }),
  ...put('beneficiary', {
    sex: 'female', birthCity: 'Alcalá de Henares', homeSame: 'yes', homeFrom: '06/01/2024', entryCity: 'Salt Lake City', entryState: 'UT', stayUntil: '11/05/2024', statusUntil: '11/05/2024', everInUS: 'yes',
    passport: 'XDA123456', passportCountry: 'Spain', passportExpires: '08/09/2030', marital: 'married', marriages: '1', reads: 'interpreter',
    ethnicity: 'hispanic', 'race.white': 'yes', heightFeet: '5', heightInches: '4', weight: '95', eyes: 'brown', hair: 'black',
    ...entry('other1', { family: 'Núñez', given: 'María' }), ...entry('other2', { family: 'Peña', given: 'Marijó' }), ...entry('other3', { family: 'De la Peña', given: 'M. José' }), ...entry('other4', { family: 'Petition', given: 'María' }),
    ...entry('addr2', { street: 'Calle Mayor 7', city: 'Madrid', province: 'Madrid', postal: '28013', country: 'Spain', from: '03/01/2012', to: '05/06/2024' }),
    ...entry('abroad', { street: 'Calle Mayor 7', city: 'Madrid', province: 'Madrid', postal: '28013', country: 'Spain', from: '03/01/2012', to: '05/06/2024' }),
    ...entry('parent1', { family: 'Núñez', given: 'José', birthDate: '01/02/1960', sex: 'male', birthCity: 'Madrid', birthCountry: 'Spain', city: 'Madrid', country: 'Spain' }),
    ...entry('parent2', { family: 'Peña', given: 'Carmen', birthDate: '03/04/1962', sex: 'female', birthCity: 'Toledo', birthCountry: 'Spain', city: 'Madrid', country: 'Spain' }),
    ...entry('child1', { family: 'Núñez', given: 'Lucía', relationship: 'Child', birthDate: '09/09/2015', birthCity: 'Madrid', birthCountry: 'Spain', citizenship: 'Spain', applying: 'yes' }),
    ...entry('child2', { family: 'Núñez', given: 'Hugo', relationship: 'Child', birthDate: '10/10/2017', birthCity: 'Madrid', birthCountry: 'Spain', citizenship: 'Spain', applying: 'no' }),
    ...entry('child3', { family: 'Núñez', given: 'Sofía', relationship: 'Child', birthDate: '11/11/2019', birthCity: 'Madrid', birthCountry: 'Spain', citizenship: 'Spain', applying: 'no' }),
    ...entry('work1', { company: 'Unemployed', occupation: 'None', from: '05/07/2024' }),
    ...entry('workAbroad', { company: 'Colegio Ejemplo', occupation: 'Teacher', street: 'Calle Real 1', city: 'Madrid', province: 'Madrid', postal: '28001', country: 'Spain', from: '09/01/2013', to: '04/30/2024' }),
  }),
  ...put('sponsor', {
    basis: 'joint', principal: 'yes', birthDate: '02/02/1970', birthCountry: 'United States', domicile: 'United States', usStatus: 'citizen', military: 'no', homeSame: 'yes', dependents: '0', otherDependents: '0', sponsored: '0', countSpouse: '0', householdIncome: '1',
    employment: 'employed', occupation: 'Nurse', employer: 'Test Clinic', income: '61000', filedTaxes: 'yes', taxYear1: '2025', taxIncome1: '60500', taxYear2: '2024', taxIncome2: '58000', taxYear3: '2023', taxIncome3: '55000', reads: 'english',
  }),
  ...put('household', { basis: 'member', relation: 'Spouse', birthDate: '03/03/1969', birthCountry: 'United States', homeSame: 'yes', employment: 'self', occupation: 'Carpenter', income: '30000', filedTaxes: 'yes', taxYear1: '2025', taxIncome1: '30000', taxYear2: '2024', taxIncome2: '29000', taxYear3: '2023', taxIncome3: '28000', reads: 'english' }),
  ...put('interpreter', { family: 'Traductor', given: 'Inés', company: 'Lingua Test', street: '3 Word Way', city: 'Ogden', state: 'UT', zip: '84401', phone: '8015550107', email: 'ines@example.test', language: 'Spanish' }),
};
