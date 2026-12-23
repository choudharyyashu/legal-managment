import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { formatDay, formatMoney } from '../../../components/shared/RecordPanel';
import { INTAKE_QUESTIONS } from '../../../data/intakeQuestions';

const shown = (field, value) => {
  if (field.type === 'date') return formatDay(value);
  if (field.type === 'money') return formatMoney(value);
  return field.options?.find((o) => o.value === value)?.label || value;
};

/** The questionnaire answers of an intake, read only. */
export function IntakeAnswers({ answers }) {
  const questions = INTAKE_QUESTIONS[answers?.practiceAreaId];
  const answered = questions?.fields.filter((f) => answers.values[f.name]) || [];
  if (answered.length === 0) return null;
  return (
    <div className="p-3 bg-[#F5F0E5]/60 rounded border border-[#D9D6CF] space-y-2">
      <span className="text-[#06244B] font-bold block border-b border-[#D9D6CF] pb-1">{questions.heading} Questionnaire</span>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
        {answered.map((f) => (
          <div key={f.name} className={f.type === 'textarea' || f.wide ? 'sm:col-span-2' : ''}>
            <dt className="text-[#667085] font-semibold">{f.label}</dt>
            <dd className="text-[#06244B] whitespace-pre-line">{shown(f, answers.values[f.name])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Clients and intakes with the same email or phone, as found by the server when the intake was saved. */
export function PossibleDuplicates({ duplicates = [], onOpenIntake }) {
  if (duplicates.length === 0) return null;
  return (
    <div className="p-3 rounded border border-amber-300 bg-amber-50 text-amber-900" role="alert">
      <p className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> This person may already be on file</p>
      <ul className="mt-1 space-y-0.5">
        {duplicates.map((d) => (
          <li key={d.id}>
            {d.kind === 'client' ? 'Client ' : 'Intake '}
            {d.kind === 'client' ? (
              <Link to={`/clients/${d.id}`} className="font-semibold underline">{d.name} ({d.number})</Link>
            ) : (
              <button type="button" onClick={() => onOpenIntake(d.id)} className="font-semibold underline">{d.name} ({d.number})</button>
            )}
            : same {d.matchedOn.join(' and ')}
          </li>
        ))}
      </ul>
    </div>
  );
}
