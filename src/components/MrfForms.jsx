"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { COAL, GOLD, INK, MUTE, PASS, FAIL, WAIT } from "@/lib/theme";
import PdfPreview from "./PdfPreview";

// The Material Requisition Form (QSL-A2) is the printable form of a purchase
// requisition. This page is a form-first home for it: raise a requisition on the
// QSL-A2 layout, then open or print its MRF. The records are the same purchase
// requests, shown here as forms.
const STATUS_CHIP = {
  DRAFT: { label: "Draft", bg: "#eceae6", color: "#5b5750" },
  PENDING_TM: { label: "Awaiting Tech Manager", bg: "#fff3d6", color: "#8a6d00" },
  PENDING: { label: "Awaiting CFO", bg: "#fdebd3", color: "#9a5a12" },
  PENDING_HOD: { label: "Awaiting CFO", bg: "#fdebd3", color: "#9a5a12" },
  PENDING_CFO: { label: "Awaiting CFO", bg: "#fdebd3", color: "#9a5a12" },
  PENDING_MD: { label: "Awaiting MD", bg: "#fde3d3", color: "#9a3b12" },
  APPROVED: { label: "Approved", bg: "#eaf4ee", color: PASS },
  DECLINED: { label: "Declined", bg: "#fdecec", color: "#C62828" },
  CONVERTED: { label: "Raised as LPO", bg: "#e7effb", color: "#2a5aa0" },
  CANCELLED: { label: "Cancelled", bg: COAL, color: GOLD },
};
// MRF two-stage approval: Chief Finance Officer -> Managing Director. Roles that
// act per stage (the first stage is CFO; legacy PENDING/PENDING_HOD = CFO stage).
const PR_STAGE_ROLES = {
  PENDING: ["CFO", "ADMIN"],
  PENDING_HOD: ["CFO", "ADMIN"],
  PENDING_CFO: ["CFO", "ADMIN"],
  PENDING_MD: ["MANAGING_DIRECTOR", "ADMIN"],
};
const STAGE_NAME = { PENDING: "CFO", PENDING_HOD: "CFO", PENDING_CFO: "CFO", PENDING_MD: "MD" };
const money = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emptyItem = () => ({ description: "", qty: 1, unit: "EA", estUnitPrice: "" });
const PAY_MODES = ["", "Cash", "Cheque", "Bank transfer", "M-Pesa", "Credit / on account"];
const lab = { fontSize: 11, fontWeight: 700, color: MUTE, textTransform: "uppercase", letterSpacing: ".03em", marginBottom: 3, display: "block" };

export default function MrfForms({ profile }) {
  const myRoles = (profile?.roles && profile.roles.length ? profile.roles : [profile?.role]).filter(Boolean);
  const isAdmin = myRoles.includes("ADMIN");
  const myId = profile?.id;
  const isPendingStage = (s) => !!PR_STAGE_ROLES[s] || s === "PENDING_TM";
  const canApproveStage = (pr) => (PR_STAGE_ROLES[pr.status] || []).some((r) => myRoles.includes(r));
  // The first "Technical Manager" check belongs to the ONE TM the technician
  // selected (admin is a backstop) — not a role-based stage.
  const canTechCheck = (pr) => pr.status === "PENDING_TM" && ((pr.technicalManagerId && pr.technicalManagerId === myId) || isAdmin);
  const [requests, setRequests] = useState(null);
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null); // request id whose form header is being edited
  const [preview, setPreview] = useState(null); // request whose MRF PDF is being previewed

  const load = async () => {
    setErr("");
    const params = new URLSearchParams();
    params.set("docType", "MRF"); // this screen is material requisitions only
    if (status !== "all") params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    const res = await fetch(`/api/purchase-requests?${params.toString()}`);
    const d = await res.json();
    if (!res.ok) return setErr(d.error || "Could not load forms.");
    setRequests(d.requests || []);
  };

  const submitDraft = async (pr) => {
    setErr("");
    const res = await fetch(`/api/purchase-requests/${pr.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "submit" }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(d.error || "Could not submit the draft.");
    load();
  };

  // Approve the current stage, or decline with a reason.
  const review = async (pr, action) => {
    let comment;
    if (action === "decline") {
      comment = typeof window !== "undefined" ? window.prompt("Reason for declining this requisition:") : "";
      if (comment == null || !comment.trim()) return;
    }
    setErr("");
    const res = await fetch(`/api/purchase-requests/${pr.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, comment }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(d.error || "Could not update the requisition.");
    load();
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [status]);

  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", padding: "8px 2px 40px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <div>
          <h1 className="h1" style={{ margin: 0 }}>Material requisition forms</h1>
          <div className="muted" style={{ fontSize: 13 }}>Raise a requisition on the QSL-A2 form, then open or print its MRF. A manager reviews it and can raise an LPO from an approved one.</div>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)} style={{ fontWeight: 800 }}>+ New MRF</button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input className="input" placeholder="Search serial, project, requester…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} style={{ flex: "1 1 240px" }} />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 160 }}>
          <option value="all">All statuses</option>
          <option value="DRAFT">Drafts</option>
          <option value="PENDING_TM">Awaiting Tech Manager</option>
          <option value="PENDING_CFO">Awaiting CFO</option>
          <option value="PENDING_MD">Awaiting MD</option>
          <option value="APPROVED">Approved</option>
          <option value="CONVERTED">Raised as LPO</option>
          <option value="DECLINED">Declined</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {err && <div className="err" style={{ marginBottom: 10 }}>{err}</div>}

      {requests === null ? (
        <div className="muted">Loading…</div>
      ) : requests.length === 0 ? (
        <div className="card" style={{ padding: 20, textAlign: "center", color: MUTE }}>No requisition forms yet. Tap “+ New MRF” to raise one.</div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
              <thead>
                <tr style={{ background: COAL, color: "#fff", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em" }}>
                  {["Serial", "Project / store", "Items", "Est. total", "Status", ""].map((h, i) => (
                    <th key={i} style={{ textAlign: i === 3 ? "right" : "left", padding: "8px 10px", fontWeight: 800 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {requests.map((pr) => {
                  const chip = STATUS_CHIP[pr.status] || { label: pr.status, bg: "#eee", color: INK };
                  const n = Array.isArray(pr.items) ? pr.items.length : 0;
                  return (
                    <Fragment key={pr.id}>
                      <tr style={{ borderTop: "1px solid #eae4d6", fontSize: 13.5 }}>
                        <td style={{ padding: "8px 10px", fontFamily: "var(--mono)", fontWeight: 700 }}>{pr.number}</td>
                        <td style={{ padding: "8px 10px" }}>
                          <div style={{ fontWeight: 700, color: INK }}>{pr.projectName || pr.title || "—"}</div>
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            {[pr.projectNumber ? `No. ${pr.projectNumber}` : null, pr.storeName ? `Store: ${pr.storeName}` : null, `by ${pr.requestedByName}`].filter(Boolean).join(" · ")}
                          </div>
                          {pr.technicalManagerName ? <div className="muted" style={{ fontSize: 11.5 }}>TM check: {pr.technicalManagerName}</div> : null}
                          {(pr.paymentMode || pr.payeeName || pr.paymentTerms || pr.paymentAccount) && (
                            <div style={{ fontSize: 11.5, color: "#2d6a40", marginTop: 1 }}>
                              💳 {[pr.paymentMode, pr.paymentTerms, pr.payeeName, pr.paymentAccount].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "8px 10px", color: MUTE }}>{n} item{n === 1 ? "" : "s"}</td>
                        <td style={{ padding: "8px 10px", textAlign: "right", fontFamily: "var(--mono)", fontWeight: 700 }}>{pr.estTotal ? `${pr.currency} ${money(pr.estTotal)}` : "—"}</td>
                        <td style={{ padding: "8px 10px" }}>
                          <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: chip.bg, color: chip.color }}>{chip.label}</span>
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                            <button className="btn btn-primary" onClick={() => setPreview(pr)} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap" }}>👁 Preview</button>
                            <a className="btn" href={`/api/purchase-requests/${pr.id}/mrf?download=1`} style={{ fontSize: 12, padding: "6px 12px", textDecoration: "none", whiteSpace: "nowrap" }}>⬇ Download</a>
                            {((pr.requestedById === myId && (pr.status === "PENDING" || pr.status === "DRAFT")) || isAdmin) && (
                              <button className="btn" onClick={() => setEditing(editing === pr.id ? null : pr.id)} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap" }}>{editing === pr.id ? "✕ Close" : "✎ Edit form"}</button>
                            )}
                            {pr.status === "DRAFT" && (pr.requestedById === myId || isAdmin) && (
                              <button className="btn btn-primary" onClick={() => submitDraft(pr)} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap" }}>➤ Submit</button>
                            )}
                            {canTechCheck(pr) && (
                              <>
                                <button className="btn" onClick={() => review(pr, "approve")} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap", color: PASS }}>✓ Approve (Tech Manager)</button>
                                <button className="btn" onClick={() => review(pr, "decline")} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap", color: FAIL }}>✕ Decline</button>
                              </>
                            )}
                            {isPendingStage(pr.status) && canApproveStage(pr) && (
                              <>
                                <button className="btn" onClick={() => review(pr, "approve")} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap", color: PASS }}>✓ Approve ({STAGE_NAME[pr.status]})</button>
                                <button className="btn" onClick={() => review(pr, "decline")} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap", color: FAIL }}>✕ Decline</button>
                              </>
                            )}
                            {pr.status === "APPROVED" && (myRoles.includes("MANAGING_DIRECTOR") || isAdmin) && (
                              <button className="btn" onClick={async () => {
                                const name = typeof window !== "undefined" ? window.prompt("Assign to (responsible person) — leave blank to clear:", pr.assignedToName || "") : "";
                                if (name === null) return;
                                const res = await fetch(`/api/purchase-requests/${pr.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "assign", assignedToName: name }) });
                                if (res.ok) load(); else { const d = await res.json().catch(() => ({})); setErr(d.error || "Could not assign."); }
                              }} style={{ fontSize: 12, padding: "6px 12px", whiteSpace: "nowrap" }}>{pr.assignedToName ? `Assigned: ${pr.assignedToName}` : "Assign"}</button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {editing === pr.id && (
                        <tr>
                          <td colSpan={6} style={{ padding: 0, background: "#faf7f0" }}>
                            <FormHeaderEditor pr={pr} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {creating && <MrfCreateForm profile={profile} preparedBy={profile?.name} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />}
      {preview && <PdfPreview url={`/api/purchase-requests/${preview.id}/mrf`} downloadUrl={`/api/purchase-requests/${preview.id}/mrf?download=1`} title={`${preview.number} · Material Requisition Form`} onClose={() => setPreview(null)} />}
    </div>
  );
}

// Inline editor for the QSL-A2 header fields (project / store / checked-by).
function FormHeaderEditor({ pr, onClose, onSaved }) {
  const [projectName, setProjectName] = useState(pr.projectName || "");
  const [projectNumber, setProjectNumber] = useState(pr.projectNumber || "");
  const [storeName, setStoreName] = useState(pr.storeName || "");
  const [checkedByName, setCheckedByName] = useState(pr.checkedByName || "");
  const [paymentMode, setPaymentMode] = useState(pr.paymentMode || "");
  const [paymentTerms, setPaymentTerms] = useState(pr.paymentTerms || "");
  const [payeeName, setPayeeName] = useState(pr.payeeName || "");
  const [paymentAccount, setPaymentAccount] = useState(pr.paymentAccount || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const res = await fetch(`/api/purchase-requests/${pr.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectName, projectNumber, storeName, checkedByName, paymentMode, paymentTerms, payeeName, paymentAccount }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || "Could not save (only the person who raised it can edit, while it is pending)."); setBusy(false); return; }
      onSaved();
    } catch { setErr("Network problem — try again."); setBusy(false); }
  };

  return (
    <div className="form-2col" style={{ padding: 14 }}>
      <div><label style={lab}>Project name</label><input className="input" value={projectName} onChange={(e) => setProjectName(e.target.value)} /></div>
      <div><label style={lab}>Project number</label><input className="input" value={projectNumber} onChange={(e) => setProjectNumber(e.target.value)} /></div>
      <div><label style={lab}>Store name</label><input className="input" value={storeName} onChange={(e) => setStoreName(e.target.value)} /></div>
      <div><label style={lab}>Checked by</label><input className="input" value={checkedByName} onChange={(e) => setCheckedByName(e.target.value)} placeholder="Name of who checks it" /></div>
      <div style={{ gridColumn: "1 / -1", fontWeight: 800, fontSize: 12.5, color: INK, marginTop: 4 }}>Payment details</div>
      <div><label style={lab}>Payment mode</label>
        <select className="input" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
          {PAY_MODES.map((m) => <option key={m} value={m}>{m || "—"}</option>)}
        </select>
      </div>
      <div><label style={lab}>Payment terms</label><input className="input" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. On delivery, 30 days" /></div>
      <div><label style={lab}>Payee / supplier</label><input className="input" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder="Who gets paid" /></div>
      <div><label style={lab}>Account / Paybill</label><input className="input" value={paymentAccount} onChange={(e) => setPaymentAccount(e.target.value)} placeholder="Bank & A/C or M-Pesa paybill / till" /></div>
      {err && <div className="err" style={{ gridColumn: "1 / -1" }}>{err}</div>}
      <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={busy} style={{ fontWeight: 800 }}>{busy ? "Saving…" : "Save form details"}</button>
      </div>
    </div>
  );
}

// The QSL-A2 Material Requisition Form, filled in to raise a requisition.
function MrfCreateForm({ profile, preparedBy, onClose, onSaved }) {
  const myRoles = (profile?.roles && profile.roles.length ? profile.roles : [profile?.role]).filter(Boolean);
  const isTech = myRoles.includes("TECHNICIAN");
  const [projectName, setProjectName] = useState("");
  const [projectNumber, setProjectNumber] = useState("");
  const [storeName, setStoreName] = useState("");
  const [checkedByName, setCheckedByName] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [paymentAccount, setPaymentAccount] = useState("");
  const [title, setTitle] = useState("");
  const [requiredBy, setRequiredBy] = useState("");
  const [items, setItems] = useState([emptyItem()]);
  // Technicians nominate the Technical Manager who checks the requisition first.
  const [technicalManagerId, setTechnicalManagerId] = useState("");
  const [tms, setTms] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!isTech) return;
    let alive = true;
    fetch("/api/purchase-requests/technical-managers").then((r) => r.json()).then((d) => {
      if (alive && Array.isArray(d.managers)) setTms(d.managers);
    }).catch(() => {});
    return () => { alive = false; };
  }, [isTech]);

  const setItem = (i, k, v) => setItems((arr) => arr.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const addItem = () => setItems((a) => [...a, emptyItem()]);
  const removeItem = (i) => setItems((a) => (a.length > 1 ? a.filter((_, j) => j !== i) : a));
  const estTotal = useMemo(() => items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.estUnitPrice) || 0), 0), [items]);

  const save = async (draft = false) => {
    const clean = items.filter((it) => it.description.trim());
    if (!draft && clean.length === 0) return setErr("Add at least one item to requisition.");
    if (isTech && !technicalManagerId) return setErr("Select the technical manager who should check this requisition.");
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/purchase-requests", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ docType: "MRF", title, projectName, projectNumber, storeName, checkedByName, paymentMode, paymentTerms, payeeName, paymentAccount, requiredBy, items: clean, draft, technicalManagerId }),
      });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || "Could not save."); setBusy(false); return; }
      onSaved();
    } catch { setErr("Network problem — try again."); setBusy(false); }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(22,19,16,.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 720, width: "100%", padding: 18, background: "#fff", marginTop: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>New material requisition (QSL-A2)</h2>
          <button onClick={onClose} style={{ background: "none", border: 0, fontSize: 22, color: MUTE, cursor: "pointer" }}>×</button>
        </div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>Prepared by {preparedBy || "you"} · Approved by the reviewing manager once submitted.</div>

        <div className="form-2col">
          <div><label style={lab}>Project name</label><input className="input" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. N8 NTSA Nakuru & Kisumu" /></div>
          <div><label style={lab}>Project number</label><input className="input" value={projectNumber} onChange={(e) => setProjectNumber(e.target.value)} placeholder="If any" /></div>
          <div><label style={lab}>Store name</label><input className="input" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Store / stationed from" /></div>
          <div><label style={lab}>Checked by (optional)</label><input className="input" value={checkedByName} onChange={(e) => setCheckedByName(e.target.value)} placeholder="Name" /></div>
          <div className="col-full"><label style={lab}>Summary (optional)</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short summary of what is needed" /></div>
          {isTech ? (
            <div className="col-full">
              <label style={lab}>Technical manager to check <span style={{ color: "#C62828" }}>*</span></label>
              <select className="input" value={technicalManagerId} onChange={(e) => setTechnicalManagerId(e.target.value)} required>
                <option value="">Select the technical manager who should check this…</option>
                {tms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>They check it first, then it goes to the CFO → MD.</div>
            </div>
          ) : null}
          <div><label style={lab}>Needed by</label><input className="input" type="date" value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} /></div>
          <div className="col-full" style={{ fontWeight: 800, fontSize: 12.5, color: INK, marginTop: 4 }}>Payment details</div>
          <div><label style={lab}>Payment mode</label>
            <select className="input" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              {PAY_MODES.map((m) => <option key={m} value={m}>{m || "—"}</option>)}
            </select>
          </div>
          <div><label style={lab}>Payment terms</label><input className="input" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. On delivery, 30 days" /></div>
          <div><label style={lab}>Payee / supplier</label><input className="input" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder="Who gets paid" /></div>
          <div><label style={lab}>Account / Paybill</label><input className="input" value={paymentAccount} onChange={(e) => setPaymentAccount(e.target.value)} placeholder="Bank & A/C or M-Pesa paybill / till" /></div>
        </div>

        <label style={{ ...lab, marginTop: 14 }}>Items requisitioned</label>
        <div className="req-items">
          <div className="req-head" style={{ fontSize: 10.5, color: MUTE, fontWeight: 700, textTransform: "uppercase" }}>
            <span>Description</span><span>Qty</span><span>Unit</span><span>Est. each</span><span />
          </div>
          {items.map((it, i) => (
            <div key={i} className="req-item">
              <input className="input desc" placeholder="Description" value={it.description} onChange={(e) => setItem(i, "description", e.target.value)} />
              <input className="input" placeholder="Qty" value={it.qty} onChange={(e) => setItem(i, "qty", e.target.value)} />
              <input className="input" placeholder="Unit" value={it.unit} onChange={(e) => setItem(i, "unit", e.target.value)} />
              <input className="input" placeholder="Est. each" value={it.estUnitPrice} onChange={(e) => setItem(i, "estUnitPrice", e.target.value)} />
              <button onClick={() => removeItem(i)} title="Remove" style={{ background: "none", border: 0, color: FAIL, fontSize: 18, cursor: "pointer" }}>×</button>
            </div>
          ))}
        </div>
        <button className="btn" onClick={addItem} style={{ fontSize: 12.5, marginTop: 6 }}>+ Add item</button>

        <div style={{ marginTop: 12, padding: 10, background: "#faf7f0", borderRadius: 8, fontSize: 13, display: "flex", justifyContent: "space-between", fontWeight: 800, color: COAL }}>
          <span>Estimated total</span><span style={{ fontFamily: "var(--mono)" }}>KES {money(estTotal)}</span>
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>Estimates only — actual costs are filled on the printed form / LPO.</div>

        {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button className="btn" onClick={onClose} disabled={busy} style={{ flex: 1 }}>Cancel</button>
          <button className="btn" onClick={() => save(true)} disabled={busy} style={{ flex: 1, fontWeight: 700 }}>{busy ? "Saving…" : "Save draft"}</button>
          <button className="btn btn-primary" onClick={() => save(false)} disabled={busy} style={{ flex: 2, fontWeight: 800 }}>{busy ? "Submitting…" : "Submit requisition"}</button>
        </div>
      </div>
    </div>
  );
}
