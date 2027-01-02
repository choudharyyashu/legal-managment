import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Save } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { AnswerField } from '../../../components/shared/AnswerField';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { documentService } from '../../../services/documentService';

const WORDS = {
  en: { matter: 'Matter', person: 'Person', open: 'open', add: 'Add', save: 'Save answers', unsaved: 'changes not saved', none: 'All changes saved', leave: 'You have answers that are not saved. Leave them?', forms: 'Open the forms' },
  es: { matter: 'Caso', person: 'Persona', open: 'sin respuesta', add: 'Agregar', save: 'Guardar respuestas', unsaved: 'cambios sin guardar', none: 'Todos los cambios guardados', leave: 'Hay respuestas sin guardar. ¿Desea salir?', forms: 'Abrir los formularios' },
};

/** The questions of one person, part by part. Lists such as earlier addresses grow with "Add". */
function Person({ person, answers, onAnswer, language, readOnly }) {
  const [added, setAdded] = useState([]);
  const words = WORDS[language];
  const valueOf = (q) => answers[q.fact] ?? q.value;

  const groups = [];
  for (const q of person.questions) {
    let g = groups.find((x) => x.key === `${q.group}|${q.entry || ''}`);
    if (!g) groups.push((g = { key: `${q.group}|${q.entry || ''}`, title: language === 'es' ? q.groupEs : q.group, entry: q.entry, questions: [] }));
    g.questions.push(q);
  }
  const isUsed = (g) => !g.entry || added.includes(g.key) || g.questions.some((q) => valueOf(q) || q.derived);
  // "Earlier address 1", "Earlier address 2" … are one list: the next empty one is offered, not all of them.
  const listOf = (g) => g.entry.replace(/\d+$/, '');
  const next = groups.filter((g, i) => !isUsed(g) && groups.findIndex((x) => x.entry && !isUsed(x) && listOf(x) === listOf(g)) === i);

  return (
    <div className="space-y-3">
      {groups.filter(isUsed).map((g) => {
        const open = g.questions.filter((q) => !valueOf(q) && !q.derived).length;
        return (
          <details key={g.key} open={added.includes(g.key) || groups.indexOf(g) === 0} className="bg-white rounded border border-[#D9D6CF]">
            <summary className="cursor-pointer p-3 text-sm font-bold text-[#06244B]">
              {g.title} {open > 0 && <span className="text-xs font-normal text-[#667085]">{open} {words.open}</span>}
            </summary>
            <div className="p-3 pt-0 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {g.questions.map((q) => (
                <AnswerField
                  key={q.fact}
                  label={language === 'es' ? q.labelEs : q.label}
                  value={valueOf(q)}
                  onChange={(v) => onAnswer(q, v)}
                  options={q.options}
                  kind={q.kind}
                  maxLength={200}
                  source={q.fact in answers ? undefined : q.source}
                  derived={q.derived}
                  states
                  language={language}
                  disabled={readOnly}
                />
              ))}
            </div>
          </details>
        );
      })}
      {!readOnly && next.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {next.map((g) => (
            <Button key={g.key} size="sm" variant="outline" icon={Plus} onClick={() => setAdded((a) => [...a, g.key])}>{words.add}: {g.title}</Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MultilingualQuestionnaires() {
  const { matters = [] } = useMatters();
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [params, setParams] = useSearchParams();
  const [language, setLanguage] = useState('en');
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [role, setRole] = useState('filing');
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState(false);
  const words = WORDS[language];
  const readOnly = !hasPermission('matters:edit');

  const choices = useMemo(() => matters.filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-imm')), [matters]);
  const matterId = params.get('matter') || choices[0]?.id || '';
  const changed = Object.keys(answers).length;

  const load = useCallback(async () => {
    if (!matterId) return;
    setProfile(null);
    setAnswers({});
    setError('');
    try {
      setProfile(await documentService.getImmigrationProfile(matterId));
    } catch (err) {
      setError(err?.message || 'The questionnaire could not be loaded.');
    }
  }, [matterId]);
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!changed) return undefined;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  const answer = (q, value) =>
    setAnswers((old) => {
      const { [q.fact]: _dropped, ...rest } = old;
      return value === q.value ? rest : { ...rest, [q.fact]: value };
    });

  const save = async () => {
    setSaving(true);
    try {
      setProfile(await documentService.saveImmigrationProfile(matterId, answers));
      setAnswers({});
      addToast(language === 'es' ? 'Respuestas guardadas.' : 'Answers saved. Every form that asks the same uses them.', 'success');
    } catch (err) {
      addToast(err?.message || 'The answers could not be saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const person = profile?.roles.find((r) => r.role === role);

  return (
    <div className="space-y-5">
      <PageHeader
        title={language === 'es' ? 'Cuestionario de inmigración' : 'Immigration questionnaire'}
        subtitle={language === 'es' ? 'Una respuesta se usa en todos los formularios oficiales que preguntan lo mismo.' : 'One answer is used on every official form that asks the same.'}
        breadcrumbs={[{ label: 'Clients & Matters', to: '/matters' }, { label: 'Immigration', to: '/immigration/cases' }, { label: 'Questionnaire' }]}
        actions={
          <div className="flex gap-2" role="group" aria-label="Language">
            {[['en', 'English'], ['es', 'Español']].map(([v, label]) => (
              <Button key={v} size="sm" variant={language === v ? 'primary' : 'outline'} aria-pressed={language === v} onClick={() => setLanguage(v)}>{label}</Button>
            ))}
          </div>
        }
      />

      <label className="block max-w-xl text-xs font-semibold text-[#06244B]">
        {words.matter}
        <select
          value={matterId}
          onChange={(e) => {
            if (!changed || window.confirm(words.leave)) setParams({ matter: e.target.value });
          }}
          className="w-full mt-1 p-2 border border-[#D9D6CF] rounded bg-white font-normal"
        >
          {!choices.length && <option value="">{language === 'es' ? 'No hay casos de inmigración' : 'No immigration matters'}</option>}
          {choices.map((m) => <option key={m.id} value={m.id}>{m.matterNumber}: {m.title}</option>)}
        </select>
      </label>

      {error && (
        <p role="alert" className="text-sm text-[#B42318]">
          {error} {matterId && <Link to={`/matters/${matterId}`} className="underline">Open the matter</Link>}
        </p>
      )}
      {matterId && !profile && !error && <p className="text-sm text-[#667085]">{language === 'es' ? 'Cargando…' : 'Loading…'}</p>}

      {profile && (
        <>
          {[...profile.problems, ...profile.notes].length > 0 && (
            <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold">{language === 'es' ? 'Revisar (en inglés, para la oficina)' : 'Gaps, overlaps and contradictions to check'}</p>
              <ul className="list-disc pl-5 mt-1 space-y-0.5">{[...profile.problems, ...profile.notes].map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          )}

          {readOnly && <p className="text-xs text-[#667085]">{language === 'es' ? 'Solo lectura: su función no permite cambiar casos.' : 'Read only: your role may not edit matters.'}</p>}

          <div role="tablist" aria-label={words.person} className="flex flex-wrap gap-2">
            {profile.roles.map((r) => (
              <button
                key={r.role}
                type="button"
                role="tab"
                aria-selected={role === r.role}
                onClick={() => setRole(r.role)}
                className={`px-3 py-1.5 rounded border text-xs text-left ${role === r.role ? 'bg-[#06244B] text-white border-[#06244B]' : 'bg-white text-[#06244B] border-[#D9D6CF]'}`}
              >
                <span className="font-semibold block">{language === 'es' ? r.labelEs : r.label}</span>
                {r.person && <span className="opacity-80">{r.person}</span>}
              </button>
            ))}
          </div>

          {person && <Person key={`${matterId}-${role}`} person={person} answers={answers} onAnswer={answer} language={language} readOnly={readOnly} />}

          <p className="text-xs text-[#667085]">
            {language === 'es'
              ? 'El número de Seguro Social no se guarda. La oficina lo escribe en cada formulario.'
              : 'A Social Security number is never saved. It is typed on each form when the form is made.'}
          </p>

          <div className="sticky bottom-0 bg-white border border-[#D9D6CF] rounded p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span role="status" className={changed ? 'text-amber-900 font-semibold' : 'text-[#667085]'}>{changed ? `${changed} ${words.unsaved}` : words.none}</span>
            <div className="flex gap-2">
              <Link to={`/immigration/cases?forms=${matterId}`} className="self-center underline font-semibold text-[#06244B]">{words.forms}</Link>
              {!readOnly && <Button size="sm" icon={Save} onClick={save} loading={saving} disabled={!changed || saving}>{words.save}</Button>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
