// QSL brand tokens — the calibration-lab identity from the original design.
export const GOLD = "#F5A800";
export const COAL = "#161310";
export const PAPER = "#F7F5F0";
export const INK = "#26221C";
export const PASS = "#2E7D46";
export const FAIL = "#B03A2E";
export const WAIT = "#946B00";
export const LINE = "#DDD6C8";
export const MUTE = "#6B6355";

export const STRIPE = {
  backgroundImage: `repeating-linear-gradient(45deg, ${GOLD} 0 12px, ${COAL} 12px 24px)`,
};

export const STATUS = {
  PENDING_SUPERVISOR: { label: "CLIENT SUPERVISOR", color: WAIT },
  PENDING_MANAGER: { label: "CLIENT MANAGER", color: WAIT },
  PENDING_INTERNAL: { label: "QSL COUNTERSIGN", color: WAIT },
  PENDING_CLIENT: { label: "WITH CLIENT", color: WAIT },
  CLIENT_RETURNED: { label: "CLIENT RETURNED", color: FAIL },
  APPROVED: { label: "APPROVED", color: PASS },
  REJECTED: { label: "REJECTED", color: FAIL },
};

export const ROLE_LABEL = {
  TECHNICIAN: "Site Technician",
  ENGINEER: "QSL Engineer",
  SUPERVISOR: "Equipment User",
  SALES: "Sales",
  FOREMAN: "Foreman (Clocking only)",
  MANAGER: "Client/Manager",
  PROJECT_MANAGER: "Project Manager",
  OVERALL_PROJECT_MANAGER: "Overall Project Manager",
  TECHNICAL_MANAGER: "Technical Manager",
  PROCUREMENT_MANAGER: "Procurement Manager",
  CFO: "Chief Finance Officer",
  MANAGING_DIRECTOR: "Managing Director",
  ADMIN: "Administrator",
  CLIENT: "Client",
  HR: "HR / Training",
};
