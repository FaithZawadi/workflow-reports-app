import { prisma } from "./db";
import { sendMail, approvalRequestEmail, decisionEmail, reviewRequestEmail } from "./email";
import { createApprovalLinks } from "./approvalToken";
import { recordAudit } from "./audit";
import { notifyEmails, notifyUsers, oversight, reportManagers } from "./notify";

// Apply an approve/reject decision to a report at a given stage. Shared by the
// in-app decision route (a signed-in reviewer) and the one-click email approval
// route (token-authenticated, no session). `actor` = { name, sub?, role? }.
//
// Client-first chain: the CLIENT supervisor reviews (SUPERVISOR), then the CLIENT
// manager approves (MANAGER), then a QSL manager countersigns (INTERNAL) to
// finalise. A rejection at any stage returns the report to the author.
export async function applyDecision({ report, stage, decision, comment, actor }) {
  const approve = decision === "approve";
  let nextStatus;
  let action;
  if (stage === "SUPERVISOR") {
    nextStatus = approve ? "PENDING_MANAGER" : "REJECTED";
    action = approve ? "Client supervisor approved" : "Client supervisor rejected";
  } else if (stage === "MANAGER") {
    nextStatus = approve ? "PENDING_INTERNAL" : "REJECTED";
    action = approve ? "Client manager approved" : "Client manager rejected";
  } else {
    // INTERNAL — QSL countersign finalises the report.
    nextStatus = approve ? "APPROVED" : "REJECTED";
    action = approve ? "QSL countersigned" : "QSL rejected";
  }

  const updated = await prisma.report.update({
    where: { serial: report.serial },
    data: {
      status: nextStatus,
      trailEvents: {
        create: [{ action, byName: actor.name, byUserId: actor.sub || null, comment: comment || null }],
      },
    },
  });

  await recordAudit({
    actor: { sub: actor.sub || null, name: actor.name, role: actor.role || null },
    action: decision === "approve" ? "APPROVE" : "REJECT",
    entity: "REPORT",
    entityId: report.serial,
    summary: `${action} ${report.serial}${comment ? ` — "${comment}"` : ""}${actor.sub ? "" : " (via email link)"}`,
  });

  // Notifications (best-effort) — email + in-app.
  let mail = { sent: false, reason: "no notification needed" };
  if (stage === "SUPERVISOR" && approve) {
    // Client supervisor approved → send to the CLIENT manager for approval, with
    // their own secure review link (preview + approve/reject with comment).
    const links = await createApprovalLinks(updated, "MANAGER", updated.managerEmail);
    mail = await sendMail({ ...reviewRequestEmail(updated, links), to: updated.managerEmail });
    await notifyEmails([updated.managerEmail], {
      type: "APPROVAL",
      title: `Approval needed · ${updated.serial}`,
      body: `${updated.templateName} — client supervisor reviewed by ${actor.name}`,
      link: `/reports/${updated.serial}`,
    });
  } else if (stage === "MANAGER" && approve) {
    // Client approved → QSL manager countersign. Notify the QSL oversight team
    // in-app (they sign in to countersign) and email them a heads-up.
    const ov = await oversight();
    await notifyUsers(ov.ids, {
      type: "APPROVAL",
      title: `Countersign needed · ${updated.serial}`,
      body: `${updated.clientName} approved ${updated.templateName} — awaiting QSL countersign`,
      link: `/reports/${updated.serial}`,
    });
    const to = (ov.emails || []).filter(Boolean);
    if (to.length) {
      const review = `/reports/${updated.serial}`;
      mail = await sendMail({
        ...approvalRequestEmail(updated, `${updated.clientName} (client)`, { review, open: review, approve: review, reject: review }),
        to: to.join(", "),
      });
    }
  } else {
    const full = await prisma.report.findUnique({
      where: { serial: report.serial },
      include: { author: true },
    });
    if (full?.author?.email) {
      const word = decision === "approve" ? "APPROVED" : "REJECTED";
      mail = await sendMail(decisionEmail(updated, full.author.email, word, actor.name, comment));
      if (full.authorId)
        await notifyUsers([full.authorId], {
          type: "DECISION",
          title: `${word === "APPROVED" ? "Approved" : "Returned"} · ${updated.serial}`,
          body: `${word === "APPROVED" ? "Fully approved" : "Rejected"} by ${actor.name}${comment ? ` — "${comment}"` : ""}`,
          link: `/reports/${updated.serial}`,
        });
    }

    // A fully approved report is shared with the reporting managers (PM / TM /
    // Manager) so they see the completed, client-approved work — in-app + email.
    if (nextStatus === "APPROVED") {
      try {
        const mgrs = await reportManagers();
        const toExclude = new Set([actor.sub, full?.authorId].filter(Boolean));
        const ids = mgrs.ids.filter((id) => !toExclude.has(id));
        if (ids.length)
          await notifyUsers(ids, {
            type: "DECISION",
            title: `Report approved · ${updated.serial}`,
            body: `${updated.templateName} — ${updated.clientName}${updated.site ? " - " + updated.site : ""} is fully approved.`,
            link: `/reports/${updated.serial}`,
          });
        const emails = (mgrs.emails || []).filter(Boolean);
        if (emails.length)
          await sendMail(decisionEmail(updated, emails.join(", "), "APPROVED", actor.name, comment));
      } catch {
        /* best-effort */
      }
    }
  }

  return { status: nextStatus, emailSent: mail.sent, action };
}
