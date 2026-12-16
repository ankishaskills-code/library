/** Permission catalogue — shared by server (enforcement) and client (UI hints only). */
export const PERMISSIONS = {
  "dashboard.view": "View dashboard",
  "students.basic": "View basic student info",
  "students.view": "View full student profiles",
  "students.manage": "Create / edit students",
  "memberships.manage": "Assign & renew memberships",
  "plans.manage": "Manage membership plans",
  "attendance.scan": "Scan QR / record entry & exit",
  "attendance.view": "View attendance records",
  "attendance.correct": "Correct attendance (audited)",
  "fees.view": "View fees & payments",
  "fees.collect": "Record payments & print receipts",
  "fees.manage": "Create charges, discounts, waivers",
  "fees.refund": "Issue refunds",
  "seats.view": "View seat map",
  "seats.manage": "Manage & allocate seats",
  "books.view": "View books & resources",
  "books.manage": "Manage books, newspapers, magazines",
  "books.issue": "Issue / return books",
  "notices.manage": "Manage notice board & announcements",
  "notifications.manage": "Manage templates & send notifications",
  "engagement.manage": "Feedback, complaints, study material, exam calendar",
  "operations.manage": "Expenses, maintenance, holidays, visitors",
  "reports.view": "View operational reports",
  "reports.finance": "View financial reports",
  "staff.manage": "Manage staff & roles",
  "settings.manage": "Library settings & branding",
  "branches.manage": "Manage branches",
  "audit.view": "View audit logs",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const DEFAULT_ROLES: { key: string; name: string; permissions: Permission[] }[] = [
  { key: "owner", name: "Owner", permissions: ALL_PERMISSIONS },
  {
    key: "manager", name: "Manager",
    permissions: ALL_PERMISSIONS.filter((p) => !["staff.manage", "settings.manage", "branches.manage", "fees.refund"].includes(p)),
  },
  {
    key: "receptionist", name: "Receptionist",
    permissions: ["dashboard.view", "students.basic", "students.view", "students.manage", "memberships.manage", "attendance.scan",
      "attendance.view", "fees.view", "fees.collect", "seats.view", "books.view", "notices.manage", "operations.manage"],
  },
  { key: "attendance_operator", name: "Attendance Operator", permissions: ["attendance.scan", "students.basic"] },
  {
    key: "accountant", name: "Accountant",
    permissions: ["dashboard.view", "students.basic", "fees.view", "fees.collect", "fees.manage", "reports.view", "reports.finance", "operations.manage"],
  },
  { key: "librarian", name: "Librarian", permissions: ["students.basic", "books.view", "books.manage", "books.issue"] },
];
