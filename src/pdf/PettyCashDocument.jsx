import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import "./fonts";
import { COMPANY } from "@/lib/company";
import { PdfHeader, RefinedFooter } from "./shared";

// Petty-cash forms — a Voucher (money spent / to be reimbursed, itemised in a
// particulars table) and an Advance (a lump sum advanced, with the reason). Both
// carry the shared QSL letterhead and a four-way sign-off strip:
//   Prepared by (creator) · Checked by · Approved (CFO) · Authorised (MD)
// No stamp or physical signature — the names + dates captured in the workflow
// are printed into each box.

const GOLD = "#F5A800";
const GOLD_DK = "#8A6A00";
const COAL = "#161310";
const INK = "#26221C";
const MUTE = "#6B6355";
const FAINT = "#9A927F";
const LINE = "#C9C1B0";
const PASS = "#2E7D46";

const STATUS = {
  DRAFT: { label: "DRAFT", color: MUTE },
  PENDING_CHECK: { label: "AWAITING CHECK", color: "#8a6d00" },
  PENDING_CFO: { label: "AWAITING CFO", color: "#8a6d00" },
  PENDING_MD: { label: "AWAITING MD", color: "#9a3b12" },
  APPROVED: { label: "AUTHORISED", color: PASS },
  DECLINED: { label: "DECLINED", color: "#B03A2E" },
  CANCELLED: { label: "CANCELLED", color: COAL },
};

const s = StyleSheet.create({
  page: { paddingTop: 26, paddingBottom: 74, paddingHorizontal: 32, fontSize: 9, color: INK, fontFamily: "QSans" },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 10, marginBottom: 8 },
  titleBadge: { fontSize: 13, fontFamily: "QSansBold", color: COAL, backgroundColor: GOLD, paddingVertical: 4, paddingHorizontal: 14, letterSpacing: 1, textTransform: "uppercase" },
  statusBadge: { fontSize: 8, fontFamily: "QSansBold", color: "#fff", paddingVertical: 3, paddingHorizontal: 7, borderRadius: 2 },

  // Top detail card — payee / date / amount.
  card: { flexDirection: "row", marginTop: 4, borderWidth: 0.7, borderColor: LINE, borderRadius: 3, overflow: "hidden" },
  cardMain: { width: "62%", padding: 9, borderRightWidth: 0.7, borderRightColor: LINE },
  cardSide: { width: "38%" },
  label: { fontSize: 6.5, fontFamily: "QSansBold", color: MUTE, letterSpacing: 0.8, marginBottom: 2 },
  payee: { fontSize: 13, fontFamily: "QSansBold", color: COAL },
  reason: { fontSize: 9, color: INK, marginTop: 5, lineHeight: 1.4 },
  csRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, minHeight: 16, alignItems: "center" },
  csK: { width: "40%", alignSelf: "stretch", backgroundColor: "#FAF4E6", paddingVertical: 4, paddingHorizontal: 6, fontSize: 7.5, fontFamily: "QSansBold", color: COAL, borderRightWidth: 0.5, borderRightColor: LINE },
  csV: { width: "60%", paddingVertical: 4, paddingHorizontal: 6, fontSize: 8.5, color: INK, fontFamily: "QSansBold" },

  // Particulars table (voucher).
  table: { marginTop: 12, borderWidth: 0.7, borderColor: LINE, borderRadius: 3, overflow: "hidden" },
  thead: { flexDirection: "row", backgroundColor: COAL },
  th: { color: "#fff", fontSize: 7.5, fontFamily: "QSansBold", letterSpacing: 0.4, paddingVertical: 5, paddingHorizontal: 6, borderRightWidth: 0.5, borderRightColor: GOLD_DK },
  trow: { flexDirection: "row", borderTopWidth: 0.5, borderTopColor: LINE, alignItems: "stretch", minHeight: 20 },
  trowAlt: { backgroundColor: "#FBF8F1" },
  td: { fontSize: 8.5, color: INK, paddingVertical: 5, paddingHorizontal: 6, borderRightWidth: 0.5, borderRightColor: "#EFE9DB", justifyContent: "center" },
  tdNum: { fontSize: 8.3, color: INK, fontFamily: "Courier-Bold", paddingVertical: 5, paddingHorizontal: 6, justifyContent: "center", textAlign: "right" },

  // Grand total band.
  totalBand: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: GOLD, paddingVertical: 8, paddingHorizontal: 12, marginTop: 10, borderRadius: 3 },
  totalK: { fontSize: 10, color: COAL, fontFamily: "QSansBold", letterSpacing: 0.5, textTransform: "uppercase" },
  totalV: { fontSize: 13, color: COAL, fontFamily: "Courier-Bold" },
  words: { marginTop: 8, fontSize: 9, fontFamily: "QSansBold", color: INK },
  wordsMute: { color: MUTE, fontFamily: "QSans" },

  // Allocation / notes strip.
  allocBox: { marginTop: 10, padding: 8, borderWidth: 0.6, borderColor: LINE, borderRadius: 3, backgroundColor: "#FBF8F1", flexDirection: "row" },
  allocK: { fontSize: 7.5, fontFamily: "QSansBold", color: MUTE, textTransform: "uppercase", letterSpacing: 0.4, width: 120 },
  allocV: { fontSize: 9, color: INK, flex: 1, fontFamily: "QSansBold" },

  declineBox: { marginTop: 10, padding: 7, borderWidth: 1, borderColor: "#B03A2E", backgroundColor: "#FBEDEA", borderRadius: 3 },
  declineText: { fontSize: 8.2, color: "#8a2f22" },

  // Sign-off strip.
  signWrap: { marginTop: 18 },
  signHead: { fontSize: 7.5, fontFamily: "QSansBold", color: MUTE, letterSpacing: 1, textTransform: "uppercase", borderBottomWidth: 1, borderBottomColor: GOLD_DK, paddingBottom: 3, marginBottom: 8 },
  signRow: { flexDirection: "row", justifyContent: "space-between" },
  signBox: { width: "23%", borderWidth: 0.7, borderColor: LINE, borderRadius: 3, overflow: "hidden" },
  signCap: { fontSize: 6.5, fontFamily: "QSansBold", color: "#fff", backgroundColor: COAL, paddingVertical: 3, paddingHorizontal: 5, letterSpacing: 0.5, textTransform: "uppercase", textAlign: "center" },
  signBody: { paddingVertical: 8, paddingHorizontal: 6, minHeight: 46, justifyContent: "flex-end" },
  signName: { fontSize: 8.5, fontFamily: "QSansBold", color: COAL, textAlign: "center" },
  signDate: { fontSize: 6.8, color: FAINT, fontFamily: "Courier", textAlign: "center", marginTop: 3 },
  signPending: { fontSize: 7.5, color: FAINT, textAlign: "center", fontFamily: "QSans" },
  signRule: { borderBottomWidth: 0.6, borderBottomColor: LINE, marginBottom: 4, marginHorizontal: 4 },
});

function fmt(d) {
  if (!d) return null;
  try {
    return new Date(d).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return String(d);
  }
}
const money = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function SignBox({ cap, name, date, pendingName }) {
  return (
    <View style={s.signBox}>
      <Text style={s.signCap}>{cap}</Text>
      <View style={s.signBody}>
        <View style={s.signRule} />
        {name ? (
          <>
            <Text style={s.signName}>{name}</Text>
            {date ? <Text style={s.signDate}>{fmt(date)}</Text> : null}
          </>
        ) : pendingName ? (
          <>
            <Text style={[s.signName, { color: FAINT }]}>{pendingName}</Text>
            <Text style={s.signPending}>Pending</Text>
          </>
        ) : (
          <Text style={s.signPending}>Pending</Text>
        )}
      </View>
    </View>
  );
}

export function PettyCashDocument({ form, logoSrc }) {
  const isAdvance = form.kind === "ADVANCE";
  const st = STATUS[form.status] || { label: form.status, color: INK };
  const cur = form.currency || "KES";
  const particulars = Array.isArray(form.particulars) ? form.particulars : [];
  const title = isAdvance ? "Petty Cash Advance" : "Petty Cash Voucher";

  return (
    <Document>
      <Page size="A4" style={s.page} wrap>
        <PdfHeader
          kind="statement"
          logoSrc={logoSrc}
          meta={[
            { k: "DATE", v: fmt(form.date) || "-" },
            { k: "NO.", v: form.number, mono: true },
            ...(COMPANY.pin ? [{ k: "PIN", v: COMPANY.pin, mono: true }] : []),
          ]}
        />

        <View style={s.titleRow}>
          <Text style={s.titleBadge}>{title}</Text>
          <Text style={[s.statusBadge, { backgroundColor: st.color }]}>{st.label}</Text>
        </View>

        {/* Payee / amount card */}
        <View style={s.card}>
          <View style={s.cardMain}>
            <Text style={s.label}>{isAdvance ? "PAY TO" : "PAYEE"}</Text>
            <Text style={s.payee}>{form.payeeName || "-"}</Text>
            {isAdvance && form.beingAdvanceFor ? (
              <>
                <Text style={[s.label, { marginTop: 7 }]}>BEING ADVANCE FOR</Text>
                <Text style={s.reason}>{form.beingAdvanceFor}</Text>
              </>
            ) : null}
          </View>
          <View style={s.cardSide}>
            <View style={s.csRow}><Text style={s.csK}>Date</Text><Text style={s.csV}>{fmt(form.date) || "-"}</Text></View>
            <View style={s.csRow}><Text style={s.csK}>Currency</Text><Text style={s.csV}>{cur}</Text></View>
            <View style={[s.csRow, { borderBottomWidth: 0 }]}><Text style={s.csK}>Amount</Text><Text style={[s.csV, { fontFamily: "Courier-Bold" }]}>{money(form.amount)}</Text></View>
          </View>
        </View>

        {/* Voucher: particulars table */}
        {!isAdvance ? (
          <View style={s.table}>
            <View style={s.thead}>
              <Text style={[s.th, { width: "8%", textAlign: "center" }]}>#</Text>
              <Text style={[s.th, { width: "67%" }]}>PARTICULARS</Text>
              <Text style={[s.th, { width: "25%", textAlign: "right", borderRightWidth: 0 }]}>AMOUNT ({cur})</Text>
            </View>
            {particulars.map((p, i) => (
              <View style={[s.trow, i % 2 === 1 ? s.trowAlt : null]} key={i} wrap={false}>
                <Text style={[s.td, { width: "8%", textAlign: "center" }]}>{i + 1}</Text>
                <Text style={[s.td, { width: "67%" }]}>{p.description}</Text>
                <Text style={[s.tdNum, { width: "25%" }]}>{money(p.amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Allocation account (voucher) */}
        {!isAdvance && form.allocationAccount ? (
          <View style={s.allocBox}>
            <Text style={s.allocK}>Account to be debited</Text>
            <Text style={s.allocV}>{form.allocationAccount}</Text>
          </View>
        ) : null}

        {/* Grand total */}
        <View style={s.totalBand}>
          <Text style={s.totalK}>{isAdvance ? `Advance · ${cur}` : `Total · ${cur}`}</Text>
          <Text style={s.totalV}>{money(form.amount)}</Text>
        </View>

        {form.amountInWords ? (
          <Text style={s.words}><Text style={s.wordsMute}>Amount in words: </Text>{form.amountInWords}</Text>
        ) : null}

        {form.status === "DECLINED" && form.declineComment ? (
          <View style={s.declineBox}>
            <Text style={[s.declineText, { fontFamily: "QSansBold", marginBottom: 2 }]}>Declined</Text>
            <Text style={s.declineText}>{form.declineComment}</Text>
          </View>
        ) : null}

        {/* Sign-off strip */}
        <View style={s.signWrap} wrap={false}>
          <Text style={s.signHead}>Sign-off</Text>
          <View style={s.signRow}>
            <SignBox cap="Prepared by" name={form.preparedByName} date={form.preparedAt} />
            <SignBox cap="Checked by" name={form.checkedByName} date={form.checkedAt} pendingName={form.checkerName} />
            <SignBox cap="Approved (CFO)" name={form.cfoApprovedByName} date={form.cfoApprovedAt} />
            <SignBox cap="Authorised (MD)" name={form.mdApprovedByName} date={form.mdApprovedAt} />
          </View>
        </View>

        <View style={{ marginTop: 14 }}>
          <Text style={{ fontSize: 8, color: MUTE }}>
            Raised in the QSL system by {COMPANY.name}. Sign-offs are recorded electronically — the names and dates above
            {form.status === "APPROVED" ? " complete the authorisation chain" : " are captured as the form moves through the workflow"}. No physical signature required.
          </Text>
        </View>

        <RefinedFooter serial={form.number} note="System-generated petty-cash form — no physical signature required." />
      </Page>
    </Document>
  );
}
