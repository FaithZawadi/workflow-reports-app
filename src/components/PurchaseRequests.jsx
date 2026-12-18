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
const PAY_METHODS = ["Bank transfer", "RTGS / EFT", "Cheque", "M-Pesa / mobile money", "Cash", "Other"];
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
  const raiseLpo = async (pr, payload) => {
    setErr("");
    const res = await fetch(`/api/purchase-requests/${pr.id}/convert`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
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

// Raising an approved request as an LPO: the full purchase-order details are
// filled here, exactly as on a normal LPO (supplier, where/how to pay, line
// items, totals). Prefilled from the request; supplier and payment are required.
const toInputDate = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d) ? "" : d.toISOString().slice(0, 10);
};
function RaiseLpoModal({ pr, onClose, onRaise }) {
  const [supplierName, setSupplierName] = useState(pr.suggestedSupplier || "");
  const [supplierContact, setSupplierContact] = useState("");
  const [supplierTel, setSupplierTel] = useState("");
  const [supplierEmail, setSupplierEmail] = useState("");
  const [supplierPin, setSupplierPin] = useState("");
  const [subject, setSubject] = useState(pr.title || "");
  const [supplierQuoteRef, setSupplierQuoteRef] = useState("");
  const [deliverTo, setDeliverTo] = useState("");
  const [requiredBy, setRequiredBy] = useState(toInputDate(pr.requiredBy));
  const [deliveryDate, setDeliveryDate] = useState("");
  const [paymentTerms, setPaymentTerms] = useState(pr.paymentTerms || "");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentAccount, setPaymentAccount] = useState("");
  const [vatRate, setVatRate] = useState(16);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState(() =>
    (Array.isArray(pr.items) && pr.items.length ? pr.items : [{}]).map((it) => ({
      description: String(it.description || ""),
      qty: it.qty != null ? it.qty : 1,
      unit: it.unit || "EA",
      unitPrice: it.estUnitPrice != null ? it.estUnitPrice : (it.unitPrice != null ? it.unitPrice : ""),
    }))
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lab = { fontSize: 11, fontWeight: 700, color: MUTE, textTransform: "uppercase", letterSpacing: ".03em", marginBottom: 3, display: "block" };

  const setItem = (i, k, v) => setItems((arr) => arr.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const addItem = () => setItems((a) => [...a, { description: "", qty: 1, unit: "EA", unitPrice: "" }]);
  const removeItem = (i) => setItems((a) => (a.length > 1 ? a.filter((_, j) => j !== i) : a));

  const totals = useMemo(() => {
    const subtotal = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
    const vatAmount = subtotal * (Number(vatRate) || 0) / 100;
    return { subtotal, vatAmount, grandTotal: subtotal + vatAmount };
  }, [items, vatRate]);

  const submit = async (draft) => {
    if (!supplierName.trim()) return setErr("Enter the supplier.");
    if (!paymentTerms.trim()) return setErr("Enter the payment terms (where/how to pay).");
    const clean = items.filter((it) => String(it.description || "").trim());
    if (clean.length === 0) return setErr("Add at least one line item.");
    setBusy(true); setErr("");
    try {
      await onRaise(pr, {
        supplierName: supplierName.trim(), supplierContact, supplierTel, supplierEmail, supplierPin,
        subject, supplierQuoteRef, deliverTo, requiredBy, deliveryDate,
        paymentTerms: paymentTerms.trim(), paymentMethod, paymentAccount, vatRate: Number(vatRate), notes, items: clean, draft,
      });
    } catch (e) { setErr(e?.message || "Could not raise the LPO."); setBusy(false); }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(22,19,16,.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 760, width: "100%", padding: 18, background: "#fff", marginTop: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Raise LPO from {pr.number}</h2>
          <button onClick={onClose} style={{ background: "none", border: 0, fontSize: 22, color: MUTE, cursor: "pointer" }}>×</button>
        </div>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Fill the purchase-order details — supplier and where/how to pay are required. Items are carried from the request and may be adjusted.</div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div><label style={lab}>Supplier <span style={{ color: "#C62828" }}>*</span></label><input className="input" value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="Supplier name" /></div>
          <div><label style={lab}>Contact person</label><input className="input" value={supplierContact} onChange={(e) => setSupplierContact(e.target.value)} placeholder="Attn:" /></div>
          <div><label style={lab}>Supplier tel.</label><input className="input" value={supplierTel} onChange={(e) => setSupplierTel(e.target.value)} placeholder="07xx xxx xxx" /></div>
          <div><label style={lab}>Supplier email</label><input className="input" value={supplierEmail} onChange={(e) => setSupplierEmail(e.target.value)} placeholder="accounts@supplier.co.ke" /></div>
          <div><label style={lab}>Supplier PIN</label><input className="input" value={supplierPin} onChange={(e) => setSupplierPin(e.target.value)} placeholder="KRA PIN (for eTIMS)" /></div>
          <div><label style={lab}>Your (supplier) quotation</label><input className="input" value={supplierQuoteRef} onChange={(e) => setSupplierQuoteRef(e.target.value)} placeholder="Supplier quote ref." /></div>
          <div style={{ gridColumn: "1 / -1" }}><label style={lab}>Subject</label><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="What this order is for" /></div>
          <div><label style={lab}>Deliver to</label><input className="input" value={deliverTo} onChange={(e) => setDeliverTo(e.target.value)} placeholder="Default: QSL Centre, Nairobi" /></div>
          <div><label style={lab}>Payment terms <span style={{ color: "#C62828" }}>*</span></label><input className="input" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. 30 days from valid eTIMS invoice" /></div>
          <div><label style={lab}>Payment method</label>
            <select className="input" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="">Select method…</option>
              {PAY_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div style={{ gridColumn: "1 / -1" }}><label style={lab}>Payment account / payee details</label><input className="input" value={paymentAccount} onChange={(e) => setPaymentAccount(e.target.value)} placeholder="Bank, account name & no., branch / paybill / till — where to pay" /></div>
          <div><label style={lab}>Required by</label><input className="input" type="date" value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} /></div>
          <div><label style={lab}>Delivery date</label><input className="input" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} /></div>
          <div><label style={lab}>VAT %</label><input className="input" type="number" value={vatRate} onChange={(e) => setVatRate(e.target.value)} /></div>
        </div>

        <label style={{ ...lab, marginTop: 14 }}>Line items</label>
        <div style={{ display: "grid", gap: 6 }}>
          {items.map((it, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 54px 54px 90px 24px", gap: 6, alignItems: "center" }}>
              <input className="input" placeholder="Description" value={it.description} onChange={(e) => setItem(i, "description", e.target.value)} />
              <input className="input" placeholder="Qty" value={it.qty} onChange={(e) => setItem(i, "qty", e.target.value)} />
              <input className="input" placeholder="Unit" value={it.unit} onChange={(e) => setItem(i, "unit", e.target.value)} />
              <input className="input" placeholder="Rate" value={it.unitPrice} onChange={(e) => setItem(i, "unitPrice", e.target.value)} />
              <button onClick={() => removeItem(i)} title="Remove" style={{ background: "none", border: 0, color: FAIL, fontSize: 18, cursor: "pointer" }}>×</button>
            </div>
          ))}
        </div>
        <button className="btn" onClick={addItem} style={{ fontSize: 12.5, marginTop: 6 }}>+ Add item</button>

        <div style={{ marginTop: 12, padding: 10, background: "#faf7f0", borderRadius: 8, fontSize: 13 }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "2px 0", color: MUTE }}><span>Subtotal</span><span style={{ fontFamily: "var(--mono)", color: INK }}>{money(totals.subtotal)}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "2px 0", color: MUTE }}><span>VAT ({vatRate}%)</span><span style={{ fontFamily: "var(--mono)", color: INK }}>{money(totals.vatAmount)}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, paddingTop: 6, borderTop: "1px solid #e6dfce", fontWeight: 900, color: COAL }}>
            <span>Order total</span><span style={{ fontFamily: "var(--mono)" }}>{pr.currency || "KES"} {money(totals.grandTotal)}</span>
          </div>
        </div>

        <div style={{ marginTop: 10 }}><label style={lab}>Delivery instructions (optional)</label><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown under the items" /></div>

        {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button className="btn" onClick={onClose} disabled={busy} style={{ flex: 1 }}>Cancel</button>
          <button className="btn" onClick={() => submit(true)} disabled={busy} style={{ flex: 1, fontWeight: 700 }}>{busy ? "Saving…" : "Save draft"}</button>
          <button className="btn btn-primary" onClick={() => submit(false)} disabled={busy} style={{ flex: 2, fontWeight: 800 }}>{busy ? "Raising…" : "Raise LPO"}</button>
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
