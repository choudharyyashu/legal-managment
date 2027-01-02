/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the USCIS forms ask about each person of an immigration matter, once per person, in English and Spanish.
 *
 * Every answer is a fact named "role.part" or "role.entry.part", for example beneficiary.addr2.city. The forms print
 * the same fact wherever they ask for it, so one change of an address reaches every form of that person and no other.
 */

import type { Facts } from './form-facts.js';

/** Stored in place of an answer. Never printed; listed in the missing-information report. */
export const UNKNOWN = '~unknown';
export const NOT_APPLICABLE = '~na';
export const isState = (v: string | undefined): boolean => v === UNKNOWN || v === NOT_APPLICABLE;

export type Choice = [value: string, en: string, es: string];
export interface ProfileQuestion {
  fact: string;
  role: string;
  /** People and entries of a list each have a group of their own. */
  group: string;
  groupEs: string;
  label: string;
  labelEs: string;
  kind: 'text' | 'date' | 'choice' | 'money' | 'number';
  options?: Choice[];
  /** Typed each time and printed, never saved. */
  private?: true;
  /** An entry such as a second earlier address: shown when it is used. */
  entry?: string;
}

type Part = [key: string, en: string, es: string, kind?: ProfileQuestion['kind'], options?: Choice[]];

const YES_NO: Choice[] = [['yes', 'Yes', 'Sí'], ['no', 'No', 'No']];
const SEX: Choice[] = [['male', 'Male', 'Masculino'], ['female', 'Female', 'Femenino']];
const MARITAL: Choice[] = [
  ['single', 'Single, never married', 'Soltero/a, nunca casado/a'],
  ['married', 'Married', 'Casado/a'],
  ['divorced', 'Divorced', 'Divorciado/a'],
  ['widowed', 'Widowed', 'Viudo/a'],
  ['separated', 'Legally separated', 'Separado/a legalmente'],
  ['annulled', 'Marriage annulled', 'Matrimonio anulado'],
];
const UNIT: Choice[] = [['apt', 'Apartment', 'Apartamento'], ['ste', 'Suite', 'Suite'], ['flr', 'Floor', 'Piso']];
const COLORS = (list: string): Choice[] =>
  list.split(',').map((c) => {
    const es: Record<string, string> = { black: 'Negro', blue: 'Azul', brown: 'Marrón', gray: 'Gris', green: 'Verde', hazel: 'Avellana', maroon: 'Granate', pink: 'Rosado', bald: 'Calvo', blond: 'Rubio', red: 'Rojo', sandy: 'Rubio oscuro', white: 'Blanco', other: 'Desconocido / otro' };
    return [c, c === 'other' ? 'Unknown / other' : c === 'bald' ? 'Bald (no hair)' : c[0].toUpperCase() + c.slice(1), es[c]];
  });

const NAME: Part[] = [['family', 'Family name (last name)', 'Apellido(s)'], ['given', 'Given name (first name)', 'Nombre'], ['middle', 'Middle name', 'Segundo nombre']];
const ADDRESS: Part[] = [
  ['careOf', 'In care of', 'A cargo de'],
  ['street', 'Street number and name', 'Número y nombre de la calle'],
  ['unitType', 'Apartment, suite or floor', 'Apartamento, suite o piso', 'choice', UNIT],
  ['unit', 'Apartment, suite or floor number', 'Número de apartamento, suite o piso'],
  ['city', 'City or town', 'Ciudad o pueblo'],
  ['state', 'State (two letters, U.S. only)', 'Estado (dos letras, solo EE. UU.)'],
  ['zip', 'ZIP code', 'Código postal (ZIP)'],
  ['province', 'Province', 'Provincia'],
  ['postal', 'Postal code (foreign)', 'Código postal (extranjero)'],
  ['country', 'Country', 'País'],
];
const FROM: Part = ['from', 'From', 'Desde', 'date'];
const TO: Part = ['to', 'To', 'Hasta', 'date'];
const plain = ADDRESS.slice(1);

const IDENTITY: Part[] = [
  ...NAME,
  ['sex', 'Sex', 'Sexo', 'choice', SEX],
  ['birthDate', 'Date of birth', 'Fecha de nacimiento', 'date'],
  ['birthCity', 'City, town or village of birth', 'Ciudad o pueblo de nacimiento'],
  ['birthState', 'State or province of birth', 'Estado o provincia de nacimiento'],
  ['birthCountry', 'Country of birth', 'País de nacimiento'],
  ['citizenship', 'Country of citizenship or nationality', 'País de ciudadanía o nacionalidad'],
  ['citizenship2', 'Another country of citizenship', 'Otro país de ciudadanía'],
];
const NUMBERS: Part[] = [
  ['alienNumber', 'A-Number', 'Número de extranjero (A-Number)'],
  ['uscisAccount', 'USCIS online account number', 'Número de cuenta en línea de USCIS'],
  ['ssn', 'U.S. Social Security number (printed, never saved)', 'Número de Seguro Social (se imprime, no se guarda)'],
];
const CONTACT: Part[] = [['phone', 'Daytime telephone', 'Teléfono durante el día'], ['mobile', 'Mobile telephone', 'Teléfono móvil'], ['email', 'E-mail', 'Correo electrónico']];
const READS: Part = ['reads', 'How this person understood the form', 'Cómo entendió esta persona el formulario', 'choice', [
  ['english', 'Reads and understands English', 'Lee y entiende inglés'],
  ['interpreter', 'An interpreter read it aloud', 'Un intérprete se lo leyó'],
]];
const US_STATUS: Part[] = [
  ['usStatus', 'Status in the United States', 'Estatus en los Estados Unidos', 'choice', [['citizen', 'U.S. citizen', 'Ciudadano/a'], ['national', 'U.S. national', 'Nacional'], ['lpr', 'Lawful permanent resident', 'Residente permanente legal']]],
  ['lprClass', 'If a permanent resident: class of admission', 'Si es residente: clase de admisión'],
  ['lprDate', 'If a permanent resident: date of admission', 'Si es residente: fecha de admisión', 'date'],
  ['lprCity', 'If a permanent resident: city of admission', 'Si es residente: ciudad de admisión'],
  ['lprState', 'If a permanent resident: state of admission', 'Si es residente: estado de admisión'],
];
const MARRIAGE: Part[] = [
  ['marital', 'Current marital status', 'Estado civil actual', 'choice', MARITAL],
  ['marriages', 'Number of times married', 'Número de veces que se ha casado', 'number'],
  ['marriageDate', 'Date of the current marriage', 'Fecha del matrimonio actual', 'date'],
  ['marriageCity', 'City of the current marriage', 'Ciudad del matrimonio actual'],
  ['marriageState', 'State of the current marriage (U.S. only)', 'Estado del matrimonio actual (solo EE. UU.)'],
  ['marriageProvince', 'Province of the current marriage', 'Provincia del matrimonio actual'],
  ['marriageCountry', 'Country of the current marriage', 'País del matrimonio actual'],
];
const SPOUSE: Part[] = [...NAME, ['birthDate', 'Date of birth', 'Fecha de nacimiento', 'date'], ['birthCountry', 'Country of birth', 'País de nacimiento'], ['alienNumber', 'A-Number', 'Número de extranjero']];
const PRIOR_SPOUSE: Part[] = [
  ...NAME,
  ['birthDate', 'Date of birth', 'Fecha de nacimiento', 'date'],
  ['birthCountry', 'Country of birth', 'País de nacimiento'],
  ['citizenship', 'Country of citizenship', 'País de ciudadanía'],
  ['married', 'Date of that marriage', 'Fecha de ese matrimonio', 'date'],
  ['ended', 'Date that marriage ended', 'Fecha en que terminó ese matrimonio', 'date'],
];
const PARENT: Part[] = [
  ...NAME,
  ['birthDate', 'Date of birth', 'Fecha de nacimiento', 'date'],
  ['sex', 'Sex', 'Sexo', 'choice', SEX],
  ['birthCity', 'City of birth', 'Ciudad de nacimiento'],
  ['birthCountry', 'Country of birth', 'País de nacimiento'],
  ['city', 'City where this parent lives', 'Ciudad donde vive'],
  ['country', 'Country where this parent lives', 'País donde vive'],
];
const CHILD: Part[] = [
  ...NAME,
  ['relationship', 'Relationship', 'Parentesco', 'choice', [['Child', 'Child', 'Hijo/a'], ['Stepchild', 'Stepchild', 'Hijastro/a'], ['Adopted child', 'Adopted child', 'Hijo/a adoptivo/a']]],
  ['birthDate', 'Date of birth', 'Fecha de nacimiento', 'date'],
  ['birthCity', 'City of birth', 'Ciudad de nacimiento'],
  ['birthCountry', 'Country of birth', 'País de nacimiento'],
  ['citizenship', 'Country of citizenship', 'País de ciudadanía'],
  ['alienNumber', 'A-Number', 'Número de extranjero'],
  ['uscisAccount', 'USCIS online account number', 'Número de cuenta en línea de USCIS'],
  ['applying', 'Applying or immigrating with this person', 'Solicita o inmigra con esta persona', 'choice', YES_NO],
];
const WORK: Part[] = [['company', 'Employer, school, or “Unemployed”', 'Empleador, escuela o “Desempleado”'], ['occupation', 'Occupation', 'Ocupación'], ...plain, FROM, TO];
const ENTRY: Part[] = [
  ['everInUS', 'Has ever been in the United States', 'Ha estado alguna vez en los Estados Unidos', 'choice', YES_NO],
  ['entryDate', 'Date of last arrival', 'Fecha de la última llegada', 'date'],
  ['entryCity', 'City of last arrival', 'Ciudad de la última llegada'],
  ['entryState', 'State of last arrival', 'Estado de la última llegada'],
  ['admissionClass', 'Class of admission at last arrival (for example B2)', 'Clase de admisión en la última llegada (por ejemplo B2)'],
  ['i94', 'I-94 number', 'Número de I-94'],
  ['stayUntil', 'Authorized stay on Form I-94 ends on (D/S for duration of status)', 'Fecha de vencimiento en el I-94 (D/S si dice duración del estatus)', 'date'],
  ['currentStatus', 'Current immigration status', 'Estatus migratorio actual'],
  ['statusUntil', 'Current status ends on (D/S for duration of status)', 'El estatus actual vence el (D/S si dice duración del estatus)', 'date'],
  ['passport', 'Passport number', 'Número de pasaporte'],
  ['travelDoc', 'Travel document number', 'Número de documento de viaje'],
  ['passportCountry', 'Country that issued the passport', 'País que expidió el pasaporte'],
  ['passportIssued', 'Passport was issued on', 'Fecha de expedición del pasaporte', 'date'],
  ['passportExpires', 'Passport expires on', 'El pasaporte vence el', 'date'],
  ['visaNumber', 'Visa number used at last arrival', 'Número de visa usado en la última llegada'],
  ['visaDate', 'Visa was issued on', 'Fecha de expedición de la visa', 'date'],
  ['sevis', 'SEVIS number', 'Número de SEVIS'],
];
const race = (key: string, en: string, es: string): Part => [`race.${key}`, `Race: ${en}`, `Raza: ${es}`, 'choice', YES_NO];
const BIOGRAPHIC: Part[] = [
  ['ethnicity', 'Ethnicity', 'Etnicidad', 'choice', [['hispanic', 'Hispanic or Latino', 'Hispano o latino'], ['not', 'Not Hispanic or Latino', 'No hispano ni latino']]],
  race('white', 'White', 'blanca'),
  race('asian', 'Asian', 'asiática'),
  race('black', 'Black or African American', 'negra o afroamericana'),
  race('indian', 'American Indian or Alaska Native', 'india americana o nativa de Alaska'),
  race('pacific', 'Native Hawaiian or Other Pacific Islander', 'nativa de Hawái u otra isla del Pacífico'),
  ['heightFeet', 'Height: feet', 'Estatura: pies', 'number'],
  ['heightInches', 'Height: inches', 'Estatura: pulgadas', 'number'],
  ['weight', 'Weight in pounds', 'Peso en libras', 'number'],
  ['eyes', 'Eye color', 'Color de ojos', 'choice', COLORS('black,blue,brown,gray,green,hazel,maroon,pink,other')],
  ['hair', 'Hair color', 'Color de cabello', 'choice', COLORS('bald,black,blond,brown,gray,red,sandy,white,other')],
];
const EMPLOYED: Part = ['employment', 'Current employment', 'Empleo actual', 'choice', [['employed', 'Employed', 'Empleado/a'], ['self', 'Self-employed', 'Trabaja por cuenta propia'], ['retired', 'Retired', 'Jubilado/a'], ['unemployed', 'Unemployed', 'Desempleado/a']]];
const MONEY: Part[] = [
  EMPLOYED,
  ['occupation', 'Occupation', 'Ocupación'],
  ['employer', 'Employer', 'Empleador'],
  ['employer2', 'Second employer', 'Segundo empleador'],
  ['retiredSince', 'Retired since', 'Jubilado/a desde', 'date'],
  ['unemployedSince', 'Unemployed since', 'Desempleado/a desde', 'date'],
  ['income', 'Current individual annual income', 'Ingreso anual individual actual', 'money'],
  ['filedTaxes', 'Filed a federal tax return for each of the three most recent years', 'Presentó declaración federal de impuestos en cada uno de los últimos tres años', 'choice', YES_NO],
  ...[1, 2, 3].flatMap((n): Part[] => [
    [`taxYear${n}`, `Tax year ${n} (most recent first)`, `Año fiscal ${n} (el más reciente primero)`, 'number'],
    [`taxIncome${n}`, `Total income of tax year ${n}`, `Ingreso total del año fiscal ${n}`, 'money'],
  ]),
  ['cash', 'Cash, savings and checking accounts', 'Efectivo y cuentas bancarias', 'money'],
  ['realEstate', 'Net value of real estate', 'Valor neto de bienes raíces', 'money'],
  ['stocks', 'Stocks, bonds and other assets', 'Acciones, bonos y otros bienes', 'money'],
];

interface Section {
  key?: string;
  en: string;
  es: string;
  parts: Part[];
  /** Entries key2 … key<to>, or key1 … */
  from?: number;
  to?: number;
  /** An entry is asked only when somebody adds it. */
  optional?: true;
}

const identity: Section = { en: 'Name and birth', es: 'Nombre y nacimiento', parts: IDENTITY };
const others: Section = { key: 'other', from: 1, to: 5, optional: true, en: 'Other name used', es: 'Otro nombre usado', parts: NAME };
const mailing: Section = { en: 'Mailing address', es: 'Dirección postal', parts: [...ADDRESS, ['homeSame', 'Lives at this mailing address', 'Vive en esta dirección postal', 'choice', YES_NO], ['homeFrom', 'Living at the current physical address since', 'Vive en la dirección física actual desde', 'date']] };
const home: Section = { key: 'home', optional: true, en: 'Physical address, if different', es: 'Dirección física, si es diferente', parts: plain };
const earlier: Section = { key: 'addr', from: 2, to: 9, optional: true, en: 'Earlier address', es: 'Dirección anterior', parts: [...plain, FROM, TO] };
const abroad: Section = { key: 'abroad', optional: true, en: 'Last address outside the U.S. for more than one year', es: 'Última dirección fuera de EE. UU. por más de un año', parts: [...plain, FROM, TO] };
const work: Section = { key: 'work', from: 1, to: 8, optional: true, en: 'Employment', es: 'Empleo', parts: WORK };
const workAbroad: Section = { key: 'workAbroad', optional: true, en: 'Last employment outside the U.S.', es: 'Último empleo fuera de EE. UU.', parts: WORK };
const marriage: Section = { en: 'Marriage', es: 'Matrimonio', parts: MARRIAGE };
const spouse: Section = { key: 'spouse', optional: true, en: 'Current spouse', es: 'Cónyuge actual', parts: [...SPOUSE, ['together', 'Lives at the same physical address as this person', 'Vive en la misma dirección física que esta persona', 'choice', YES_NO], ...plain] };
const prior: Section = { key: 'prior', from: 1, to: 4, optional: true, en: 'Prior spouse', es: 'Cónyuge anterior', parts: PRIOR_SPOUSE };
const parents: Section = { key: 'parent', from: 1, to: 2, en: 'Parent', es: 'Padre o madre', parts: PARENT };
const children: Section = { key: 'child', from: 1, to: 10, optional: true, en: 'Child', es: 'Hijo/a', parts: CHILD };
const contact: Section = { en: 'Contact', es: 'Contacto', parts: [...CONTACT, READS] };
const numbers: Section = { en: 'Numbers', es: 'Números', parts: NUMBERS };
const biographic: Section = { en: 'Biographic information', es: 'Información biográfica', parts: BIOGRAPHIC };
const helper = (extra: Part[]): Section[] => [{ en: 'Name, address and contact', es: 'Nombre, dirección y contacto', parts: [...NAME.slice(0, 2), ['company', 'Business or organization', 'Negocio u organización'], ...plain, ...CONTACT, ...extra] }];

export const ROLES: Record<string, { en: string; es: string; sections: Section[] }> = {
  filing: {
    en: 'The filing', es: 'La solicitud',
    sections: [{
      en: 'The filing', es: 'La solicitud',
      parts: [
        ['relationship', 'The petitioner files for a', 'El peticionario presenta la petición para', 'choice', [['spouse', 'Spouse', 'Cónyuge'], ['parent', 'Parent', 'Padre o madre'], ['sibling', 'Brother or sister', 'Hermano/a'], ['child', 'Child', 'Hijo/a']]],
        ['scenario', 'Attorney’s choice of filing', 'Tipo de trámite elegido por el abogado', 'choice', [['adjustment', 'Petition and adjustment of status together', 'Petición y ajuste de estatus juntos'], ['petition', 'Petition only; visa through a consulate', 'Solo la petición; visa en un consulado'], ['adjustmentOnly', 'Adjustment of status; petition already filed', 'Ajuste de estatus; petición ya presentada'], ['other', 'Other', 'Otro']]],
        ['g28For', 'Form G-28: the client is the', 'Formulario G-28: el cliente es', 'choice', [['petitioner', 'Petitioner', 'El peticionario'], ['beneficiary', 'Beneficiary or applicant', 'El beneficiario o solicitante'], ['sponsor', 'Sponsor', 'El patrocinador'], ['household', 'Household member', 'El miembro del hogar']]],
        ['g28As', 'Form G-28: the client appears as', 'Formulario G-28: el cliente comparece como', 'choice', [['applicant', 'Applicant', 'Solicitante'], ['petitioner', 'Petitioner', 'Peticionario'], ['requestor', 'Requestor', 'Requirente'], ['beneficiary', 'Beneficiary or derivative', 'Beneficiario o derivado'], ['respondent', 'Respondent', 'Demandado']]],
        ['g28', 'Form G-28 is attached to the forms', 'El formulario G-28 se adjunta', 'choice', YES_NO],
        ['preparedBy', 'The forms are prepared by', 'Los formularios los prepara', 'choice', [['attorney', 'The responsible attorney', 'El abogado responsable'], ['other', 'Another preparer, entered below', 'Otro preparador, indicado abajo'], ['none', 'The signer, without a preparer', 'El firmante, sin preparador']]],
        ['priorityDate', 'Priority date', 'Fecha de prioridad', 'date'],
        ['eadReason', 'Form I-765 is for', 'El formulario I-765 es para', 'choice', [['initial', 'First permission to work', 'Primer permiso de trabajo'], ['replacement', 'Replacement of a card', 'Reemplazo de la tarjeta'], ['renewal', 'Renewal', 'Renovación']]],
        ['eadCategory', 'Form I-765 eligibility category, for example (c)(9)', 'Categoría del formulario I-765, por ejemplo (c)(9)'],
      ],
    }],
  },
  petitioner: {
    en: 'Petitioner', es: 'Peticionario',
    sections: [
      identity, others, numbers,
      { en: 'Petitioning employer or organization', es: 'Empleador u organización peticionaria', optional: true, parts: [['company', 'Company or organization', 'Empresa u organización'], ['ein', 'Employer identification number (EIN)', 'Número de empleador (EIN)']] },
      mailing, home, earlier, { en: 'U.S. status', es: 'Estatus en EE. UU.', parts: US_STATUS }, marriage, spouse, prior, parents, work, biographic, contact,
    ],
  },
  beneficiary: { en: 'Beneficiary or applicant', es: 'Beneficiario o solicitante', sections: [identity, others, numbers, mailing, home, earlier, abroad, { en: 'Arrival, status and passport', es: 'Llegada, estatus y pasaporte', parts: [...ENTRY, ['lprDate', 'If a permanent resident: date this status began', 'Si es residente permanente: fecha en que comenzó ese estatus', 'date']] }, marriage, spouse, prior, parents, { en: 'Number of children', es: 'Número de hijos', parts: [['children', 'Number of children, of any age and wherever they live (0 if none)', 'Número de hijos, de cualquier edad y dondequiera que vivan (0 si no tiene)', 'number']] }, children, work, workAbroad, biographic, contact] },
  sponsor: {
    en: 'Sponsor (Form I-864)', es: 'Patrocinador (formulario I-864)',
    sections: [
      { en: 'The sponsor', es: 'El patrocinador', parts: [['basis', 'The sponsor is', 'El patrocinador es', 'choice', [['petitioner', 'The petitioner', 'El peticionario'], ['worker', 'Petitioner of a worker who is a relative', 'Peticionario de un trabajador pariente'], ['owner', 'Owner of 5 percent or more of the petitioner', 'Dueño de 5 % o más del peticionario'], ['joint', 'The only joint sponsor', 'El único copatrocinador'], ['joint2', 'One of two joint sponsors', 'Uno de dos copatrocinadores'], ['substitute', 'A substitute sponsor', 'Patrocinador sustituto']]], ['principal', 'Sponsors the principal immigrant', 'Patrocina al inmigrante principal', 'choice', YES_NO], ...IDENTITY.slice(0, 5), ['birthCountry', 'Country of birth', 'País de nacimiento'], ['domicile', 'Country of domicile', 'País de domicilio'], US_STATUS[0], ['military', 'On active duty in the U.S. armed forces', 'En servicio activo en las fuerzas armadas', 'choice', YES_NO]] },
      numbers, mailing, home,
      { en: 'Household size', es: 'Tamaño del hogar', parts: [['dependents', 'Dependent children not sponsored here', 'Hijos dependientes no incluidos aquí', 'number'], ['otherDependents', 'Other dependents', 'Otros dependientes', 'number'], ['sponsored', 'People sponsored before on Form I-864 who still count', 'Personas patrocinadas antes que aún cuentan', 'number'], ['countSpouse', 'Spouse, not counted elsewhere (1 or 0)', 'Cónyuge, no contado en otra parte (1 o 0)', 'number'], ['householdIncome', 'Relatives in the home who combine income on Form I-864A', 'Parientes del hogar que combinan ingresos (I-864A)', 'number']] },
      { en: 'Employment, income and assets', es: 'Empleo, ingresos y bienes', parts: MONEY }, contact,
    ],
  },
  household: {
    en: 'Household member (Form I-864A)', es: 'Miembro del hogar (formulario I-864A)',
    sections: [identity, numbers, mailing, home, { en: 'Relationship to the sponsor', es: 'Relación con el patrocinador', parts: [['basis', 'This person is', 'Esta persona es', 'choice', [['immigrant', 'The intending immigrant', 'El inmigrante'], ['immigrantMember', 'The intending immigrant and a member of the household', 'El inmigrante y miembro del hogar'], ['member', 'A member of the household, not the immigrant', 'Miembro del hogar, no el inmigrante']]], ['relation', 'Relationship to the sponsor', 'Parentesco con el patrocinador']] }, { en: 'Employment, income and assets', es: 'Empleo, ingresos y bienes', parts: MONEY }, contact],
  },
  interpreter: { en: 'Interpreter', es: 'Intérprete', sections: helper([['language', 'Language interpreted', 'Idioma interpretado']]) },
  preparer: { en: 'Preparer, if not the attorney', es: 'Preparador, si no es el abogado', sections: helper([['isAttorney', 'Is an attorney or accredited representative', 'Es abogado o representante acreditado', 'choice', YES_NO]]) },
  attorney: {
    en: 'Attorney', es: 'Abogado',
    sections: [{ en: 'Attorney', es: 'Abogado', parts: [...NAME, ['barNumber', 'Bar number', 'Número de colegiado'], ['barState', 'Licensing authority, for example Utah', 'Autoridad que otorga la licencia, por ejemplo Utah'], ['uscisAccount', 'USCIS online account number', 'Número de cuenta en línea de USCIS'], ['mobile', 'Mobile telephone', 'Teléfono móvil'], ['fax', 'Fax', 'Fax'], ['discipline', 'Subject to an order that restricts the practice of law', 'Sujeto a una orden que limita el ejercicio', 'choice', YES_NO]] }],
  },
};

export const PROFILE: ProfileQuestion[] = Object.entries(ROLES).flatMap(([role, { sections }]) =>
  sections.flatMap((s) => {
    const entries = s.to ? Array.from({ length: s.to - s.from! + 1 }, (_, i) => s.from! + i) : [0];
    return entries.flatMap((n) => {
      const key = s.key ? `${role}.${s.key}${n || ''}` : role;
      const shown = n ? ` ${s.from === 2 ? n - 1 : n}` : '';
      return s.parts.map(([part, en, es, kind = 'text', options]): ProfileQuestion => ({
        fact: `${key}.${part}`, role, group: `${s.en}${shown}`, groupEs: `${s.es}${shown}`, label: en, labelEs: es, kind, options,
        ...(part === 'ssn' ? { private: true as const } : {}),
        ...(s.optional ? { entry: key } : {}),
      }));
    });
  })
);
const byFact = new Map(PROFILE.map((q) => [q.fact, q]));
export const profileQuestion = (fact: string): ProfileQuestion | undefined => byFact.get(fact);
export const profileLabel = (q: ProfileQuestion): string => `${ROLES[q.role].en}${q.group === ROLES[q.role].en ? '' : `, ${q.group.charAt(0).toLowerCase()}${q.group.slice(1)}`}: ${q.label}`;

/** The day as a number, or null when it is not a real calendar date. */
export function dayOf(us: string | undefined): number | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(us || '');
  if (!m) return null;
  const t = Date.UTC(+m[3], +m[1] - 1, +m[2]);
  const d = new Date(t);
  return d.getUTCMonth() === +m[1] - 1 && d.getUTCDate() === +m[2] && +m[3] >= 1900 && +m[3] <= 2200 ? t / 86_400_000 : null;
}

/** A student or exchange visitor is admitted for the duration of status: the I-94 and the forms say D/S in place of a date. */
const DURATION = 'D/S';
const mayBeDuration = (part: string) => part === 'stayUntil' || part === 'statusUntil';

/** What is wrong with an answer, or an empty string. */
export function answerProblem(q: ProfileQuestion, value: string): string {
  if (!value || isState(value)) return '';
  const part = q.fact.split('.').pop()!;
  if (q.options && !q.options.some(([v]) => v === value)) return 'is not one of the choices';
  if (value.length > 200) return 'is longer than 200 characters';
  if (q.kind === 'date' && dayOf(value) === null && !(mayBeDuration(part) && value === DURATION)) return 'must be a real date such as 03/31/2026';
  if (q.kind === 'number' && !/^\d{1,4}$/.test(value)) return 'must be a whole number';
  if (q.kind === 'money' && !/^\d{1,9}(\.\d{2})?$/.test(value)) return 'must be an amount such as 52000 or 52000.50, without commas';
  if (part === 'alienNumber' && !/^\d{9}$/.test(value)) return 'must have 9 digits; put zeros in front of a shorter number';
  if (part === 'ssn' && !/^\d{9}$/.test(value)) return 'must have 9 digits without dashes';
  if (part === 'uscisAccount' && !/^\d{12}$/.test(value)) return 'must have 12 digits';
  if (part === 'i94' && !/^[A-Za-z0-9]{11}$/.test(value)) return 'must have 11 characters';
  if (part === 'zip' && !/^\d{5}$/.test(value)) return 'must have 5 digits';
  if (part === 'state' && !/^[A-Z]{2}$/.test(value)) return 'must be two capital letters such as UT';
  if (['phone', 'mobile', 'fax'].includes(part) && !/^\d{10,15}$/.test(value)) return 'must have 10 to 15 digits only';
  if (part === 'eadCategory' && !/^\([a-c]\)\(\d{1,2}\)(\([A-Za-z]{1,3}\))?$/.test(value)) return 'must look like (c)(9)';
  if (!q.private && /^\d{3}-\d{2}-\d{4}$/.test(value)) return 'looks like a Social Security number, which is never saved here';
  return '';
}

/** Spaces and marks people type in numbers. */
export function tidy(q: ProfileQuestion, raw: string): string {
  const value = raw.replace(/[ \t]+/g, ' ').trim();
  if (!value || isState(value)) return value;
  const part = q.fact.split('.').pop()!;
  if (part === 'alienNumber') return value.replace(/^A[#\s-]*/i, '').replace(/[\s-]/g, '').replace(/^\d{7,8}$/, (d) => d.padStart(9, '0'));
  if (['phone', 'mobile', 'fax'].includes(part)) return value.replace(/[\s().+-]/g, '').replace(/^1(?=\d{10}$)/, '');
  if (['uscisAccount', 'i94', 'ssn'].includes(part)) return value.replace(/[\s-]/g, '');
  if (part === 'state') return value.toUpperCase();
  if (q.kind === 'money') return value.replace(/[$,]/g, '');
  if (mayBeDuration(part) && /^(d ?\/? ?s|duration of status)$/i.test(value)) return DURATION;
  if (q.kind === 'date') return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$2/$3/$1');
  return value;
}

const ADDRESS_PARTS = plain.map(([k]) => k);
const copy = (f: Facts, from: string, to: string, parts: string[]) => {
  for (const p of parts) if (f[`${from}.${p}`] && !f[`${to}.${p}`]) f[`${to}.${p}`] = f[`${from}.${p}`];
};
export const has = (f: Facts, entry: string): boolean => Object.entries(f).some(([k, v]) => k.startsWith(`${entry}.`) && v);
const same = (a?: string, b?: string) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
const samePerson = (f: Facts, a: string, b: string) => same(f[`${a}.family`], f[`${b}.family`]) && same(f[`${a}.given`], f[`${b}.given`]);

const fullName = (f: Facts, e: string) => [f[`${e}.given`], f[`${e}.middle`], f[`${e}.family`]].filter(Boolean).join(' ');
const joined = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(', ');

/** The lines of a form that were answered, added up as the form does it. Nothing when none was, or when one is no amount. */
export function sumOf(amounts: Array<string | undefined>): string {
  const typed = amounts.filter((a) => a && a !== NOT_APPLICABLE).map((a) => a!.replace(/[$,\s]/g, ''));
  if (!typed.length || typed.some((a) => !/^\d+(\.\d+)?$/.test(a))) return '';
  return String(Math.round(typed.reduce((a, b) => a + Number(b), 0) * 100) / 100);
}

/** One person's answers in the wording of single forms: "City, Country", an employer with its address, month and year. */
function rearrange(f: Facts, r: string, given: Facts): void {
  const put = (part: string, value: string | undefined) => {
    if (value && !f[`${r}.${part}`]) f[`${r}.${part}`] = value;
  };
  if (f[`${r}.homeSame`] === 'no') copy(f, r, `${r}.mail`, ['careOf', ...ADDRESS_PARTS]);
  put('passportOrTravelDoc', f[`${r}.passport`] || f[`${r}.travelDoc`]);
  put('marriageRegion', f[`${r}.marriageState`] || f[`${r}.marriageProvince`]);
  put('marriagePlace', joined(f[`${r}.marriageCity`], f[`${r}.marriageState`] || f[`${r}.marriageProvince`], f[`${r}.marriageCountry`]));
  put('entryPlace', joined(f[`${r}.entryCity`], f[`${r}.entryState`]));
  put('birthPlace', joined(f[`${r}.birthCity`], f[`${r}.birthCountry`]));
  put('otherNames', [1, 2, 3, 4, 5].map((n) => fullName(f, `${r}.other${n}`)).filter(Boolean).join('; '));
  put('phoneArea', f[`${r}.phone`]?.length === 10 ? f[`${r}.phone`].slice(0, 3) : '');
  put('phoneRest', f[`${r}.phone`]?.length === 10 ? f[`${r}.phone`].slice(3) : f[`${r}.phone`]);
  if (f[`${r}.children`]) put('hasChildren', Number(f[`${r}.children`]) > 0 ? 'yes' : 'no');
  // The language stands beside the box for an interpreter, so only where that box is ticked.
  if (f[`${r}.reads`] === 'interpreter') put('language', f['interpreter.language']);
  if (f[`${r}.employment`] === 'employed') put('employedAs', f[`${r}.occupation`]);
  if (f[`${r}.employment`] === 'self') put('selfAs', f[`${r}.occupation`]);
  const parts = ['cash', 'realEstate', 'stocks'];
  const owned = parts.map((p) => f[`${r}.${p}`]);
  if (!parts.some((p) => given[`${r}.${p}`] === UNKNOWN)) put('assets', sumOf(owned));
  if (f[`${r}.spouse.family`]) put('spouse.relationship', 'Spouse');
  for (let n = 1; n <= 10; n++) put(`child${n}.birthPlace`, joined(f[`${r}.child${n}.birthCity`], f[`${r}.child${n}.birthCountry`]));
  for (const n of [1, 2]) {
    const as = ({ female: 'mother', male: 'father' } as Facts)[f[`${r}.parent${n}.sex`]];
    if (!as) continue;
    put(`${as}.name`, fullName(f, `${r}.parent${n}`));
    put(`${as}.birthPlace`, joined(f[`${r}.parent${n}.birthCity`], f[`${r}.parent${n}.birthCountry`]));
    put(`${as}.place`, joined(f[`${r}.parent${n}.city`], f[`${r}.parent${n}.country`]));
  }
  const month = (date?: string) => (date ? `${date.slice(0, 2)}/${date.slice(6)}` : '');
  put('at.from', f[`${r}.homeFrom`]);
  if (f[`${r}.work1.from`]) put('work1.until', f[`${r}.work1.to`] || 'PRESENT');
  for (const e of ['at', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `addr${n}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `work${n}`)]) {
    if (!has(f, `${r}.${e}`)) continue;
    put(`${e}.region`, f[`${r}.${e}.state`] || f[`${r}.${e}.province`]);
    put(`${e}.fromMonth`, month(f[`${r}.${e}.from`]));
    put(`${e}.toMonth`, month(f[`${r}.${e}.to`]) || (f[`${r}.${e}.from`] && (e === 'at' || e.startsWith('work')) ? 'Present' : ''));
    if (e.startsWith('work')) put(`${e}.nameAddress`, joined(f[`${r}.${e}.company`], f[`${r}.${e}.street`], f[`${r}.${e}.city`], f[`${r}.${e}.state`] || f[`${r}.${e}.province`], f[`${r}.${e}.country`]));
  }
}

/** Answers the forms ask in another arrangement: who the client is, where somebody lives, a weight in three boxes. */
export function derive(given: Facts): Facts {
  const f: Facts = Object.fromEntries(Object.entries(given).filter(([, v]) => v && !isState(v)));
  const everything = (from: string, to: string) => {
    for (const k of Object.keys(f)) if (k.startsWith(`${from}.`) && !f[`${to}${k.slice(from.length)}`]) f[`${to}${k.slice(from.length)}`] = f[k];
  };
  const roles = ['petitioner', 'beneficiary', 'sponsor', 'household'];

  // "350 State Street, Suite 200" in one line is a street and a suite on the form.
  for (const k of Object.keys(f)) {
    const m = k.endsWith('.street') && /^(.+?),? (Apt|Apartment|Ste|Suite|Flr|Floor)\.? #?([A-Za-z0-9-]{1,6})$/i.exec(f[k]);
    const at = k.slice(0, -'.street'.length);
    if (m && !f[`${at}.unit`]) Object.assign(f, { [k]: m[1], [`${at}.unitType`]: ({ a: 'apt', s: 'ste', f: 'flr' } as Facts)[m[2][0].toLowerCase()], [`${at}.unit`]: m[3] });
  }

  // A petitioner who is also the sponsor is one person. A different sponsor shares nothing.
  if (samePerson(f, 'sponsor', 'petitioner')) everything('petitioner', 'sponsor');

  // Married to each other: the marriage and the names are the same on both sides.
  if (f['filing.relationship'] === 'spouse') {
    for (const [a, b] of [['petitioner', 'beneficiary'], ['beneficiary', 'petitioner']]) {
      copy(f, a, b, ['marriageDate', 'marriageCity', 'marriageState', 'marriageProvince', 'marriageCountry', 'marital']);
      if (!has(f, `${b}.spouse`)) copy(f, a, `${b}.spouse`, ['family', 'given', 'middle', 'birthDate', 'birthCountry', 'alienNumber']);
    }
  }
  for (const r of roles) {
    if (f[`${r}.homeSame`] === 'yes') {
      for (const p of ADDRESS_PARTS) delete f[`${r}.home.${p}`];
      copy(f, r, `${r}.at`, ADDRESS_PARTS);
    } else if (f[`${r}.homeSame`] === 'no') copy(f, `${r}.home`, `${r}.at`, ADDRESS_PARTS);
    const since = dayOf(f[`${r}.homeFrom`]);
    if (since !== null) f[`${r}.home5`] = today() - since >= FIVE_YEARS ? 'yes' : 'no';
    if (f[`${r}.alienNumber`]) f[`${r}.hasAlien`] = 'yes';
    if (/^\d{1,3}$/.test(f[`${r}.weight`] || '')) f[`${r}.weight`].padStart(3, '0').split('').forEach((d, i) => (f[`${r}.weight${i + 1}`] = d));

    // Current spouse first, then earlier ones.
    const mates = [...(['married', 'separated'].includes(f[`${r}.marital`]) && f[`${r}.spouse.family`] ? [`${r}.spouse`] : []), ...[1, 2, 3, 4].map((n) => `${r}.prior${n}`).filter((e) => f[`${e}.family`])];
    mates.forEach((e, i) => copy(f, e, `${r}.mate${i + 1}`, ['family', 'given', 'middle', 'ended']));
    const young = Array.from({ length: 10 }, (_, i) => `${r}.child${i + 1}`).filter((e) => f[`${e}.family`] || f[`${e}.given`]);
    // The number stands as it was given, unless more children are listed than that.
    if (young.length > Number(f[`${r}.children`] || 0)) f[`${r}.children`] = String(young.length);
    const kin = [...(mates[0] === `${r}.spouse` ? mates.slice(0, 1) : []), ...young];
    kin.forEach((e, i) => {
      copy(f, e, `${r}.kin${i + 1}`, ['family', 'given', 'middle', 'birthDate', 'birthCountry', 'alienNumber', 'uscisAccount', 'relationship']);
      if (e.endsWith('.spouse')) f[`${r}.kin${i + 1}.relationship`] = 'Spouse';
      f[`${r}.kin${i + 1}.kind`] = e.endsWith('.spouse') ? 'spouse' : 'child';
    });
    const along = young.filter((e) => f[`${e}.applying`] === 'yes');
    along.forEach((e, i) => copy(f, e, `${r}.along${i + 1}`, ['family', 'given', 'middle', 'birthDate', 'alienNumber', 'uscisAccount', 'relationship']));
    if (r === 'beneficiary' && along.length) f['filing.hasAlong'] = 'yes';
    // The people an affidavit covers: a second joint sponsor may leave the principal immigrant out.
    [...(r === 'beneficiary' && f['sponsor.principal'] !== 'no' ? [r] : []), ...along].forEach((e, i) => copy(f, e, `${r}.cover${i + 1}`, ['family', 'given', 'middle', 'birthDate', 'birthCountry', 'citizenship', 'alienNumber', 'uscisAccount']));
  }
  if (f['filing.relationship'] === 'spouse') {
    copy(f, 'petitioner.at', 'beneficiary.spouseAt', ADDRESS_PARTS);
    copy(f, 'beneficiary.at', 'petitioner.spouseAt', ADDRESS_PARTS);
    if (f['petitioner.usStatus'] === 'citizen') f['filing.adjustCategory'] = 'spouse';
    const [mine, other] = ['beneficiary.at', 'petitioner.at'].map((e) => (f[`${e}.street`] ? ['street', 'unit', 'city', 'state', 'zip', 'postal'].map((p) => (f[`${e}.${p}`] || '').toLowerCase()).join('|') : ''));
    if (mine && other) f['beneficiary.spouseSame'] = mine === other ? 'yes' : 'no';
  } else for (const r of ['petitioner', 'beneficiary']) {
    // Forms filed by one person alone: the address of the spouse is asked with the spouse.
    const together = f[`${r}.spouse.together`];
    if (!together || !['married', 'separated'].includes(f[`${r}.marital`])) continue;
    copy(f, together === 'yes' ? `${r}.at` : `${r}.spouse`, `${r}.spouseAt`, ADDRESS_PARTS);
    f[`${r}.spouseSame`] = together;
  }
  // A two-letter state with a ZIP code is an address in the United States.
  for (const k of Object.keys(f)) {
    const at = k.endsWith('.zip') ? k.slice(0, -4) : '';
    if (at && f[`${at}.state`] && !f[`${at}.country`] && !f[`${at}.province`]) f[`${at}.country`] = 'United States';
  }
  for (const r of roles) rearrange(f, r, given);

  // Affidavit of support: who is counted, and sums that are given only when every part is.
  const number = (k: string) => (f[k] === undefined ? NaN : Number(f[k]));
  const along = Array.from({ length: 10 }, (_, i) => i + 1).filter((n) => has(f, `beneficiary.along${n}`)).length;
  // Left open until somebody says whether this sponsor covers the principal immigrant.
  if (f['beneficiary.family'] && f['sponsor.principal']) f['filing.immigrants'] = String((f['sponsor.principal'] === 'no' ? 0 : 1) + along);
  const people = ['countSpouse', 'dependents', 'otherDependents', 'sponsored', 'householdIncome'].map((p) => number(`sponsor.${p}`));
  const size = people.reduce((a, b) => a + b, 1 + Number(f['filing.immigrants'] || NaN));
  if (!Number.isNaN(size)) f['sponsor.size'] = String(size);
  // The relative is listed on Form I-864 only when his or her income is combined with the sponsor's.
  if (number('sponsor.householdIncome') >= 1) {
    for (const [to, value] of [['counted', fullName(f, 'household')], ['countedAs', f['household.relation']], ['combined', f['household.income']]]) if (value) f[`household.${to}`] = value;
  }
  // A second relative with income has no record of his or her own, so the sum is then left to a person.
  const income = number('sponsor.income') + (number('sponsor.householdIncome') === 1 ? number('household.income') : number('sponsor.householdIncome') > 1 ? NaN : 0);
  if (!Number.isNaN(income)) f['sponsor.totalIncome'] = String(Math.round(income * 100) / 100);

  // Form I-360 is filed by another person or organization, or by the applicant.
  const filer = f['petitioner.family'] || f['petitioner.company'] ? 'petitioner' : 'beneficiary';
  copy(f, filer, 'filer', ['family', 'given', 'middle', 'company', 'ein', 'ssn', 'alienNumber', 'uscisAccount', 'phone', 'mobile', 'email', 'reads', 'language', ...ADDRESS_PARTS]);

  // Form G-28 is about the person the attorney appears for.
  const client = f['filing.g28For'] || ['beneficiary', 'petitioner', 'sponsor'].find((r) => same(f['client.name'], f[`${r}.name`]) || same(f['client.company'], f[`${r}.company`]));
  if (client && (f[`${client}.family`] || f[`${client}.company`])) {
    for (const k of Object.keys(f)) if (k.startsWith('client.')) delete f[k];
    copy(f, client, 'client', ['family', 'given', 'middle', 'company', 'alienNumber', 'uscisAccount', 'phone', 'mobile', 'email', ...ADDRESS_PARTS]);
  }
  if (f['filing.preparedBy'] === 'attorney') {
    for (const k of Object.keys(f)) if (k.startsWith('preparer.')) delete f[k];
    copy(f, 'attorney', 'preparer', ['family', 'given', 'phone', 'mobile', 'email']);
    copy(f, 'firm', 'preparer', ADDRESS_PARTS);
    if (f['firm.name']) f['preparer.company'] = f['firm.name'];
    f['preparer.isAttorney'] = 'yes';
  } else if (f['filing.preparedBy'] === 'none') for (const k of Object.keys(f)) if (k.startsWith('preparer.')) delete f[k];
  f['attorney.licensed'] = f['attorney.barNumber'] ? 'yes' : '';
  f['filing.hasPreparer'] = f['preparer.family'] ? 'yes' : '';
  const category = /^\((\w)\)\((\w+)\)(?:\((\w+)\))?$/.exec(f['filing.eadCategory'] || '');
  if (category) category.slice(1).forEach((c, i) => c && (f[`filing.ead${i + 1}`] = c));
  for (const r of ['household', 'sponsor', 'preparer']) if (f[`${r}.family`]) f[`${r}.printed`] = fullName(f, r);
  for (const k of Object.keys(f)) if (!f[k]) delete f[k];
  return f;
}

/** The questions behind a derived fact, so that a form shows what somebody has to answer. */
export function askedFor(fact: string): string[] {
  const [role, ...rest] = fact.split('.');
  const part = rest.join('.');
  const all = (base: string) => [`${base}.${rest[rest.length - 1]}`];
  if (byFact.has(fact)) return rest[0] === 'home' ? [`${role}.homeSame`, fact] : [fact];
  if (role === 'client') return ['filing.g28For'];
  if (role === 'preparer' || part === 'hasPreparer') return ['filing.preparedBy'];
  if (rest[0] === 'at' && ADDRESS_PARTS.includes(rest[1])) return [`${role}.homeSame`, `${role}.${rest[1]}`, `${role}.home.${rest[1]}`];
  if (/^weight\d$/.test(part)) return [`${role}.weight`];
  if (/^ead\d$/.test(part)) return ['filing.eadCategory'];
  if (part === 'home5') return [`${role}.homeFrom`];
  const from = MADE_OF[part];
  if (from) return from.map((p) => `${role}.${p}`);
  if (part === 'language') return [`${role}.reads`, 'interpreter.language'];
  if (role === 'filer') return [`petitioner.${part}`, `beneficiary.${part}`];
  if (fact === 'filing.immigrants') return ['sponsor.principal'];
  if (part === 'spouseSame') return [...['petitioner', 'beneficiary'].flatMap((r) => [`${r}.homeSame`, `${r}.street`]), `${role}.spouse.together`];
  if (rest[0] === 'spouseAt') return [`${role}.spouse.together`, `${role}.spouse.${rest[1]}`];
  if (part === 'hasChildren') return [`${role}.children`];
  if (part === 'spouse.relationship') return [`${role}.spouse.family`];
  if (part === 'otherNames') return [1, 2, 3, 4, 5].flatMap((n) => ['family', 'given', 'middle'].map((p) => `${role}.other${n}.${p}`));
  if (part === 'printed') return ['family', 'given', 'middle'].map((p) => `${role}.${p}`);
  if (fact === 'filing.hasAlong') return ['beneficiary.child1.applying'];
  if (part === 'work1.until') return [`${role}.work1.to`];
  if (fact === 'filing.adjustCategory') return ['filing.relationship', 'petitioner.usStatus'];
  if (fact === 'sponsor.size') return ['countSpouse', 'dependents', 'otherDependents', 'sponsored', 'householdIncome'].map((p) => `sponsor.${p}`);
  if (fact === 'sponsor.totalIncome') return ['sponsor.income', 'sponsor.householdIncome', 'household.income'];
  if (role === 'household' && /^(counted|combined)/.test(part)) return ['sponsor.householdIncome', ...(part === 'counted' ? ['household.family', 'household.given'] : [`household.${part === 'combined' ? 'income' : 'relation'}`])];
  if (rest[0] === 'mail') return [`${role}.homeSame`, `${role}.${rest[1]}`];
  if (rest[0] === 'mother' || rest[0] === 'father') return [1, 2].flatMap((n) => ['sex', 'family', 'given', 'birthCity', 'birthCountry', 'city', 'country'].map((p) => `${role}.parent${n}.${p}`));
  if (/(Month|region)$/.test(part)) return [`${role}.${rest[0]}.${rest[1] === 'region' ? 'state' : rest[1].replace('Month', '')}`];
  if (rest[1] === 'nameAddress') return ['company', 'street', 'city', 'state', 'country'].map((p) => `${role}.${rest[0]}.${p}`);
  if (rest[1] === 'birthPlace') return [`${role}.${rest[0]}.birthCity`, `${role}.${rest[0]}.birthCountry`];
  if (part === 'hasAlien') return [`${role}.alienNumber`];
  const entry = /^(mate|kin|along|cover)(\d+)$/.exec(rest[0]);
  if (rest[1] === 'kind') return [`${role}.spouse.family`, `${role}.child${entry![2]}.relationship`];
  if (entry?.[1] === 'mate') return entry[2] === '1' ? [...all(`${role}.spouse`), ...all(`${role}.prior1`)] : all(`${role}.prior${entry[2]}`);
  if (entry?.[1] === 'kin') return entry[2] === '1' ? [...all(`${role}.spouse`), ...all(`${role}.child1`)] : all(`${role}.child${entry[2]}`);
  if (entry?.[1] === 'cover') return entry[2] === '1' ? [`${role}.${rest[1]}`] : [...all(`${role}.child${Number(entry[2]) - 1}`), `${role}.child${Number(entry[2]) - 1}.applying`];
  if (entry?.[1] === 'along') return [...all(`${role}.child${entry[2]}`), `${role}.child${entry[2]}.applying`];
  return [];
}

const MADE_OF: Record<string, string[]> = {
  passportOrTravelDoc: ['passport', 'travelDoc'], marriageRegion: ['marriageState', 'marriageProvince'], marriagePlace: ['marriageCity', 'marriageState', 'marriageCountry'], entryPlace: ['entryCity', 'entryState'],
  birthPlace: ['birthCity', 'birthCountry'], phoneArea: ['phone'], phoneRest: ['phone'], employedAs: ['employment', 'occupation'], selfAs: ['employment', 'occupation'], assets: ['cash', 'realEstate', 'stocks'],
  'at.fromMonth': ['homeFrom'], 'at.toMonth': ['homeFrom'], 'at.region': ['homeSame', 'state'],
};
const FIVE_YEARS = 1826;
/** Today in the office's time zone. */
export const today = (): number => dayOf(new Date().toLocaleDateString('en-US', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }))!;
const shown = (day: number) => {
  const d = new Date(day * 86_400_000).toISOString();
  return `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
};

/** Gaps, overlaps and dates that contradict each other in what was answered. Nothing is corrected here. */
export function historyProblems(given: Facts, now = today()): string[] {
  const f = Object.fromEntries(Object.entries(given).filter(([, v]) => v && !isState(v))) as Facts;
  const out: string[] = [];
  const check = (who: string, what: string, periods: Array<{ label: string; from?: string; to?: string; current?: boolean }>, full: boolean) => {
    const spans: Array<{ label: string; from: number; to: number }> = [];
    for (const p of periods) {
      const from = dayOf(p.from);
      const to = p.to ? dayOf(p.to) : p.current ? now : null;
      if (from === null || to === null) out.push(`${who}: ${p.label} has no ${from === null ? 'start' : 'end'} date, so the ${what} history cannot be checked`);
      else if (from > to) out.push(`${who}: ${p.label} ends before it starts`);
      else if (from > now || (to > now && !p.current)) out.push(`${who}: ${p.label} has a date in the future`);
      else spans.push({ label: p.label, from, to });
    }
    if (!spans.length || spans.length < periods.length) return;
    spans.sort((a, b) => b.to - a.to || b.from - a.from);
    if (full && spans[0].to < now - 1) out.push(`${who}: no ${what} after ${shown(spans[0].to)}`);
    let start = spans[0].from;
    let before = spans[0];
    for (const s of spans.slice(1)) {
      // The day of a move belongs to both addresses.
      if (s.to > start && what === 'address') out.push(`${who}: ${s.label} and ${before.label} overlap from ${shown(Math.max(s.from, start))} to ${shown(Math.min(s.to, before.to))}`);
      if (s.to < start - 1 && start > now - FIVE_YEARS) out.push(`${who}: no ${what} between ${shown(s.to)} and ${shown(start)}`);
      if (s.from < start) [start, before] = [s.from, s];
    }
    if (full && start > now - FIVE_YEARS) out.push(`${who}: the ${what} history starts on ${shown(start)}; the last five years start on ${shown(now - FIVE_YEARS)}`);
  };
  for (const [role, { en }] of Object.entries(ROLES)) {
    const homes = [2, 3, 4, 5, 6, 7, 8, 9].filter((n) => has(f, `${role}.addr${n}`)).map((n) => ({ label: `earlier address ${n - 1}`, from: f[`${role}.addr${n}.from`], to: f[`${role}.addr${n}.to`] }));
    if (f[`${role}.homeFrom`] || homes.length) check(en, 'address', [{ label: 'the current address', from: f[`${role}.homeFrom`], current: true }, ...homes], role === 'petitioner' || role === 'beneficiary');
    const jobs = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => has(f, `${role}.work${n}`)).map((n) => ({ label: `employment ${n}`, from: f[`${role}.work${n}.from`], to: f[`${role}.work${n}.to`], current: !f[`${role}.work${n}.to`] }));
    if (jobs.length && has(f, `${role}.workAbroad`)) jobs.push({ label: 'the last employment abroad', from: f[`${role}.workAbroad.from`], to: f[`${role}.workAbroad.to`], current: false });
    if (jobs.length) check(en, 'employment', jobs, true);

    const born = dayOf(f[`${role}.birthDate`]);
    if (born !== null) {
      if (born > now) out.push(`${en}: the date of birth is in the future`);
      const after: Array<[string, string]> = [['marriageDate', 'marriage'], ['entryDate', 'last arrival'], ['homeFrom', 'start of the current address'], ['work1.from', 'start of employment 1'], ['lprDate', 'admission as a permanent resident']];
      for (const [part, label] of after) {
        const d = dayOf(f[`${role}.${part}`]);
        if (d !== null && d < born) out.push(`${en}: the ${label} (${shown(d)}) is before the date of birth (${shown(born)})`);
      }
      for (const n of [1, 2]) {
        const parent = dayOf(f[`${role}.parent${n}.birthDate`]);
        if (parent !== null && parent >= born) out.push(`${en}: parent ${n} is born on or after this person`);
      }
      for (let n = 1; n <= 10; n++) {
        const child = dayOf(f[`${role}.child${n}.birthDate`]);
        if (child !== null && child <= born) out.push(`${en}: child ${n} is born on or before this person`);
      }
    }
    for (const n of [1, 2, 3, 4]) {
      const [began, ended, wed] = [dayOf(f[`${role}.prior${n}.married`]), dayOf(f[`${role}.prior${n}.ended`]), dayOf(f[`${role}.marriageDate`])];
      if (began !== null && ended !== null && ended < began) out.push(`${en}: prior marriage ${n} ends before it starts`);
      if (ended !== null && wed !== null && f[`${role}.marital`] === 'married' && ended > wed) out.push(`${en}: the current marriage (${shown(wed)}) starts before prior marriage ${n} ended (${shown(ended)})`);
    }
    const married = Number(f[`${role}.marriages`]);
    const named = (['married', 'separated'].includes(f[`${role}.marital`]) ? 1 : 0) + [1, 2, 3, 4].filter((n) => has(f, `${role}.prior${n}`)).length;
    if (f[`${role}.marriages`] && named && married !== named) out.push(`${en}: married ${married} times, but ${named} marriages are described`);
    if (f[`${role}.marital`] === 'single' && (married > 0 || f[`${role}.marriageDate`])) out.push(`${en}: single and never married, but a marriage is entered`);
    const [came, until] = [dayOf(f[`${role}.entryDate`]), dayOf(f[`${role}.stayUntil`])];
    if (came !== null && came > now) out.push(`${en}: the last arrival is in the future`);
    if (came !== null && until !== null && until < came) out.push(`${en}: the authorized stay ends before the last arrival`);
    if (f[`${role}.everInUS`] === 'no' && f[`${role}.entryDate`]) out.push(`${en}: never in the United States, but an arrival is entered`);
  }
  const weds = [f['petitioner.marriageDate'], f['beneficiary.marriageDate']];
  if (f['filing.relationship'] === 'spouse' && weds[0] && weds[1] && weds[0] !== weds[1]) out.push('Petitioner and beneficiary give different dates for their marriage');
  return out;
}
