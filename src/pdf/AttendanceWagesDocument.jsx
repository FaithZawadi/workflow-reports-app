import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import "./fonts";
import { PdfHeader, PdfFooter, TitlePill, R } from "./shared";

const GOLD = "#F5A800";
const COAL = "#161310";
const INK = "#26221C";
const MUTE = "#6B6355";
const FAIL = "#B03A2E";

const money = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

const s = StyleSheet.create({
  page: { paddingTop: 26, paddingBottom: 72, paddingHorizontal: 32, fontFamily: "QSans", fontSize: 8.5, color: INK },
  sub: { fontSize: 8.5, color: MUTE, marginTop: 2 },
  note: { fontSize: 7.4, color: MUTE, marginTop: 3, lineHeight: 1.35 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: "#E4DCCB", alignItems: "stretch" },
  th: { fontSize: 7, fontFamily: "QSansBold", color: "#fff", backgroundColor: COAL, paddingVertical: 5, paddingHorizontal: 4 },
  td: { fontSize: 8, color: INK, paddingVertical: 5, paddingHorizontal: 4, justifyContent: "center" },
  tdName: { fontSize: 8.4, color: INK, fontFamily: "QSansBold" },
  tdSmall: { fontSize: 6.8, color: MUTE },
  num: { fontFamily: "Courier" },
  // column widths
  cNo: { width: "4%", textAlign: "center" },
  cWorker: { width: "23%" },
  cPhone: { width: "14%" },
  cSite: { width: "14%" },
  cDays: { width: "7%", textAlign: "center" },
  cShifts: { width: "9%", textAlign: "center" },
  cPend: { width: "8%", textAlign: "center" },
  cRate: { width: "10%", textAlign: "right" },
  cPay: { width: "11%", textAlign: "right" },
  totRow: { flexDirection: "row", backgroundColor: COAL, marginTop: 2, paddingVertical: 7, paddingHorizontal: 4, alignItems: "center" },
  totLabel: { fontSize: 9, fontFamily: "QSansBold", color: GOLD, letterSpacing: 0.5, flex: 1 },
  totCell: { fontSize: 9, fontFamily: "QSansBold", color: "#fff" },
  totPay: { fontSize: 10.5, fontFamily: "Courier-Bold", color: GOLD },
});

// Accumulated wages: one line per casual, summing every day and shift they
// worked over the selected period. Pay = shifts worked × the worker's per-shift
// rate.
export function AttendanceWagesDocument({ rows = [], totals = {}, extraRows = [], extraTotals = {}, filterLabel, rangeLabel, generatedByName, logoSrc }) {
  return (
    <Document>
      <Page size="A4" style={s.page} wrap>
        <PdfHeader
          logoSrc={logoSrc}
          kind="management"
          meta={[
            { k: "Period", v: rangeLabel || "All time" },
            { k: "Generated", v: new Date().toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) },
            ...(generatedByName ? [{ k: "By", v: generatedByName }] : []),
          ]}
        />

        <TitlePill title="Accumulated wages" status={{ label: `${rows.length} worker${rows.length === 1 ? "" : "s"}`, bg: R.COAL, color: R.GOLD }} />
        <Text style={s.sub}>{filterLabel ? `${filterLabel} · ` : ""}shifts &amp; days summed per casual</Text>

        <View style={[s.row, { marginTop: 10 }]} fixed>
          <Text style={[s.th, s.cNo]}>#</Text>
          <Text style={[s.th, s.cWorker]}>Worker</Text>
          <Text style={[s.th, s.cPhone]}>Phone</Text>
          <Text style={[s.th, s.cSite]}>Site</Text>
          <Text style={[s.th, s.cDays]}>Days</Text>
          <Text style={[s.th, s.cShifts]}>Shifts</Text>
          <Text style={[s.th, s.cPend]}>Pend.</Text>
          <Text style={[s.th, s.cRate]}>Rate/shift</Text>
          <Text style={[s.th, s.cPay]}>Pay</Text>
        </View>

        {rows.length === 0 ? (
          <Text style={[s.sub, { marginTop: 10 }]}>No attendance in this period.</Text>
        ) : (
          rows.map((r, i) => (
            <View style={[s.row, { backgroundColor: i % 2 ? "#FBF8F1" : "#fff" }]} key={i} wrap={false}>
              <Text style={[s.td, s.cNo, s.num, { color: MUTE }]}>{i + 1}</Text>
              <View style={[s.td, s.cWorker]}>
                <Text style={s.tdName}>{r.workerName}</Text>
                {r.jobTitle ? <Text style={s.tdSmall}>{r.jobTitle}</Text> : null}
              </View>
              <Text style={[s.td, s.cPhone, s.num]}>{r.phone || "—"}</Text>
              <Text style={[s.td, s.cSite]}>{r.site || "—"}</Text>
              <Text style={[s.td, s.cDays, s.num]}>{r.days}</Text>
              <Text style={[s.td, s.cShifts, s.num, r.units > r.days ? { fontFamily: "Courier-Bold", color: "#2d6a40" } : {}]}>{Number.isInteger(r.units) ? r.units : r.units.toFixed(1)}</Text>
              <Text style={[s.td, s.cPend, s.num, r.pending ? { fontFamily: "Courier-Bold", color: "#946B00" } : { color: MUTE }]}>{r.pending || "—"}</Text>
              <Text style={[s.td, s.cRate, s.num, r.rate == null ? { color: FAIL } : {}]}>{r.rate == null ? "— no rate" : money(r.rate)}</Text>
              <Text style={[s.td, s.cPay, s.num, { fontFamily: "Courier-Bold" }, r.pay == null ? { color: FAIL } : {}]}>{r.pay == null ? "—" : money(r.pay)}</Text>
            </View>
          ))
        )}

        {rows.length > 0 && (
          <View style={s.totRow} wrap={false}>
            <Text style={s.totLabel}>TOTAL · {rows.length} worker{rows.length === 1 ? "" : "s"}</Text>
            <Text style={[s.totCell, s.cDays, { textAlign: "center" }]}>{totals.days || 0}</Text>
            <Text style={[s.totCell, s.cShifts, { textAlign: "center" }]}>{Number.isInteger(totals.units || 0) ? (totals.units || 0) : (totals.units).toFixed(1)}</Text>
            <Text style={[s.totCell, s.cPend, { textAlign: "center" }]}>{totals.pending || 0}</Text>
            <Text style={[s.totCell, s.cRate]}> </Text>
            <Text style={[s.totPay, s.cPay]}>{money(totals.pay || 0)}</Text>
          </View>
        )}

        {totals.unset ? (
          <Text style={s.note}>{totals.unset} worker{totals.unset === 1 ? " has" : "s have"} no per-shift rate set, so their pay is not included in the total. Set a rate under Workers.</Text>
        ) : null}
        {totals.pending ? (
          <Text style={s.note}>{totals.pending} shift{totals.pending === 1 ? " is" : "s are"} pending Managing Director approval (early clock-out or double shift) and are NOT in the totals until approved.</Text>
        ) : null}
        <Text style={s.note}>&quot;Shifts&quot; counts full shifts (full shifts only — no half shifts). Working the full 8h day, or being auto-clocked-out at the 10h mark, earns one full shift; an early clock-out, and any double shift (more than one shift within 24h), are held for Managing Director approval. Pay = full shifts × the worker&#39;s rate.</Text>

        {/* Extra workers — paid a set wage per day, not by hours */}
        {extraRows.length > 0 && (
          <View wrap={false}>
            <View style={{ marginTop: 16 }}>
              <TitlePill title="Extra payments" status={{ label: `${extraRows.length} worker${extraRows.length === 1 ? "" : "s"}`, bg: R.COAL, color: R.GOLD }} />
            </View>
            <Text style={s.sub}>Set-wage helpers (paid per job, not by hours) · each day present earns their wage</Text>
            <View style={[s.row, { marginTop: 10 }]}>
              <Text style={[s.th, s.cNo]}>#</Text>
              <Text style={[s.th, { width: "27%" }]}>Worker</Text>
              <Text style={[s.th, { width: "27%" }]}>Reason</Text>
              <Text style={[s.th, { width: "15%" }]}>Site</Text>
              <Text style={[s.th, { width: "8%", textAlign: "center" }]}>Days</Text>
              <Text style={[s.th, { width: "9%", textAlign: "right" }]}>Total</Text>
              <Text style={[s.th, { width: "10%", textAlign: "right" }]}>Unpaid</Text>
            </View>
            {extraRows.map((r, i) => (
              <View style={[s.row, { backgroundColor: i % 2 ? "#FBF8F1" : "#fff" }]} key={i} wrap={false}>
                <Text style={[s.td, s.cNo, s.num, { color: MUTE }]}>{i + 1}</Text>
                <Text style={[s.td, { width: "27%" }, s.tdName]}>{r.workerName}</Text>
                <Text style={[s.td, { width: "27%" }]}>{r.reason || "—"}</Text>
                <Text style={[s.td, { width: "15%" }]}>{r.site || "—"}</Text>
                <Text style={[s.td, { width: "8%", textAlign: "center" }, s.num]}>{r.days}</Text>
                <Text style={[s.td, { width: "9%", textAlign: "right" }, s.num, { fontFamily: "Courier-Bold" }]}>{money(r.total)}</Text>
                <Text style={[s.td, { width: "10%", textAlign: "right" }, s.num, r.unpaid > 0 ? { color: FAIL } : { color: MUTE }]}>{r.unpaid > 0 ? money(r.unpaid) : "—"}</Text>
              </View>
            ))}
            <View style={s.totRow} wrap={false}>
              <Text style={s.totLabel}>EXTRA TOTAL · {extraRows.length} worker{extraRows.length === 1 ? "" : "s"}</Text>
              <Text style={[s.totCell, { width: "8%", textAlign: "center" }]}>{extraTotals.days || 0}</Text>
              <Text style={[s.totPay, { width: "9%", textAlign: "right" }]}>{money(extraTotals.pay || 0)}</Text>
              <Text style={[s.totCell, { width: "10%", textAlign: "right", color: (extraTotals.unpaid || 0) > 0 ? "#ffb3a7" : "#fff" }]}>{(extraTotals.unpaid || 0) > 0 ? money(extraTotals.unpaid) : "—"}</Text>
            </View>
            <Text style={s.note}>Extra workers are paid a set wage for the job; each day present earns their wage (hours are ignored). &quot;Unpaid&quot; is the portion not yet marked paid. A wage change needs Overall Project Manager approval and never alters past days.</Text>
          </View>
        )}

        <PdfFooter serial="Accumulated wages" />
      </Page>
    </Document>
  );
}
