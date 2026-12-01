"use client";

// A lightweight inline PDF preview: shows the form's PDF embedded in a modal so
// it can be read without leaving the page, with Open-in-new-tab and Download.
// `url` is the inline PDF endpoint; `downloadUrl` the attachment variant.
export default function PdfPreview({ url, downloadUrl, title, onClose }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(22,19,16,.6)", display: "flex", flexDirection: "column", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 12, flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", maxWidth: 900, width: "100%", margin: "0 auto", boxShadow: "0 18px 50px rgba(0,0,0,.4)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderBottom: "1px solid #e6e0d2", flexWrap: "wrap" }}>
          <b style={{ fontSize: 14 }}>{title || "Preview"}</b>
          <div style={{ display: "flex", gap: 8 }}>
            <a className="btn" href={url} target="_blank" rel="noreferrer" style={{ fontSize: 12, textDecoration: "none" }}>↗ New tab</a>
            <a className="btn btn-primary" href={downloadUrl || url} style={{ fontSize: 12, textDecoration: "none" }}>⬇ Download</a>
            <button className="btn" onClick={onClose} style={{ fontSize: 12 }}>Close</button>
          </div>
        </div>
        <iframe src={url} title={title || "preview"} style={{ flex: 1, border: 0, width: "100%", background: "#525659" }} />
      </div>
    </div>
  );
}
