import PDFDocument from "pdfkit";
import bwipjs from "bwip-js";

export interface ShadowfaxLabelItem {
  skuId: string;
  skuName: string;
  quantity: number;
}

export interface ShadowfaxLabelData {
  orderNumber: string;
  trackingId: string;
  paymentMode: "COD" | "PREPAID";
  grandTotal: number;
  sellerName: string;
  sellerGstin: string;
  sellerAddress: string;
  customerName: string;
  customerPhone: string;
  customerAddressLine1: string;
  customerAddressLine2?: string;
  customerLandmark?: string;
  customerCity: string;
  customerState: string;
  customerPinCode: string;
  awbNumber: string;
  providerOrderId?: string;
  trackingUrl?: string;
  returnAddress: string;
  items: ShadowfaxLabelItem[];
}

const generateCode128Png = async (text: string, heightMm = 10): Promise<Buffer> => {
  return bwipjs.toBuffer({
    bcid: "code128",
    text,
    scale: 3,
    height: heightMm,
    includetext: false,
  });
};

const generateQrCodePng = async (text: string): Promise<Buffer> => {
  return bwipjs.toBuffer({
    bcid: "qrcode",
    text,
    scale: 4,
  });
};

export const generateShadowfaxCustomLabelPdf = async (
  data: ShadowfaxLabelData,
): Promise<Buffer> => {
  const awbBarcodePng = await generateCode128Png(data.awbNumber, 12);
  const coidValue = data.providerOrderId || data.orderNumber;
  const coidBarcodePng = await generateCode128Png(coidValue, 10);

  const qrPayload = data.trackingUrl || `DF-TRACKING:${data.trackingId}`;
  const qrCodePng = await generateQrCodePng(qrPayload);

  return new Promise((resolve, reject) => {
    // 4 in x 6 in portrait label = 288 pt x 432 pt
    const doc = new PDFDocument({
      size: [288, 432],
      margin: 0,
      autoFirstPage: true,
    });

    const buffers: Buffer[] = [];
    doc.on("data", (chunk) => buffers.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(buffers)));
    doc.on("error", reject);

    const marginX = 8;
    const marginY = 8;
    const width = 288 - 16; // 272
    const height = 432 - 16; // 416

    // 1. Outer Border
    doc.lineWidth(1).strokeColor("#000000").rect(marginX, marginY, width, height).stroke();

    // 2. Top Header Section (Y: 8 to 32)
    doc.lineWidth(0.75).moveTo(marginX, 32).lineTo(marginX + width, 32).stroke();

    // Top Header: Logo / Branding (Left)
    doc.fillColor("#2E9A42").fontSize(10).font("Helvetica-Bold").text("SHADOWFAX", marginX + 6, marginY + 5, { continued: true });
    doc.fillColor("#EAA911").fontSize(10).font("Helvetica-Bold").text("360");

    // Top Header: COD / PREPAID (Center)
    const paymentLabel = data.paymentMode === "COD" ? "COD" : "PREPAID";
    doc.fillColor("#000000").fontSize(12).font("Helvetica-Bold").text(paymentLabel, marginX, marginY + 4, {
      width: width,
      align: "center",
    });

    // Top Header: Brand Name (Right)
    doc.fillColor("#000000").fontSize(11).font("Helvetica-Bold").text("Divya's food", marginX + width - 90, marginY + 5, {
      width: 84,
      align: "right",
    });

    // 3. AWB Barcode Section (Y: 32 to 86)
    doc.image(awbBarcodePng, marginX + 16, 36, {
      width: width - 32,
      height: 30,
    });

    // Sub-bar text (#Box: 1, AWB, Route tag)
    doc.fontSize(8).font("Helvetica").text("#Box: 1", marginX + 6, 70);

    doc.fontSize(10.5).font("Helvetica-Bold").text(data.awbNumber, marginX, 69, {
      width: width,
      align: "center",
    });

    const city3 = (data.customerCity || "MUM").trim().slice(0, 3).toUpperCase();
    const pinLast2 = (data.customerPinCode || "20").trim().slice(-2);
    const routeTag = `${city3}/BQD`;
    doc.fontSize(8).font("Helvetica").text(routeTag, marginX + width - 70, 70, {
      width: 64,
      align: "right",
    });

    // 4. SF360 Black Banner (Y: 86 to 134)
    doc.rect(marginX, 86, width, 48).fill("#000000");
    doc.fillColor("#FFFFFF").fontSize(34).font("Helvetica-Bold").text("SF360", marginX, 94, {
      width: width,
      align: "center",
    });

    // Reset fill color to black
    doc.fillColor("#000000");

    // 5. QR Code & Sort Code Section (Y: 134 to 198)
    doc.lineWidth(0.75).moveTo(marginX, 134).lineTo(marginX + width, 134).stroke();
    doc.lineWidth(0.75).moveTo(marginX, 198).lineTo(marginX + width, 198).stroke();

    doc.image(qrCodePng, marginX + 66, 140, {
      width: 52,
      height: 52,
    });

    const wCode = `W${pinLast2 || "20"}`;
    doc.fontSize(34).font("Helvetica-Bold").text(wCode, marginX + 130, 149, {
      width: 90,
      align: "left",
    });

    // 6. Seller & Customer Info Section (Y: 198 to 284)
    // Seller Info
    doc.fontSize(8).font("Helvetica-Bold").text("Seller: ", marginX + 6, 202, { continued: true });
    doc.font("Helvetica-Bold").text(data.sellerName || "divya's_food");

    if (data.sellerGstin) {
      doc.fontSize(7.5).font("Helvetica-Bold").text(`(Seller GSTIN: ${data.sellerGstin})`, marginX + 6, 213);
    }

    doc.fontSize(7).font("Helvetica").text(data.sellerAddress, marginX + 6, 223, {
      width: width - 12,
      height: 10,
      ellipsis: true,
    });

    // Customer Info
    doc.fontSize(8).font("Helvetica-Bold").text("Customer: ", marginX + 6, 236, { continued: true });
    doc.font("Helvetica-Bold").text(data.customerName);

    const fullCustAddr = [
      data.customerAddressLine1,
      data.customerAddressLine2,
      data.customerLandmark,
      `${data.customerCity}, ${data.customerState} - ${data.customerPinCode}`,
    ]
      .filter(Boolean)
      .join(", ");

    doc.fontSize(7.5).font("Helvetica").text(fullCustAddr, marginX + 6, 247, {
      width: width - 12,
      height: 32,
      ellipsis: true,
      lineGap: 1.5,
    });

    // 7. SKU Table (Y: 284 to 326)
    doc.lineWidth(0.75).moveTo(marginX, 284).lineTo(marginX + width, 284).stroke();
    doc.lineWidth(0.5).moveTo(marginX, 296).lineTo(marginX + width, 296).stroke();

    // Table Header
    doc.fontSize(7.5).font("Helvetica-Bold").text("SKU ID", marginX + 6, 287);
    doc.fontSize(7.5).font("Helvetica-Bold").text("SKU Name", marginX + 75, 287);
    doc.fontSize(7.5).font("Helvetica-Bold").text("Qty.", marginX + width - 36, 287, {
      width: 30,
      align: "right",
    });

    // Table Rows
    let currentY = 299;
    for (const item of data.items.slice(0, 2)) {
      doc.fontSize(7.5).font("Helvetica").text(item.skuId, marginX + 6, currentY, { width: 65, ellipsis: true });
      doc.fontSize(7.5).font("Helvetica").text(item.skuName, marginX + 75, currentY, { width: 155, ellipsis: true });
      doc.fontSize(7.5).font("Helvetica").text(String(item.quantity), marginX + width - 36, currentY, {
        width: 30,
        align: "right",
      });
      currentY += 11;
    }

    // 8. COID / Order Barcode Section (Y: 326 to 374)
    doc.lineWidth(0.75).moveTo(marginX, 326).lineTo(marginX + width, 326).stroke();

    doc.image(coidBarcodePng, marginX + 28, 330, {
      width: width - 56,
      height: 24,
    });

    doc.fontSize(8.5).font("Helvetica-Bold").text(`C O I D :  ${coidValue}`, marginX, 358, {
      width: width,
      align: "center",
    });

    // 9. Return Address (Y: 374 to 398)
    doc.lineWidth(0.75).moveTo(marginX, 374).lineTo(marginX + width, 374).stroke();
    doc.fontSize(6.5).font("Helvetica-Bold").text("Return Address: ", marginX + 6, 377, { continued: true });
    doc.font("Helvetica").text(data.returnAddress, {
      width: width - 12,
      height: 18,
      ellipsis: true,
      lineGap: 1,
    });

    // 10. Declaration Section (Y: 398 to 424)
    doc.lineWidth(0.75).moveTo(marginX, 398).lineTo(marginX + width, 398).stroke();
    doc.fontSize(6.5).font("Helvetica").text(
      "Declaration: Contents of this package are being purchased for personal purpose and not for resale",
      marginX + 6,
      403,
      {
        width: width - 12,
        height: 16,
        ellipsis: true,
      },
    );

    doc.end();
  });
};
