"use client";
import { useEffect, useMemo, useState } from "react";
import { COAL, GOLD, INK, MUTE, PASS, FAIL, WAIT } from "@/lib/theme";
import PdfPreview from "./PdfPreview";

const STATUS_CHIP = {
  DRAFT: { label: "Draft", bg: "#eceae6", color: "#5b5750" },
  PENDING_TM: { label: "Awaiting manager", bg: "#fff3d6", color: "#8a6d00" },
  PENDING: { label: "Awaiting Overall PM", bg: "#fff3d6", color: "#8a6d00" },
  PENDING_HOD: { label: "Awaiting Overall PM", bg: "#fff3d6", color: "#8a6d00" },
  PENDING_CFO: { label: "Awaiting Procurement", bg: "#fdebd3", color: "#9a5a12" },
  PENDING_MD: { label: "Awaiting MD", bg: "#fde3d3", color: "#9a3b12" },
  APPROVED: { label: "Approved", bg: "#eaf4ee", color: PASS },
  DECLINED: { label: "Declined", bg: "#fdecec", color: "#C62828" },
  CONVERTED: { label: "Raised as LPO", bg: "#e7effb", color: "#2a5aa0" },
  CANCELLED: { label: "Cancelled", bg: COAL, color: GOLD },
};
// Three-stage approval: Overall Project Manager -> Procurement Manager -> MD. The
// role that may act on each pending stage (status values kept for in-flight rows).
const PR_STAGE_ROLES = {
  PENDING: ["OVERALL_PROJECT_MANAGER", "ADMIN"],
  PENDING_HOD: ["OVERALL_PROJECT_MANAGER", "ADMIN"],
  PENDING_CFO: ["PROCUREMENT_MANAGER", "ADMIN"],
  PENDING_MD: ["MANAGING_DIRECTOR", "ADMIN"],
};
const STAGE_NAME = { PENDING: "Overall PM", PENDING_HOD: "Overall PM", PENDING_CFO: "Procurement", PENDING_MD: "MD" };
const PR_REVIEW_ROLES = ["OVERALL_PROJECT_MANAGER", "PROCUREMENT_MANAGER", "MANAGING_DIRECTOR", "ADMIN"];
const LPO_CREATE_ROLES = ["MANAGER", "PROJECT_MANAGER", "TECHNICAL_MANAGER", "CFO", "MANAGING_DIRECTOR", "ADMIN"];
const money = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emptyItem = () => ({ description: "", qty: 1, unit: "EA", estUnitPrice: "" });

export default function PurchaseRequests({ profile }) {
  const [requests, setRequests] = useState(null);
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(null); // pr whose MRF PDF is being previewed
  const [raising, setRaising] = useState(null); // approved pr being raised as an LPO

  const myRoles = (profile?.roles && profile.roles.length ? profile.roles : [profile?.role]).filter(Boolean);
  const canReview = PR_REVIEW_ROLES.some((r) => myRoles.includes(r));
  const canRaiseLpo = LPO_CREATE_ROLES.some((r) => myRoles.includes(r));
  const isAdmin = myRoles.includes("ADMIN");
  const myId = profile?.id;
  const isPendingStage = (s) => !!PR_STAGE_ROLES[s] || s === "PENDING_TM";
  // May the current user approve this request's current (role-based) stage?
  const canApproveStage = (pr) => (PR_STAGE_ROLES[pr.status] || []).some((r) => myRoles.includes(r));
  // The first "Technical Manager" check belongs to the ONE TM the technician
  // selected (admin is a backstop) — not a role-based stage.
  const canTechCheck = (pr) => pr.status === "PENDING_TM" && ((pr.technicalManagerId && pr.technicalManagerId === myId) || isAdmin);

  const load = async () => {
    setErr("");
    const params = new URLSearchParams();
    params.set("docType", "PR"); // this screen is purchase requests only; MRFs have their own
    if (status !== "all") params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    const res = await fetch(`/api/purchase-requests?${params.toString()}`);
    const d = await res.json();
    if (!res.ok) return setErr(d.error || "Could not load requests.");
    setRequests(d.requests || []);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [status]);

  const doAction = async (pr, action, extra = {}) => {
    setErr("");
    const res = await fetch(`/api/purchase-requests/${pr.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(d.error || "Could not update the request.");
    load();
  };
  const decline = (pr) => {
    const comment = typeof window !== "undefined" ? window.prompt("Reason for declining this request:") : "";
    if (comment && comment.trim()) doAction(pr, "decline", { comment: comment.trim() });
  };
  const raiseLpo = async (pr, paymentTerms) => {
    setErr("");
    const res = await fetch(`/api/purchase-requests/${pr.id}/convert`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ paymentTerms }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || "Could not raise the LPO.");
    if (typeof window !== "undefined") window.location.href = "/lpos";
  };

  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", padding: "8px 2px 40px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <div>
          <h1 className="h1" style={{ margin: 0 }}>Purchase requests</h1>
          <div className="muted" style={{ fontSize: 13 }}>Ask for something to be bought. A manager reviews it, then raises an LPO.</div>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)} style={{ fontWeight: 800 }}>+ New request</button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input className="input" placeholder="Search number, title, supplier…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} style={{ flex: "1 1 240px" }} />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 160 }}>
          <option value="all">All statuses</option>
          <option value="DRAFT">Drafts</option>
          <option value="PENDING_TM">Awaiting manager</option>
          <option value="PENDING_HOD">Awaiting Overall PM</option>
          <option value="PENDING_CFO">Awaiting Procurement</option>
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
        <div className="card" style={{ padding: 20, textAlign: "center", color: MUTE }}>No purchase requests yet.</div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
              <thead>
                <tr style={{ background: COAL, color: "#fff", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em" }}>
                  {["Number", "What / requester", "Est. total", "Status", "Needed by", ""].map((h, i) => (
                    <th key={i} style={{ textAlign: i === 2 ? "right" : "left", padding: "8px 10px", fontWeight: 800 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {requests.map((pr) => {
                  const chip = STATUS_CHIP[pr.status] || { label: pr.status, bg: "#eee", color: INK };
                  const n = Array.isArray(pr.items) ? pr.items.length : 0;
                  return (
                    <tr key={pr.id} style={{ borderTop: "1px solid #eae4d6", fontSize: 13.5 }}>
                      <td style={{ padding: "8px 10px", fontFamily: "var(--mono)", fontWeight: 700 }}>{pr.number}</td>
                      <td style={{ padding: "8px 10px" }}>
                        <div style={{ fontWeight: 700, color: INK }}>{pr.title || `${n} item${n === 1 ? "" : "s"}`}</div>
                        <div className="muted" style={{ fontSize: 11.5 }}>by {pr.requestedByName}{pr.suggestedSupplier ? ` · ${pr.suggestedSupplier}` : ""}{pr.lpoNumber ? ` · ${pr.lpoNumber}` : ""}</div>
                        {pr.technicalManagerName ? <div className="muted" style={{ fontSize: 11.5 }}>Approver: {pr.technicalManagerName}</div> : null}
                      </td>
                      <td style={{ padding: "8px 10px", textAlign: "right", fontFamily: "var(--mono)", fontWeight: 700 }}>{pr.estTotal ? `${pr.currency} ${money(pr.estTotal)}` : "—"}</td>
                      <td style={{ padding: "8px 10px" }}>
                        <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: chip.bg, color: chip.color }}>{chip.label}</span>
                      </td>
                      <td style={{ padding: "8px 10px", color: MUTE, fontSize: 12.5 }}>{pr.requiredBy ? new Date(pr.requiredBy).toLocaleDateString() : "—"}</td>
                      <td style={{ padding: "8px 10px", whiteSpace: "nowrap", textAlign: "right" }}>
                        <button className="btn" onClick={() => setPreview(pr)} style={{ fontSize: 12 }}>👁 Preview</button>{" "}
                        <a className="btn" href={`/api/purchase-requests/${pr.id}/mrf?download=1`} style={{ fontSize: 12, textDecoration: "none" }}>⬇</a>{" "}
                        {pr.status === "DRAFT" && (pr.requestedById === myId || isAdmin) ? (
                          <button className="btn btn-primary" onClick={() => doAction(pr, "submit")} style={{ fontSize: 12 }}>➤ Submit</button>
                        ) : null}
                        {canTechCheck(pr) ? (
                          <>
                            <button className="btn" onClick={() => doAction(pr, "approve")} style={{ fontSize: 12, color: PASS }}>Approve (Manager)</button>{" "}
                            <button className="btn" onClick={() => decline(pr)} style={{ fontSize: 12, color: FAIL }}>Decline</button>
                          </>
                        ) : null}
                        {isPendingStage(pr.status) && canApproveStage(pr) ? (
                          <>
                            <button className="btn" onClick={() => doAction(pr, "approve")} style={{ fontSize: 12, color: PASS }}>Approve ({STAGE_NAME[pr.status]})</button>{" "}
                            <button className="btn" onClick={() => decline(pr)} style={{ fontSize: 12, color: FAIL }}>Decline</button>
                          </>
                        ) : null}
                        {pr.status === "APPROVED" && canRaiseLpo ? (
                          <button className="btn btn-primary" onClick={() => setRaising(pr)} style={{ fontSize: 12 }}>Raise LPO</button>
                        ) : null}
                        {isPendingStage(pr.status) && (pr.requestedById === myId) ? (
                          <button className="btn" onClick={() => doAction(pr, "cancel")} style={{ fontSize: 12, color: WAIT }}>Cancel</button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {raising && <RaiseLpoModal pr={raising} onClose={() => setRaising(null)} onRaise={raiseLpo} />}
      {creating && <RequestForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />}
      {preview && <PdfPreview url={`/api/purchase-requests/${preview.id}/mrf`} downloadUrl={`/api/purchase-requests/${preview.id}/mrf?download=1`} title={`${preview.number} · Material Requisition Form`} onClose={() => setPreview(null)} />}
    </div>
  );
}

// Raising an approved request as an LPO: payment terms are required here, as on a
// normal LPO. Other supplier/LPO details are completed on the LPO itself after.
function RaiseLpoModal({ pr, onClose, onRaise }) {
  const [paymentTerms, setPaymentTerms] = useState(pr.paymentTerms || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lab = { fontSize: 11, fontWeight: 700, color: MUTE, textTransform: "uppercase", letterSpacing: ".03em", marginBottom: 3, display: "block" };

  const submit = async () => {
    if (!paymentTerms.trim()) return setErr("Enter the payment terms.");
    setBusy(true); setErr("");
    try {
      await onRaise(pr, paymentTerms.trim());
    } catch (e) { setErr(e?.message || "Could not raise the LPO."); setBusy(false); }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(22,19,16,.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 460, width: "100%", padding: 18, background: "#fff", marginTop: 40 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Raise LPO from {pr.number}</h2>
          <button onClick={onClose} style={{ background: "none", border: 0, fontSize: 22, color: MUTE, cursor: "pointer" }}>×</button>
        </div>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Payment terms are required to raise the order. You can complete the supplier and other details on the LPO afterwards.</div>
        <label style={lab}>Payment terms <span style={{ color: "#C62828" }}>*</span></label>
        <input className="input" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. 30 days from valid eTIMS invoice" autoFocus />
        {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button className="btn" onClick={onClose} disabled={busy} style={{ flex: 1 }}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy} style={{ flex: 2, fontWeight: 800 }}>{busy ? "Raising…" : "Raise LPO"}</button>
        </div>
      </div>
    </div>
  );
}

function RequestForm({ onClose, onSaved }) {
  const [title, setTitle] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectNumber, setProjectNumber] = useState("");
  const [storeName, setStoreName] = useState("");
  const [justification, setJustification] = useState("");
  const [suggestedSupplier, setSuggestedSupplier] = useState("");
  const [requiredBy, setRequiredBy] = useState("");
  const [items, setItems] = useState([emptyItem()]);
  // The requester nominates the manager who approves the request first.
  const [technicalManagerId, setTechnicalManagerId] = useState("");
  const [tms, setTms] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/purchase-requests/technical-managers").then((r) => r.json()).then((d) => {
      if (alive && Array.isArray(d.managers)) setTms(d.managers);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const setItem = (i, k, v) => setItems((arr) => arr.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const addItem = () => setItems((a) => [...a, emptyItem()]);
  const removeItem = (i) => setItems((a) => (a.length > 1 ? a.filter((_, j) => j !== i) : a));
  const estTotal = useMemo(() => items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.estUnitPrice) || 0), 0), [items]);

  const save = async (draft = false) => {
    const clean = items.filter((it) => it.description.trim());
    if (!draft && clean.length === 0) return setErr("Add at least one item you need.");
    if (!technicalManagerId) return setErr("Select the manager who should approve this request first.");
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/purchase-requests", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ docType: "PR", title, projectName, projectNumber, storeName, justification, suggestedSupplier, requiredBy, items: clean, draft, technicalManagerId }),
      });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || "Could not save."); setBusy(false); return; }
      onSaved();
    } catch { setErr("Network problem — try again."); setBusy(false); }
  };

  const lab = { fontSize: 11, fontWeight: 700, color: MUTE, textTransform: "uppercase", letterSpacing: ".03em", marginBottom: 3, display: "block" };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(22,19,16,.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 720, width: "100%", padding: 18, background: "#fff", marginTop: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>New purchase request</h2>
          <button onClick={onClose} style={{ background: "none", border: 0, fontSize: 22, color: MUTE, cursor: "pointer" }}>×</button>
        </div>

        <div className="form-2col">
          <div><label style={lab}>Project name</label><input className="input" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. N8 NTSA Nakuru & Kisumu" /></div>
          <div><label style={lab}>Project number</label><input className="input" value={projectNumber} onChange={(e) => setProjectNumber(e.target.value)} placeholder="If any" /></div>
          <div className="col-full"><label style={lab}>Store name (optional)</label><input className="input" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Store / stationed from" /></div>
          <div className="col-full">
            <label style={lab}>Manager to approve first <span style={{ color: "#C62828" }}>*</span></label>
            <select className="input" value={technicalManagerId} onChange={(e) => setTechnicalManagerId(e.target.value)} required>
              <option value="">Select the manager who should approve this first…</option>
              {tms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>They approve it first, then it goes to the Overall PM → Procurement → MD.</div>
          </div>
          <div className="col-full"><label style={lab}>What do you need?</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short summary, e.g. Replacement load cells for Katani" /></div>
          <div><label style={lab}>Suggested supplier (optional)</label><input className="input" value={suggestedSupplier} onChange={(e) => setSuggestedSupplier(e.target.value)} placeholder="If you know one" /></div>
          <div><label style={lab}>Needed by</label><input className="input" type="date" value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} /></div>
          <div className="col-full"><label style={lab}>Why is it needed? (optional)</label><input className="input" value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Justification" /></div>
        </div>

        <label style={{ ...lab, marginTop: 14 }}>Items</label>
        <div className="req-items">
          {items.map((it, i) => (
            <div key={i} className="req-item">
              <input className="input desc" placeholder="Description" value={it.description} onChange={(e) => setItem(i, "description", e.target.value)} />
              <input className="input" placeholder="Qty" value={it.qty} onChange={(e) => setItem(i, "qty", e.target.value)} />
              <input className="input" placeholder="Unit" value={it.unit} onChange={(e) => setItem(i, "unit", e.target.value)} />
              <input className="input" placeholder="Est. price" value={it.estUnitPrice} onChange={(e) => setItem(i, "estUnitPrice", e.target.value)} />
              <button onClick={() => removeItem(i)} title="Remove" style={{ background: "none", border: 0, color: FAIL, fontSize: 18, cursor: "pointer" }}>×</button>
            </div>
          ))}
        </div>
        <button className="btn" onClick={addItem} style={{ fontSize: 12.5, marginTop: 6 }}>+ Add item</button>

        <div style={{ marginTop: 12, padding: 10, background: "#faf7f0", borderRadius: 8, fontSize: 13, display: "flex", justifyContent: "space-between", fontWeight: 800, color: COAL }}>
          <span>Estimated total</span><span style={{ fontFamily: "var(--mono)" }}>KES {money(estTotal)}</span>
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>Estimates only — the actual prices are set on the LPO.</div>

        {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button className="btn" onClick={onClose} disabled={busy} style={{ flex: 1 }}>Cancel</button>
          <button className="btn" onClick={() => save(true)} disabled={busy} style={{ flex: 1, fontWeight: 700 }}>{busy ? "Saving…" : "Save draft"}</button>
          <button className="btn btn-primary" onClick={() => save(false)} disabled={busy} style={{ flex: 2, fontWeight: 800 }}>{busy ? "Submitting…" : "Submit request"}</button>
        </div>
      </div>
    </div>
  );
}
