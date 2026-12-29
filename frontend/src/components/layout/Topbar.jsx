import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Menu,
  Search,
  Bell,
  User,
  Shield,
  CheckCircle2,
  AlertTriangle,
  X,
  ExternalLink,
  LogOut
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { usePermissions } from '../../hooks/usePermissions';
import { useClients } from '../../context/ClientContext';
import { useMatters } from '../../context/MatterContext';
import { useTasks } from '../../context/TaskContext';
import { useTime } from '../../context/TimeContext';
import { useNotificationPreferences } from '../../context/NotificationContext';
import { notificationService } from '../../services/notificationService';
import { timeService } from '../../services/timeService';
import { researchService } from '../../services/researchService';
import { formatDate } from '../../utils/formatDate';
import { isHighPriority } from '../../utils/taskPriority';
import { PERMISSIONS } from '../../config/permissions';
import { Button } from '../ui/Button';

// Hour in Mountain Time at which each daily time review is due
const TIME_REVIEW_HOURS = { 'slot-noon': 12, 'slot-4pm': 16, 'slot-6pm': 18, 'slot-9pm': 21 };
const TIME_REVIEW_CHECK_MS = 5 * 60 * 1000;
const ALERTS_CHECK_MS = 2 * 60 * 1000;

// Titles of the tasks the client portal creates (portal.service.ts), with the matching alert kind
const PORTAL_TASK_KINDS = [
  { prefix: 'Client Portal Message:', kind: 'message' },
  { prefix: 'Review Client Portal Upload:', kind: 'upload' },
];

function mountainNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).map((p) => [p.type, p.value])
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function Topbar({ onMenuToggle, onOpenLogTime, onOpenAddClient, onOpenNewMatter }) {
  const navigate = useNavigate();
  const { currentUser, logout } = useAuth();
  const permissions = usePermissions();
  const { clients } = useClients();
  const { matters, activeMatter, setActiveMatter } = useMatters();
  const { tasks } = useTasks();
  const { timeEntries } = useTime();
  const { preferences } = useNotificationPreferences();

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);

  const topbarRef = useRef(null);

  // Close menus on click outside
  useEffect(() => {
    const handleDocumentClick = (e) => {
      if (topbarRef.current && !topbarRef.current.contains(e.target)) {
        setIsNotificationsOpen(false);
        setIsProfileOpen(false);
        setIsQuickActionsOpen(false);
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocumentClick);
    document.addEventListener('touchstart', handleDocumentClick);
    return () => {
      document.removeEventListener('mousedown', handleDocumentClick);
      document.removeEventListener('touchstart', handleDocumentClick);
    };
  }, []);

  const [readNotifIds, setReadNotifIds] = useState(() => new Set());

  useEffect(() => {
    let mounted = true;
    notificationService
      .getFeedReadState()
      .then((ids) => {
        if (mounted && Array.isArray(ids)) {
          setReadNotifIds(new Set(ids));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [currentUser?.id]);

  // Team Tasks is closed to users without team access, so their task links always open My Tasks
  const canViewTeamTasks = permissions.hasPermission(PERMISSIONS.TASKS_VIEW_TEAM);
  const taskLink = (task) => {
    const isMine = [task.assignedToId, task.assignedToUserId].includes(currentUser?.id);
    return isMine || !canViewTeamTasks ? '/tasks/mine' : '/tasks/team';
  };

  const { canApproveTime } = permissions;
  const isTimeReviewer =
    ['super_admin', 'supervisor', 'billing'].includes(currentUser?.role) && permissions.canAccessRoute('/time/review');
  const wantsTimeReviews = Boolean(preferences?.timeApprovalAlerts && isTimeReviewer);
  const [dueReview, setDueReview] = useState(null);

  // The latest daily time review that is due and not marked as done
  useEffect(() => {
    if (!wantsTimeReviews) {
      setDueReview(null);
      return undefined;
    }
    let mounted = true;
    const check = async () => {
      const { day, hour } = mountainNow();
      if (hour < TIME_REVIEW_HOURS['slot-noon']) {
        setDueReview(null);
        return;
      }
      try {
        const slots = await timeService.getReviewSlots({ date: day });
        const latest = slots.filter((s) => TIME_REVIEW_HOURS[s.id] <= hour).pop();
        if (mounted) setDueReview(latest && latest.reviewStatus !== 'Completed' ? { ...latest, day } : null);
      } catch {
        // The next check tries again
      }
    };
    check();
    const timer = setInterval(check, TIME_REVIEW_CHECK_MS);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [wantsTimeReviews, currentUser?.id]);

  // Conflict check outcomes and client portal activity. The server applies the two preferences.
  const wantsConflictNotices = Boolean(preferences?.conflictCheckNotices);
  const wantsClientMessages = Boolean(preferences?.clientMessageNotification);
  const [serverAlerts, setServerAlerts] = useState([]);
  useEffect(() => {
    if (!currentUser?.id || (!wantsConflictNotices && !wantsClientMessages)) {
      setServerAlerts([]);
      return undefined;
    }
    let mounted = true;
    const check = () =>
      notificationService
        .getAlerts()
        .then((alerts) => {
          if (mounted) setServerAlerts(alerts);
        })
        .catch(() => {}); // The next check tries again
    check();
    const timer = setInterval(check, ALERTS_CHECK_MS);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [currentUser?.id, wantsConflictNotices, wantsClientMessages]);

  // Dynamically derive firm notifications respecting user notification preferences
  const notifications = React.useMemo(() => {
    const list = [];

    if (dueReview) {
      const notifId = `notif-time-review-${dueReview.day}-${dueReview.id}`;
      list.push({
        id: notifId,
        title: 'Time review due',
        description: `The ${dueReview.scheduledTime} review has not been marked as done`,
        time: dueReview.scheduledTime,
        read: readNotifIds.has(notifId),
        type: 'warning',
        link: '/time/review',
      });
    }

    // 1. Time Approval Queue Notifications (controlled by preferences.timeApprovalAlerts)
    if (preferences?.timeApprovalAlerts && canApproveTime && Array.isArray(timeEntries)) {
      const pendingApprovals = timeEntries.filter((e) => e.status === 'Submitted');
      if (pendingApprovals.length > 0) {
        const notifId = 'notif-time-approvals';
        list.push({
          id: notifId,
          title: 'Time Approval Queue',
          description: `${pendingApprovals.length} submitted time ${pendingApprovals.length === 1 ? 'entry' : 'entries'} awaiting partner approval`,
          time: 'Needs Review',
          read: readNotifIds.has(notifId),
          type: 'warning',
          link: '/time/approvals',
        });
      }
    }

    // 2. Conflict check outcomes, client messages and client uploads
    serverAlerts.forEach((alert) => {
      list.push({
        id: alert.id,
        title: alert.title,
        description: alert.description,
        time: formatDate(alert.date, { short: true }),
        read: readNotifIds.has(alert.id),
        type: alert.urgent ? 'warning' : 'info',
        link: alert.kind === 'conflict' ? '/intake' : `/matters/${alert.matterId}`,
      });
    });
    // Portal activity also creates a task: show it once, and not at all when these alerts are off
    const isRepeatedPortalTask = (t) => {
      const kind = PORTAL_TASK_KINDS.find(({ prefix }) => t.title?.startsWith(prefix))?.kind;
      if (!kind) return false;
      return !wantsClientMessages || serverAlerts.some((a) => a.kind === kind && a.matterId === t.matterId);
    };

    // 3. Active Tasks and Court Appearance Deadlines
    if (Array.isArray(tasks) && tasks.length > 0) {
      const activeTasks = tasks.filter((t) => t.status !== 'Completed');
      const priorityOrder = { Critical: 0, Urgent: 0, High: 1, Medium: 2, Low: 3 };
      activeTasks.sort((a, b) => {
        const prioDiff = (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2);
        if (prioDiff !== 0) return prioDiff;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      });

      // Filter by lead time and court deadline preferences
      const courtAlertsEnabled = preferences?.courtDeadlineEmail || preferences?.courtDeadlineSms;

      const taskNotifs = activeTasks
        .filter((t) => {
          if (isRepeatedPortalTask(t)) return false;
          // If court deadline alerts are disabled, suppress court appearance tasks from urgent alerts
          const isCourtRelated = /court|hearing|trial|motion|deposition/i.test(`${t.title} ${t.description || ''}`);
          if (isCourtRelated && !courtAlertsEnabled) return false;
          return true;
        })
        .slice(0, 5)
        .map((t) => {
          const notifId = `notif-task-${t.id}`;
          const isUrgent = isHighPriority(t.priority);
          return {
            id: notifId,
            title: isUrgent ? `Urgent Task: ${t.title}` : t.title,
            description: `${t.matterName || 'Matter Task'} • Assigned to ${t.assignedToName || 'Staff'}`,
            time: t.dueDate ? `Due ${t.dueDate}` : 'Pending',
            read: readNotifIds.has(notifId),
            type: isUrgent ? 'warning' : 'info',
            link: taskLink(t),
          };
        });

      list.push(...taskNotifs);
    }

    return list;
  }, [tasks, timeEntries, preferences, canApproveTime, canViewTeamTasks, currentUser?.id, dueReview, readNotifIds, serverAlerts, wantsClientMessages]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllAsRead = () => {
    const allIds = notifications.map((n) => n.id);
    setReadNotifIds(new Set(allIds));
    if (allIds.length > 0) {
      notificationService.markFeedRead(allIds).catch(() => {});
    }
  };

  // Global search filtering (authoritative cross-module backend search, scoped to activeMatter when locked)
  const [remoteSearch, setRemoteSearch] = useState({ clients: [], matters: [], tasks: [], documents: [], communications: [] });
  const [remoteSearchLoaded, setRemoteSearchLoaded] = useState(false);
  const [remoteSearchError, setRemoteSearchError] = useState(false);
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRemoteSearch({ clients: [], matters: [], tasks: [], documents: [], communications: [] });
      setRemoteSearchLoaded(false);
      setRemoteSearchError(false);
      return;
    }
    let cancelled = false;
    setRemoteSearchLoaded(false);
    setRemoteSearchError(false);
    const timer = setTimeout(() => {
      researchService
        .globalSearch(q, activeMatter?.id)
        .then((res) => {
          if (!cancelled) {
            setRemoteSearch(res || { clients: [], matters: [], tasks: [], documents: [], communications: [] });
            setRemoteSearchLoaded(true);
          }
        })
        .catch((err) => {
          console.warn('Global search request failed:', err?.message);
          if (!cancelled) {
            setRemoteSearch({ clients: [], matters: [], tasks: [], documents: [], communications: [] });
            setRemoteSearchLoaded(true);
            setRemoteSearchError(true);
          }
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, activeMatter?.id]);

  const qLower = searchQuery.trim().toLowerCase();
  const useRemote = searchQuery.trim().length >= 2 && remoteSearchLoaded;
  const rawClients = qLower
    ? (useRemote
        ? (remoteSearch.clients || [])
        : clients.filter((c) => c.name?.toLowerCase().includes(qLower)))
    : [];
  const rawMatters = qLower
    ? (useRemote
        ? (remoteSearch.matters || [])
        : matters.filter((m) => m.title?.toLowerCase().includes(qLower) || m.matterNumber?.toLowerCase().includes(qLower)))
    : [];
  const rawTasks = qLower
    ? (useRemote
        ? (remoteSearch.tasks || [])
        : tasks.filter((t) => t.title?.toLowerCase().includes(qLower)))
    : [];
  const rawDocs = qLower ? (remoteSearch.documents || []) : [];
  const rawComms = qLower ? (remoteSearch.communications || []) : [];

  // Scope displayed search results to activeMatter when Single-Matter Active Context Mode is enabled
  const filteredClients = (activeMatter ? rawClients.filter((c) => c.id === activeMatter.clientId) : rawClients).slice(0, 4);
  const filteredMatters = (activeMatter ? rawMatters.filter((m) => m.id === activeMatter.id) : rawMatters).slice(0, 4);
  const filteredTasks = (activeMatter ? rawTasks.filter((t) => t.matterId === activeMatter.id) : rawTasks).slice(0, 4);
  const filteredDocs = (activeMatter ? rawDocs.filter((d) => d.matterId === activeMatter.id) : rawDocs).slice(0, 4);
  const filteredComms = (activeMatter ? rawComms.filter((c) => c.matterId === activeMatter.id) : rawComms).slice(0, 4);

  const hasSearchResults =
    filteredClients.length > 0 ||
    filteredMatters.length > 0 ||
    filteredTasks.length > 0 ||
    filteredDocs.length > 0 ||
    filteredComms.length > 0;

  const handleSignOut = () => {
    logout();
    navigate('/login');
  };

  return (
    <header ref={topbarRef} className="sticky top-0 z-40 h-16 bg-white border-b border-[#D9D6CF] shadow-subtle flex items-center justify-between gap-2 px-3 sm:px-6">
      {/* Left: Mobile menu button & Global Search */}
      <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 max-w-xl">
        <button
          onClick={onMenuToggle}
          className="md:hidden p-2 rounded text-[#06244B] hover:bg-[#F5F0E5] transition-colors cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Global Search Input */}
        <div className="relative w-full max-w-md">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#667085]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setIsSearchOpen(false);
              }}
              placeholder="Search clients, matters, court filings, tasks..."
              className="w-full pl-9 pr-8 py-1.5 text-xs sm:text-sm bg-[#F5F0E5]/60 border border-[#D9D6CF] rounded text-[#202A35] placeholder-[#667085]/70 focus:outline-none focus:bg-white focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B] transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setIsSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#06244B] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Search Results Dropdown */}
          {isSearchOpen && searchQuery.trim() && (
            <div className="absolute left-0 mt-2 w-full min-w-[280px] sm:min-w-full max-w-[calc(100vw-2rem)] bg-white rounded-lg shadow-elevated border border-[#D9D6CF] py-2 z-50 max-h-96 overflow-y-auto">
              <div className="px-3 py-1 text-[11px] font-semibold text-[#667085] uppercase tracking-wider border-b border-[#D9D6CF]/50 flex justify-between items-center">
                <span>Quick Results</span>
                <span className="text-[10px] text-[#A4432B]">Press Esc to close</span>
              </div>

              {!hasSearchResults ? (
                <div className="px-4 py-4 text-xs text-center text-[#667085]">
                  {remoteSearchError
                    ? 'Search service is temporarily unavailable. Please try again.'
                    : `No matching records for "${searchQuery}"`}
                </div>
              ) : (
                <div className="divide-y divide-[#D9D6CF]/40">
                  {filteredClients.length > 0 && (
                    <div className="py-1">
                      <div className="px-3 py-1 text-[10px] font-bold text-[#06244B] uppercase tracking-wider bg-[#F5F0E5]/40">
                        Clients
                      </div>
                      {filteredClients.map(c => (
                        <div
                          key={c.id}
                          onClick={() => {
                            navigate(`/clients/${c.id}`);
                            setIsSearchOpen(false);
                            setSearchQuery('');
                          }}
                          className="px-3 py-2 hover:bg-[#F5F0E5] cursor-pointer text-xs flex justify-between items-center"
                        >
                          <div>
                            <p className="font-semibold text-[#06244B]">{c.name}</p>
                            <p className="text-[11px] text-[#667085]">{[c.clientNumber || c.id, c.assignedAttorneyName].filter(Boolean).join(' • ')}</p>
                          </div>
                          <ExternalLink className="w-3 h-3 text-[#B8C0C4]" />
                        </div>
                      ))}
                    </div>
                  )}

                  {filteredMatters.length > 0 && (
                    <div className="py-1">
                      <div className="px-3 py-1 text-[10px] font-bold text-[#06244B] uppercase tracking-wider bg-[#F5F0E5]/40">
                        Matters
                      </div>
                      {filteredMatters.map(m => (
                        <div
                          key={m.id}
                          onClick={() => {
                            setActiveMatter(m);
                            navigate(`/matters/${m.id}`);
                            setIsSearchOpen(false);
                            setSearchQuery('');
                          }}
                          className="px-3 py-2 hover:bg-[#F5F0E5] cursor-pointer text-xs flex justify-between items-center"
                        >
                          <div>
                            <p className="font-semibold text-[#06244B]">{m.title}</p>
                            <p className="text-[11px] text-[#667085]">{[m.matterNumber, m.practiceAreaName].filter(Boolean).join(' • ')}</p>
                          </div>
                          <ExternalLink className="w-3 h-3 text-[#B8C0C4]" />
                        </div>
                      ))}
                    </div>
                  )}

                  {filteredTasks.length > 0 && (
                    <div className="py-1">
                      <div className="px-3 py-1 text-[10px] font-bold text-[#06244B] uppercase tracking-wider bg-[#F5F0E5]/40">
                        Tasks
                      </div>
                      {filteredTasks.map(t => (
                        <div
                          key={t.id}
                          onClick={() => {
                            navigate(taskLink(t));
                            setIsSearchOpen(false);
                            setSearchQuery('');
                          }}
                          className="px-3 py-2 hover:bg-[#F5F0E5] cursor-pointer text-xs flex justify-between items-center"
                        >
                          <div>
                            <p className="font-semibold text-[#06244B]">{t.title}</p>
                            <p className="text-[11px] text-[#667085]">Due: {t.dueDate} • {t.priority}</p>
                          </div>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100">{t.status}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {filteredDocs.length > 0 && (
                    <div className="py-1">
                      <div className="px-3 py-1 text-[10px] font-bold text-[#06244B] uppercase tracking-wider bg-[#F5F0E5]/40">
                        Documents &amp; OCR Text
                      </div>
                      {filteredDocs.map((d) => (
                        <div
                          key={d.id}
                          onClick={() => {
                            if (d.matterId) navigate(`/matters/${d.matterId}`);
                            setIsSearchOpen(false);
                            setSearchQuery('');
                          }}
                          className="px-3 py-2 hover:bg-[#F5F0E5] cursor-pointer text-xs flex justify-between items-center"
                        >
                          <div>
                            <p className="font-semibold text-[#06244B]">{d.title}</p>
                            <p className="text-[11px] text-[#667085]">
                              {d.documentCode} {d.matterNumber ? `• ${d.matterNumber}` : ''} {d.matchedInOcr ? '• OCR Match' : ''}
                            </p>
                          </div>
                          <ExternalLink className="w-3 h-3 text-[#B8C0C4]" />
                        </div>
                      ))}
                    </div>
                  )}

                  {filteredComms.length > 0 && (
                    <div className="py-1">
                      <div className="px-3 py-1 text-[10px] font-bold text-[#06244B] uppercase tracking-wider bg-[#F5F0E5]/40">
                        Communications
                      </div>
                      {filteredComms.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => {
                            navigate(c.matterId ? `/matters/${c.matterId}` : '/communications');
                            setIsSearchOpen(false);
                            setSearchQuery('');
                          }}
                          className="px-3 py-2 hover:bg-[#F5F0E5] cursor-pointer text-xs flex justify-between items-center"
                        >
                          <div>
                            <p className="font-semibold text-[#06244B]">{c.subject}</p>
                            <p className="text-[11px] text-[#667085]">{c.type} {c.matterNumber ? `• ${c.matterNumber}` : ''}</p>
                          </div>
                          <ExternalLink className="w-3 h-3 text-[#B8C0C4]" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Notifications & User Profile */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Notifications Icon with Dropdown */}
        <div className="relative">
          <button
            onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
            className="p-2 rounded text-[#06244B] hover:bg-[#F5F0E5] relative transition-colors cursor-pointer"
            title="Firm Notifications"
          >
            <Bell className="w-5 h-5 text-[#06244B]" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#B42318] ring-2 ring-white" />
            )}
          </button>

          {isNotificationsOpen && (
            <div className="absolute right-0 mt-2 w-[calc(100vw-2rem)] sm:w-96 max-w-sm bg-white rounded-lg shadow-elevated border border-[#D9D6CF] py-2 z-50">
              <div className="px-4 py-2 border-b border-[#D9D6CF] flex items-center justify-between bg-[#F5F0E5]/60">
                <span className="font-serif font-bold text-sm text-[#06244B]">
                  Firm Notifications
                </span>
                {unreadCount > 0 && (
                  <button
                    onClick={markAllAsRead}
                    className="text-[11px] text-[#A4432B] font-semibold hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#D9D6CF]/50 max-h-72 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-[#667085]">
                    <Bell className="w-8 h-8 mx-auto text-[#D9D6CF] mb-2 opacity-60" />
                    <p className="text-xs font-semibold text-[#06244B]">No New Notifications</p>
                    <p className="text-[11px] text-[#667085] mt-0.5">All firm tasks and court deadlines are up to date.</p>
                  </div>
                ) : (
                  notifications.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => {
                        setReadNotifIds((prev) => new Set(prev).add(item.id));
                        notificationService.markFeedRead([item.id]).catch(() => {});
                        navigate(item.link);
                        setIsNotificationsOpen(false);
                      }}
                      className={`p-3.5 hover:bg-[#F5F0E5] transition-colors cursor-pointer flex gap-3 ${
                        !item.read ? 'bg-[#FAF7F0]' : ''
                      }`}
                    >
                      <div className="mt-0.5 flex-shrink-0">
                        {item.type === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-[#06244B]" />
                        )}
                      </div>
                      <div className="flex-1">
                        <div className="flex justify-between items-start">
                          <p className={`text-xs ${!item.read ? 'font-bold text-[#06244B]' : 'font-medium text-[#202A35]'}`}>
                            {item.title}
                          </p>
                          <span className="text-[10px] text-[#667085]">{item.time}</span>
                        </div>
                        <p className="text-[11px] text-[#667085] mt-0.5 leading-snug">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="px-4 py-2 border-t border-[#D9D6CF] text-center bg-[#F5F0E5]/30">
                <button
                  onClick={() => {
                    navigate('/deadlines');
                    setIsNotificationsOpen(false);
                  }}
                  className="text-xs font-semibold text-[#06244B] hover:text-[#A4432B]"
                >
                  View All Court Deadlines &amp; Alerts &rarr;
                </button>
              </div>
            </div>
          )}
        </div>

        {/* User Profile Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="flex items-center justify-center p-0.5 rounded-full hover:bg-[#F5F0E5] transition-colors cursor-pointer"
            title={`${currentUser?.name || 'User'} (${currentUser?.title || 'Staff'})`}
            aria-label="User Profile Menu"
          >
            <div className="w-8 h-8 rounded-full bg-[#06244B] text-[#F5F0E5] flex items-center justify-center font-bold text-xs shadow-xs hover:ring-2 hover:ring-[#A4432B] transition-all">
              {currentUser?.initials || 'HB'}
            </div>
          </button>

          {isProfileOpen && (
            <div className="absolute right-0 mt-2 w-[calc(100vw-2rem)] sm:w-64 max-w-xs bg-white rounded-lg shadow-elevated border border-[#D9D6CF] py-2 z-50">
              <div className="px-4 py-3 border-b border-[#D9D6CF]">
                <p className="text-xs font-bold text-[#06244B]">{currentUser?.name || 'Staff Member'}</p>
                <p className="text-[11px] text-[#667085] truncate">{currentUser?.email || 'staff@heuglybludworth.com'}</p>
                <span className="inline-block mt-1 text-[10px] font-semibold text-[#A4432B] uppercase tracking-wider">
                  {currentUser?.title || 'Legal Professional'}
                </span>
              </div>
              <div className="py-1">
                <button
                  onClick={() => {
                    navigate('/settings/users');
                    setIsProfileOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs text-[#202A35] hover:bg-[#F5F0E5] flex items-center gap-2"
                >
                  <User className="w-3.5 h-3.5 text-[#667085]" />
                  <span>My Profile &amp; Preferences</span>
                </button>
                <button
                  onClick={() => {
                    navigate('/settings/security');
                    setIsProfileOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs text-[#202A35] hover:bg-[#F5F0E5] flex items-center gap-2"
                >
                  <Shield className="w-3.5 h-3.5 text-[#667085]" />
                  <span>Security &amp; Audit Status</span>
                </button>
              </div>
              <div className="border-t border-[#D9D6CF] pt-1 mt-1">
                <button
                  onClick={() => {
                    setIsProfileOpen(false);
                    handleSignOut();
                  }}
                  className="w-full text-left px-4 py-2 text-xs text-[#B42318] hover:bg-red-50 font-medium flex items-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#B42318]" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
