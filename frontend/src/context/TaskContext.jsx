import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { taskService } from '../services/taskService';
import { fetchAllPages } from '../services/fetchAllPages';
import { useAuth } from '../hooks/useAuth';
import { localDay } from '../utils/formatDate';

const TaskContext = createContext();

export function TaskProvider({ children }) {
  const { isAuthenticated, currentUser } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const canLoadTasks =
    currentUser?.role === 'super_admin' ||
    !Array.isArray(currentUser?.permissions) ||
    currentUser.permissions.includes('tasks:view_own') ||
    currentUser.permissions.includes('tasks:view_team');

  const normalizeTask = (t) => {
    const resolvedMatterTitle = t.matter?.title || t.matterTitle || t.matterName || 'Matter';
    return {
      ...t,
      id: t.id,
      title: t.title,
      matterId: t.matterId,
      matterName: resolvedMatterTitle,
      matterTitle: resolvedMatterTitle,
      assignedToId: t.assignedToUserId || t.assignedToId,
      assignedToUserId: t.assignedToUserId || t.assignedToId,
      assignedToName: t.assignee?.name || t.assignedToUser?.name || t.assignedToName || 'Staff Member',
      createdByUserId: t.createdByUserId || t.creator?.id || null,
      createdByName: t.creator?.name || t.createdByName || null,
      dueDate: t.dueDate ? new Date(t.dueDate).toISOString().split('T')[0] : '',
      priority: t.priority || 'Medium',
      status: t.status || 'Not Started',
      completedAt: t.completedAt ? localDay(t.completedAt) : null,
      urcpRuleReference: t.urcpRuleReference || null,
    };
  };

  const refreshTasks = useCallback(async (params = {}) => {
    if (!isAuthenticated || !canLoadTasks) return;
    setLoading(true);
    setError(null);
    try {
      const rawTasks = await fetchAllPages((page) => taskService.getTasks({ ...params, ...page }), 'tasks');
      setTasks(rawTasks.map(normalizeTask));
    } catch (err) {
      console.warn('Failed to load tasks from API:', err?.message);
      setError(err?.message || 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, canLoadTasks]);

  useEffect(() => {
    if (isAuthenticated && canLoadTasks) {
      refreshTasks();
    } else {
      setTasks([]);
    }
  }, [isAuthenticated, currentUser?.id, canLoadTasks, refreshTasks]);

  const addTask = async (taskData) => {
    try {
      const payload = {
        matterId: taskData.matterId,
        title: taskData.title,
        description: taskData.description || undefined,
        assignedToUserId: taskData.assignedToUserId || taskData.assignedToId,
        dueDate: taskData.dueDate || localDay(),
        priority: taskData.priority || 'Medium',
        reminderSetting: taskData.reminderSetting || taskData.reminder || '1 day prior',
        urcpRuleReference: taskData.urcpRuleReference || undefined,
      };

      const created = await taskService.createTask(payload);
      const normalized = normalizeTask(created);
      setTasks((prev) => [normalized, ...prev.filter((t) => t.id !== normalized.id)]);
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const updateTaskStatus = async (id, newStatus) => {
    try {
      const updated = await taskService.updateTaskStatus(id, newStatus);
      const normalized = normalizeTask(updated);
      setTasks((prev) => prev.map((t) => (t.id === id ? normalized : t)));
      return normalized;
    } catch (err) {
      console.warn('Failed to update task status on API:', err?.message);
      throw err;
    }
  };

  const updateTask = async (id, updatedFields) => {
    try {
      const updated = await taskService.updateTask(id, updatedFields);
      const normalized = normalizeTask(updated);
      setTasks((prev) => prev.map((t) => (t.id === id ? normalized : t)));
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const deleteTask = async (id) => {
    await taskService.deleteTask(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <TaskContext.Provider
      value={{
        tasks,
        loading,
        error,
        refreshTasks,
        addTask,
        updateTaskStatus,
        updateTask,
        deleteTask,
      }}
    >
      {children}
    </TaskContext.Provider>
  );
}

export const useTasks = () => {
  const context = useContext(TaskContext);
  if (!context) throw new Error('useTasks must be used within TaskProvider');
  return context;
};
