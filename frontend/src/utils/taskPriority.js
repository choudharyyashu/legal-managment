/** Priorities shown as urgent. 'Urgent' comes from workflow rules, the others from the task form. */
export const isHighPriority = (priority) => ['Critical', 'Urgent', 'High'].includes(priority);
