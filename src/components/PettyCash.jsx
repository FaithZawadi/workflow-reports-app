"use client";
import { useEffect, useMemo, useState } from "react";
import { COAL, GOLD, INK, MUTE, PASS, FAIL, WAIT, ROLE_LABEL } from "@/lib/theme";

const STATUS_CHIP = {
  DRAFT: { label: "Draft", bg: "#e8e3d6", color: INK },
  PENDING_CHECK: { label: "Awaiting check", bg: "#fff3d6", color: "#8a6d00" },
  PENDING_CFO: { label: "Awaiting CFO", bg: "#fff3d6", color: "#8a6d00" },
  PENDING_MD: { label: "Awaiting MD", bg: "#fde3d3", color: "#9a3b12" },
  APPROVED: { label: "Authorised", bg: "#eaf4ee", color: PASS },
  DECLINED: { label: "Declined", bg: "#fdecec", color: "#C62828" },
  CANCELLED: { label: "Cancelled", bg: COAL, color: GOLD },
};
const money = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emptyLine = () => ({ description: "", amount: "" });

export default function PettyCash({ profile }) {
  const [forms, setForms] = useState(null);
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(null); // "VOUCHER" | "ADVANCE"
  const [editing, setEditing] = useState(null);

  const myRoles = (profile?.roles && profile.roles.length ? profile.roles : [profile?.role]).filter(Boolean);
  const has = (r) => myRoles.includes(r);
  const myId = profile?.id;
  const canEdit = (f) => (f.createdById && f.createdById === myId) || has("ADMIN");

  const load = async () => {
    setErr("");
    const params = new URLSearchParams();
    if (kind !== "all") params.set("kind", kind);
    if (status !== "all") params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    const res = await fetch(`/api/petty-cash?${params.toString()}`);
    const d = await res.json();
    if (!res.ok) return setErr(d.error || "Could not load petty cash.");
    setForms(d.forms || []);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [kind, status]);

  const act = async (f, action, extra = {}) => {
    setErr("");
    const res = await fetch(`/api/petty-cash/${f.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(d.error || "Could not update the form.");
    load();
  };

  // May this user sign off at the form's current stage? The first "Checked" stage
  // belongs to the ONE line manager the creator assigned (admin is a backstop);
  // the CFO and MD stages remain role-based.
  const canApproveStage = (f) =>
    (f.status === "PENDING_CHECK" && ((f.checkerId && f.checkerId === myId) || has("ADMIN"))) ||
    (f.status === "PENDING_CFO" && (has("CFO") || has("ADMIN"))) ||
    (f.status === "PENDING_MD" && (has("MANAGING_DIRECTOR") || has("ADMIN")));
  const stageVerb = (f) => (f.status === "PENDING_CHECK" ? "Check" : f.status === "PENDING_CFO" ? "Approve (CFO)" : "Authorise (MD)");

  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", padding: "8px 2px 40px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <div>
          <h1 className="h1" style={{ margin: 0 }}>Petty cash</h1>
          <div className="muted" style={{ fontSize: 13 }}>Raise vouchers and advances, then sign them off: Checked → CFO → MD.</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => setCreating("VOUCHER")} style={{ fontWeight: 800 }}>+ Voucher</button>
          <button className="btn btn-primary" onClick={() => setCreating("ADVANCE")} style={{ fontWeight: 800 }}>+ Advance</button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input className="input" placeholder="Search number, payee, reason…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} style={{ flex: "1 1 220px" }} />
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 140 }}>
          <option value="all">All types</option>
          <option value="VOUCHER">Vouchers</option>
          <option value="ADVANCE">Advances</option>
        </select>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 150 }}>
          <option value="all">All statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="PENDING_CHECK">Awaiting check</option>
          <option value="PENDING_CFO">Awaiting CFO</option>
          <option value="PENDING_MD">Awaiting MD</option>
          <option value="APPROVED">Authorised</option>
          <option value="DECLINED">Declined</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {err && <div className="err" style={{ marginBottom: 10 }}>{err}</div>}

      {forms === null ? (
        <div className="muted">Loading…</div>
      ) : forms.length === 0 ? (
        <div className="card" style={{ padding: 20, textAlign: "center", color: MUTE }}>No petty-cash forms yet. Raise a voucher or an advance.</div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
              <thead>
                <tr style={{ background: COAL, color: "#fff", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em" }}>
                  {["Number", "Type", "Payee", "Amount", "Status", ""].map((h, i) => (
                    <th key={i} style={{ textAlign: i === 3 ? "right" : "left", padding: "8px 10px", fontWeight: 800 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {forms.map((f) => {
                  const chip = STATUS_CHIP[f.status] || { label: f.status, bg: "#eee", color: INK };
                  return (
                    <tr key={f.id} style={{ borderTop: "1px solid #eae4d6", fontSize: 13.5 }}>
                      <td style={{ padding: "8px 10px", fontFamily: "var(--mono)", fontWeight: 700 }}>{f.number}</td>
                      <td style={{ padding: "8px 10px" }}>{f.kind === "ADVANCE" ? "Advance" : "Voucher"}</td>
                      <td style={{ padding: "8px 10px" }}>
                        <div style={{ fontWeight: 700, color: INK }}>{f.payeeName}</div>
                        {f.kind === "ADVANCE" && f.beingAdvanceFor ? <div className="muted" style={{ fontSize: 11.5 }}>{f.beingAdvanceFor}</div> : null}
                        {f.kind === "VOUCHER" && f.allocationAccount ? <div className="muted" style={{ fontSize: 11.5 }}>A/C: {f.allocationAccount}</div> : null}
                        {f.checkerName ? <div className="muted" style={{ fontSize: 11.5 }}>Check: {f.checkerName}</div> : null}
                      </td>
                      <td style={{ padding: "8px 10px", textAlign: "right", fontFamily: "var(--mono)", fontWeight: 700 }}>{f.currency} {money(f.amount)}</td>
                      <td style={{ padding: "8px 10px" }}>
                        <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: chip.bg, color: chip.color }}>{chip.label}</span>
                      </td>
                      <td style={{ padding: "8px 10px", whiteSpace: "nowrap", textAlign: "right" }}>
                        <a className="btn" href={`/api/petty-cash/${f.id}/pdf`} target="_blank" rel="noreferrer" style={{ fontSize: 12, textDecoration: "none" }}>PDF</a>{" "}
                        {canEdit(f) && (f.status === "DRAFT" || f.status === "DECLINED") ? (
                          <><button className="btn" onClick={() => setEditing(f)} style={{ fontSize: 12 }}>✎ Edit</button>{" "}</>
                        ) : null}
                        {canEdit(f) && (f.status === "DRAFT" || f.status === "DECLINED") ? (
                          <button className="btn" onClick={() => act(f, "submit")} style={{ fontSize: 12, color: "#2a5aa0" }}>Submit for sign-off</button>
                        ) : null}
                        {canApproveStage(f) ? (
                          <>
                            <button className="btn" onClick={() => act(f, "approve")} style={{ fontSize: 12, color: PASS }}>{stageVerb(f)}</button>{" "}
                            <button className="btn" onClick={() => act(f, "decline", { comment: (typeof window !== "undefined" ? window.prompt("Reason for declining (optional):") : "") || "" })} style={{ fontSize: 12, color: FAIL }}>Decline</button>
                          </>
                        ) : null}
                        {canEdit(f) && f.status !== "APPROVED" && f.status !== "CANCELLED" && f.status !== "DRAFT" && f.status !== "DECLINED" ? (
                          <button className="btn" onClick={() => act(f, "cancel")} style={{ fontSize: 12, color: WAIT }}>Cancel</button>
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

      {creating && <PettyForm kind={creating} onClose={() => setCreating(null)} onSaved={() => { setCreating(null); load(); }} />}
      {editing && <PettyForm form={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function PettyForm({ kind: kindProp, form, onClose, onSaved }) {
  const isEdit = !!form;
  const kind = form?.kind || kindProp || "VOUCHER";
  const isAdvance = kind === "ADVANCE";

  const [payeeName, setPayeeName] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState("KES");
  const [amountInWords, setAmountInWords] = useState("");
  // The line manager who will perform the first "Checked" sign-off.
  const [checkerId, setCheckerId] = useState("");
  const [managers, setManagers] = useState([]);
  // Voucher
  const [allocationAccount, setAllocationAccount] = useState("");
  const [lines, setLines] = useState([emptyLine()]);
  // Advance
  const [amount, setAmount] = useState("");
  const [beingAdvanceFor, setBeingAdvanceFor] = useState("");

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // Load the pool of line managers the creator may assign as the checker.
  useEffect(() => {
    let alive = true;
    fetch("/api/petty-cash/line-managers").then((r) => r.json()).then((d) => {
      if (alive && Array.isArray(d.managers)) setManagers(d.managers);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!form?.id) return;
    let alive = true;
    fetch(`/api/petty-cash/${form.id}`).then((r) => r.json()).then((d) => {
      if (!alive || !d.form) return;
      const v = d.form;
      setPayeeName(v.payeeName || "");
      setDate(v.date ? String(v.date).slice(0, 10) : new Date().toISOString().slice(0, 10));
      setCurrency(v.currency || "KES");
      setAmountInWords(v.amountInWords || "");
      setCheckerId(v.checkerId || "");
      if (v.kind === "VOUCHER") {
        setAllocationAccount(v.allocationAccount || "");
        setLines(Array.isArray(v.particulars) && v.particulars.length ? v.particulars.map((p) => ({ description: p.description || "", amount: p.amount ?? "" })) : [emptyLine()]);
      } else {
        setAmount(v.amount ?? "");
        setBeingAdvanceFor(v.beingAdvanceFor || "");
      }
    }).catch(() => { if (alive) setErr("Could not load the form to edit."); });
    return () => { alive = false; };
  }, [form?.id]);

  const setLine = (i, k, v) => setLines((arr) => arr.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const addLine = () => setLines((a) => [...a, emptyLine()]);
  const removeLine = (i) => setLines((a) => (a.length > 1 ? a.filter((_, j) => j !== i) : a));

  const total = useMemo(() => {
    if (isAdvance) return Number(amount) || 0;
    return lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  }, [isAdvance, amount, lines]);

  const save = async () => {
    if (!payeeName.trim()) return setErr(isAdvance ? "Enter who the advance is paid to." : "Enter the payee.");
    if (!checkerId) return setErr("Select the line manager who should check this form.");
    if (isAdvance) {
      if (!(Number(amount) > 0)) return setErr("Enter the advance amount.");
    } else {
      if (lines.filter((l) => l.description.trim() || Number(l.amount) > 0).length === 0) return setErr("Add at least one particular line.");
    }
    setBusy(true); setErr("");
    try {
      const payload = { kind, payeeName, date, currency, amountInWords, checkerId };
      if (isAdvance) { payload.amount = Number(amount); payload.beingAdvanceFor = beingAdvanceFor; }
      else { payload.allocationAccount = allocationAccount; payload.particulars = lines.map((l) => ({ description: l.description, amount: Number(l.amount) || 0 })); }
      const res = await fetch(isEdit ? `/api/petty-cash/${form.id}` : "/api/petty-cash", {
        method: isEdit ? "PATCH" : "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || "Could not save."); setBusy(false); return; }
      onSaved();
    } catch { setErr("Network problem — try again."); setBusy(false); }
  };

  const lab = { fontSize: 11, fontWeight: 700, color: MUTE, textTransform: "uppercase", letterSpacing: ".03em", marginBottom: 3, display: "block" };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(22,19,16,.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 680, width: "100%", padding: 18, background: "#fff", marginTop: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{isEdit ? `Edit ${form.number || ""}` : isAdvance ? "New petty cash advance" : "New petty cash voucher"}</h2>
          <button onClick={onClose} style={{ background: "none", border: 0, fontSize: 22, color: MUTE, cursor: "pointer" }}>×</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ gridColumn: "1 / -1" }}>
            <label style={lab}>{isAdvance ? "Pay to" : "Payee"}</label>
            <input className="input" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder="Name of person / supplier" />
          </div>
          <div><label style={lab}>Date</label><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><label style={lab}>Currency</label><input className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} /></div>
          <div style={{ gridColumn: "1 / -1" }}>
            <label style={lab}>Line manager to check <span style={{ color: "#C62828" }}>*</span></label>
            <select className="input" value={checkerId} onChange={(e) => setCheckerId(e.target.value)} required>
              <option value="">Select the line manager who should check this…</option>
              {managers.map((m) => {
                const label = (m.roles || []).map((r) => ROLE_LABEL?.[r] || r).join(", ");
                return <option key={m.id} value={m.id}>{m.name}{label ? ` — ${label}` : ""}</option>;
              })}
            </select>
            <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>They sign off first (Checked), then the CFO, then the MD.</div>
          </div>
        </div>

        {isAdvance ? (
          <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
            <div><label style={lab}>Amount</label><input className="input" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></div>
            <div><label style={lab}>Being advance for</label><input className="input" value={beingAdvanceFor} onChange={(e) => setBeingAdvanceFor(e.target.value)} placeholder="What the advance is for" /></div>
          </div>
        ) : (
          <>
            <label style={{ ...lab, marginTop: 14 }}>Particulars</label>
            <div style={{ display: "grid", gap: 6 }}>
              {lines.map((l, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 110px 24px", gap: 6, alignItems: "center" }}>
                  <input className="input" placeholder="Description" value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} />
                  <input className="input" placeholder="Amount" type="number" value={l.amount} onChange={(e) => setLine(i, "amount", e.target.value)} />
                  <button onClick={() => removeLine(i)} title="Remove" style={{ background: "none", border: 0, color: FAIL, fontSize: 18, cursor: "pointer" }}>×</button>
                </div>
              ))}
            </div>
            <button className="btn" onClick={addLine} style={{ fontSize: 12.5, marginTop: 6 }}>+ Add line</button>
            <div style={{ marginTop: 10 }}><label style={lab}>Account to be debited</label><input className="input" value={allocationAccount} onChange={(e) => setAllocationAccount(e.target.value)} placeholder="Allocation / cost centre" /></div>
          </>
        )}

        <div style={{ marginTop: 12, padding: 10, background: "#faf7f0", borderRadius: 8, fontSize: 13, display: "flex", justifyContent: "space-between", fontWeight: 900, color: COAL }}>
          <span>{isAdvance ? "Advance" : "Total"}</span><span style={{ fontFamily: "var(--mono)" }}>{currency} {money(total)}</span>
        </div>

        <div style={{ marginTop: 10 }}><label style={lab}>Amount in words (optional)</label><input className="input" value={amountInWords} onChange={(e) => setAmountInWords(e.target.value)} placeholder="e.g. Five thousand shillings only" /></div>

        {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button className="btn" onClick={onClose} disabled={busy} style={{ flex: 1 }}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy} style={{ flex: 2, fontWeight: 800 }}>{busy ? "Saving…" : isEdit ? "Save changes" : "Save draft"}</button>
        </div>
      </div>
    </div>
  );
}
