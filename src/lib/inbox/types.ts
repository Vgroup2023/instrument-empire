// Pure types and labels for the unified inbox, so the browser can use them without pulling in the database.

export type InboxKind = 'task' | 'crm-task' | 'message' | 'draft' | 'finding' | 'quote';

export interface InboxItem {
  /** Unique across kinds, for React keys. */
  key: string;
  kind: InboxKind;
  /** The record's own id, used to tick it off. */
  id: string;
  title: string;
  detail: string | null;
  from: string;
  href: string;
  at: string;
  due: string | null;
  urgent: boolean;
  /** Past its due date when the list was made. */
  overdue: boolean;
  /** Whether it can be ticked off from here. */
  canComplete: boolean;
}

export const KIND_LABEL: Record<InboxKind, string> = {
  task: 'Task',
  'crm-task': 'CRM task',
  message: 'Message to answer',
  draft: 'Draft to approve',
  finding: 'Agent finding',
  quote: 'Quote to review',
};
