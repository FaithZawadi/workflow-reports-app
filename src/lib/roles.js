// Central role groupings and access helpers, shared by API routes and UI so the
// rules stay in one place.
//
// A user may hold MORE THAN ONE role. Everywhere that used to take a single
// `role` string now accepts a user/claims object, a role string, or an array of
// roles — access is granted when ANY of the user's roles qualifies.

export const MANAGER_ROLES = ["MANAGER", "PROJECT_MANAGER", "TECHNICAL_MANAGER"];

// Every managerial role — the pool a form creator picks a FIRST APPROVER from
// (petty cash and material requisitions: a chosen manager checks the form before
// it goes to the CFO then the MD).
export const LINE_MANAGER_ROLES = ["MANAGER", "PROJECT_MANAGER", "OVERALL_PROJECT_MANAGER", "TECHNICAL_MANAGER", "PROCUREMENT_MANAGER"];

// Roles allowed to open the Users tab and manage staff.
export const USER_ADMIN_ROLES = ["ADMIN", ...MANAGER_ROLES];

// Everyone who may file a report (technicians, engineers, and now supervisors
// and managers who can also file any form type in addition to approving).
export const FILER_ROLES = [
  "TECHNICIAN",
  "ENGINEER",
  "SUPERVISOR",
  "MANAGER",
  "PROJECT_MANAGER",
  "TECHNICAL_MANAGER",
  "ADMIN",
];

// Roles allowed to create / edit maintenance schedules.
export const SCHEDULE_MANAGER_ROLES = [
  "ADMIN",
  "PROJECT_MANAGER",
  "TECHNICAL_MANAGER",
  "SUPERVISOR",
  "MANAGER",
];

// The staff roles a non-admin manager may create or edit (never admins or other
// managers).
export const MANAGER_ASSIGNABLE_ROLES = ["TECHNICIAN", "ENGINEER", "SUPERVISOR", "SALES", "FOREMAN"];

export const ALL_ROLES = [
  "TECHNICIAN",
  "ENGINEER",
  "SUPERVISOR",
  "SALES",
  "FOREMAN",
  "MANAGER",
  "PROJECT_MANAGER",
  "OVERALL_PROJECT_MANAGER",
  "TECHNICAL_MANAGER",
  "PROCUREMENT_MANAGER",
  "CFO",
  "MANAGING_DIRECTOR",
  "ADMIN",
  "CLIENT",
  "HR",
];

// Human Resources (and admins) record and review training feedback.
export const TRAINING_ROLES = ["HR", "ADMIN"];

// Only the Project Manager and Technical Manager prepare quotations and review
// calibration requests on the QSL side.
export const QUOTE_ROLES = ["PROJECT_MANAGER", "TECHNICAL_MANAGER"];

// Normalize whatever we're given (a claims/user object, a single role string, or
// an array of roles) into a de-duplicated array of role strings.
export function rolesOf(input) {
  if (!input) return [];
  if (typeof input === "string") return [input];
  if (Array.isArray(input)) return [...new Set(input.filter(Boolean))];
  const list = Array.isArray(input.roles) && input.roles.length ? input.roles : input.role ? [input.role] : [];
  return [...new Set(list.filter(Boolean))];
}

const intersects = (input, group) => rolesOf(input).some((r) => group.includes(r));

export const canManageUsers = (input) => intersects(input, USER_ADMIN_ROLES);
export const canFileReports = (input) => intersects(input, FILER_ROLES);
// Who may approve a technician-registered client, and who registers one outright
// (no approval needed).
export const CLIENT_APPROVER_ROLES = ["ADMIN", "MANAGER", "PROJECT_MANAGER", "TECHNICAL_MANAGER"];
export const canApproveClients = (input) => intersects(input, CLIENT_APPROVER_ROLES);

// Who may register a NEW client outright (auto-approved, no manager sign-off):
// every staff role EXCEPT a Technician — engineers, supervisors, managers, PM,
// TM, admins and quotation-creating Sales all register directly. Only a user who
// holds ONLY the Technician role must have their new clients approved (a
// technician who also holds any role below registers directly).
export const DIRECT_CLIENT_ROLES = [
  "ENGINEER",
  "SUPERVISOR",
  "MANAGER",
  "PROJECT_MANAGER",
  "TECHNICAL_MANAGER",
  "ADMIN",
  "SALES",
];
export const canRegisterClientsDirectly = (input) => intersects(input, DIRECT_CLIENT_ROLES);
export const canManageSchedulesRole = (input) => intersects(input, SCHEDULE_MANAGER_ROLES);

// CLIENT — a restricted portal login. A client contact files calibration
// requests and requests quotations, and sees only their own records.
export const isClient = (input) => rolesOf(input).includes("CLIENT");
// A user who ONLY holds the CLIENT role sees the restricted client portal (no
// staff tools). Someone who is also staff keeps the full app.
export const isClientOnly = (input) => {
  const roles = rolesOf(input);
  return roles.length > 0 && roles.every((r) => r === "CLIENT");
};

// Who prepares/reviews quotations and calibration requests on the QSL side.
export const canPrepareQuotes = (input) => intersects(input, QUOTE_ROLES);
// Who may open the Quotations / Calibration-requests area at all: the QSL
// preparers (PM/TM) and the clients (who see only their own). No other role.
// Roles that may raise & prepare their OWN quotations only (scoped to what they
// created): Site Technicians and Sales. PM/TM/admin see & prepare everything.
export const OWN_QUOTE_ROLES = ["TECHNICIAN", "SALES"];
export const canRaiseOwnQuotes = (input) => intersects(input, OWN_QUOTE_ROLES);

// A quotation prepared by a Technician / Sales user must be approved by a Project
// Manager / Technical Manager / Manager / Admin before it can be shared with the
// client. These roles may approve (and never need approval for their own quotes).
export const QUOTE_APPROVER_ROLES = ["ADMIN", "PROJECT_MANAGER", "TECHNICAL_MANAGER", "MANAGER"];
export const canApproveQuotes = (input) => intersects(input, QUOTE_APPROVER_ROLES);

// Attendance / clocking is run by a manager (a registered workflow user). Only
// these roles may open the clocking station, register workers, and see the
// attendance reports. The workers who clock in/out are NOT system users.
export const ATTENDANCE_MANAGER_ROLES = ["ADMIN", "MANAGER", "PROJECT_MANAGER", "OVERALL_PROJECT_MANAGER", "TECHNICAL_MANAGER", "MANAGING_DIRECTOR", "FOREMAN"];
export const canManageAttendance = (input) => intersects(input, ATTENDANCE_MANAGER_ROLES);

// Extra workers (paid a set wage per job, not by hours): a CHANGE to an extra
// worker's wage must be approved by the OVERALL Project Manager (not a site PM)
// before it takes effect. Admin is a backstop.
export const EXTRA_WAGE_APPROVER_ROLES = ["OVERALL_PROJECT_MANAGER", "ADMIN"];
export const canApproveExtraWage = (input) => intersects(input, EXTRA_WAGE_APPROVER_ROLES);

// FOREMAN — a clocking-only login. A foreman runs the clocking station (register
// & clock site workers) and nothing else; they are not staff. A user who holds
// ONLY the FOREMAN role is locked to /clock (see the app layout).
export const isForemanOnly = (input) => {
  const roles = rolesOf(input);
  return roles.length > 0 && roles.every((r) => r === "FOREMAN");
};

// A short shift (clock-out within the first quarter) is held until the Managing
// Director approves it. The MD (and admin as backstop) can approve or reject.
export const RECLOCK_APPROVER_ROLES = ["MANAGING_DIRECTOR", "ADMIN"];
export const canApproveShift = (input) => intersects(input, RECLOCK_APPROVER_ROLES);

// Single-office executive roles: exactly one active person may hold each at a
// time. Assigning one to a new user reassigns it away from the current holder.
// Only an admin may assign these (they are outside the manager-assignable set).
export const SINGLETON_ROLES = ["CFO", "MANAGING_DIRECTOR"];
export const isSingletonRole = (r) => SINGLETON_ROLES.includes(r);

// Invoicing is run by managers / admins (raise, issue, mark paid).
export const INVOICE_ROLES = ["ADMIN", "MANAGER", "PROJECT_MANAGER", "TECHNICAL_MANAGER", "CFO", "MANAGING_DIRECTOR"];
export const canSeeInvoices = (input) => intersects(input, INVOICE_ROLES);

// Invoice approval chain: a DRAFT invoice is approved by the Chief Finance
// Officer, then the Managing Director, before it can be issued to the client.
// After MD approval a responsible person may optionally be assigned. Admin is a
// backstop on each stage.
export const INVOICE_CFO_ROLES = ["CFO", "ADMIN"];
export const INVOICE_MD_ROLES = ["MANAGING_DIRECTOR", "ADMIN"];
export const INVOICE_STAGE_ROLES = {
  PENDING_CFO: INVOICE_CFO_ROLES,
  PENDING_MD: INVOICE_MD_ROLES,
};
export const canApproveInvoiceStage = (status, input) => {
  const roles = INVOICE_STAGE_ROLES[status];
  return roles ? intersects(input, roles) : false;
};

// Local Purchase Orders are raised by managers, the CFO and the Managing
// Director — never technicians (who raise purchase requests instead) — and
// approved up a three-stage chain: Overall Project Manager -> Procurement
// Manager -> Managing Director. (The status values PENDING_TM/PENDING_CFO are
// kept for in-flight orders, but the ROLE that acts on each stage is now as
// below — only these managerial roles see Approve/Decline, never field staff.)
export const LPO_CREATE_ROLES = ["SALES", "MANAGER", "PROJECT_MANAGER", "OVERALL_PROJECT_MANAGER", "TECHNICAL_MANAGER", "PROCUREMENT_MANAGER", "CFO", "MANAGING_DIRECTOR", "ADMIN"];
// Stage 1 — Overall Project Manager. Stage 2 (status PENDING_CFO) — Procurement
// Manager. Stage 3 — Managing Director. LPO_TM_ROLES is legacy and unused.
export const LPO_PROC_ROLES = ["OVERALL_PROJECT_MANAGER", "ADMIN"]; // stage 1
export const LPO_TM_ROLES = ["TECHNICAL_MANAGER", "ADMIN"];
export const LPO_CFO_ROLES = ["PROCUREMENT_MANAGER", "ADMIN"]; // stage 2 (status PENDING_CFO)
export const LPO_MD_ROLES = ["MANAGING_DIRECTOR", "ADMIN"]; // stage 3
// Anyone who can create or approve an LPO can open the LPO list.
export const LPO_ROLES = [...new Set([...LPO_CREATE_ROLES, ...LPO_PROC_ROLES, ...LPO_CFO_ROLES, ...LPO_MD_ROLES])];
export const canSeeLpos = (input) => intersects(input, LPO_ROLES);
export const canCreateLpos = (input) => intersects(input, LPO_CREATE_ROLES);
// Who may edit a purchase order's details (supplier, where/how to pay, line
// items) depends on the stage. BEFORE submission (while it is still a draft) the
// project managers and sales may also edit it — typically whoever raised it.
// ONCE SUBMITTED into the approval chain, only the Procurement Manager, CFO and
// Managing Director (with Admin as a backstop) may correct it.
export const LPO_EDIT_SUBMITTED_ROLES = ["PROCUREMENT_MANAGER", "CFO", "MANAGING_DIRECTOR", "ADMIN"];
export const LPO_EDIT_DRAFT_ROLES = [...new Set(["PROJECT_MANAGER", "OVERALL_PROJECT_MANAGER", "SALES", ...LPO_EDIT_SUBMITTED_ROLES])];
// Statuses that count as "before submission" (still editable by the wider set).
export const LPO_PRE_SUBMIT_STATUSES = ["DRAFT", "PENDING"];
export const canEditLpo = (status, input) =>
  intersects(input, LPO_PRE_SUBMIT_STATUSES.includes(status) ? LPO_EDIT_DRAFT_ROLES : LPO_EDIT_SUBMITTED_ROLES);
// Legacy alias kept for any older import.
export const LPO_EDIT_ROLES = LPO_EDIT_SUBMITTED_ROLES;

// Technician-raised purchase requests / MRFs are checked FIRST by a specific
// Technical Manager the technician selects (status PENDING_TM), before the normal
// chain. The selector is populated from these roles; the actual approval is gated
// on the ONE chosen person (see canTechApprovePr), not the role.
export const PR_TECH_MANAGER_ROLES = ["TECHNICAL_MANAGER"];
export const canBePrTechManager = (input) => intersects(input, PR_TECH_MANAGER_ROLES);
// Purchase requests AND material requisitions: EVERY form (whoever raises it) is
// checked first by a manager the requester picks from all managerial roles, then
// its normal chain continues (PR: Overall PM -> Procurement -> MD; MRF: CFO -> MD).
export const canBeFirstApprover = (input) => intersects(input, LINE_MANAGER_ROLES);
// May this user act on THIS request's Technical-Manager stage? Only the exact TM
// the technician selected, or an admin as a backstop.
export const canTechApprovePr = (request, userId, input) =>
  rolesOf(input).includes("ADMIN") || !!(request && request.technicalManagerId && userId && request.technicalManagerId === userId);

// The pending status each approval role acts on, and whether a user may act on
// the order's current stage. The PENDING_TM status value is retained for in-flight
// orders but is now the Procurement Manager's stage.
export const LPO_STAGE_ROLES = {
  PENDING_TM: LPO_PROC_ROLES,
  PENDING_CFO: LPO_CFO_ROLES,
  PENDING_MD: LPO_MD_ROLES,
};
export const canApproveLpoStage = (status, input) => {
  const roles = LPO_STAGE_ROLES[status];
  return roles ? intersects(input, roles) : false;
};

// Purchase requests: any staffer (technicians included) may RAISE one. They are
// approved up a three-stage chain: Overall Project Manager -> Procurement Manager
// -> Managing Director. Only those three managerial roles (and admin as a
// backstop) see Approve/Decline — never field staff. An approved request can then
// be raised as an LPO. The status values PENDING_HOD/PENDING_CFO are kept for
// in-flight requests; the ROLE acting on each stage is now as below.
export const PR_CREATE_ROLES = ["TECHNICIAN", "ENGINEER", "SUPERVISOR", "SALES", "MANAGER", "PROJECT_MANAGER", "OVERALL_PROJECT_MANAGER", "TECHNICAL_MANAGER", "PROCUREMENT_MANAGER", "CFO", "MANAGING_DIRECTOR", "ADMIN"];
// Stage roles. The legacy single-stage "PENDING" is treated as the first stage.
export const PR_HOD_ROLES = ["OVERALL_PROJECT_MANAGER", "ADMIN"]; // stage 1: Overall Project Manager
export const PR_PR_CFO_ROLES = ["PROCUREMENT_MANAGER", "ADMIN"];  // stage 2 (status PENDING_CFO): Procurement Manager
export const PR_PR_MD_ROLES = ["MANAGING_DIRECTOR", "ADMIN"];     // stage 3: Managing Director
export const PR_STAGE_ROLES = {
  PENDING: PR_HOD_ROLES, // legacy rows awaiting their first review
  PENDING_HOD: PR_HOD_ROLES,
  PENDING_CFO: PR_PR_CFO_ROLES,
  PENDING_MD: PR_PR_MD_ROLES,
};
export const canApprovePrStage = (status, input) => {
  const roles = PR_STAGE_ROLES[status];
  return roles ? intersects(input, roles) : false;
};

// MRFs (material requisitions) are the SAME record type as purchase requests
// (docType "MRF"), but follow a different chain: Chief Finance Officer -> Managing
// Director, with an optional responsible-person assignment after MD. The status
// values are shared; the role acting on each stage differs by docType.
export const MRF_CFO_ROLES = ["CFO", "ADMIN"];
export const MRF_MD_ROLES = ["MANAGING_DIRECTOR", "ADMIN"];
export const MRF_STAGE_ROLES = {
  PENDING: MRF_CFO_ROLES,
  PENDING_HOD: MRF_CFO_ROLES, // legacy rows — treated as the CFO stage
  PENDING_CFO: MRF_CFO_ROLES,
  PENDING_MD: MRF_MD_ROLES,
};
// The approver roles for a document type ("PR" | "MRF") at a given stage.
export const docStageRoles = (docType, status) => (docType === "MRF" ? MRF_STAGE_ROLES : PR_STAGE_ROLES)[status];
export const canApproveDocStage = (docType, status, input) => {
  const roles = docStageRoles(docType, status);
  return roles ? intersects(input, roles) : false;
};

// The approval chains can open the review queue and see all requests/MRFs. The
// CFO is included so they can review MRFs (approval itself is gated per stage).
export const PR_REVIEW_ROLES = ["OVERALL_PROJECT_MANAGER", "PROCUREMENT_MANAGER", "CFO", "MANAGING_DIRECTOR", "ADMIN"];
export const canSeePurchaseRequests = (input) => intersects(input, PR_CREATE_ROLES);
export const canCreatePurchaseRequests = (input) => intersects(input, PR_CREATE_ROLES);
export const canReviewPurchaseRequests = (input) => intersects(input, PR_REVIEW_ROLES);

// Petty cash forms (voucher + advance): raised by most staff, then signed off
// through a workflow — Prepared (creator) -> Checked -> CFO -> MD (Authorised).
export const PETTY_CREATE_ROLES = ["TECHNICIAN", "ENGINEER", "SUPERVISOR", "SALES", "MANAGER", "PROJECT_MANAGER", "OVERALL_PROJECT_MANAGER", "TECHNICAL_MANAGER", "PROCUREMENT_MANAGER", "CFO", "MANAGING_DIRECTOR", "ADMIN"];
// The line-manager roles a creator may pick as the person who performs the first
// "Checked" sign-off. This is the pool the selector is populated from; the actual
// check is gated on the ONE chosen person (see canCheckPettyCash), not the role.
export const PETTY_LINE_MANAGER_ROLES = LINE_MANAGER_ROLES;
export const PETTY_CHECK_ROLES = PETTY_LINE_MANAGER_ROLES;
export const PETTY_CFO_ROLES = ["CFO", "ADMIN"];
export const PETTY_MD_ROLES = ["MANAGING_DIRECTOR", "ADMIN"];
// Who may act on each LATER stage by role. The first stage (PENDING_CHECK) is NOT
// role-based — it is the specific line manager the creator selected (plus admin).
export const PETTY_STAGE_ROLES = {
  PENDING_CFO: PETTY_CFO_ROLES, // Chief Finance Officer approves
  PENDING_MD: PETTY_MD_ROLES,   // Managing Director authorises
};
export const PETTY_REVIEW_ROLES = [...new Set([...PETTY_CHECK_ROLES, ...PETTY_CFO_ROLES, ...PETTY_MD_ROLES])];
export const canSeePettyCash = (input) => intersects(input, PETTY_CREATE_ROLES);
export const canCreatePettyCash = (input) => intersects(input, PETTY_CREATE_ROLES);
export const canReviewPettyCash = (input) => intersects(input, PETTY_REVIEW_ROLES);
// May this user be picked as a form's checking line manager?
export const canBePettyChecker = (input) => intersects(input, PETTY_LINE_MANAGER_ROLES);
// May this user perform the "Checked" sign-off on THIS form? Only the exact line
// manager the creator selected, or an admin as a backstop.
export const canCheckPettyCash = (form, userId, input) =>
  rolesOf(input).includes("ADMIN") || !!(form && form.checkerId && userId && form.checkerId === userId);
export const canApprovePettyStage = (status, input) => {
  const roles = PETTY_STAGE_ROLES[status];
  return roles ? intersects(input, roles) : false;
};

// PM/TM/admin see & prepare all quotations; supervisors get a scoped read view;
// Technicians & Sales see only their own; clients raise requests.
export const canSeeQuotations = (input) =>
  intersects(input, [...QUOTE_ROLES, "ADMIN", "SUPERVISOR", ...OWN_QUOTE_ROLES]) || isClient(input);

export const isTechnician = (input) => rolesOf(input).includes("TECHNICIAN");

// Roles allowed to create/assign tasks and register projects.
export const TASK_MANAGER_ROLES = SCHEDULE_MANAGER_ROLES;
export const canManageTasks = (input) => intersects(input, TASK_MANAGER_ROLES);

// HR (and admins) record and review training feedback.
export const canManageTraining = (input) => intersects(input, TRAINING_ROLES);

// Who may register weighbridges: administrators and Equipment Users (supervisors).
export const WEIGHBRIDGE_MANAGER_ROLES = ["ADMIN", "SUPERVISOR"];
export const canManageWeighbridges = (input) => intersects(input, WEIGHBRIDGE_MANAGER_ROLES);

// Equipment Users get a READ-ONLY view of quotations & calibration requests, but
// scoped to the clients of the weighbridges assigned to them (see rbac.js).
export const isSupervisor = (input) => rolesOf(input).includes("SUPERVISOR");

// Managers/admins own the projects, contracts and customer-feedback areas
// (Equipment Users and field staff do not).
export const canManageProjects = (input) => intersects(input, ["ADMIN", ...MANAGER_ROLES]);

// Who may generate the segmented management report (admin + the oversight/manager
// and Equipment-User roles). Field staff and clients don't get it.
export const REPORT_GENERATOR_ROLES = ["ADMIN", "PROJECT_MANAGER", "TECHNICAL_MANAGER", "MANAGER", "SUPERVISOR"];
export const canGenerateReports = (input) => intersects(input, REPORT_GENERATOR_ROLES);

// Which target roles an actor may assign when creating/editing a user.
export function assignableRoles(actor) {
  const roles = rolesOf(actor);
  if (roles.includes("ADMIN")) return ALL_ROLES;
  if (roles.some((r) => MANAGER_ROLES.includes(r))) return MANAGER_ASSIGNABLE_ROLES;
  return [];
}

// Whether an actor may create/edit/deactivate a user who holds `target` role(s).
// A manager may only touch a user whose roles are ALL within the roles a manager
// is allowed to assign (so they can't manage admins or other managers).
export function canActOnUserRole(actor, target) {
  const roles = rolesOf(actor);
  const targets = rolesOf(target);
  if (roles.includes("ADMIN")) return true;
  if (roles.some((r) => MANAGER_ROLES.includes(r)))
    return targets.length > 0 && targets.every((t) => MANAGER_ASSIGNABLE_ROLES.includes(t));
  return false;
}
