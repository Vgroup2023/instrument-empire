import { canAccess, type Principal } from '@/lib/auth/permissions';

export type DemoProvider = 'payments' | 'payroll' | 'capital' | 'benchmark';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** One line shown on the master dashboard tile. */
  description: string;
  /** Runs on sample data until this provider is switched to live in the environment. */
  demoProvider?: DemoProvider;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
  /** A page that stands on its own: shown as a plain link at the top of the menu, with no section header. */
  flat?: boolean;
}

// Single source of truth for the app's navigation. The desktop Sidebar, the
// mobile drawer and the master dashboard's tab grid all read this list, so a
// page added here shows up in all three and cannot be forgotten in one.
// scripts/check-nav.mjs fails CI if a dashboard page is missing from it.
// Order: the sections follow how the business runs, from the first look at the numbers through selling, delivering, billing customers,
// the books and the people, and end with the everyday workspace and administration. Inside a section the pages are listed
// alphabetically by label, so a page is easy to find. Keep new pages in alphabetical order.
export const navGroups: NavGroup[] = [
  {
    title: 'Overview',
    flat: true,
    items: [
      { href: '/dashboard', label: 'Overview', icon: '📊', description: 'Profitability, cash flow and balance sheet health.' },
    ],
  },
  {
    title: 'Sales & CRM',
    items: [
      { href: '/dashboard/calls', label: 'Calls', icon: '📞', description: 'Every call with customers and leads, who needs a call back, and calling from here.' },
      { href: '/dashboard/crm', label: 'CRM', icon: '🧲', description: 'Leads, deals and a live record of every call, email and meeting, with a pipeline board and sales dashboard.' },
      { href: '/dashboard/mail', label: 'Mail', icon: '✉️', description: 'Every email to and from customers and leads, in conversations you can read, reply to and keep on their history.' },
      { href: '/dashboard/quoting-rules', label: 'Quoting rules', icon: '⚙️', description: 'Pricing policy, material prices, routing rules and job history behind every quote.' },
      { href: '/dashboard/rfqs', label: 'RFQs to quotes', icon: '📥', description: 'Read incoming RFQs, cost them with your rules, flag stale inputs, approve before anything goes out.' },
      { href: '/dashboard/sales', label: 'Sales breakdown', icon: '📈', description: "What's driving revenue, by customer and by product." },
    ],
  },
  {
    title: 'Operations',
    items: [
      { href: '/dashboard/agents', label: 'AI agents', icon: '🤖', description: 'Six trade agents, their findings, and the restricted-party list.' },
      { href: '/dashboard/operations', label: 'Operations board', icon: '🧭', description: 'Every shipment by stage, with open work for each department.' },
      { href: '/dashboard/orders', label: 'Order desk', icon: '📬', description: 'Order intake, customer replies, processing and shipping, run by four agents.' },
      { href: '/dashboard/shipments', label: 'Shipments', icon: '🚢', description: 'Files, filings, documents, logistics and warehouse receipts.' },
    ],
  },
  {
    title: 'Customers & billing',
    items: [
      { href: '/dashboard/customers', label: 'Customers', icon: '👥', description: 'Everyone you bill, all in one place.' },
      { href: '/dashboard/estimates', label: 'Estimates', icon: '📝', description: 'Create, send, duplicate and schedule customer estimates.' },
      { href: '/dashboard/invoices', label: 'Invoices', icon: '🧾', description: 'Create, send, duplicate and schedule customer invoices.' },
      { href: '/dashboard/payments', label: 'Payment links & reminders', icon: '🔗', description: 'Get paid faster with payment links and overdue reminders.', demoProvider: 'payments' },
      { href: '/dashboard/products', label: 'Products & services', icon: '📦', description: 'What you sell, used on invoices, estimates and orders.' },
    ],
  },
  {
    title: 'Banking',
    items: [
      { href: '/dashboard/banking/checking', label: 'Business checking', icon: '🏦', description: 'Balance and recent activity for your operating account.' },
      { href: '/dashboard/banking/accounts', label: 'Connected accounts', icon: '🔌', description: 'Connect your company bank and credit card accounts, see balances, and bring transactions into the books.' },
      { href: '/dashboard/banking/insurance', label: 'Insurance', icon: '🛡️', description: 'Policies your company holds, what they cost, and when each one renews.' },
      { href: '/dashboard/banking/lending', label: 'Lending', icon: '🏷️', description: 'Loans and credit lines you owe: balance, rate and next payment.' },
      { href: '/dashboard/banking/payouts', label: 'Payouts', icon: '💸', description: 'Bill payments and transfers that have gone out of your accounts.' },
    ],
  },
  {
    title: 'Accounting',
    items: [
      { href: '/dashboard/ar-ap', label: 'A/R & A/P aging', icon: '⏱️', description: 'Who owes you money, and which bills are coming due.' },
      { href: '/dashboard/bookkeeping', label: 'AI bookkeeping', icon: '🧠', description: 'Statements read, matched and categorized for you to approve.' },
      { href: '/dashboard/anomalies', label: 'Anomaly detection', icon: '🚨', description: 'Duplicates, unusual amounts and unbalanced entries in your ledger.' },
      { href: '/dashboard/audit-log', label: 'Audit log', icon: '🕵️', description: 'What changed in the books, and when.' },
      { href: '/dashboard/bills', label: 'Bills', icon: '🧮', description: 'Enter, approve and pay vendor bills.' },
      { href: '/dashboard/accounts', label: 'Chart of accounts', icon: '📚', description: 'Your accounts and their balances.' },
      { href: '/dashboard/expenses', label: 'Expenses', icon: '💳', description: 'Record spending by category.' },
      { href: '/dashboard/flux-analysis', label: 'Flux analysis', icon: '📐', description: 'What changed between periods, line by line.' },
      { href: '/dashboard/journal-entries', label: 'Journal entries', icon: '📒', description: 'Post and review manual entries.' },
      { href: '/dashboard/capital', label: 'QuickBooks Capital', icon: '🏦', description: 'Your loans and how you compare to peer businesses.', demoProvider: 'capital' },
      { href: '/dashboard/reconciliation', label: 'Reconciliation', icon: '🧾', description: 'Match your books to the bank statement.' },
      { href: '/dashboard/tax', label: 'Tax filing', icon: '🏛️', description: 'Prepare personal and business income tax returns for the United States and Canada, one question at a time.' },
      { href: '/dashboard/transfers', label: 'Transfers', icon: '🔁', description: 'Move money between your accounts.' },
      { href: '/dashboard/vendors', label: 'Vendors', icon: '🏭', description: 'Everyone you owe money to.' },
    ],
  },
  {
    title: 'People & payroll',
    items: [
      { href: '/dashboard/pay-runs', label: 'Pay runs', icon: '💵', description: 'Pay employees with US payroll taxes worked out, pay stubs, and what you owe the IRS.' },
      { href: '/dashboard/payroll', label: 'Payroll', icon: '💼', description: 'Employee directory, hire status and base pay.', demoProvider: 'payroll' },
      { href: '/dashboard/pbj', label: 'Payroll Based Journal', icon: '🏥', description: 'The quarterly CMS staffing report for nursing homes, built from approved hours.' },
      { href: '/dashboard/schedule', label: 'Scheduling', icon: '🗓️', description: 'Plan the week: shifts, open shifts and conflicts.' },
      { href: '/dashboard/time', label: 'Time & attendance', icon: '⏰', description: 'Hours worked: staff clock in on their phone, you approve timesheets and time off.' },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { href: '/dashboard/chat', label: 'Chat', icon: '💬', description: 'Talk to your team: everyone, your department, a deal or one colleague, without leaving the work.' },
      { href: '/dashboard/files', label: 'Files', icon: '📁', description: 'Upload, open and download documents and photos from any device.' },
      { href: '/install', label: 'Install the app', icon: '⬇️', description: 'Add GloblexAI Office ERP to your desktop or phone.' },
      { href: '/dashboard/account', label: 'My account', icon: '🔑', description: 'Your name, role and password.' },
      { href: '/dashboard/inbox', label: 'Team inbox', icon: '📨', description: 'Work handed to you or your department, and work you handed to others, such as a won deal waiting for its invoice.' },
      { href: '/dashboard/guide', label: 'Training guide', icon: '📖', description: 'How to use every tab. Read it here or download the Word file.' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { href: '/dashboard/admin', label: 'Admin console', icon: '🧭', description: 'The super user view: people and roles, who can do what, every kind of record, and recent changes.' },
      { href: '/dashboard/audit-trail', label: 'Audit trail', icon: '🛡️', description: 'Who invited, changed, suspended or deleted what, and when. For owners and administrators.' },
      { href: '/dashboard/counsel', label: 'Counsel (AI lawyer)', icon: '⚖️', description: 'Legal research, contract review and drafting across business, trade, family and civil law.' },
      { href: '/dashboard/retention', label: 'Records & retention', icon: '🗄️', description: 'Keep records for 7 to 10 years, see where the data lives, and archive it to the cloud or your own computer.' },
      { href: '/dashboard/settings', label: 'Settings & connection', icon: '⚙️', description: 'Optional QuickBooks connection and provider status.' },
      { href: '/dashboard/team', label: 'Team & access', icon: '👥', description: 'Invite people, give each a role and departments, and see who can do what.' },
    ],
  },
];

export const allNavItems: NavItem[] = navGroups.flatMap((g) => g.items);

/** The menu a person gets: only the pages their role and departments allow. */
export function groupsFor(p: Principal | null): NavGroup[] {
  const who: Principal = p ?? { role: 'viewer', departments: [] };
  return navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => canAccess(who, i.href, 'GET')) }))
    .filter((g) => g.items.length > 0);
}
