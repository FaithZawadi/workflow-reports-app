"use client";
import { useEffect, useMemo, useState, useCallback } from "react";
import { GOLD, INK, MUTE, PASS, FAIL } from "@/lib/theme";

const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgoStr = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const money = (n) => (n == null || n === "" ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }));
const TIMING_LABEL = { IMMEDIATE: "Immediate", WEEKLY: "Weekly", MONTHLY: "Monthly", END_OF_JOB: "End of job" };
const th = { textAlign: "left", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.3, color: MUTE, padding: "7px 8px", borderBottom: "1px solid #e6e0d2", whiteSpace: "nowrap" };
const td = { fontSize: 13, padding: "8px 8px", borderBottom: "1px solid #f0ebe0", verticalAlign: "middle" };
const when = (at) => (at ? new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const fmtDay = (d) => (d ? new Date(d + "T00:00:00+03:00").toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" }) : "");

export default function ExtraWorkers() {
  const [view, setView] = useState("payments");
  const [canApprove, setCanApprove] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const refreshApprovals = useCallback(() => {
    fetch("/api/attendance/extra/wage")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) { setCanApprove(!!d.canApprove); setPendingCount((d.rows || []).length); } })
      .catch(() => {});
  }, []);
  useEffect(() => { refreshApprovals(); }, [refreshApprovals]);

  const subs = [["payments", "Extra payments"], ["workers", "Extra workers"], ["approvals", "Wage approvals"]];

  return (
    <div style={{ marginTop: 12 }}>
      <p className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Extra workers are paid a <b>set wage for the job</b>, not by hours (e.g. offloading sand). They still clock in/out — each day present earns their wage. Changing a worker’s wage needs the <b>Overall Project Manager’s</b> approval; the new wage only applies going forward, so past payments never change.
      </p>
      <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
        {subs.map(([k, label]) => (
          <button key={k} onClick={() => setView(k)} style={{ background: view === k ? GOLD : "#f3eee2", border: 0, borderRadius: 999, color: view === k ? "#161310" : MUTE, fontWeight: 800, fontSize: 12.5, padding: "6px 13px", cursor: "pointer" }}>
            {label}{k === "approvals" && pendingCount > 0 ? <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 900, background: FAIL, color: "#fff", borderRadius: 999, padding: "0 7px" }}>{pendingCount}</span> : null}
          </button>
        ))}
      </div>
      {view === "payments" ? <Payments /> : view === "workers" ? <WorkersList onRequested={refreshApprovals} /> : <WageApprovals canApprove={canApprove} onChange={refreshApprovals} />}
    </div>
  );
}

// ---- Extra payments report -------------------------------------------------
function Payments() {
  const [from, setFrom] = useState(daysAgoStr(30));
  const [to, setTo] = useState(todayStr());
  const [site, setSite] = useState("");
  const [paid, setPaid] = useState(""); // "", "yes", "no"
  const [sites, setSites] = useState([]);
  const [data, setData] = useState({ rows: [], totals: {}, bySite: [], byWorker: [] });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch("/api/attendance/sites").then((r) => (r.ok ? r.json() : { sites: [] })).then((d) => setSites((d.sites || []).map((s) => s.name).filter(Boolean))).catch(() => {});
  }, []);

  const load = useCallback(() => {
    setBusy(true);
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (site) qs.set("site", site);
    if (paid) qs.set("paid", paid);
    fetch(`/api/attendance/extra/payments?${qs}`)
      .then((r) => (r.ok ? r.json() : { rows: [], totals: {}, bySite: [], byWorker: [] }))
      .then((d) => setData(d))
      .catch(() => {})
      .finally(() => setBusy(false));
  }, [from, to, site, paid]);
  useEffect(() => { load(); }, [load]);

  const setPaidFor = async (ids, isPaid) => {
    if (!ids.length) return;
    setMsg("");
    try {
      const r = await fetch("/api/attendance/extra/payments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids, paid: isPaid }) });
      const d = await r.json();
      if (!r.ok) { setMsg(d.error || "Could not update."); return; }
      setMsg(`${d.updated} marked ${isPaid ? "paid" : "unpaid"}.`);
      load();
    } catch { setMsg("Network problem — try again."); }
  };

  const t = data.totals || {};
  const unpaidIds = (data.rows || []).filter((r) => !r.paid).map((r) => r.id);
  const csvHref = `/api/attendance/extra/payments?${new URLSearchParams({ ...(from && { from }), ...(to && { to }), ...(site && { site }), ...(paid && { paid }), format: "csv" })}`;

  return (
    <div>
      {/* Filters */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 10 }}>
        <label style={{ fontSize: 11, color: MUTE }}>From<br /><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input" style={{ padding: 7 }} /></label>
        <label style={{ fontSize: 11, color: MUTE }}>To<br /><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input" style={{ padding: 7 }} /></label>
        <label style={{ fontSize: 11, color: MUTE }}>Site<br />
          <select value={site} onChange={(e) => setSite(e.target.value)} className="input" style={{ padding: 7, minWidth: 140 }}>
            <option value="">All sites</option>
            {sites.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 11, color: MUTE }}>Status<br />
          <select value={paid} onChange={(e) => setPaid(e.target.value)} className="input" style={{ padding: 7 }}>
            <option value="">All</option>
            <option value="no">Unpaid</option>
            <option value="yes">Paid</option>
          </select>
        </label>
      </div>

      {/* Totals */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <Stat label="Payments" value={t.count || 0} />
        <Stat label="Total" value={money(t.total || 0)} />
        <Stat label="Unpaid" value={money(t.unpaidTotal || 0)} tone={FAIL} />
        <Stat label="Paid" value={money(t.paidTotal || 0)} tone={PASS} />
      </div>

      {msg && <div style={{ fontSize: 12.5, color: INK, marginBottom: 8 }}>{msg}</div>}
      <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        {unpaidIds.length > 0 && <button className="btn" onClick={() => setPaidFor(unpaidIds, true)} style={{ fontSize: 12.5, padding: "7px 12px", background: PASS, color: "#fff", border: 0 }}>✓ Mark all {unpaidIds.length} shown as paid</button>}
        <a className="btn" href={csvHref} style={{ fontSize: 12.5, padding: "7px 12px", textDecoration: "none" }}>⬇ Export CSV</a>
      </div>

      {/* Rows */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 680 }}>
          <thead><tr>
            <th style={th}>Worker</th><th style={th}>Date</th><th style={th}>Site</th><th style={th}>Timing</th>
            <th style={{ ...th, textAlign: "right" }}>Wage</th><th style={{ ...th, textAlign: "center" }}>Status</th><th style={th}></th>
          </tr></thead>
          <tbody>
            {(data.rows || []).length === 0 && <tr><td style={{ ...td, color: MUTE }} colSpan={7}>{busy ? "Loading…" : "No extra payments in this range."}</td></tr>}
            {(data.rows || []).map((r) => (
              <tr key={r.id}>
                <td style={td}><b>{r.workerName}</b>{r.reason ? <div style={{ fontSize: 11, color: MUTE }}>{r.reason}</div> : null}</td>
                <td style={td}>{fmtDay(r.date)}</td>
                <td style={td}>{r.site || "—"}</td>
                <td style={td}>{TIMING_LABEL[r.timing] || "—"}</td>
                <td style={{ ...td, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{money(r.wage)}</td>
                <td style={{ ...td, textAlign: "center" }}>
                  {r.paid
                    ? <span title={`${r.paidByName || ""} ${when(r.paidAt)}`} style={{ fontSize: 11, fontWeight: 800, color: PASS, background: "#e8f5ec", borderRadius: 999, padding: "2px 8px" }}>Paid</span>
                    : <span style={{ fontSize: 11, fontWeight: 800, color: "#a86a1a", background: "#fdf3e6", borderRadius: 999, padding: "2px 8px" }}>Unpaid</span>}
                </td>
                <td style={{ ...td, textAlign: "right" }}>
                  {r.paid
                    ? <button className="btn" onClick={() => setPaidFor([r.id], false)} style={{ fontSize: 11.5, padding: "4px 9px" }}>Undo</button>
                    : <button className="btn" onClick={() => setPaidFor([r.id], true)} style={{ fontSize: 11.5, padding: "4px 9px", background: PASS, color: "#fff", border: 0 }}>Mark paid</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Breakdowns */}
      {(data.bySite || []).length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14, marginTop: 16 }}>
          <Breakdown title="By site" rows={(data.bySite || []).map((s) => ({ label: s.site, count: s.count, total: s.total, unpaid: s.unpaid }))} />
          <Breakdown title="By worker" rows={(data.byWorker || []).map((w) => ({ label: w.workerName, count: w.count, total: w.total, unpaid: w.unpaid }))} />
        </div>
      )}
    </div>
  );
}

function Breakdown({ title, rows }) {
  return (
    <div>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: INK, marginBottom: 6 }}>{title}</div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>{title.replace("By ", "")}</th><th style={{ ...th, textAlign: "center" }}>Days</th><th style={{ ...th, textAlign: "right" }}>Total</th><th style={{ ...th, textAlign: "right" }}>Unpaid</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td style={td}>{r.label}</td>
              <td style={{ ...td, textAlign: "center" }}>{r.count}</td>
              <td style={{ ...td, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{money(r.total)}</td>
              <td style={{ ...td, textAlign: "right", color: r.unpaid > 0 ? FAIL : MUTE, fontVariantNumeric: "tabular-nums" }}>{money(r.unpaid)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- Extra workers list (with wage-change request) -------------------------
function WorkersList({ onRequested }) {
  const [workers, setWorkers] = useState([]);
  const [pending, setPending] = useState({}); // workerId -> {newWage}
  const [editing, setEditing] = useState(null); // workerId
  const [newWage, setNewWage] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch("/api/attendance/workers?kind=EXTRA&all=1").then((r) => (r.ok ? r.json() : { workers: [] })).then((d) => setWorkers(d.workers || [])).catch(() => {});
    fetch("/api/attendance/extra/wage").then((r) => (r.ok ? r.json() : { rows: [] })).then((d) => {
      const m = {}; (d.rows || []).forEach((c) => { m[c.workerId] = c; }); setPending(m);
    }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (w) => {
    setMsg(""); setBusy(true);
    try {
      const r = await fetch("/api/attendance/extra/wage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workerId: w.id, newWage, reason }) });
      const d = await r.json();
      if (!r.ok) { setMsg(d.error || "Could not submit."); setBusy(false); return; }
      setMsg(`Wage change for ${w.name} sent for Overall PM approval.`);
      setEditing(null); setNewWage(""); setReason("");
      load(); onRequested && onRequested();
    } catch { setMsg("Network problem — try again."); }
    setBusy(false);
  };

  return (
    <div>
      {msg && <div style={{ fontSize: 12.5, color: INK, marginBottom: 8 }}>{msg}</div>}
      {workers.length === 0 && <div style={{ fontSize: 13, color: MUTE, padding: 12 }}>No extra workers yet. Register one at the clocking station — tap “+ Worker”, then switch it to “Extra worker”.</div>}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
          <thead><tr><th style={th}>Worker</th><th style={th}>Reason</th><th style={th}>Site</th><th style={th}>Timing</th><th style={{ ...th, textAlign: "right" }}>Wage</th><th style={th}></th></tr></thead>
          <tbody>
            {workers.map((w) => (
              <tr key={w.id}>
                <td style={td}><b>{w.name}</b>{!w.active && <span style={{ fontSize: 11, color: MUTE }}> · inactive</span>}</td>
                <td style={td}>{w.extraReason || "—"}</td>
                <td style={td}>{w.siteName || "—"}</td>
                <td style={td}>{TIMING_LABEL[w.extraTiming] || "—"}</td>
                <td style={{ ...td, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{money(w.extraWage)}</td>
                <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                  {pending[w.id]
                    ? <span style={{ fontSize: 11, fontWeight: 800, color: "#a86a1a", background: "#fdf3e6", borderRadius: 999, padding: "3px 9px" }}>⏳ {money(pending[w.id].oldWage)} → {money(pending[w.id].newWage)}</span>
                    : <button className="btn" onClick={() => { setEditing(w.id); setNewWage(String(w.extraWage ?? "")); setReason(""); }} style={{ fontSize: 11.5, padding: "4px 10px" }}>Change wage</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (() => {
        const w = workers.find((x) => x.id === editing);
        if (!w) return null;
        return (
          <div onClick={() => setEditing(null)} style={{ position: "fixed", inset: 0, background: "#000a", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60 }}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, padding: 18, width: "min(420px, 92vw)" }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: INK }}>Change wage — {w.name}</div>
              <div style={{ fontSize: 12.5, color: MUTE, margin: "4px 0 12px" }}>Current wage <b>{money(w.extraWage)}</b>. The new wage takes effect only after the Overall Project Manager approves it; past payments are unaffected.</div>
              <label style={{ fontSize: 12, color: MUTE }}>New wage<input type="number" min={1} value={newWage} onChange={(e) => setNewWage(e.target.value)} className="input" style={{ width: "100%", padding: 9, marginTop: 3 }} placeholder="e.g. 1200" /></label>
              <label style={{ fontSize: 12, color: MUTE, display: "block", marginTop: 8 }}>Reason (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} className="input" style={{ width: "100%", padding: 9, marginTop: 3 }} placeholder="Why the wage is changing" /></label>
              <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                <button className="btn" onClick={() => setEditing(null)} style={{ flex: 1 }}>Cancel</button>
                <button className="btn btn-primary" disabled={busy || !newWage} onClick={() => submit(w)} style={{ flex: 1 }}>{busy ? "Sending…" : "Send for approval"}</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

// ---- Wage-change approvals (Overall PM) ------------------------------------
function WageApprovals({ canApprove, onChange }) {
  const [rows, setRows] = useState([]);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    fetch("/api/attendance/extra/wage").then((r) => (r.ok ? r.json() : { rows: [] })).then((d) => setRows(d.rows || [])).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const decide = async (id, action) => {
    setBusyId(id); setMsg("");
    try {
      const r = await fetch("/api/attendance/extra/wage", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action }) });
      const d = await r.json();
      if (!r.ok) { setMsg(d.error || "Could not update."); setBusyId(null); return; }
      setMsg(`Wage change ${action === "approve" ? "approved" : "rejected"}.`);
      load(); onChange && onChange();
    } catch { setMsg("Network problem — try again."); }
    setBusyId(null);
  };

  return (
    <div>
      {!canApprove && <div style={{ fontSize: 12.5, color: "#a86a1a", background: "#fdf3e6", borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>Only the <b>Overall Project Manager</b> can approve wage changes. These are shown for reference.</div>}
      {msg && <div style={{ fontSize: 12.5, color: INK, marginBottom: 8 }}>{msg}</div>}
      {rows.length === 0 && <div style={{ fontSize: 13, color: MUTE, padding: 12 }}>✓ No wage changes awaiting approval.</div>}
      {rows.map((c) => (
        <div key={c.id} style={{ border: "1px solid #e6e0d2", borderRadius: 12, padding: 12, marginBottom: 8, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontWeight: 800, color: INK }}>{c.workerName}{c.site ? <span style={{ fontSize: 12, color: MUTE, fontWeight: 500 }}> · {c.site}</span> : null}</div>
            <div style={{ fontSize: 13, marginTop: 2 }}>Wage <b>{money(c.oldWage)}</b> → <b style={{ color: INK }}>{money(c.newWage)}</b></div>
            <div style={{ fontSize: 11.5, color: MUTE, marginTop: 2 }}>{c.reason ? `“${c.reason}” · ` : ""}requested by {c.requestedByName || "—"} · {when(c.createdAt)}</div>
          </div>
          {canApprove && (
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" disabled={busyId === c.id} onClick={() => decide(c.id, "reject")} style={{ fontSize: 12.5, padding: "7px 12px", color: FAIL, borderColor: FAIL }}>Reject</button>
              <button className="btn btn-primary" disabled={busyId === c.id} onClick={() => decide(c.id, "approve")} style={{ fontSize: 12.5, padding: "7px 14px" }}>{busyId === c.id ? "…" : "Approve"}</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div style={{ background: "#faf7f0", border: "1px solid #ece5d6", borderRadius: 10, padding: "8px 14px", minWidth: 96 }}>
      <div style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.4, color: MUTE, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: tone || INK, fontVariantNumeric: "tabular-nums" }}>{value}</div>
    </div>
  );
}
