import React, { useState } from 'react';
import {
  Users,
  UserPlus,
  Edit,
  Shield,
  Mail,
  DollarSign,
  Phone,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  Eye,
  Key,
  Trash2,
  UserCheck,
  AlertTriangle,
  Search,
  Filter,
  Layers,
  ChevronRight,
  ShieldCheck,
  Lock,
  Download,
  EyeOff,
  Smartphone
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { usePermissions } from '../../../hooks/usePermissions';
import { useToast } from '../../../components/ui/Toast';
import { PageHeader } from '../../../components/shared/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { ROLE_LIST } from '../../../config/roles';
import { PERMISSION_GROUPS, PERMISSIONS } from '../../../config/permissions';
import { formatDate, localDay } from '../../../utils/formatDate';
import { userService } from '../../../services/userService';

export function UserManagement() {
  const {
    allUsers,
    usersLoaded,
    currentUser,
    addUser,
    updateUser,
    toggleUserStatus,
    deleteUser,
    resetPassword,
    rolePermissions,
    refreshUsers,
  } = useAuth();
  const permissions = usePermissions();
  const usersLoading = !usersLoaded && allUsers.length === 0;
  const { addToast } = useToast();

  // Search and Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modal / Drawer States
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [viewingUser, setViewingUser] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: '', message: '', onConfirm: null });

  // ── Password Change State ──────────────────────────────────────────────────
  // 1. Change own password modal (any authenticated user)
  const [isChangeOwnPwOpen, setIsChangeOwnPwOpen] = useState(false);
  const [ownPwForm, setOwnPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [ownPwShowCurrent, setOwnPwShowCurrent] = useState(false);
  const [ownPwShowNew, setOwnPwShowNew] = useState(false);
  const [ownPwShowConfirm, setOwnPwShowConfirm] = useState(false);
  const [ownPwError, setOwnPwError] = useState('');
  const [ownPwLoading, setOwnPwLoading] = useState(false);

  // 2. Admin set-password modal (super_admin force-sets any user's password)
  const [adminPwTarget, setAdminPwTarget] = useState(null); // the user object being reset
  const [adminPwForm, setAdminPwForm] = useState({ newPassword: '', confirmPassword: '' });
  const [adminPwShowNew, setAdminPwShowNew] = useState(false);
  const [adminPwLoading, setAdminPwLoading] = useState(false);

  // 3. Single-use staff invitation modal (super_admin only)
  const [inviteTarget, setInviteTarget] = useState(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [inviteHistory, setInviteHistory] = useState([]);
  const [inviteHistoryLoading, setInviteHistoryLoading] = useState(false);

  const loadInviteHistory = async (userId) => {
    setInviteHistoryLoading(true);
    try {
      const list = await userService.getUserInvitations(userId);
      setInviteHistory(Array.isArray(list) ? list : []);
    } catch {
      setInviteHistory([]);
    } finally {
      setInviteHistoryLoading(false);
    }
  };

  const openInviteModal = (row) => {
    setInviteTarget(row);
    setInviteResult(null);
    loadInviteHistory(row.id);
  };

  const handleGenerateInvitation = async () => {
    if (!inviteTarget) return;
    setInviteLoading(true);
    try {
      const res = await userService.createInvitation(inviteTarget.id);
      setInviteResult(res);
      await loadInviteHistory(inviteTarget.id);
      addToast(
        res?.emailDeliveryStatus === 'DELIVERED'
          ? `Single-use invitation sent to ${inviteTarget.email}.`
          : 'Single-use invitation created in database (configure SMTP or Microsoft 365 to dispatch email automatically).',
        res?.emailDeliveryStatus === 'DELIVERED' ? 'success' : 'info'
      );
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to create invitation.', 'error');
    } finally {
      setInviteLoading(false);
    }
  };

  const handleRevokeInvitation = async (invitationIdToRevoke = inviteResult?.invitationId) => {
    if (!invitationIdToRevoke) return;
    setInviteLoading(true);
    try {
      await userService.revokeInvitation(invitationIdToRevoke);
      if (inviteResult?.invitationId === invitationIdToRevoke) {
        setInviteResult((prev) => (prev ? { ...prev, status: 'Revoked' } : prev));
      }
      if (inviteTarget?.id) {
        await loadInviteHistory(inviteTarget.id);
      }
      addToast('Invitation revoked.', 'info');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to revoke invitation.', 'error');
    } finally {
      setInviteLoading(false);
    }
  };

  // Add User Form State
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    role: 'attorney',
    title: '',
    department: 'Litigation',
    rate: '450',
    status: 'Active',
  });
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Edit User Form State
  const [editFormData, setEditFormData] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'attorney',
    title: '',
    department: 'Litigation',
    rate: '450',
    status: 'Active',
  });

  // Handlers for Add User
  const handleOpenAddModal = () => {
    setFormData({
      name: '',
      email: '',
      password: '',
      phone: '',
      role: 'attorney',
      title: 'Staff Attorney',
      department: 'Civil Litigation & Commercial',
      rate: '400',
      status: 'Active',
    });
    setIsAddUserOpen(true);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (createSubmitting) return;
    if (!permissions.canManageUsers) {
      addToast('Super Admin authorization required to create users.', 'error');
      return;
    }
    if (!formData.name.trim() || !formData.email.trim()) {
      addToast('Name and work email are required.', 'error');
      return;
    }
    if (!formData.password || formData.password.length < 8) {
      addToast('Initial password (minimum 8 characters with uppercase, lowercase, number, and symbol) is required.', 'error');
      return;
    }

    // Check duplicate email
    if (allUsers.some(u => u.email.toLowerCase() === formData.email.trim().toLowerCase())) {
      addToast('A firm account with this email address already exists.', 'error');
      return;
    }

    setCreateSubmitting(true);
    try {
      const res = await addUser(formData);
      if (res.success) {
        addToast(`User account for "${formData.name}" created successfully.`, 'success');
        setIsAddUserOpen(false);
        setFormData({
          name: '',
          email: '',
          password: '',
          phone: '',
          role: 'attorney',
          title: '',
          department: 'Litigation',
          rate: '450',
          status: 'Active',
        });
      } else {
        addToast(res.message || 'Failed to create user account.', 'error');
      }
    } finally {
      setCreateSubmitting(false);
    }
  };

  // Handlers for Edit User
  const handleOpenEditModal = (user) => {
    setEditingUser(user);
    const rateVal = user.billingRate ?? user.rate ?? 450;
    setEditFormData({
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      role: user.role,
      title: user.title || '',
      department: user.department || 'Civil Litigation',
      rate: rateVal.toString(),
      status: user.status,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!permissions.canManageUsers) {
      addToast('Super Admin authorization required to edit users.', 'error');
      return;
    }

    const rateNum = parseFloat(editFormData.rate) || 0;
    const res = await updateUser(editingUser.id, {
      ...editFormData,
      billingRate: rateNum,
      rate: rateNum,
    });

    if (!res.success) {
      addToast(res.message, 'error');
      return;
    }

    addToast(`Personnel record for "${editFormData.name}" updated.`, 'success');
    setEditingUser(null);
  };

  // Action: Toggle Status (Activate / Deactivate)
  const handleToggleStatusPrompt = (user) => {
    if (user.id === currentUser.id) {
      addToast('Security Violation: You cannot deactivate your own active session account.', 'error');
      return;
    }

    const actionText = user.status === 'Active' ? 'deactivate' : 'activate';

    if (actionText === 'deactivate' && user.role === 'super_admin') {
      const activeAdmins = allUsers.filter(u => u.role === 'super_admin' && u.status === 'Active');
      if (activeAdmins.length <= 1) {
        addToast('Security Violation: Cannot deactivate the last active Super Admin account.', 'error');
        return;
      }
    }

    setConfirmDialog({
      isOpen: true,
      title: `${actionText === 'activate' ? 'Activate' : 'Deactivate'} User Account`,
      confirmLabel: actionText === 'activate' ? 'Activate User' : 'Deactivate User',
      variant: actionText === 'activate' ? 'primary' : 'danger',
      message: `Are you sure you want to ${actionText} ${user.name}? ${
        actionText === 'deactivate'
          ? 'Deactivated users will immediately lose workstation login access while historic matters and records remain preserved.'
          : 'Activated users will regain workstation access.'
      }`,
      onConfirm: async () => {
        const res = await toggleUserStatus(user.id);
        if (res.success) {
          addToast(`Account for ${user.name} is now ${res.status}.`, 'info');
        } else {
          addToast(res.message, 'error');
        }
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      },
    });
  };

  // Action: Reset Password
  const handleResetPasswordPrompt = (user) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Reset Account Password',
      confirmLabel: 'Send Reset Email',
      variant: 'primary',
      message: `Send an official password reset authorization email and token to ${user.name} (${user.email})?`,
      onConfirm: async () => {
        const res = await resetPassword(user.id);
        addToast(res.message, res.success ? 'success' : 'warning');
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleResetMfaPrompt = (user) => {
    setConfirmDialog({
      isOpen: true,
      title: `Reset authenticator: ${user.name}`,
      confirmLabel: 'Reset authenticator',
      variant: 'danger',
      message: `Use this when ${user.name} has lost the phone with the authenticator app. It is removed from the account and all sessions end. Until a new one is set up, the password alone opens the account, unless the firm requires an authenticator.`,
      onConfirm: async () => {
        try {
          await userService.resetMfa(user.id);
          await refreshUsers();
          addToast(`Authenticator removed for ${user.name}.`, 'success');
        } catch (err) {
          addToast(err?.message || 'The authenticator could not be reset.', 'error');
        }
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      },
    });
  };

  // Action: Deactivate User (Soft Deactivation)
  const handleDeleteUserPrompt = (user) => {
    if (user.id === currentUser.id) {
      addToast('Security Violation: You cannot deactivate your own active session account.', 'error');
      return;
    }

    if (user.role === 'super_admin' && user.status === 'Active') {
      const activeAdmins = allUsers.filter(u => u.role === 'super_admin' && u.status === 'Active');
      if (activeAdmins.length <= 1) {
        addToast('Security Violation: Cannot deactivate the last active Super Admin account.', 'error');
        return;
      }
    }

    setConfirmDialog({
      isOpen: true,
      title: `Deactivate Personnel Account: ${user.name}`,
      confirmLabel: 'Deactivate User',
      variant: 'danger',
      message: `Are you sure you want to deactivate ${user.name}? This will revoke workstation login access immediately while strictly preserving all historical matter assignments, invoices, time entries, accounting records, and audit logs. Continue?`,
      onConfirm: async () => {
        const res = await deleteUser(user.id);
        if (res.success) {
          addToast(`User account for ${user.name} has been deactivated.`, 'success');
        } else {
          addToast(res.message || 'Failed to deactivate user account.', 'error');
        }
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      },
    });
  };

  // ── Password Change Handlers ───────────────────────────────────────────────

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    setOwnPwError('');
    if (!ownPwForm.currentPassword) {
      const msg = 'Current password is required.';
      setOwnPwError(msg);
      addToast(msg, 'error');
      return;
    }
    if (ownPwForm.newPassword !== ownPwForm.confirmPassword) {
      const msg = 'New passwords do not match.';
      setOwnPwError(msg);
      addToast(msg, 'error');
      return;
    }
    if (
      ownPwForm.newPassword.length < 8 ||
      !/[A-Z]/.test(ownPwForm.newPassword) ||
      !/[a-z]/.test(ownPwForm.newPassword) ||
      !/[0-9]/.test(ownPwForm.newPassword) ||
      !/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(ownPwForm.newPassword)
    ) {
      const msg =
        'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.';
      setOwnPwError(msg);
      addToast(msg, 'error');
      return;
    }
    setOwnPwLoading(true);
    try {
      await userService.changeOwnPassword(ownPwForm.currentPassword, ownPwForm.newPassword);
      addToast('Your password has been updated and prior sessions were invalidated.', 'success');
      setIsChangeOwnPwOpen(false);
      setOwnPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setOwnPwShowCurrent(false);
      setOwnPwShowNew(false);
      setOwnPwShowConfirm(false);
      setOwnPwError('');
    } catch (err) {
      const errCode = err?.code || err?.response?.data?.error?.code;
      const rawMsg = err?.response?.data?.error?.message || err?.message;
      const msg =
        errCode === 'INVALID_CURRENT_PASSWORD' || /current password/i.test(String(rawMsg || ''))
          ? 'Wrong current password. Please enter the correct current password.'
          : rawMsg || 'Failed to change password. Check your current password.';
      setOwnPwError(msg);
      addToast(msg, 'error');
    } finally {
      setOwnPwLoading(false);
    }
  };

  const handleAdminSetPassword = async (e) => {
    e.preventDefault();
    if (adminPwForm.newPassword !== adminPwForm.confirmPassword) {
      addToast('Passwords do not match.', 'error');
      return;
    }
    if (adminPwForm.newPassword.length < 8) {
      addToast('Password must be at least 8 characters.', 'error');
      return;
    }
    setAdminPwLoading(true);
    try {
      await userService.adminSetPassword(adminPwTarget.id, adminPwForm.newPassword);
      addToast(`Password for "${adminPwTarget.name}" has been reset successfully.`, 'success');
      setAdminPwTarget(null);
      setAdminPwForm({ newPassword: '', confirmPassword: '' });
    } catch (err) {
      addToast(err?.message || 'Failed to reset password.', 'error');
    } finally {
      setAdminPwLoading(false);
    }
  };

  // Filtered Users
  const filteredUsers = allUsers.filter(u => {
    const matchesSearch =
      u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.department.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.title.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
    const matchesStatus = statusFilter === 'ALL' || u.status === statusFilter;

    return matchesSearch && matchesRole && matchesStatus;
  });

  // Table Columns
  const columns = [
    {
      key: 'name',
      label: 'Staff Member & Role',
      sortable: true,
      render: (val, row) => {
        const roleDef = ROLE_LIST.find(r => r.id === row.role) || ROLE_LIST[1];
        return (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#06244B] text-[#F5F0E5] flex items-center justify-center font-bold text-xs flex-shrink-0 shadow-2xs">
              {row.initials}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-[#06244B] block">{val}</span>
                {row.id === currentUser.id && (
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 font-bold uppercase">
                    You
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase whitespace-nowrap shrink-0 leading-none ${roleDef.badgeStyle}`}>
                  {roleDef.name}
                </span>
                <span className="text-gray-300 hidden xl:inline">•</span>
                <span className="text-[11px] text-[#667085] whitespace-nowrap">{row.title}</span>
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'email',
      label: 'Email & Phone',
      render: (val, row) => (
        <div className="text-xs max-w-[180px]">
          <span className="text-[#202A35] font-medium block truncate" title={val}>{val}</span>
          <span className="text-[11px] text-[#667085] whitespace-nowrap">{row.phone || 'No phone'}</span>
        </div>
      ),
    },
    {
      key: 'department',
      label: 'Department',
      sortable: true,
      render: (val) => <span className="text-xs text-[#202A35]">{val}</span>,
    },
    {
      key: 'billingRate',
      label: 'Hourly Rate',
      sortable: true,
      align: 'right',
      render: (val, row) => {
        const rate = Number(val ?? row.billingRate ?? row.rate ?? 0);
        return <span className="text-xs font-bold text-[#A4432B] font-mono">${rate}/hr</span>;
      },
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (val) => (
        <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded font-semibold ${
          val === 'Active' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-gray-100 text-gray-700 border border-gray-300'
        }`}>
          {val === 'Active' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <XCircle className="w-3 h-3 text-gray-400" />}
          {val}
        </span>
      ),
    },
    {
      key: 'lastLoginAt',
      label: 'Last Login',
      render: (val, row) => {
        const raw = val || row.lastLogin;
        return <span className="text-[11px] text-[#667085]">{raw ? new Date(raw).toLocaleString() : 'Never'}</span>;
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (val, row) => (
        <div className="flex items-center justify-end gap-0.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          {/* View Details */}
          <button
            onClick={() => setViewingUser(row)}
            className="p-1 rounded text-[#06244B] hover:bg-[#F5F0E5] transition-colors"
            title="View User Permissions & Profile"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>

          {/* Edit User (Super Admin only) */}
          {permissions.canManageUsers && (
            <button
              onClick={() => handleOpenEditModal(row)}
              className="p-1 rounded text-[#06244B] hover:bg-[#F5F0E5] transition-colors"
              title="Edit User Profile & Role"
            >
              <Edit className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Single-Use Invitation (super_admin only, Active accounts) */}
          {currentUser?.role === 'super_admin' && row.status === 'Active' && (
            <button
              onClick={() => openInviteModal(row)}
              className="p-1 rounded text-[#667085] hover:text-[#06244B] hover:bg-[#F5F0E5] transition-colors"
              title="Send Single-Use Password Invitation"
            >
              <Mail className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Change Own Password (current user) / Super Admin Reset Password (other users) */}
          {(row.id === currentUser?.id || currentUser?.role === 'super_admin') && (
            <button
              onClick={() => {
                if (row.id === currentUser?.id) {
                  setOwnPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                  setOwnPwShowCurrent(false);
                  setOwnPwShowNew(false);
                  setOwnPwShowConfirm(false);
                  setOwnPwError('');
                  setIsChangeOwnPwOpen(true);
                } else {
                  setAdminPwForm({ newPassword: '', confirmPassword: '' });
                  setAdminPwShowNew(false);
                  setAdminPwTarget(row);
                }
              }}
              className="p-1 rounded text-[#667085] hover:text-[#06244B] hover:bg-[#F5F0E5] transition-colors"
              title={row.id === currentUser?.id ? 'Change My Password' : 'Reset User Password (Super Admin Override)'}
            >
              <Key className="w-3.5 h-3.5" />
            </button>
          )}

          {currentUser?.role === 'super_admin' && row.id !== currentUser.id && row.mfaEnabled && (
            <button
              onClick={() => handleResetMfaPrompt(row)}
              className="p-1 rounded text-[#667085] hover:text-[#06244B] hover:bg-[#F5F0E5] transition-colors"
              title="Reset Authenticator (Lost Phone)"
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Activate / Deactivate Toggle (Cannot deactivate oneself) */}
          {permissions.canManageUsers && row.id !== currentUser.id && (
            <button
              onClick={() => handleToggleStatusPrompt(row)}
              className={`p-1 rounded transition-colors ${
                row.status === 'Active' ? 'text-amber-700 hover:bg-amber-50' : 'text-emerald-700 hover:bg-emerald-50'
              }`}
              title={row.status === 'Active' ? 'Deactivate User Account' : 'Activate User Account'}
            >
              <UserCheck className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Deactivate User (Cannot deactivate oneself) */}
          {permissions.canManageUsers && row.id !== currentUser.id && (
            <button
              onClick={() => handleDeleteUserPrompt(row)}
              className="p-1 rounded text-gray-400 hover:text-red-700 hover:bg-red-50 transition-colors"
              title="Deactivate User Account"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const handleExportUsers = () => {
    try {
      const today = localDay();
      const filename = `Firm_Personnel_User_Roster_${today}.csv`;

      const headers = [
        'User ID',
        'Full Name',
        'Email Address',
        'Phone Number',
        'Job Title',
        'Department / Practice Group',
        'Assigned Role',
        'Standard Hourly Rate ($)',
        'Bar Number',
        'Account Status',
        'Last Active Date'
      ];

      const rows = allUsers.map(u => [
        `"${(u.id || '').replace(/"/g, '""')}"`,
        `"${(u.name || '').replace(/"/g, '""')}"`,
        `"${(u.email || '').replace(/"/g, '""')}"`,
        `"${(u.phone || '').replace(/"/g, '""')}"`,
        `"${(u.title || '').replace(/"/g, '""')}"`,
        `"${(u.department || '').replace(/"/g, '""')}"`,
        `"${(u.role || '').replace(/"/g, '""')}"`,
        Number(u.billingRate ?? u.rate ?? u.hourlyRate ?? 0),
        `"${(u.barNumber || 'N/A').replace(/"/g, '""')}"`,
        `"${(u.status || '').replace(/"/g, '""')}"`,
        `"${(u.lastActive || '').replace(/"/g, '""')}"`,
      ]);

      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');

      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      addToast('Firm personnel user roster exported to CSV successfully!', 'success');
    } catch (err) {
      console.error('Failed to export user roster:', err);
      addToast('Failed to export user roster.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Personnel &amp; User Management"
        subtitle="Manage firm attorneys, litigation paralegals, accounting staff, and security accounts across all 5 predefined roles."
        breadcrumbs={[{ label: 'Reports & Settings', to: '/settings/users' }, { label: 'User Management' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Download}
              onClick={handleExportUsers}
            >
              Export Roster (CSV)
            </Button>
            {/* Change own password — always visible to logged-in super_admin */}
            <Button
              variant="outline"
              size="sm"
              icon={Lock}
              onClick={() => {
                setOwnPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                setOwnPwError('');
                setIsChangeOwnPwOpen(true);
              }}
            >
              Change My Password
            </Button>
            {permissions.canManageUsers && (
              <Button
                variant="primary"
                size="sm"
                icon={UserPlus}
                onClick={handleOpenAddModal}
              >
                Add New User
              </Button>
            )}
          </div>
        }
      />

      {/* KPI Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-3.5 sm:p-4 rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase text-[#667085]">Total Accounts</span>
          <p className="text-xl sm:text-2xl font-serif font-bold text-[#06244B] mt-1">{usersLoading ? '…' : allUsers.length}</p>
        </div>
        <div className="bg-white p-3.5 sm:p-4 rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase text-[#667085]">Active Personnel</span>
          <p className="text-xl sm:text-2xl font-serif font-bold text-[#287A55] mt-1">
            {usersLoading ? '…' : allUsers.filter(u => u.status === 'Active').length}
          </p>
        </div>
        <div className="bg-white p-3.5 sm:p-4 rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase text-[#667085]">Practicing Attorneys</span>
          <p className="text-xl sm:text-2xl font-serif font-bold text-[#06244B] mt-1">
            {usersLoading ? '…' : allUsers.filter(u => u.status === 'Active' && u.role === 'attorney').length}
          </p>
        </div>
        <div className="bg-white p-3.5 sm:p-4 rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase text-[#667085]">Configured Roles</span>
          <p className="text-xl sm:text-2xl font-serif font-bold text-[#A4432B] mt-1">5 Predefined</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white p-3.5 sm:p-4 rounded border border-[#D9D6CF] shadow-subtle flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#667085]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, department..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F5F0E5]/50 border border-[#D9D6CF] rounded text-[#202A35] placeholder-[#667085] focus:outline-none focus:bg-white focus:border-[#06244B]"
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full md:w-auto">
          {/* Role Filter */}
          <div className="flex items-center gap-1.5 text-xs flex-1 sm:flex-initial">
            <Filter className="w-3.5 h-3.5 text-[#667085] flex-shrink-0" />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="w-full sm:w-auto py-1.5 px-2.5 rounded border border-[#D9D6CF] bg-white text-xs text-[#06244B] font-medium focus:outline-none"
            >
              <option value="ALL">All Roles (5)</option>
              {ROLE_LIST.map(r => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 sm:flex-initial w-full sm:w-auto py-1.5 px-2.5 rounded border border-[#D9D6CF] bg-white text-xs text-[#06244B] font-medium focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active Only</option>
            <option value="Inactive">Inactive Only</option>
          </select>
        </div>
      </div>

      {/* Users DataTable */}
      <DataTable
        columns={columns}
        data={filteredUsers}
        pageSize={8}
        emptyMessage={usersLoading ? 'Loading…' : undefined}
      />

      {/* ADD NEW USER MODAL */}
      <Modal
        isOpen={isAddUserOpen}
        onClose={() => setIsAddUserOpen(false)}
        title="Add New Firm User"
        subtitle="Create an authorized user workstation account with an assigned role."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Full Legal Name"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Rachel Sterling, Esq."
            />

            <Input
              label="Work Email Address"
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="attorney@utahslawyers.com"
            />
          </div>

          <div>
            <Input
              label="Initial Account Password *"
              type="password"
              required
              minLength={8}
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              placeholder="Min 8 chars (upper, lower, digit & special char)"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Direct Phone Number"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="(801) 555-0199"
            />

            <Input
              label="Official Title / Designation"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="e.g. Associate Attorney"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                Assigned Role (Exact 5 Roles)
              </label>
              <select
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                className="w-full py-2 px-3 text-xs bg-white border border-[#D9D6CF] rounded text-[#06244B] font-semibold focus:outline-none focus:border-[#06244B]"
              >
                {ROLE_LIST.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <p className="text-[10px] text-[#667085] mt-1">
                {ROLE_LIST.find(r => r.id === formData.role)?.description}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                Department
              </label>
              <select
                value={formData.department}
                onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                className="w-full py-2 px-3 text-xs bg-white border border-[#D9D6CF] rounded text-[#202A35] focus:outline-none focus:border-[#06244B]"
              >
                <option value="Civil Litigation & Commercial">Civil Litigation &amp; Commercial</option>
                <option value="Family Law & Domestic Relations">Family Law &amp; Domestic</option>
                <option value="Estate Planning & Probate">Estate Planning &amp; Probate</option>
                <option value="Litigation Support">Litigation Support</option>
                <option value="Finance & Administration">Finance &amp; Administration</option>
                <option value="Executive / Litigation">Executive / Litigation</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Standard Hourly Billing Rate ($/hr)"
              type="number"
              value={formData.rate}
              onChange={(e) => setFormData({ ...formData, rate: e.target.value })}
              placeholder="400"
            />

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                Initial Account Status
              </label>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="w-full py-2 px-3 text-xs bg-white border border-[#D9D6CF] rounded text-[#202A35] focus:outline-none focus:border-[#06244B]"
              >
                <option value="Active">Active (Permit Login)</option>
                <option value="Inactive">Inactive (Deactivated)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" disabled={createSubmitting} onClick={() => setIsAddUserOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={createSubmitting}>
              {createSubmitting ? 'Creating User...' : 'Save User Account'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* EDIT USER MODAL */}
      <Modal
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={`Edit Personnel: ${editingUser?.name}`}
        subtitle="Update profile details, hourly billing rate, and assigned application role."
        maxWidth="max-w-xl"
      >
        {editingUser && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            {/* Self modification warning notice */}
            {editingUser.id === currentUser.id && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Active User Notice:</span> You are currently editing your own logged-in account. For security integrity, self-role changes and self-deactivation are disabled.
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Full Legal Name"
                required
                value={editFormData.name}
                onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
              />

              <Input
                label="Work Email Address"
                type="email"
                required
                value={editFormData.email}
                onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Direct Phone Number"
                value={editFormData.phone}
                onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
              />

              <Input
                label="Official Title / Designation"
                value={editFormData.title}
                onChange={(e) => setEditFormData({ ...editFormData, title: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                  Assigned Role
                </label>
                <select
                  disabled={editingUser.id === currentUser.id}
                  value={editFormData.role}
                  onChange={(e) => setEditFormData({ ...editFormData, role: e.target.value })}
                  className={`w-full py-2 px-3 text-xs bg-white border border-[#D9D6CF] rounded text-[#06244B] font-semibold focus:outline-none ${
                    editingUser.id === currentUser.id ? 'opacity-60 cursor-not-allowed bg-gray-50' : ''
                  }`}
                >
                  {ROLE_LIST.map(r => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                  Department
                </label>
                <select
                  value={editFormData.department}
                  onChange={(e) => setEditFormData({ ...editFormData, department: e.target.value })}
                  className="w-full py-2 px-3 text-xs bg-white border border-[#D9D6CF] rounded text-[#202A35] focus:outline-none"
                >
                  <option value="Civil Litigation & Commercial">Civil Litigation &amp; Commercial</option>
                  <option value="Family Law & Domestic Relations">Family Law &amp; Domestic</option>
                  <option value="Estate Planning & Probate">Estate Planning &amp; Probate</option>
                  <option value="Litigation Support">Litigation Support</option>
                  <option value="Finance & Administration">Finance &amp; Administration</option>
                  <option value="Executive / Litigation">Executive / Litigation</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Standard Hourly Billing Rate ($/hr)"
                type="number"
                value={editFormData.rate}
                onChange={(e) => setEditFormData({ ...editFormData, rate: e.target.value })}
              />

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                  Account Status
                </label>
                <select
                  disabled={editingUser.id === currentUser.id}
                  value={editFormData.status}
                  onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value })}
                  className={`w-full py-2 px-3 text-xs bg-white border border-[#D9D6CF] rounded text-[#202A35] focus:outline-none ${
                    editingUser.id === currentUser.id ? 'opacity-60 cursor-not-allowed bg-gray-50' : ''
                  }`}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive (Deactivated)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit">
                Save Changes
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* USER DETAILS & EFFECTIVE PERMISSIONS DRAWER / MODAL */}
      <Modal
        isOpen={Boolean(viewingUser)}
        onClose={() => setViewingUser(null)}
        title={`Personnel Profile & Effective Permissions`}
        subtitle={`${viewingUser?.name} • Account ID: ${viewingUser?.id}`}
        maxWidth="max-w-2xl"
      >
        {viewingUser && (() => {
          const roleDef = ROLE_LIST.find(r => r.id === viewingUser.role) || ROLE_LIST[1];
          const userPermissions = rolePermissions[viewingUser.role] || [];
          return (
            <div className="space-y-6 text-xs text-[#202A35]">
              {/* Profile Card */}
              <div className="p-4 bg-[#F5F0E5]/60 rounded-lg border border-[#D9D6CF] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-full bg-[#06244B] text-white flex items-center justify-center font-bold text-base shadow-sm">
                    {viewingUser.initials}
                  </div>
                  <div>
                    <h4 className="font-serif font-bold text-base text-[#06244B]">{viewingUser.name}</h4>
                    <p className="text-[#667085]">{viewingUser.email} • {viewingUser.phone || 'No phone'}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase whitespace-nowrap shrink-0 leading-none ${roleDef.badgeStyle}`}>
                        {roleDef.name}
                      </span>
                      <span className="text-gray-300">•</span>
                      <span className="text-[11px] text-[#A4432B] font-semibold font-mono">${Number(viewingUser.billingRate ?? viewingUser.rate ?? 0)}/hr</span>
                      <span className="text-gray-300">•</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded font-bold uppercase ${
                        viewingUser.status === 'Active' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-700'
                      }`}>
                        {viewingUser.status}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-[#667085] sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-[#D9D6CF]">
                  <p>Department: <strong className="text-[#06244B]">{viewingUser.department}</strong></p>
                  <p className="mt-0.5">Created: {viewingUser.createdAt}</p>
                  <p className="mt-0.5">Last Login: {viewingUser.lastLogin || 'Never'}</p>
                </div>
              </div>

              {/* Role Scope Notice */}
              <div className="p-3 bg-blue-50 border border-blue-200 rounded text-xs text-blue-900 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-700 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Role Description: </span>
                  {roleDef.description}
                </div>
              </div>

              {/* Effective Permissions Breakdown across 5 Groups */}
              <div>
                <h4 className="font-serif font-bold text-sm text-[#06244B] mb-2.5 flex items-center justify-between border-b border-[#D9D6CF] pb-1.5">
                  <span>Effective Functional Permissions ({viewingUser.role === 'super_admin' ? 'All Granted' : `${userPermissions.length} Enabled`})</span>
                  <span className="text-[11px] text-[#A4432B] font-normal">Controlled via Roles &amp; Permissions</span>
                </h4>

                <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                  {PERMISSION_GROUPS.map((group) => {
                    const groupPerms = group.permissions;
                    const grantedInGroup = groupPerms.filter(p =>
                      viewingUser.role === 'super_admin' ? true : userPermissions.includes(p.key)
                    );

                    return (
                      <div key={group.id} className="p-3 bg-white rounded border border-[#D9D6CF]">
                        <div className="flex items-center justify-between font-bold text-[#06244B] mb-1.5">
                          <span>{group.name}</span>
                          <span className="text-[10px] text-[#667085] font-normal">
                            {grantedInGroup.length} of {groupPerms.length} granted
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {groupPerms.map(p => {
                            const isGranted = viewingUser.role === 'super_admin' ? true : userPermissions.includes(p.key);
                            return (
                              <div
                                key={p.key}
                                className={`flex items-center gap-1.5 text-[11px] px-2 py-1 rounded ${
                                  isGranted ? 'bg-emerald-50 text-emerald-950 font-medium' : 'bg-gray-50 text-gray-400 line-through'
                                }`}
                              >
                                {isGranted ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-gray-300 flex-shrink-0" />
                                )}
                                <span className="truncate">{p.label}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-[#D9D6CF]">
                <Button size="sm" variant="primary" onClick={() => setViewingUser(null)}>
                  Close Profile
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ── CHANGE OWN PASSWORD MODAL ─────────────────────────────────── */}
      <Modal
        isOpen={isChangeOwnPwOpen}
        onClose={() => {
          setIsChangeOwnPwOpen(false);
          setOwnPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
          setOwnPwError('');
        }}
        title="Change My Password"
        subtitle="Enter your current password, then set a new secure password."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleChangeOwnPassword} className="space-y-4">
          {ownPwError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
              <span>{ownPwError}</span>
            </div>
          )}

          {/* Current Password */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
              Current Password <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type={ownPwShowCurrent ? 'text' : 'password'}
                required
                value={ownPwForm.currentPassword}
                onChange={(e) => {
                  setOwnPwForm({ ...ownPwForm, currentPassword: e.target.value });
                  if (ownPwError) setOwnPwError('');
                }}
                placeholder="Enter your current password"
                className={`w-full py-2 px-3 pr-10 text-xs border rounded focus:outline-none focus:border-[#06244B] text-[#202A35] ${
                  ownPwError && /current password/i.test(ownPwError)
                    ? 'border-red-400 bg-red-50'
                    : 'border-[#D9D6CF]'
                }`}
              />
              <button
                type="button"
                onClick={() => setOwnPwShowCurrent(!ownPwShowCurrent)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#202A35]"
              >
                {ownPwShowCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* New Password */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
              New Password <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type={ownPwShowNew ? 'text' : 'password'}
                required
                value={ownPwForm.newPassword}
                onChange={(e) => setOwnPwForm({ ...ownPwForm, newPassword: e.target.value })}
                placeholder="Min 8 chars, uppercase, number, special char"
                className="w-full py-2 px-3 pr-10 text-xs border border-[#D9D6CF] rounded focus:outline-none focus:border-[#06244B] text-[#202A35]"
              />
              <button
                type="button"
                onClick={() => setOwnPwShowNew(!ownPwShowNew)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#202A35]"
              >
                {ownPwShowNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Confirm New Password */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
              Confirm New Password <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type={ownPwShowConfirm ? 'text' : 'password'}
                required
                value={ownPwForm.confirmPassword}
                onChange={(e) => setOwnPwForm({ ...ownPwForm, confirmPassword: e.target.value })}
                placeholder="Re-enter new password"
                className={`w-full py-2 px-3 pr-10 text-xs border rounded focus:outline-none focus:border-[#06244B] text-[#202A35] ${
                  ownPwForm.confirmPassword && ownPwForm.confirmPassword !== ownPwForm.newPassword
                    ? 'border-red-400 bg-red-50'
                    : 'border-[#D9D6CF]'
                }`}
              />
              <button
                type="button"
                onClick={() => setOwnPwShowConfirm(!ownPwShowConfirm)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#202A35]"
              >
                {ownPwShowConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {ownPwForm.confirmPassword && ownPwForm.confirmPassword !== ownPwForm.newPassword && (
              <p className="text-[11px] text-red-600 mt-1">Passwords do not match.</p>
            )}
          </div>

          <div className="p-3 bg-[#F5F0E5] border border-[#D9D6CF] rounded text-[11px] text-[#667085]">
            <strong className="text-[#202A35]">Password requirements:</strong> Min 8 characters · 1 uppercase · 1 lowercase · 1 number · 1 special character
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" onClick={() => { setIsChangeOwnPwOpen(false); setOwnPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' }); }}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={ownPwLoading} icon={Lock}>
              {ownPwLoading ? 'Updating...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ── ADMIN SET-PASSWORD MODAL (super_admin force-sets any user's password) ── */}
      <Modal
        isOpen={Boolean(adminPwTarget)}
        onClose={() => { setAdminPwTarget(null); setAdminPwForm({ newPassword: '', confirmPassword: '' }); }}
        title={`Reset Password: ${adminPwTarget?.name}`}
        subtitle={`Force-set a new password for ${adminPwTarget?.email}. No current password required.`}
        maxWidth="max-w-md"
      >
        {adminPwTarget && (
          <form onSubmit={handleAdminSetPassword} className="space-y-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
              <span>
                <strong>Super Admin Override:</strong> This will immediately change the user's password.
                The user must be informed of their new credentials separately.
              </span>
            </div>

            {/* New Password */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                New Password for {adminPwTarget.name} <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={adminPwShowNew ? 'text' : 'password'}
                  required
                  value={adminPwForm.newPassword}
                  onChange={(e) => setAdminPwForm({ ...adminPwForm, newPassword: e.target.value })}
                  placeholder="Min 8 chars, uppercase, number, special char"
                  className="w-full py-2 px-3 pr-10 text-xs border border-[#D9D6CF] rounded focus:outline-none focus:border-[#06244B] text-[#202A35]"
                />
                <button
                  type="button"
                  onClick={() => setAdminPwShowNew(!adminPwShowNew)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#202A35]"
                >
                  {adminPwShowNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Confirm */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202A35] mb-1">
                Confirm New Password <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                required
                value={adminPwForm.confirmPassword}
                onChange={(e) => setAdminPwForm({ ...adminPwForm, confirmPassword: e.target.value })}
                placeholder="Re-enter new password"
                className={`w-full py-2 px-3 text-xs border rounded focus:outline-none focus:border-[#06244B] text-[#202A35] ${
                  adminPwForm.confirmPassword && adminPwForm.confirmPassword !== adminPwForm.newPassword
                    ? 'border-red-400 bg-red-50'
                    : 'border-[#D9D6CF]'
                }`}
              />
              {adminPwForm.confirmPassword && adminPwForm.confirmPassword !== adminPwForm.newPassword && (
                <p className="text-[11px] text-red-600 mt-1">Passwords do not match.</p>
              )}
            </div>

            <div className="p-3 bg-[#F5F0E5] border border-[#D9D6CF] rounded text-[11px] text-[#667085]">
              <strong className="text-[#202A35]">Password requirements:</strong> Min 8 characters · 1 uppercase · 1 lowercase · 1 number · 1 special character
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => { setAdminPwTarget(null); setAdminPwForm({ newPassword: '', confirmPassword: '' }); }}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit" disabled={adminPwLoading} icon={Key}>
                {adminPwLoading ? 'Resetting...' : 'Set Password'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ── SINGLE-USE INVITATION MODAL (super_admin only) ── */}
      <Modal
        isOpen={Boolean(inviteTarget)}
        onClose={() => { setInviteTarget(null); setInviteResult(null); setInviteHistory([]); }}
        title={`Send Single-Use Invitation: ${inviteTarget?.name}`}
        subtitle={`Generate a time-limited, single-use password setup invitation for ${inviteTarget?.email}.`}
        maxWidth="max-w-md"
      >
        {inviteTarget && (
          <div className="space-y-4 text-xs text-[#202A35]">
            <div className="p-3 bg-[#F5F0E5] border border-[#D9D6CF] rounded space-y-1">
              <p><strong>Recipient:</strong> {inviteTarget.name} ({inviteTarget.email})</p>
              <p><strong>Security Policy:</strong> Single-use token (SHA-256 hashed on server), supersedes any prior pending invite, and invalidates old sessions upon acceptance.</p>
            </div>

            {inviteResult && (
              <div className={`p-3 rounded border space-y-1.5 ${
                inviteResult.emailDeliveryStatus === 'DELIVERED'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}>
                <p><strong>Invitation ID:</strong> {inviteResult.invitationId}</p>
                <p><strong>Status:</strong> {inviteResult.status}</p>
                <p><strong>Expires:</strong> {inviteResult.expiresAt ? new Date(inviteResult.expiresAt).toLocaleString() : 'N/A'}</p>
                <p><strong>Email Delivery:</strong> {inviteResult.emailDeliveryStatus} — {inviteResult.emailDeliveryMessage}</p>
              </div>
            )}

            <div className="border border-[#D9D6CF] rounded p-3 bg-white space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-[#06244B]">Recent Invitations</p>
                {inviteHistoryLoading && <span className="text-[11px] text-[#667085]">Loading...</span>}
              </div>
              {inviteHistory.length === 0 ? (
                <p className="text-[11px] text-[#667085]">No prior invitations found for this user.</p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {inviteHistory.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-2 p-2 rounded bg-[#FAF9F6] border border-[#E6E3DC]">
                      <div className="min-w-0">
                        <p className="font-medium truncate">
                          {inv.status} • Expires {new Date(inv.expiresAt).toLocaleString()}
                        </p>
                        <p className="text-[11px] text-[#667085] truncate">
                          Created {new Date(inv.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {inv.status === 'Pending' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={inviteLoading}
                          onClick={() => handleRevokeInvitation(inv.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" onClick={() => { setInviteTarget(null); setInviteResult(null); setInviteHistory([]); }}>
                Close
              </Button>
              {inviteResult?.invitationId && inviteResult.status === 'Pending' && (
                <Button size="sm" variant="outline" disabled={inviteLoading} onClick={() => handleRevokeInvitation(inviteResult.invitationId)}>
                  Revoke Invite
                </Button>
              )}
              <Button size="sm" variant="primary" disabled={inviteLoading} onClick={handleGenerateInvitation} icon={Mail}>
                {inviteLoading ? 'Generating...' : inviteResult ? 'Re-issue New Invitation' : 'Send Single-Use Invitation'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* CONFIRMATION DIALOG */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmLabel={confirmDialog.confirmLabel || 'Confirm'}
        variant={confirmDialog.variant || 'danger'}
        onConfirm={confirmDialog.onConfirm}
        onClose={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
