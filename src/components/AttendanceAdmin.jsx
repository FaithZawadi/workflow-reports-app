"use client";
import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { PaperCard, SectionBar } from "./ui";
import ExtraWorkers from "./ExtraWorkers";
import { GOLD, COAL, INK, MUTE, PASS, FAIL, WAIT } from "@/lib/theme";

const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgoStr = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const money = (n) => (n == null || n === "" ? null : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }));
// Shift units: a full shift = 1, a half = 0.5 — show "2" or "1.5".
const fmtUnits = (u) => (Number.isInteger(Number(u)) ? String(Number(u)) : Number(u).toFixed(1));

export default function AttendanceAdmin() {
  const [tab, setTab] = useState("log");
  // Can this user approve shifts (Managing Director / admin)? Probe the endpoint;
  // 200 → show the Approvals tab with the pending count, 403 → hide it.
  const [canApprove, setCanApprove] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const refreshPending = useCallback(() => {
    fetch("/api/attendance/approvals").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { setCanApprove(true); setPendingCount(d.count || 0); } }).catch(() => {});
  }, []);
  useEffect(() => { refreshPending(); }, [refreshPending]);

  const tabs = [["log", "Clock log"], ["report", "Clocking report"], ["workers", "Workers"], ["wages", "Daily wages"], ["extra", "Extra workers"]];
  if (canApprove) tabs.push(["approvals", "Approvals"]);

  return (
    <div>
      <PaperCard>
        <p className="eyebrow">Attendance</p>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h1 className="h1" style={{ margin: 0 }}>Clocking &amp; attendance</h1>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/get-clock" className="btn" style={{ textDecoration: "none", fontSize: 13, padding: "9px 14px" }}>📲 Install app</Link>
            <Link href="/clock" className="btn btn-primary" style={{ textDecoration: "none", fontSize: 13, padding: "9px 16px" }}>▶ Open clocking station</Link>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Workers clock in/out on the manager’s phone at the clocking station. They are registered once (name + photo) and are not system users.
        </p>
        <div style={{ display: "flex", gap: 6, marginTop: 10, borderBottom: "1px solid #e6e0d2", flexWrap: "wrap" }}>
          {tabs.map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} style={{ background: "none", border: 0, borderBottom: tab === k ? `2px solid ${GOLD}` : "2px solid transparent", color: tab === k ? INK : MUTE, fontWeight: 800, fontSize: 13, padding: "8px 10px", cursor: "pointer" }}>
              {label}{k === "approvals" && pendingCount > 0 ? <span style={{ marginLeft: 5, fontSize: 11, fontWeight: 900, background: FAIL, color: "#fff", borderRadius: 999, padding: "1px 7px" }}>{pendingCount}</span> : null}
            </button>
          ))}
        </div>
        {tab === "log" ? <ClockLog canManage={canApprove} /> : tab === "report" ? <ClockingReport /> : tab === "workers" ? <Workers /> : tab === "extra" ? <ExtraWorkers /> : tab === "approvals" ? <Approvals onChange={refreshPending} /> : <WagesReport />}
      </PaperCard>
    </div>
  );
}

// Managing Director / admin: shifts held for approval (short or double shifts).
function Approvals({ onChange }) {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [acting, setActing] = useState("");
  const load = useCallback(async () => {
    setBusy(true);
    try { const r = await fetch("/api/attendance/approvals"); const d = await r.json(); if (r.ok) setRows(d.pending || []); } catch {}
    setBusy(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const decide = async (id, decision) => {
    setActing(id + decision);
    try {
      const r = await fetch("/api/attendance/approvals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, decision }) });
      if (r.ok) { setRows((rs) => rs.filter((x) => x.id !== id)); onChange && onChange(); }
    } catch {}
    setActing("");
  };

  const td = { fontSize: 13, padding: "9px 8px", borderBottom: "1px solid #f0ebe0", verticalAlign: "middle" };
  const reasonLabel = (x) => x.reason === "DOUBLE" ? "Double shift (more than one shift within 24h)" : x.reason === "SHORT" ? "Early clock-out (left before the full 8h shift)" : x.reason === "FACE" ? "Face didn’t match the registered worker" : "Review";
  const reasonColor = (x) => x.reason === "DOUBLE" ? "#6b4ea0" : x.reason === "FACE" ? "#b03a2e" : "#a86a1a";
  const when = (at) => new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const faceImg = { width: 60, height: 60, borderRadius: 8, objectFit: "cover", border: "1px solid #e6dcc4" };

  return (
    <div style={{ marginTop: 12 }}>
      <p className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>Entries needing your approval before they count toward pay: a <b>face that didn’t match</b> the registered worker, an <b>early clock-out</b> (the worker left before the full 8h shift), and any <b>double shift</b> (more than one shift within 24h of the first clocking). <b>Approve</b> to count it as a full shift, <b>Reject</b> to discard it.</p>
      {rows.length === 0 && !busy && <div style={{ fontSize: 13, padding: 14, textAlign: "center", color: MUTE, background: "#f7f4ec", borderRadius: 10 }}>✓ Nothing waiting for approval.</div>}
      {rows.map((x) => (
        <div key={x.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", border: "1px solid #ecd9b0", background: "#fffdf7", borderRadius: 12, padding: "10px 12px", marginBottom: 8 }}>
          {x.reason === "FACE" && (
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <div style={{ textAlign: "center" }}>
                {x.registeredFace ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={x.registeredFace} alt="" style={faceImg} /> : <div style={{ ...faceImg, background: "#eee" }} />}
                <div style={{ fontSize: 9.5, color: MUTE, marginTop: 2 }}>Registered</div>
              </div>
              <div style={{ textAlign: "center" }}>
                {x.selfie ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={x.selfie} alt="" style={{ ...faceImg, borderColor: "#e4b4ad" }} /> : <div style={{ ...faceImg, background: "#eee" }} />}
                <div style={{ fontSize: 9.5, color: "#b03a2e", marginTop: 2 }}>Clocked in</div>
              </div>
            </div>
          )}
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontWeight: 800, color: INK }}>{x.workerName}{x.jobTitle ? <span style={{ color: MUTE, fontWeight: 400 }}> · {x.jobTitle}</span> : ""}</div>
            <div style={{ fontSize: 12, color: MUTE, marginTop: 2 }}>
              <span style={{ fontWeight: 800, color: reasonColor(x) }}>{x.shift === "NIGHT" ? "🌙 Night" : "☀️ Day"} · {reasonLabel(x)}</span>
              {x.reason === "FACE" && x.matchScore != null ? <span style={{ color: MUTE, fontWeight: 400 }}> · distance {x.matchScore}</span> : null}
            </div>
            <div style={{ fontSize: 11.5, color: MUTE, marginTop: 2 }}>{when(x.at)}{x.site ? ` · ${x.site}` : ""}{x.byManagerName ? ` · by ${x.byManagerName}` : ""}{x.rate != null ? ` · ${money(x.rate)}/shift` : ""}</div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => decide(x.id, "APPROVE")} disabled={!!acting} style={{ border: 0, background: PASS, color: "#fff", fontWeight: 800, fontSize: 13, padding: "9px 16px", borderRadius: 10, cursor: "pointer", opacity: acting === x.id + "APPROVE" ? 0.6 : 1 }}>✓ Approve</button>
            <button onClick={() => decide(x.id, "REJECT")} disabled={!!acting} style={{ border: "1px solid #e4b4ad", background: "#fff", color: FAIL, fontWeight: 800, fontSize: 13, padding: "9px 14px", borderRadius: 10, cursor: "pointer", opacity: acting === x.id + "REJECT" ? 0.6 : 1 }}>✗ Reject</button>
          </div>
        </div>
      ))}
      {busy && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Loading…</div>}
    </div>
  );
}

function ClockLog({ canManage }) {
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [site, setSite] = useState("");
  const [q, setQ] = useState("");
  const [events, setEvents] = useState([]);
  const [withPhotos, setWithPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const when = (at) => new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const qs = new URLSearchParams({ from, to, ...(site.trim() ? { site: site.trim() } : {}), ...(withPhotos ? { photos: "1" } : {}) });
      const r = await fetch(`/api/attendance/events?${qs}`);
      const d = await r.json();
      if (r.ok) setEvents(d.events || []);
    } catch {}
    setBusy(false);
  }, [from, to, site, withPhotos]);
  useEffect(() => { load(); }, [load]);

  const [delId, setDelId] = useState("");
  const del = async (e) => {
    const label = `${e.type === "IN" ? "clock-in" : "clock-out"} for ${e.workerName} on ${when(e.at)}`;
    const extra = e.type === "IN" ? "\n\nThis removes the shift from the pay report. Delete its clock-out too to clear both." : "";
    if (typeof window !== "undefined" && !window.confirm(`Delete this ${label}?${extra}`)) return;
    setDelId(e.id);
    try {
      const r = await fetch(`/api/attendance/events/${e.id}`, { method: "DELETE" });
      if (r.ok) setEvents((arr) => arr.filter((x) => x.id !== e.id));
    } catch {}
    setDelId("");
  };

  const csvHref = `/api/attendance/events?${new URLSearchParams({ from, to, ...(site.trim() ? { site: site.trim() } : {}), format: "csv" })}`;
  const th = { textAlign: "left", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.3, color: MUTE, padding: "6px 8px", borderBottom: "1px solid #e6e0d2", whiteSpace: "nowrap" };
  const td = { fontSize: 13, padding: "7px 8px", borderBottom: "1px solid #f0ebe0", verticalAlign: "middle" };
  const shown = events.filter((e) => !q.trim() || (e.workerName || "").toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 10 }}>
        <label style={{ fontSize: 12, color: MUTE }}>From<br /><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input" style={{ padding: 7 }} /></label>
        <label style={{ fontSize: 12, color: MUTE }}>To<br /><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input" style={{ padding: 7 }} /></label>
        <button className="btn" onClick={() => { setFrom(todayStr()); setTo(todayStr()); }} style={{ fontSize: 12 }}>Today</button>
        <button className="btn" onClick={() => { setFrom(daysAgoStr(6)); setTo(todayStr()); }} style={{ fontSize: 12 }}>7 days</button>
        <button className="btn" onClick={() => { setFrom(daysAgoStr(29)); setTo(todayStr()); }} style={{ fontSize: 12 }}>30 days</button>
        <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Filter by site…" className="input" style={{ padding: 7, fontSize: 12, maxWidth: 140 }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Search casual…" className="input" style={{ padding: 7, fontSize: 12, maxWidth: 170 }} />
        <label style={{ fontSize: 12, color: MUTE, display: "flex", alignItems: "center", gap: 5 }}>
          <input type="checkbox" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} /> Show photos
        </label>
        <a className="btn btn-dark" href={csvHref} style={{ fontSize: 12, textDecoration: "none", marginLeft: "auto" }}>⬇ Export CSV</a>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
          <thead><tr><th style={th}>Worker</th><th style={th}>Site</th><th style={th}>In/Out</th><th style={th}>When</th>{withPhotos && <th style={th}>Photo</th>}<th style={th}>Location</th><th style={th}>By</th>{canManage && <th style={th}></th>}</tr></thead>
          <tbody>
            {shown.length === 0 && !busy && (
              <tr><td style={{ ...td, textAlign: "center", color: MUTE }} colSpan={(withPhotos ? 7 : 6) + (canManage ? 1 : 0)}>{q.trim() ? "No clock-ins match that casual." : "No clock-ins for this range."}</td></tr>
            )}
            {shown.map((e) => (
              <tr key={e.id}>
                <td style={td}><b>{e.workerName}</b>{e.jobTitle ? <span style={{ color: MUTE }}> · {e.jobTitle}</span> : ""}</td>
                <td style={{ ...td, color: e.site ? INK : MUTE }}>{e.site || "—"}</td>
                <td style={td}><span style={{ fontWeight: 800, fontSize: 11, textTransform: "uppercase", color: "#fff", background: e.type === "IN" ? PASS : WAIT, padding: "2px 7px", borderRadius: 4 }}>{e.type}</span>{e.type === "IN" && e.shift ? <span style={{ marginLeft: 5, fontSize: 10.5, fontWeight: 800, padding: "2px 6px", borderRadius: 999, background: e.shift === "NIGHT" ? "#272233" : "#fcefc9", color: e.shift === "NIGHT" ? "#cdbcf2" : "#8a6d00", whiteSpace: "nowrap" }}>{e.shift === "NIGHT" ? "🌙 Night" : "☀️ Day"}</span> : null}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{when(e.at)}{e.type === "IN" && e.approvalStatus === "PENDING" ? <span title="pending MD approval" style={{ marginLeft: 5, color: "#a86a1a", fontWeight: 800 }}>⏳</span> : null}</td>
                {withPhotos && <td style={td}>{e.selfie ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={e.selfie} alt="" onClick={() => setLightbox(e.selfie)} style={{ width: 38, height: 38, borderRadius: 6, objectFit: "cover", cursor: "pointer", border: "1px solid #e6e0d2" }} />) : <span style={{ color: MUTE, fontSize: 12 }}>—</span>}</td>}
                <td style={td}>{e.lat != null ? <a href={`https://www.google.com/maps?q=${e.lat},${e.lng}`} target="_blank" rel="noreferrer" style={{ color: "#8a6d00", fontSize: 12 }}>map</a> : <span style={{ color: MUTE }}>—</span>}</td>
                <td style={{ ...td, color: MUTE, fontSize: 12 }}>{e.byManagerName || "—"}</td>
                {canManage && (
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                    <button className="btn" onClick={() => del(e)} disabled={delId === e.id} title="Delete this clock entry" style={{ fontSize: 12, color: FAIL, padding: "4px 9px" }}>{delId === e.id ? "…" : "🗑 Delete"}</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {busy && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Loading…</div>}

      {lightbox && (
        <div onClick={() => setLightbox(null)} style={{ position: "fixed", inset: 0, background: "#000c", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 20 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="" style={{ maxWidth: "100%", maxHeight: "90vh", borderRadius: 10 }} />
        </div>
      )}
    </div>
  );
}

function WagesReport() {
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [site, setSite] = useState("");
  const [registeredBy, setRegisteredBy] = useState("");
  const [registrars, setRegistrars] = useState([]);
  const [workerId, setWorkerId] = useState("");
  const [workers, setWorkers] = useState([]);
  const [data, setData] = useState({ rows: [], total: 0, paidTotal: 0, unpaidTotal: 0, workerDays: 0, totalUnits: 0, totalPending: 0, unset: 0, canSetPaid: false, adjustFloor: "", today: "" });
  const [busy, setBusy] = useState(false);
  const [paidDate, setPaidDate] = useState(todayStr());
  const [paidBusy, setPaidBusy] = useState(false);
  const [paidMsg, setPaidMsg] = useState("");

  useEffect(() => { fetch("/api/attendance/registrars").then((r) => (r.ok ? r.json() : { registrars: [] })).then((d) => setRegistrars(d.registrars || [])).catch(() => {}); }, []);
  // Roster for the by-casual filter — scoped to the workers this manager may see.
  useEffect(() => {
    const qs = new URLSearchParams({ all: "1", ...(registeredBy ? { registeredBy } : {}) });
    fetch(`/api/attendance/workers?${qs}`).then((r) => (r.ok ? r.json() : { workers: [] })).then((d) => setWorkers(d.workers || [])).catch(() => {});
  }, [registeredBy]);

  const params = () => ({ from, to, ...(site.trim() ? { site: site.trim() } : {}), ...(registeredBy ? { registeredBy } : {}), ...(workerId ? { workerId } : {}) });
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const qs = new URLSearchParams({ from, to, ...(site.trim() ? { site: site.trim() } : {}), ...(registeredBy ? { registeredBy } : {}), ...(workerId ? { workerId } : {}) });
      const r = await fetch(`/api/attendance/wages?${qs}`);
      const d = await r.json();
      if (r.ok) setData({ rows: d.rows || [], total: d.total || 0, paidTotal: d.paidTotal || 0, unpaidTotal: d.unpaidTotal || 0, workerDays: d.workerDays || 0, totalUnits: d.totalUnits || 0, totalPending: d.totalPending || 0, unset: d.unset || 0, canSetPaid: !!d.canSetPaid, adjustFloor: d.adjustFloor || "", today: d.today || "" });
    } catch {}
    setBusy(false);
  }, [from, to, site, registeredBy, workerId]);
  useEffect(() => { load(); }, [load]);

  // Which shift-days may be adjusted: from the server's floor up to today
  // (temporary backlog window). Falls back to "today only" before data loads.
  const canAdjustDay = (day) => data.adjustFloor && data.today && day >= data.adjustFloor && day <= data.today;
  const adjust = async (r, delta) => {
    const reason = window.prompt(
      delta > 0 ? `Add a shift for ${r.workerName} on ${r.date}. Reason, e.g. "double shift — not clocked":` : `Remove a shift for ${r.workerName} on ${r.date}. Reason, e.g. "did not work the full shift":`,
      ""
    );
    if (reason === null) return;
    const res = await fetch("/api/attendance/wages/adjust", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workerId: r.workerId, deltaUnits: delta, reason, day: r.date }) });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not adjust.");
    load();
  };
  const undoAdj = async (id) => {
    const res = await fetch(`/api/attendance/wages/adjust?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).error || "Could not undo.");
    load();
  };

  // Admin: record how far casual wages have been paid (applies to the current
  // site / casual / personnel filters; no filter = all casual workers in scope).
  const markPaidThrough = useCallback(async (through) => {
    setPaidBusy(true); setPaidMsg("");
    try {
      const r = await fetch("/api/attendance/wages/paid-through", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ through, ...(site.trim() ? { site: site.trim() } : {}), ...(registeredBy ? { registeredBy } : {}), ...(workerId ? { workerId } : {}) }),
      });
      const d = await r.json();
      if (!r.ok) { setPaidMsg(d.error || "Could not update."); setPaidBusy(false); return; }
      setPaidMsg(through ? `Marked paid through ${through} for ${d.updated} worker${d.updated === 1 ? "" : "s"}.` : `Cleared the paid-through date for ${d.updated} worker${d.updated === 1 ? "" : "s"}.`);
      await load();
    } catch { setPaidMsg("Network problem — try again."); }
    setPaidBusy(false);
  }, [site, registeredBy, workerId, load]);

  const csvHref = `/api/attendance/wages?${new URLSearchParams({ ...params(), format: "csv" })}`;
  const pdfHref = `/api/attendance/wages/pdf?${new URLSearchParams(params())}`;

  // Group rows by day so each day's wages read together, with a daily subtotal.
  const byDay = useMemo(() => {
    const m = new Map();
    for (const r of data.rows) { if (!m.has(r.date)) m.set(r.date, []); m.get(r.date).push(r); }
    return Array.from(m.entries()); // already date-desc from the API
  }, [data.rows]);

  const th = { textAlign: "left", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.3, color: MUTE, padding: "6px 8px", borderBottom: "1px solid #e6e0d2", whiteSpace: "nowrap" };
  const td = { fontSize: 13, padding: "7px 8px", borderBottom: "1px solid #f0ebe0", verticalAlign: "middle" };
  const dayLabel = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 10 }}>
        <label style={{ fontSize: 12, color: MUTE }}>From<br /><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input" style={{ padding: 7 }} /></label>
        <label style={{ fontSize: 12, color: MUTE }}>To<br /><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input" style={{ padding: 7 }} /></label>
        <button className="btn" onClick={() => { setFrom(todayStr()); setTo(todayStr()); }} style={{ fontSize: 12 }}>Today</button>
        <button className="btn" onClick={() => { setFrom(daysAgoStr(6)); setTo(todayStr()); }} style={{ fontSize: 12 }}>7 days</button>
        <button className="btn" onClick={() => { setFrom(daysAgoStr(29)); setTo(todayStr()); }} style={{ fontSize: 12 }}>30 days</button>
        <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Filter by site…" className="input" style={{ padding: 7, fontSize: 12, maxWidth: 160 }} />
        <label style={{ fontSize: 12, color: MUTE }}>Casual<br />
          <select value={workerId} onChange={(e) => setWorkerId(e.target.value)} className="input" style={{ padding: 7, fontSize: 12.5, width: "auto", maxWidth: 200 }}>
            <option value="">All casuals</option>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}{w.idNumber ? ` · ${w.idNumber}` : ""}</option>)}
          </select>
        </label>
        {registrars.length > 1 && (
          <label style={{ fontSize: 12, color: MUTE }}>Registered by<br />
            <select value={registeredBy} onChange={(e) => setRegisteredBy(e.target.value)} className="input" style={{ padding: 7, fontSize: 12.5, width: "auto", maxWidth: 180 }}>
              <option value="">All personnel</option>
              {registrars.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <div style={{ display: "flex", gap: 8, marginLeft: "auto" }}>
          <a className="btn" href={csvHref} style={{ fontSize: 12, textDecoration: "none" }}>⬇ CSV</a>
          <a className="btn btn-dark" href={pdfHref} target="_blank" rel="noreferrer" style={{ fontSize: 12, textDecoration: "none" }}>⬇ PDF (accumulated)</a>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <Stat label="Worker-days" value={data.workerDays} />
        <Stat label="Shifts (units)" value={fmtUnits(data.totalUnits)} />
        {data.totalPending > 0 && <Stat label="Pending MD" value={data.totalPending} warn />}
        <Stat label="Total wages" value={money(data.total) || "0"} />
        <Stat label="Unpaid" value={money(data.unpaidTotal) || "0"} warn />
        <Stat label="Paid" value={money(data.paidTotal) || "0"} />
        {data.unset > 0 && <Stat label="No rate set" value={data.unset} warn />}
      </div>

      {data.canSetPaid && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10, padding: "8px 10px", background: "#faf7ef", border: "1px solid #efe9db", borderRadius: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: INK }}>Mark casual wages paid through:</span>
          <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} className="input" style={{ padding: 6 }} />
          <button className="btn" disabled={paidBusy || !paidDate} onClick={() => markPaidThrough(paidDate)} style={{ fontSize: 12.5, padding: "6px 12px", background: PASS, color: "#fff", border: 0 }}>
            {paidBusy ? "…" : `Apply${site.trim() ? ` · ${site.trim()}` : workerId ? " · this casual" : " · all casuals"}`}
          </button>
          <button className="btn" disabled={paidBusy} onClick={() => markPaidThrough(null)} style={{ fontSize: 12.5, padding: "6px 10px" }}>Clear</button>
          {paidMsg && <span style={{ fontSize: 12, color: INK }}>{paidMsg}</span>}
        </div>
      )}

      <p className="muted" style={{ fontSize: 12, marginTop: -2, marginBottom: 8 }}>
        A full shift is an 8-hour day, inside a 10-hour window from clock-in (the extra 2h covers clocking in late); extra clock in/outs within that window are the same shift. Full shifts only — no half shifts. <b>Today’s shift counts as full the moment a worker clocks in</b>, so closing-day wages can be paid early. An early clock-out (before the full shift) on a past day is held for MD approval. Pay = full shifts × the rate. Use <b>+1 / −1</b> under Adjust to add a shift a worker worked but wasn’t clocked for (e.g. a double) or remove one that shouldn’t be paid{data.adjustFloor && data.today && data.adjustFloor < data.today ? <> — allowed from <b>{data.adjustFloor}</b> to today (set the date range above to see those days)</> : " — today only"}. Workers with no rate set show a dash — set it under <b>Workers</b>.
      </p>

      {data.rows.length === 0 && !busy && <div className="muted" style={{ fontSize: 13, padding: 12 }}>No attendance in this range.</div>}

      <div style={{ overflowX: "auto" }}>
        {byDay.map(([date, rows]) => {
          const daySum = rows.reduce((s, r) => s + (Number(r.pay) || 0), 0);
          const dayShifts = rows.reduce((s, r) => s + (Number(r.units) || 0), 0);
          return (
            <div key={date} style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "4px 8px", background: "#faf7ef", borderRadius: 6, border: "1px solid #efe9db" }}>
                <b style={{ fontSize: 13, color: INK }}>{dayLabel(date)}</b>
                <span style={{ fontSize: 12.5, color: INK, fontWeight: 700 }}>{rows.length} worker{rows.length === 1 ? "" : "s"} · {fmtUnits(dayShifts)} shift{dayShifts === 1 ? "" : "s"} · {money(daySum) || "0"}</span>
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
                <thead><tr><th style={th}>Worker</th><th style={th}>Site</th><th style={{ ...th, textAlign: "center" }}>Shifts</th><th style={{ ...th, textAlign: "right" }}>Rate/shift</th><th style={{ ...th, textAlign: "right" }}>Pay</th><th style={{ ...th, textAlign: "center" }}>Adjust</th></tr></thead>

                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td style={td}>
                        <div><b>{r.workerName}</b>{r.jobTitle ? <span style={{ color: MUTE }}> · {r.jobTitle}</span> : ""}</div>
                        <div style={{ fontSize: 11.5, marginTop: 1 }}>{r.phone ? <a href={`tel:${r.phone}`} style={{ color: "#2d6a40", textDecoration: "none", fontWeight: 700 }}>📱 {r.phone}</a> : <span style={{ color: MUTE }}>📱 no phone</span>}</div>
                      </td>
                      <td style={{ ...td, color: r.site ? INK : MUTE }}>{r.site || "—"}</td>
                      <td style={{ ...td, textAlign: "center", fontWeight: r.units > 1 ? 800 : 400, color: r.units > 1 ? "#2d6a40" : INK }}>{fmtUnits(r.units)}{r.half ? <span style={{ color: MUTE, fontSize: 11 }}> ({r.full ? `${r.full}+` : ""}½{r.half > 1 ? `×${r.half}` : ""})</span> : ""}{r.pending ? <span title="pending MD approval" style={{ color: "#a86a1a" }}> ⏳{r.pending}</span> : ""}</td>
                      <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color: r.rate == null ? FAIL : MUTE }}>{r.rate == null ? "—" : money(r.rate)}</td>
                      <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: r.pay == null ? FAIL : INK }}>
                        {r.pay == null ? "—" : money(r.pay)}
                        <div style={{ marginTop: 2 }}>
                          <span style={{ fontSize: 9.5, fontWeight: 800, color: r.paid ? "#2d6a40" : "#a86a1a", background: r.paid ? "#e8f5ec" : "#fdf3e6", borderRadius: 999, padding: "1px 6px" }}>{r.paid ? "Paid" : "Unpaid"}</span>
                        </div>
                      </td>
                      <td style={{ ...td, textAlign: "center", whiteSpace: "nowrap" }}>
                        {canAdjustDay(date) ? (
                          <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                            <button className="btn" onClick={() => adjust(r, 1)} title="Add a shift worked but not clocked (e.g. double shift)" style={{ fontSize: 11, padding: "2px 7px", color: "#2d6a40" }}>+1</button>
                            <button className="btn" onClick={() => adjust(r, -1)} title="Remove a shift that shouldn't be paid" style={{ fontSize: 11, padding: "2px 7px", color: "#B03A2E" }}>−1</button>
                          </span>
                        ) : <span style={{ color: MUTE }} title="Outside the adjustment window">🔒</span>}
                        {r.adjustments && r.adjustments.length > 0 && (
                          <div style={{ marginTop: 3, display: "flex", flexDirection: "column", gap: 1, textAlign: "left" }}>
                            {r.adjustments.map((a) => (
                              <span key={a.id} style={{ fontSize: 10, color: MUTE }}>
                                <b style={{ color: a.deltaUnits > 0 ? "#2d6a40" : "#B03A2E" }}>{a.deltaUnits > 0 ? `+${a.deltaUnits}` : a.deltaUnits}</b>
                                {a.reason ? ` ${a.reason}` : ""}
                                {canAdjustDay(date) && <button onClick={() => undoAdj(a.id)} title="Undo" style={{ marginLeft: 4, border: 0, background: "transparent", color: "#B03A2E", cursor: "pointer", fontWeight: 800 }}>×</button>}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      {busy && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Loading…</div>}
    </div>
  );
}

// Day / Night chips per shift, coloured by tier (full / half / pending / rejected).
function ShiftChips({ details }) {
  if (!details || !details.length) return <span style={{ color: MUTE }}>—</span>;
  return (
    <span style={{ display: "inline-flex", gap: 3, flexWrap: "wrap", justifyContent: "center" }}>
      {details.map((d, i) => {
        const night = d.label === "NIGHT";
        const base = night ? "🌙" : "☀️";
        let suffix = "", bg = night ? "#272233" : "#fcefc9", fg = night ? "#cdbcf2" : "#8a6d00";
        if (d.tier === "half") { suffix = " ½"; }
        else if (d.tier === "pending") { suffix = " ⏳"; bg = "#fdf3e6"; fg = "#a86a1a"; }
        else if (d.tier === "rejected") { suffix = " ✗"; bg = "#fdecea"; fg = FAIL; }
        else if (d.tier === "inprogress") { suffix = " ·"; }
        const title = d.tier === "pending" ? `Pending MD approval (${(d.reason || "").toLowerCase() || "review"})` : d.tier;
        return <span key={i} title={title} style={{ fontSize: 10.5, fontWeight: 800, padding: "2px 6px", borderRadius: 999, background: bg, color: fg, whiteSpace: "nowrap" }}>{base}{night ? " Night" : " Day"}{suffix}</span>;
      })}
    </span>
  );
}

function Stat({ label, value, warn }) {
  return (
    <div style={{ border: `1px solid ${warn ? "#e8c9a0" : "#e6e0d2"}`, background: warn ? "#fdf3e6" : "#fff", borderRadius: 10, padding: "8px 14px", minWidth: 110 }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.3, color: MUTE, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: warn ? "#a86a1a" : INK }}>{value}</div>
    </div>
  );
}

// Daily / weekly / monthly clocking timesheet — hours worked per worker from
// paired IN→OUT events, with period totals and CSV export.
function ClockingReport() {
  const [period, setPeriod] = useState("day");
  const [date, setDate] = useState(todayStr());
  const [site, setSite] = useState("");
  const [sites, setSites] = useState([]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { fetch("/api/attendance/sites").then((r) => (r.ok ? r.json() : { sites: [] })).then((d) => setSites(d.sites || [])).catch(() => {}); }, []);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const qs = new URLSearchParams({ period, date, ...(site.trim() ? { site: site.trim() } : {}) });
      const r = await fetch(`/api/attendance/report?${qs}`);
      const d = await r.json();
      if (r.ok) setData(d);
    } catch {}
    setBusy(false);
  }, [period, date, site]);
  useEffect(() => { load(); }, [load]);

  const csvHref = `/api/attendance/report?${new URLSearchParams({ period, date, ...(site.trim() ? { site: site.trim() } : {}), format: "csv" })}`;

  const shift = (dir) => {
    const d = new Date(date + "T12:00:00");
    if (period === "week") d.setDate(d.getDate() + dir * 7);
    else if (period === "month") d.setMonth(d.getMonth() + dir);
    else d.setDate(d.getDate() + dir);
    const next = d.toISOString().slice(0, 10);
    if (next <= todayStr() || dir < 0) setDate(next);
  };

  const hm = (m) => { if (!m) return "—"; const h = Math.floor(m / 60), mm = Math.round(m % 60); return `${h}h${mm ? ` ${mm}m` : ""}`; };
  const fmtDay = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });
  const rangeLabel = data ? (period === "day" ? fmtDay(data.from) : `${fmtDay(data.from)} – ${fmtDay(data.to)}`) : "";
  const totalMin = data?.totals?.minutes || 0;

  const th = { textAlign: "left", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.3, color: MUTE, padding: "6px 8px", borderBottom: "1px solid #e6e0d2", whiteSpace: "nowrap" };
  const td = { fontSize: 13, padding: "7px 8px", borderBottom: "1px solid #f0ebe0", verticalAlign: "middle", whiteSpace: "nowrap" };
  const seg = (on) => ({ fontSize: 12.5, fontWeight: 800, padding: "7px 14px", borderRadius: 8, border: "1px solid #e6e0d2", background: on ? COAL : "#fff", color: on ? GOLD : MUTE, cursor: "pointer" });

  const rows = data?.workers || [];

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {[["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]].map(([k, l]) => (
          <button key={k} onClick={() => setPeriod(k)} style={seg(period === k)}>{l}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <button className="btn" onClick={() => shift(-1)} style={{ fontSize: 13, padding: "6px 10px" }}>←</button>
        <div style={{ fontWeight: 800, color: INK, fontSize: 14, minWidth: 150, textAlign: "center" }}>{rangeLabel || "…"}</div>
        <button className="btn" onClick={() => shift(1)} disabled={data && data.to >= todayStr()} style={{ fontSize: 13, padding: "6px 10px" }}>→</button>
        <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} className="input" style={{ padding: 7, width: "auto" }} />
        <select value={site} onChange={(e) => setSite(e.target.value)} className="input" style={{ padding: 7, fontSize: 12.5, width: "auto", maxWidth: 180 }}>
          <option value="">All sites</option>
          {sites.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
        </select>
        <a className="btn btn-dark" href={csvHref} style={{ fontSize: 12, textDecoration: "none", marginLeft: "auto" }}>⬇ Export CSV</a>
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <Stat label="Workers" value={rows.length} />
        <Stat label="Worker-days" value={data?.totals?.workerDays || 0} />
        <Stat label="Shifts (units)" value={fmtUnits(data?.totals?.units || 0)} />
        {(data?.totals?.pending || 0) > 0 && <Stat label="Pending MD" value={data.totals.pending} warn />}
        <Stat label="Total hours" value={hm(totalMin)} />
      </div>

      {rows.length === 0 && !busy && <div className="muted" style={{ fontSize: 13, padding: 12 }}>No clock-ins in this period.</div>}

      {rows.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: period === "day" ? 520 : 560 }}>
            <thead>
              {period === "day" ? (
                <tr><th style={th}>Worker</th><th style={th}>Site</th><th style={th}>First in</th><th style={th}>Last out</th><th style={{ ...th, textAlign: "center" }}>Shift(s)</th><th style={{ ...th, textAlign: "center" }}>Units</th><th style={{ ...th, textAlign: "right" }}>Hours</th></tr>
              ) : period === "week" ? (
                <tr><th style={th}>Worker</th>{(data?.days || []).map((d) => <th key={d} style={{ ...th, textAlign: "center" }}>{new Date(d + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short" })}<br /><span style={{ color: "#b6ab93" }}>{d.slice(8)}</span></th>)}<th style={{ ...th, textAlign: "center" }}>Units</th><th style={{ ...th, textAlign: "center" }}>Days</th><th style={{ ...th, textAlign: "right" }}>Total</th></tr>
              ) : (
                <tr><th style={th}>Worker</th><th style={th}>Site</th><th style={{ ...th, textAlign: "center" }}>Units</th><th style={{ ...th, textAlign: "center" }}>Days</th><th style={{ ...th, textAlign: "right" }}>Total hours</th><th style={{ ...th, textAlign: "right" }}>Rate/shift</th><th style={{ ...th, textAlign: "right" }}>Est. pay</th></tr>
              )}
            </thead>
            <tbody>
              {rows.map((w) => {
                const first = period === "day" ? w.perDay[data.from] : null;
                return (
                  <tr key={w.id}>
                    <td style={td}>
                      <div><b>{w.name}</b>{w.jobTitle ? <span style={{ color: MUTE }}> · {w.jobTitle}</span> : ""}</div>
                      <div style={{ fontSize: 11.5, marginTop: 1 }}>{w.phone ? <a href={`tel:${w.phone}`} style={{ color: "#2d6a40", textDecoration: "none", fontWeight: 700 }}>📱 {w.phone}</a> : <span style={{ color: MUTE }}>📱 no phone</span>}</div>
                    </td>
                    {period === "day" && <><td style={{ ...td, color: w.site ? INK : MUTE }}>{w.site || "—"}</td><td style={td}>{first?.firstIn || "—"}</td><td style={td}>{first?.lastOut || (first?.open ? (first.autoOut ? <span style={{ color: WAIT }}>{first.autoOut} · auto</span> : "— (in)") : "—")}</td><td style={{ ...td, textAlign: "center" }}><ShiftChips details={first?.details} /></td><td style={{ ...td, textAlign: "center", fontWeight: (first?.units || 0) > 1 ? 800 : 400, color: (first?.units || 0) > 1 ? "#2d6a40" : INK }}>{fmtUnits(first?.units || 0)}{first?.pending ? <span style={{ color: "#a86a1a" }}> ⏳</span> : null}</td><td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{hm(w.totalMinutes)}</td></>}
                    {period === "week" && <>{data.days.map((d) => <td key={d} style={{ ...td, textAlign: "center", color: w.perDay[d] ? INK : "#cfc8ba", fontVariantNumeric: "tabular-nums" }}>{w.perDay[d] ? hm(w.perDay[d].minutes) : "·"}</td>)}<td style={{ ...td, textAlign: "center", fontWeight: 800, color: "#2d6a40" }}>{fmtUnits(w.totalUnits)}{w.totalPending ? <span style={{ color: "#a86a1a" }}> ⏳</span> : null}</td><td style={{ ...td, textAlign: "center" }}>{w.daysPresent}</td><td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{hm(w.totalMinutes)}</td></>}
                    {period === "month" && <><td style={{ ...td, color: w.site ? INK : MUTE }}>{w.site || "—"}</td><td style={{ ...td, textAlign: "center", fontWeight: 800, color: "#2d6a40" }}>{fmtUnits(w.totalUnits)}{w.totalPending ? <span style={{ color: "#a86a1a" }}> ⏳</span> : null}</td><td style={{ ...td, textAlign: "center" }}>{w.daysPresent}</td><td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{hm(w.totalMinutes)}</td><td style={{ ...td, textAlign: "right", color: w.dailyWage != null ? INK : MUTE }}>{w.dailyWage != null ? money(w.dailyWage) : "—"}</td><td style={{ ...td, textAlign: "right", fontWeight: 700, color: w.dailyWage != null ? INK : MUTE }}>{w.dailyWage != null ? money(w.totalUnits * w.dailyWage) : "—"}</td></>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {busy && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Loading…</div>}
      <p className="muted" style={{ fontSize: 11.5, marginTop: 8 }}>Full shifts only — a full shift = 1, there are no half shifts. Working the full 8h day (within the 10h window) earns a full shift; a worker who doesn’t clock out is auto-clocked-out at the 10h mark and credited a full shift. An early clock-out (before the full shift), and any double shift (more than one shift within 24h of the first clocking), are held for Managing Director approval (⏳) and don’t count until approved. “Est. pay” = full shifts × the worker’s rate.</p>
    </div>
  );
}

function Workers() {
  const [workers, setWorkers] = useState([]);
  const [sites, setSites] = useState([]);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [siteFilter, setSiteFilter] = useState("all"); // "all" | "none" | <site name>
  const [editing, setEditing] = useState(null); // worker id being site-changed
  const [pickSite, setPickSite] = useState("");
  const [expanded, setExpanded] = useState(null); // worker id showing details
  const [details, setDetails] = useState({}); // id -> { idPhoto, idPhotoBack, ... } loaded on demand
  const [lightbox, setLightbox] = useState(null);
  const [editDetail, setEditDetail] = useState(null); // worker id being detail-edited
  const [form, setForm] = useState({ phone: "", jobTitle: "", gender: "", address: "", nextOfKin: "", nextOfKinPhone: "", dailyWage: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try { const r = await fetch("/api/attendance/workers?all=1&kind=CASUAL"); const d = await r.json(); if (r.ok) setWorkers(d.workers || []); } catch {}
    setBusy(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetch("/api/attendance/sites").then((r) => (r.ok ? r.json() : { sites: [] })).then((d) => setSites(d.sites || [])).catch(() => {}); }, []);

  const toggle = async (w) => {
    await fetch(`/api/attendance/workers/${w.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: !w.active }) });
    load();
  };
  // Open/close a worker's detail panel, loading the heavy ID photos on demand.
  const openManage = async (w) => {
    if (expanded === w.id) { setExpanded(null); return; }
    setExpanded(w.id);
    if (!details[w.id]) {
      try { const r = await fetch(`/api/attendance/workers/${w.id}`); const d = await r.json(); if (r.ok) setDetails((m) => ({ ...m, [w.id]: d.worker || {} })); } catch {}
    }
  };
  const startEdit = (w) => { setEditing(w.id); setPickSite(w.siteId || ""); };
  const saveSite = async (w) => {
    await fetch(`/api/attendance/workers/${w.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ siteId: pickSite || null }) });
    setEditing(null); load();
  };
  const startDetail = (w) => {
    setEditDetail(w.id);
    setForm({ phone: w.phone || "", jobTitle: w.jobTitle || "", gender: w.gender || "", address: w.address || "", nextOfKin: w.nextOfKin || "", nextOfKinPhone: w.nextOfKinPhone || "", dailyWage: w.dailyWage == null ? "" : String(w.dailyWage) });
  };
  const saveDetail = async (w) => {
    setSaving(true);
    try {
      // Contact details are editable; the ID number and ID photos stay locked
      // (the server rejects any attempt to change identity).
      await fetch(`/api/attendance/workers/${w.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: form.phone, jobTitle: form.jobTitle, gender: form.gender, address: form.address, nextOfKin: form.nextOfKin, nextOfKinPhone: form.nextOfKinPhone, dailyWage: form.dailyWage === "" ? null : form.dailyWage }),
      });
      setEditDetail(null); await load();
    } catch {}
    setSaving(false);
  };

  // Distinct registered site names present on workers, for the filter dropdown.
  const siteNames = Array.from(new Set(workers.map((w) => w.siteName).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const shown = workers.filter((w) => {
    if (siteFilter === "none" && w.siteName) return false;
    if (siteFilter !== "all" && siteFilter !== "none" && w.siteName !== siteFilter) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [w.name, w.idNumber, w.phone, w.jobTitle, w.siteName].some((v) => String(v || "").toLowerCase().includes(s));
  });
  const byFilterCount = siteFilter === "all" ? workers.length : shown.length;

  return (
    <div style={{ marginTop: 12 }}>
      <SectionBar>Registered workers <span style={{ fontWeight: 400, textTransform: "none", fontSize: 11, color: MUTE }}>· {byFilterCount} shown · register new ones at the clocking station</span></SectionBar>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "10px 0" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ID, phone…" className="input" style={{ flex: "1 1 200px", padding: 8, fontSize: 13 }} />
        <select value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} className="input" style={{ padding: 8, fontSize: 13, width: "auto", maxWidth: 220 }}>
          <option value="all">All sites ({workers.length})</option>
          {siteNames.map((s) => <option key={s} value={s}>{s} ({workers.filter((w) => w.siteName === s).length})</option>)}
          <option value="none">No site ({workers.filter((w) => !w.siteName).length})</option>
        </select>
      </div>

      {workers.length === 0 && !busy && <div className="muted" style={{ fontSize: 13, padding: 12 }}>No workers registered yet. Open the clocking station to add them.</div>}
      {workers.length > 0 && shown.length === 0 && <div className="muted" style={{ fontSize: 13, padding: 12 }}>No workers match this filter.</div>}

      <div style={{ display: "grid", gap: 6 }}>
        {shown.map((w) => (
          <div key={w.id} style={{ border: "1px solid #e6e0d2", borderRadius: 10, opacity: w.active ? 1 : 0.6, background: "#fff" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 10px" }}>
              <div style={{ width: 38, height: 38, borderRadius: "50%", overflow: "hidden", background: "#f0ebe0", flexShrink: 0 }}>
                {w.photo ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={w.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />) : <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: MUTE, fontWeight: 800 }}>{w.name[0]?.toUpperCase()}</div>}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: INK, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.name}{!w.active && <span style={{ color: FAIL, fontSize: 11, fontWeight: 800 }}> · inactive</span>}</div>
                <div style={{ fontSize: 11.5, color: MUTE, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{[w.jobTitle, w.idNumber ? `ID ${w.idNumber}` : null, w.phone, w.dailyWage != null ? `${money(w.dailyWage)}/shift` : null].filter(Boolean).join(" · ") || "—"}</div>
              </div>
              <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: w.siteName ? "#eef3ee" : "#f3efe6", color: w.siteName ? "#2d6a40" : MUTE, whiteSpace: "nowrap", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis" }}>📍 {w.siteName || "No site"}</span>
              <button className="btn" onClick={() => openManage(w)} style={{ fontSize: 12, flexShrink: 0 }}>{expanded === w.id ? "Close" : "Manage"}</button>
            </div>

            {expanded === w.id && editDetail !== w.id && editing !== w.id && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "0 10px 10px" }}>
                <button className="btn" onClick={() => startEdit(w)} style={{ fontSize: 12 }}>Change site</button>
                <button className="btn" onClick={() => startDetail(w)} style={{ fontSize: 12 }}>Edit contact / wage</button>
                <button className="btn" onClick={() => toggle(w)} style={{ fontSize: 12, color: w.active ? FAIL : PASS }}>{w.active ? "Deactivate" : "Reactivate"}</button>
              </div>
            )}

            {editDetail === w.id && (
              <div style={{ padding: "0 10px 10px", display: "grid", gap: 8 }}>
                <div style={{ background: "#faf7ef", border: "1px solid #e6e0d2", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.3, color: MUTE }}>Edit contact details &amp; wage</div>
                  <div style={{ fontSize: 11, color: MUTE }}>Name, ID number and ID photos can’t be changed. Contacts below can.</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <label style={{ fontSize: 12, color: MUTE }}>Phone<input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="+254…" /></label>
                    <label style={{ fontSize: 12, color: MUTE }}>Job title<input value={form.jobTitle} onChange={(e) => setForm((f) => ({ ...f, jobTitle: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="e.g. Casual" /></label>
                    <label style={{ fontSize: 12, color: MUTE }}>Gender<input value={form.gender} onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="Male / Female" /></label>
                    <label style={{ fontSize: 12, color: MUTE }}>Rate per shift<input type="number" min={0} inputMode="decimal" value={form.dailyWage} onChange={(e) => setForm((f) => ({ ...f, dailyWage: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="e.g. 800" /></label>
                  </div>
                  <label style={{ fontSize: 12, color: MUTE }}>Home address<input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="Estate / town" /></label>
                  <label style={{ fontSize: 12, color: MUTE }}>Next of kin<input value={form.nextOfKin} onChange={(e) => setForm((f) => ({ ...f, nextOfKin: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="Name" /></label>
                  <label style={{ fontSize: 12, color: MUTE }}>Next of kin phone<input value={form.nextOfKinPhone} onChange={(e) => setForm((f) => ({ ...f, nextOfKinPhone: e.target.value }))} className="input" style={{ width: "100%", padding: 8, marginTop: 2 }} placeholder="+254…" /></label>
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button className="btn" onClick={() => setEditDetail(null)} style={{ fontSize: 12 }}>Cancel</button>
                    <button className="btn btn-primary" onClick={() => saveDetail(w)} disabled={saving} style={{ fontSize: 12 }}>{saving ? "Saving…" : "Save"}</button>
                  </div>
                </div>
              </div>
            )}

            {editing === w.id && (
              <div style={{ display: "flex", gap: 8, padding: "0 10px 10px", alignItems: "center" }}>
                <select value={pickSite} onChange={(e) => setPickSite(e.target.value)} className="input" style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                  <option value="">— No site —</option>
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ""}</option>)}
                </select>
                <button className="btn" onClick={() => setEditing(null)} style={{ fontSize: 12 }}>Cancel</button>
                <button className="btn btn-primary" onClick={() => saveSite(w)} style={{ fontSize: 12 }}>Save</button>
              </div>
            )}

            {expanded === w.id && (
              <div style={{ padding: "0 10px 10px", display: "grid", gap: 6, fontSize: 12.5, color: INK }}>
                {!details[w.id] ? (
                  <span style={{ color: MUTE }}>Loading ID document…</span>
                ) : details[w.id].idPhoto || details[w.id].idPhotoBack ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {details[w.id].idPhoto && (
                      <div>
                        <div style={{ fontSize: 10.5, color: MUTE, fontWeight: 700, marginBottom: 2 }}>ID front</div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={details[w.id].idPhoto} alt="ID front" onClick={() => setLightbox(details[w.id].idPhoto)} style={{ width: 150, borderRadius: 8, border: "1px solid #e6e0d2", cursor: "zoom-in" }} />
                      </div>
                    )}
                    {details[w.id].idPhotoBack && (
                      <div>
                        <div style={{ fontSize: 10.5, color: MUTE, fontWeight: 700, marginBottom: 2 }}>ID back</div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={details[w.id].idPhotoBack} alt="ID back" onClick={() => setLightbox(details[w.id].idPhotoBack)} style={{ width: 150, borderRadius: 8, border: "1px solid #e6e0d2", cursor: "zoom-in" }} />
                      </div>
                    )}
                  </div>
                ) : <span style={{ color: MUTE }}>No ID document on file.</span>}
                <div><b>Gender:</b> {w.gender || "—"} · <b>Address:</b> {w.address || "—"}</div>
                <div><b>Next of kin:</b> {w.nextOfKin || "—"}{w.nextOfKinPhone ? ` (${w.nextOfKinPhone})` : ""}</div>
                <div><b>Rate per shift:</b> {w.dailyWage != null ? `${money(w.dailyWage)} / shift` : "—"}</div>
                <div style={{ color: MUTE }}>Registered by {w.registeredByName || "—"}{w.createdAt ? ` · ${new Date(w.createdAt).toLocaleDateString()}` : ""}
                  {details[w.id] && details[w.id].regLat != null ? <> · <a href={`https://www.google.com/maps?q=${details[w.id].regLat},${details[w.id].regLng}`} target="_blank" rel="noreferrer" style={{ color: "#8a6d00" }}>registered location</a></> : null}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      {lightbox && (
        <div onClick={() => setLightbox(null)} style={{ position: "fixed", inset: 0, background: "#000c", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="ID document" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 10 }} />
        </div>
      )}
    </div>
  );
}
