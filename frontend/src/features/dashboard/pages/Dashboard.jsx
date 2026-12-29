import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Briefcase,
  CheckSquare,
  AlertTriangle,
  Clock,
  Calendar,
  ChevronRight,
  Plus,
  ArrowUpRight,
  CheckCircle2,
  XCircle,
  FileText,
  Building,
  UserPlus,
  FolderPlus,
  Scale,
  MessageSquare,
  Sparkles,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { usePermissions } from '../../../hooks/usePermissions';
import { useClients } from '../../../context/ClientContext';
import { useMatters } from '../../../context/MatterContext';
import { useTasks } from '../../../context/TaskContext';
import { useTime } from '../../../context/TimeContext';
import { useToast } from '../../../components/ui/Toast';
import { StatCard } from '../../../components/shared/StatCard';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { ClientForm } from '../../clients/forms/ClientForm';
import { MatterForm } from '../../matters/forms/MatterForm';
import { TimeEntryForm } from '../../time-tracking/forms/TimeEntryForm';
import { calendarService } from '../../../services/calendarService';
import { reportService } from '../../../services/reportService';
import { documentService } from '../../../services/documentService';
import { communicationService } from '../../../services/communicationService';
import { isHighPriority } from '../../../utils/taskPriority';
import { formatDate, localDay, toLocalDate } from '../../../utils/formatDate';
import { EndToEndDemoWizard } from '../../intake/components/EndToEndDemoWizard';

export function Dashboard() {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const permissions = usePermissions();
  const { clients, intakes } = useClients();
  const { matters, activeMatter, loading: mattersContextLoading } = useMatters();
  const { tasks, updateTaskStatus, loading: tasksContextLoading } = useTasks();
  const { timeEntries, approveTimeEntry, rejectTimeEntry, loading: timeContextLoading } = useTime();
  const { addToast } = useToast();

  const [dashboardMetrics, setDashboardMetrics] = useState(null);
  // 'loading' until /reports/dashboard answers; cards show a placeholder instead of a misleading 0
  const [metricsStatus, setMetricsStatus] = useState('loading');
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState([]);
  const [recentMessages, setRecentMessages] = useState([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [recentDocumentsCount, setRecentDocumentsCount] = useState(0);

  // Local modal states for quick actions
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [isMatterModalOpen, setIsMatterModalOpen] = useState(false);
  const [isTimeModalOpen, setIsTimeModalOpen] = useState(false);
  const [isDemoWizardOpen, setIsDemoWizardOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [rejectTargetId, setRejectTargetId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    let isMounted = true;
    reportService.getDashboard()
      .then((data) => {
        if (!isMounted) return;
        if (data) setDashboardMetrics(data);
        setMetricsStatus(data ? 'ready' : 'failed');
      })
      .catch((err) => {
        console.warn('Could not fetch aggregated report metrics:', err?.message);
        if (isMounted) setMetricsStatus('failed');
      });

    // From the start of today: without a start date the oldest events come first
    calendarService.getEvents({ startDate: toLocalDate(localDay()).toISOString() })
      .then((events) => {
        if (isMounted && Array.isArray(events)) {
          const time = (value) => (value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
          setUpcomingEvents(
            events.map((e) => ({
              ...e,
              type: e.type || e.eventType || 'Event',
              date: e.startTime ? new Date(e.startTime) : null,
              startTime: time(e.startTime),
              endTime: time(e.endTime),
            }))
          );
        }
      })
      .catch((err) => {
        console.warn('Could not fetch calendar events for dashboard:', err?.message);
      })
      .finally(() => {
        if (isMounted) setEventsLoaded(true);
      });

    return () => { isMounted = false; };
  }, []);

  // Messages and filings belong to the selected matter, or to the whole firm when none is selected
  const activeMatterId = activeMatter?.id;
  useEffect(() => {
    let isMounted = true;
    const scope = activeMatterId ? { matterId: activeMatterId } : {};
    setRecentMessages([]);
    setMessagesLoaded(false);

    communicationService.getCommunications({ limit: 4, ...scope })
      .then((data) => {
        if (isMounted) {
          const rows = Array.isArray(data) ? data : (data?.communications || []);
          setRecentMessages(rows.slice(0, 4));
        }
      })
      .catch((err) => {
        console.warn('Could not fetch communications for dashboard:', err?.message);
      })
      .finally(() => {
        if (isMounted) setMessagesLoaded(true);
      });

    // Roles without documents:view (e.g. billing) get a 403 from this API, so skip the call for them
    if (permissions.hasPermission('documents:view')) documentService.getDocumentsCount(scope)
      .then((count) => {
        if (isMounted && typeof count === 'number') {
          setRecentDocumentsCount(count);
        }
      })
      .catch((err) => {
        console.warn('Could not fetch documents for dashboard count:', err?.message);
      });

    return () => { isMounted = false; };
  }, [activeMatterId]);

  // Derived metrics (live backend counts with fallback to context arrays)
  const LOADING = '…';
  const metricsLoading = metricsStatus === 'loading';
  const totalClientsCount = dashboardMetrics?.clients?.total !== undefined
    ? dashboardMetrics.clients.total
    : (metricsLoading ? LOADING : clients.length);
  // Fallback uses the same definition as the backend metric (status === 'Active') so the number does not jump
  const activeMattersCount = dashboardMetrics?.matters?.active !== undefined
    ? dashboardMetrics.matters.active
    : (metricsLoading ? LOADING : matters.filter(m => m.status === 'Active').length);
  const scopedMatters = activeMatter ? matters.filter((m) => m.id === activeMatter.id) : matters;
  const scopedTasks = activeMatter ? tasks.filter((t) => t.matterId === activeMatter.id) : tasks;
  const scopedTimeEntries = activeMatter ? timeEntries.filter((e) => e.matterId === activeMatter.id) : timeEntries;
  const scopedEvents = activeMatter ? upcomingEvents.filter((e) => e.matterId === activeMatter.id) : upcomingEvents;
  const scopedIntakes = activeMatter ? intakes.filter((i) => i.convertedMatterId === activeMatter.id) : intakes;
  const activeClientsCount = dashboardMetrics?.clients?.active;
  const totalMattersCount = dashboardMetrics?.matters?.total;
  const myTasks = scopedTasks.filter(t => t.assignedToId === currentUser?.id || t.assignedToUserId === currentUser?.id);
  const tasksLoading = tasksContextLoading && tasks.length === 0;
  const myPendingTasksCount = tasksLoading ? LOADING : myTasks.filter(t => t.status !== 'Completed').length;
  const teamTasks = scopedTasks.filter(t => t.status !== 'Completed');
  const pendingApprovals = scopedTimeEntries.filter(t => t.status === 'Submitted');
  const timeLoading = timeContextLoading && timeEntries.length === 0;
  const pendingApprovalsCount = timeLoading ? LOADING : pendingApprovals.length;
  const activityLoading = mattersContextLoading && matters.length === 0;

  // Compute live team workload strictly from actual tasks
  const teamMemberWorkload = React.useMemo(() => {
    const map = {};
    scopedTasks.forEach(t => {
      const name = t.assignedToName || 'Unassigned Staff';
      const rawRole = t.assignedToRole || t.assignedTo?.role || null;
      const roleLabel = rawRole
        ? String(rawRole).replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
        : '—';
      if (!map[name]) {
        map[name] = { name, role: roleLabel, open: 0, high: 0, id: t.assignedToUserId || t.assignedToId };
      }
      if (t.status !== 'Completed') {
        map[name].open += 1;
        if (isHighPriority(t.priority)) {
          map[name].high += 1;
        }
      }
    });
    return Object.values(map);
  }, [scopedTasks]);

  // Compute live firm activity from actual matters and intakes
  const recentActivities = React.useMemo(() => {
    const activities = [];
    (scopedMatters || []).slice(0, 3).forEach(m => {
      activities.push({
        id: `matter-${m.id}`,
        title: 'Matter Active',
        description: `${m.title} (${m.matterNumber}) - Counsel: ${m.responsibleAttorneyName || 'Assigned'}`,
        date: m.openDate || 'Recently',
        color: 'bg-[#06244B]',
      });
    });
    (scopedIntakes || []).slice(0, 2).forEach(i => {
      const intakeClientLabel =
        i.prospectiveClient || i.clientName || i.contactName || 'Prospective Client';
      activities.push({
        id: `intake-${i.id}`,
        title: `Intake: ${i.conflictStatus || 'In Review'}`,
        description: `Client ${intakeClientLabel} - Practice Area: ${i.practiceAreaName || 'General'}`,
        date: i.createdAt || 'Recently',
        color: ['Cleared', 'Review Completed', 'Waiver Obtained'].includes(i.conflictStatus) ? 'bg-[#287A55]' : 'bg-[#A4432B]',
      });
    });
    return activities;
  }, [scopedMatters, scopedIntakes]);

  // Ids of tasks and time entries being saved, so a slow request cannot be sent twice
  const [savingIds, setSavingIds] = useState(() => new Set());

  // Runs the save, then reports what actually happened. Returns true when it was saved.
  const saveWithToast = async (id, save, savedMessage, savedType, failedMessage) => {
    if (savingIds.has(id)) return false;
    setSavingIds((prev) => new Set(prev).add(id));
    try {
      await save();
      addToast(savedMessage, savedType);
      return true;
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || failedMessage, 'error');
      return false;
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleTaskToggle = (task) => {
    const nextStatus = task.status === 'Completed' ? 'In Progress' : 'Completed';
    return saveWithToast(
      task.id,
      () => updateTaskStatus(task.id, nextStatus),
      `Task "${task.title}" marked as ${nextStatus}.`,
      'info',
      'Failed to update task status.'
    );
  };

  const handleApproveEntry = (id) =>
    saveWithToast(
      id,
      () => approveTimeEntry(id, `Approved from dashboard review by ${currentUser.name}`),
      'Time entry approved and added to billable records.',
      'success',
      'Failed to approve time entry.'
    );

  const handleRejectEntry = (id) => {
    setRejectTargetId(id);
    setRejectReason('');
  };

  const confirmRejectEntry = async () => {
    if (!rejectTargetId) return;
    const rejected = await saveWithToast(
      rejectTargetId,
      () => rejectTimeEntry(rejectTargetId, rejectReason.trim() || 'Rejection noted during partner review.'),
      'Time entry rejected.',
      'warning',
      'Failed to reject time entry.'
    );
    // On failure the dialog stays open with the typed reason
    if (!rejected) return;
    setRejectTargetId(null);
    setRejectReason('');
  };

  return (
    <div className="space-y-6">
      {/* Top Welcome Banner */}
      <div className="bg-white p-4 sm:p-6 rounded-xl border border-[#EAECF0] shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#A4432B]/10 text-[#A4432B] border border-[#A4432B]/20 text-[10px] font-mono font-bold uppercase tracking-wider">
            <Scale className="w-3.5 h-3.5 text-[#A4432B]" />
            <span>Utah Law Practice Management</span>
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-serif font-bold text-[#06244B] tracking-tight break-words">
            Welcome back, {currentUser.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#475467] pt-0.5">
            <span className="font-semibold text-[#101828]">{currentUser.title}</span>
            <span className="text-[#98A2B3]">•</span>
            <span className="text-[#667085]">{currentUser.department}</span>
            <span className="text-[#98A2B3]">•</span>
            <span className="inline-flex items-center gap-1 text-[#475467] bg-slate-50 px-2 py-0.5 rounded text-[11px] font-medium border border-slate-200">
              <Calendar className="w-3 h-3 text-[#667085]" />
              Today is {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
            </span>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsClientModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-[#344054] bg-white border border-[#D0D5DD] hover:bg-slate-50 hover:text-[#06244B] transition-all shadow-2xs cursor-pointer whitespace-nowrap"
            title="Create New Client Profile"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#667085]" />
            <span>Add Client</span>
          </button>

          <button
            type="button"
            onClick={() => setIsMatterModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-[#344054] bg-white border border-[#D0D5DD] hover:bg-slate-50 hover:text-[#06244B] transition-all shadow-2xs cursor-pointer whitespace-nowrap"
            title="Open New Legal Matter"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#667085]" />
            <span>New Matter</span>
          </button>

          <button
            type="button"
            onClick={() => setIsTimeModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold text-white bg-[#A4432B] hover:bg-[#8D3823] transition-all shadow-sm cursor-pointer whitespace-nowrap"
            title="Log Billable Time"
          >
            <Clock className="w-3.5 h-3.5 text-white" />
            <span>Log Time</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <StatCard
          title={activeMatter ? 'Matter Client' : 'Total Clients'}
          value={activeMatter ? 1 : totalClientsCount}
          subtitle={activeMatter
            ? (activeMatter.clientName || 'Client of this matter')
            : (activeClientsCount !== undefined ? `${activeClientsCount} active` : 'All clients')}
          icon={Users}
          onClick={() => navigate(activeMatter?.clientId ? `/clients/${activeMatter.clientId}` : '/clients')}
        />

        <StatCard
          title="Active Matters"
          value={activeMatter ? scopedMatters.filter((m) => m.status === 'Active').length : activeMattersCount}
          subtitle={activeMatter
            ? `${activeMatter.matterNumber} • ${activeMatter.status}`
            : (totalMattersCount !== undefined ? `${totalMattersCount} matters in total` : 'Matters in Active status')}
          icon={Briefcase}
          onClick={() => navigate(activeMatter ? `/matters/${activeMatter.id}` : '/matters')}
        />

        <StatCard
          title="My Open Tasks"
          value={myPendingTasksCount}
          subtitle={tasksLoading ? 'Loading…' : `${myTasks.length} assigned total`}
          icon={CheckSquare}
          onClick={() => navigate('/tasks/mine')}
        />

        <StatCard
          title="Upcoming Deadlines"
          value={eventsLoaded ? scopedEvents.length : LOADING}
          subtitle="Hearings, filings &amp; events"
          icon={AlertTriangle}
          onClick={() => navigate('/deadlines')}
        />

        {/* Only show pending approvals card to authorized roles */}
        {permissions.canApproveTime ? (
          <StatCard
            title="Pending Approvals"
            value={pendingApprovalsCount}
            subtitle="Needs partner signoff"
            icon={Clock}
            onClick={() => navigate('/time/approvals')}
          />
        ) : permissions.hasPermission('documents:view') && (
          <StatCard
            title="Recent Filings"
            value={recentDocumentsCount}
            subtitle={recentDocumentsCount === 1 ? "Uploaded document" : "Uploaded documents"}
            icon={FileText}
            onClick={() => navigate('/documents')}
          />
        )}
      </div>

      {/* Two Column Layout: Tasks & Calendar / Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* My Tasks Card */}
          <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2 bg-[#F5F0E5]/40">
              <div className="flex items-center gap-2">
                <CheckSquare className="w-5 h-5 text-[#A4432B]" />
                <h2 className="font-serif text-lg font-bold text-[#06244B]">
                  My Assigned Tasks
                </h2>
              </div>
              <button
                onClick={() => navigate('/tasks/mine')}
                className="text-xs font-semibold text-[#A4432B] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>View all my tasks</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-[#D9D6CF]/50">
              {myTasks.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#667085]">
                  {tasksLoading ? 'Loading…' : 'You have no pending tasks assigned.'}
                </div>
              ) : (
                myTasks.slice(0, 4).map((task) => {
                  const isDone = task.status === 'Completed';
                  return (
                    <div
                      key={task.id}
                      className="p-4 flex items-start justify-between gap-3 hover:bg-[#F5F0E5]/30 transition-colors"
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isDone}
                          disabled={savingIds.has(task.id)}
                          onChange={() => handleTaskToggle(task)}
                          className="mt-1 h-4 w-4 rounded text-[#A4432B] focus:ring-[#A4432B] border-[#D9D6CF] cursor-pointer"
                        />
                        <div>
                          <p className={`text-sm font-semibold ${isDone ? 'line-through text-[#667085]' : 'text-[#06244B]'}`}>
                            {task.title}
                          </p>
                          <p className="text-xs text-[#667085] mt-0.5">
                            {task.matterTitle}
                          </p>
                          <div className="flex items-center gap-2 mt-2">
                            <span className="text-[11px] text-[#A4432B] font-semibold">
                              Due: {formatDate(task.dueDate, { short: true })}
                            </span>
                            <span className="text-gray-300">•</span>
                            <StatusBadge status={task.priority} />
                            <StatusBadge status={task.status} />
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => navigate('/tasks/mine')}
                        className="text-xs text-[#667085] hover:text-[#06244B] p-1.5 rounded hover:bg-[#F5F0E5]"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Team Workload (for Supervisors & Super Admins) */}
          {permissions.canViewTeamWorkload && (
            <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2 bg-[#F5F0E5]/40">
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-[#06244B]" />
                  <h2 className="font-serif text-lg font-bold text-[#06244B]">
                    Team Workload &amp; Active Assignments
                  </h2>
                </div>
                <button
                  onClick={() => navigate('/tasks/team')}
                  className="text-xs font-semibold text-[#A4432B] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Team task monitor</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-4 overflow-x-auto">
                <table className="min-w-full text-xs divide-y divide-[#D9D6CF]">
                  <thead>
                    <tr className="text-[#667085] font-semibold uppercase tracking-wider text-left">
                      <th className="pb-2">Team Member</th>
                      <th className="pb-2">Role</th>
                      <th className="pb-2">Open Tasks</th>
                      <th className="pb-2">High Priority</th>
                      <th className="pb-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9D6CF]/40">
                    {teamMemberWorkload.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-xs text-[#667085]">
                          {tasksLoading ? 'Loading…' : 'No active team task assignments.'}
                        </td>
                      </tr>
                    ) : (
                      teamMemberWorkload.map((member, idx) => (
                        <tr key={member.id || idx} className="hover:bg-[#F5F0E5]/30">
                          <td className="py-2.5 font-semibold text-[#06244B]">{member.name}</td>
                          <td className="py-2.5 text-[#667085]">{member.role}</td>
                          <td className="py-2.5">
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-semibold">
                              {member.open} tasks
                            </span>
                          </td>
                          <td className="py-2.5 text-[#B42318] font-semibold">{member.high} urgent</td>
                          <td className="py-2.5 text-right">
                            <button
                              onClick={() => navigate('/tasks/team')}
                              className="text-[#A4432B] hover:underline font-medium"
                            >
                              Review &rarr;
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Pending Time & Billing Approvals (Permission Based) */}
          {permissions.canApproveTime && (
            <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2 bg-[#F5F0E5]/40">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-[#A4432B]" />
                  <h2 className="font-serif text-lg font-bold text-[#06244B]">
                    Pending Time &amp; Billing Approvals
                  </h2>
                </div>
                <button
                  onClick={() => navigate('/time/approvals')}
                  className="text-xs font-semibold text-[#A4432B] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Open approval queue ({pendingApprovals.length})</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="divide-y divide-[#D9D6CF]/50">
                {pendingApprovals.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#667085]">
                    {timeLoading ? 'Loading…' : 'All submitted time entries have been approved.'}
                  </div>
                ) : (
                  pendingApprovals.slice(0, 3).map((entry) => (
                    <div key={entry.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#06244B]">{entry.userName}</span>
                          <span className="text-gray-300">•</span>
                          <span className="text-xs font-semibold text-[#A4432B]">{entry.hours} hrs (${entry.amount})</span>
                          <span className="text-gray-300">•</span>
                          <span className="text-[11px] text-[#667085]">{formatDate(entry.date, { short: true })}</span>
                        </div>
                        <p className="text-xs text-[#202A35] font-medium mt-1">{entry.matterTitle}</p>
                        <p className="text-xs text-[#667085] mt-0.5 line-clamp-1">{entry.description}</p>
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-[#B42318] hover:bg-red-50"
                          disabled={savingIds.has(entry.id)}
                          onClick={() => handleRejectEntry(entry.id)}
                        >
                          Reject
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={savingIds.has(entry.id)}
                          onClick={() => handleApproveEntry(entry.id)}
                        >
                          Approve
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Upcoming Hearings, Appointments & Activities */}
        <div className="space-y-6">
          {/* Upcoming Court Hearings & Deadlines */}
          <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2 bg-[#F5F0E5]/40">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-[#06244B]" />
                <h2 className="font-serif text-lg font-bold text-[#06244B]">
                  Hearings &amp; Dates
                </h2>
              </div>
              <button
                onClick={() => navigate('/calendar')}
                className="text-xs font-semibold text-[#A4432B] hover:underline cursor-pointer"
              >
                Calendar &rarr;
              </button>
            </div>

            <div className="divide-y divide-[#D9D6CF]/50 p-2">
              {scopedEvents.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#667085]">
                  {!eventsLoaded ? 'Loading…' : 'No upcoming court hearings or calendar events scheduled.'}
                </div>
              ) : (
                scopedEvents.slice(0, 4).map((evt) => (
                  <div
                    key={evt.id}
                    onClick={() => setSelectedEvent(evt)}
                    className={`p-3 rounded hover:bg-[#F5F0E5]/50 transition-colors cursor-pointer ${evt.badgeColor || 'border-l-4 border-l-[#06244B] bg-[#F5F0E5]/20'}`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span>{evt.type}</span>
                      <span>{formatDate(evt.date, { short: true })}</span>
                    </div>
                    <p className="font-serif font-bold text-sm text-[#06244B] mt-1 line-clamp-1">
                      {evt.title}
                    </p>
                    <p className="text-xs text-[#667085] mt-0.5 line-clamp-1">
                      {evt.location}
                    </p>
                    {evt.startTime && (
                      <p className="text-[11px] text-[#A4432B] font-medium mt-1">
                        {evt.startTime} - {evt.endTime}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Recent Client Messages */}
          <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9D6CF]/60 pb-2 mb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#A4432B]" />
                <h2 className="font-serif text-base font-bold text-[#06244B]">
                  Recent Client Messages
                </h2>
              </div>
              <button
                onClick={() => navigate('/communications')}
                className="text-xs font-semibold text-[#A4432B] hover:underline cursor-pointer"
              >
                All Messages &rarr;
              </button>
            </div>

            {recentMessages.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#667085]">
                {!messagesLoaded ? 'Loading…' : 'No logged client communications yet.'}
              </div>
            ) : (
              <div className="divide-y divide-[#D9D6CF]/50 text-xs">
                {recentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    onClick={() => navigate('/communications')}
                    className="py-2.5 cursor-pointer hover:bg-[#FAF8F5] rounded px-1"
                  >
                    <p className="font-semibold text-[#06244B] truncate">{msg.subject}</p>
                    <p className="text-[11px] text-[#667085] truncate">{msg.sender} &bull; {msg.type}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Activity Log */}
          <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle p-5">
            <h2 className="font-serif text-base font-bold text-[#06244B] mb-3 border-b border-[#D9D6CF]/60 pb-2">
              {activeMatter ? 'Matter Recent Activity' : 'Firm Recent Activity'}
            </h2>
            <div className="space-y-3 text-xs">
              {recentActivities.length === 0 ? (
                <div className="py-4 text-center text-xs text-[#667085]">
                  {activityLoading ? 'Loading…' : 'No recent firm activities logged.'}
                </div>
              ) : (
                recentActivities.map((act) => (
                  <div key={act.id} className="flex items-start gap-2.5">
                    <span className={`w-2 h-2 rounded-full ${act.color} mt-1.5 flex-shrink-0`} />
                    <div>
                      <p className="font-semibold text-[#06244B]">{act.title}</p>
                      <p className="text-[#667085]">{act.description}</p>
                      <span className="text-[10px] text-gray-400">{formatDate(act.date, { short: true })}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Event Details Dialog */}
      <Modal
        isOpen={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.title || 'Event Details'}
        subtitle={`${selectedEvent?.type} • ${formatDate(selectedEvent?.date)}`}
        maxWidth="max-w-lg"
      >
        {selectedEvent && (
          <div className="space-y-3 text-xs text-[#202A35]">
            <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF]">
              <p className="font-bold text-[#06244B]">{selectedEvent.matterTitle}</p>
              <p className="text-[#667085]">{selectedEvent.clientName}</p>
            </div>
            <div>
              <span className="font-bold text-[#06244B] uppercase tracking-wider text-[10px]">Location / Court:</span>
              <p className="mt-0.5">{selectedEvent.location}</p>
            </div>
            {selectedEvent.presidingJudge && (
              <div>
                <span className="font-bold text-[#06244B] uppercase tracking-wider text-[10px]">Presiding Judge:</span>
                <p className="mt-0.5">{selectedEvent.presidingJudge}</p>
              </div>
            )}
            <div>
              <span className="font-bold text-[#06244B] uppercase tracking-wider text-[10px]">Time &amp; Schedule:</span>
              <p className="mt-0.5">{selectedEvent.startTime} - {selectedEvent.endTime}</p>
            </div>
            {selectedEvent.notes && (
              <div>
                <span className="font-bold text-[#06244B] uppercase tracking-wider text-[10px]">Preparation Notes:</span>
                <p className="mt-0.5 leading-relaxed bg-white p-2 rounded border border-[#D9D6CF]">{selectedEvent.notes}</p>
              </div>
            )}
            <div className="pt-3 border-t border-[#D9D6CF] flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setSelectedEvent(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Add Client Modal - Utah RPC 1.7 Conflict Gate */}
      <Modal
        isOpen={isClientModalOpen}
        onClose={() => setIsClientModalOpen(false)}
        title="Client Onboarding: Conflict Check Required"
        subtitle="Conflict Screening Notice (Requires Supervising Counsel Review)"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 py-1">
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 leading-relaxed">
              <span className="font-bold block text-sm pb-1 text-amber-950">Conflict Screening Required Before Creation</span>
              Under Utah Rule of Professional Conduct 1.7, no new Client or Matter can be established without first screening prospective client entities and adverse parties for direct conflicts of interest. Direct creation without clearance is restricted.
            </div>
          </div>
          <p className="text-xs text-[#667085] leading-relaxed">
            Please initiate a <strong>Prospective Client Intake</strong> to record the prospective client entity, primary contact, and adverse parties. Once the RPC 1.7 conflict search is completed and cleared, the client record and matter will be generated automatically.
          </p>
          <div className="flex justify-end items-center gap-2 pt-3 border-t border-[#D9D6CF]">
            <Button variant="outline" size="sm" onClick={() => setIsClientModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={ArrowRight}
              onClick={() => {
                setIsClientModalOpen(false);
                navigate('/intake?openIntake=true');
              }}
            >
              Start Intake &amp; Conflict Check
            </Button>
          </div>
        </div>
      </Modal>

      {/* Quick New Matter Modal */}
      <Modal
        isOpen={isMatterModalOpen}
        onClose={() => setIsMatterModalOpen(false)}
        title="Open New Legal Matter"
        subtitle="Initialize matter record and assign lead counsel."
      >
        <MatterForm
          onSuccess={() => setIsMatterModalOpen(false)}
          onCancel={() => setIsMatterModalOpen(false)}
        />
      </Modal>

      {/* Quick Log Time Modal */}
      <Modal
        isOpen={isTimeModalOpen}
        onClose={() => setIsTimeModalOpen(false)}
        title="Record Billable Time"
        subtitle="Direct time entry to matter billing ledger."
      >
        <TimeEntryForm
          onSuccess={() => setIsTimeModalOpen(false)}
          onCancel={() => setIsTimeModalOpen(false)}
        />
      </Modal>

      {/* Reject Time Entry Reason Modal */}
      <Modal
        isOpen={Boolean(rejectTargetId)}
        onClose={() => {
          setRejectTargetId(null);
          setRejectReason('');
        }}
        title="Reject Time Entry"
        subtitle="Provide a brief explanation for counsel."
        size="sm"
      >
        <div className="space-y-4">
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejection..."
            className="w-full px-3 py-2 text-xs border border-[#D9D6CF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#06244B]"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRejectTargetId(null);
                setRejectReason('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="bg-[#B42318] hover:bg-[#912018]"
              disabled={savingIds.has(rejectTargetId)}
              onClick={confirmRejectEntry}
            >
              Confirm Reject
            </Button>
          </div>
        </div>
      </Modal>

      {/* End-to-End Onboarding Walkthrough Wizard */}
      {isDemoWizardOpen && (
        <EndToEndDemoWizard
          isOpen={isDemoWizardOpen}
          onClose={() => setIsDemoWizardOpen(false)}
        />
      )}
    </div>
  );
}

