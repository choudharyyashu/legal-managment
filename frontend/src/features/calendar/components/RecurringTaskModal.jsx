import React, { useState } from 'react';
import { Repeat, Clock, CheckCircle2, Bell, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { MAX_OCCURRENCES, occurrences, weekdayOf } from '../../../utils/recurrence';

const dayFromNow = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const WORKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/** onTaskCreated gets the form and `dates`, every date of the series; it saves one record for each. */
export function RecurringTaskModal({ isOpen, onClose, onTaskCreated, withReminder = false }) {
  const { addToast } = useToast();
  const { matters = [] } = useMatters();
  const [taskTitle, setTaskTitle] = useState('');
  const [matterId, setMatterId] = useCaseChoice(matters);
  const [category, setCategory] = useState('Court Filing');
  const [frequency, setFrequency] = useState('Weekly');
  const [dayOfWeek, setDayOfWeek] = useState('Friday');
  const [startDate, setStartDate] = useState(() => dayFromNow(0));
  const [endDate, setEndDate] = useState(() => dayFromNow(180));
  const [saving, setSaving] = useState(false);
  const [reminderDays, setReminderDays] = useState('3');
  const [excludeWeekends, setExcludeWeekends] = useState(true);
  const [syncToOutlook] = useState(false);

  const dates = occurrences({ frequency, dayOfWeek, startDate, endDate, excludeWeekends });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!taskTitle.trim()) {
      addToast('Please provide a task or deadline description.', 'error');
      return;
    }
    if (!matterId) {
      addToast('Choose the matter this series belongs to.', 'error');
      return;
    }
    if (dates.length === 0 || dates.length > MAX_OCCURRENCES) {
      addToast(dates.length ? `This series has more than ${MAX_OCCURRENCES} dates. Choose an earlier end date.` : 'No date falls between the first date and the end date.', 'error');
      return;
    }

    const newTask = {
      title: taskTitle.trim(),
      matterId,
      category,
      frequency,
      dayOfWeek,
      startDate,
      endDate,
      reminderDays,
      excludeWeekends,
      syncToOutlook,
      dates,
    };

    setSaving(true);
    try {
      await onTaskCreated?.(newTask);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Schedule Recurring Task & Docket Deadline"
      subtitle="Every date of the series is saved as its own entry"
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div>
          <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
            Task / Docket Description *
          </label>
          <input
            type="text"
            required
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder="e.g. Monthly Status Conference Call / IOLTA Trust Balance Verification"
            className="w-full text-xs p-2 rounded border border-[#D9D6CF] focus:ring-1 focus:ring-[#06244B]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Associated Matter
            </label>
            <select
              value={matterId}
              onChange={(e) => setMatterId(e.target.value)}
              className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
            >
              <option value="">{matters.length > 0 ? 'Choose a matter…' : 'No matters available'}</option>
              {matters.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.matterNumber} - {m.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
            >
              <option value="Court Filing">Court Filing / Motion Deadline</option>
              <option value="Discovery Cutoff">Discovery Response Deadline</option>
              <option value="Client Consultation">Client Status Conference</option>
              <option value="Statute of Limitations">Statute of Limitations Check</option>
              <option value="Trust Accounting">IOLTA Three-Way Reconciliation</option>
            </select>
          </div>
        </div>

        <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] space-y-3">
          <div className="flex items-center gap-2 text-[#06244B] font-bold">
            <Repeat className="w-4 h-4 text-[#A4432B]" />
            <span>Recurrence Frequency Pattern</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#667085] uppercase mb-1">
                Repeats Every
              </label>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
              >
                <option value="Daily">Daily (Every Business Day)</option>
                <option value="Weekly">Weekly</option>
                <option value="Bi-Weekly">Every 2 Weeks</option>
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Annually">Annually (Statutory SOL)</option>
              </select>
            </div>

            {frequency === 'Weekly' && (
              <div>
                <label className="block text-[11px] font-semibold text-[#667085] uppercase mb-1">
                  On Day
                </label>
                <select
                  value={dayOfWeek}
                  onChange={(e) => setDayOfWeek(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
                >
                  <option value="Monday">Monday</option>
                  <option value="Tuesday">Tuesday</option>
                  <option value="Wednesday">Wednesday</option>
                  <option value="Thursday">Thursday</option>
                  <option value="Friday">Friday</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#667085] uppercase mb-1">
                First Due Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  const day = weekdayOf(e.target.value);
                  if (WORKDAYS.includes(day)) setDayOfWeek(day);
                }}
                className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#667085] uppercase mb-1">
                End Recurrence
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className={withReminder ? '' : 'hidden'}>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Reminder
            </label>
            <select
              value={reminderDays}
              onChange={(e) => setReminderDays(e.target.value)}
              className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
            >
              <option value="1">1 Business Day Prior</option>
              <option value="3">3 Business Days Prior</option>
              <option value="7">1 Week Prior</option>
              <option value="14">2 Weeks Prior</option>
              <option value="30">30 Calendar Days Prior</option>
            </select>
          </div>

          <div className="space-y-2 pt-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeWeekends}
                onChange={(e) => setExcludeWeekends(e.target.checked)}
                className="rounded border-[#D9D6CF] text-[#06244B]"
              />
              <span className="font-semibold text-[#202A35]">Move weekend dates to Monday (holidays are not checked)</span>
            </label>
            <label
              className="flex items-center gap-2 opacity-60 cursor-not-allowed"
              title="Outlook synchronization is not active for recurring schedule rules"
            >
              <input
                type="checkbox"
                checked={syncToOutlook}
                disabled
                readOnly
                className="rounded border-[#D9D6CF] text-[#06244B] cursor-not-allowed"
              />
              <span className="font-semibold text-[#667085]">
                Sync into Firm Outlook / Exchange (Unavailable for recurring rules)
              </span>
            </label>
          </div>
        </div>

        <div className="p-2.5 bg-blue-50 border border-blue-200 rounded text-[11px] text-blue-900 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
          <span>
            {dates.length > MAX_OCCURRENCES
              ? `More than ${MAX_OCCURRENCES} dates. Choose an earlier end date.`
              : `${dates.length} date(s) will be saved in LegalPro${dates.length ? `, from ${dates[0]} to ${dates[dates.length - 1]}` : ''}. To change the series later, change or remove the single entries. They are not sent to Outlook.`}
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
          <Button size="sm" variant="outline" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" icon={Repeat} disabled={saving}>
            {saving ? 'Saving…' : `Save ${dates.length} Date(s)`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

