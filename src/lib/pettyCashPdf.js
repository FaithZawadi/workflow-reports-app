import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { PettyCashDocument } from "@/pdf/PettyCashDocument";
import { logoDataUrl } from "@/lib/logo";
import { syncCompany } from "@/lib/settings";

// Render a petty-cash Voucher or Advance to a PDF Buffer.
export async function renderPettyCashPdf(form) {
  await syncCompany(); // reflect any branding changes from System Settings
  return renderToBuffer(
    React.createElement(PettyCashDocument, { form, logoSrc: logoDataUrl() })
  );
}
