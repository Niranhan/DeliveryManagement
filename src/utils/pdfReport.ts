import type { Duty, Order, User, MonthlyReport } from '@/types';
import { marginOf, laterMarginOf, laterSettlementNote, isOfficeSettledLater } from '@/types';
import { computeStats } from '@/utils/stats';
import { formatMonthLabel } from '@/utils/month';

const rs = (n: number): string => `Rs. ${n.toLocaleString('en-IN')}`;
const marginText = (n: number): string =>
  `${n < 0 ? '-' : '+'}Rs. ${Math.abs(n).toLocaleString('en-IN')}`;

type RGB = [number, number, number];
type Tone = 'plain' | 'good' | 'bad' | 'office';

const toneStyle: Record<Tone, { fill: RGB; border: RGB; value: RGB }> = {
  plain: { fill: [248, 249, 251], border: [220, 224, 230], value: [20, 20, 20] },
  good: { fill: [240, 250, 244], border: [187, 228, 204], value: [22, 130, 60] },
  bad: { fill: [254, 242, 242], border: [250, 202, 202], value: [200, 30, 30] },
  office: { fill: [255, 248, 232], border: [245, 222, 170], value: [150, 90, 0] },
};

interface DutyReportData {
  duty: Duty;
  orders: Order[];
  user?: User | null;
  // The delivery person's name, shown at the top: "Sagar Patel's Duty".
  riderName?: string;
}

const possessive = (name: string): string =>
  name.toLowerCase().endsWith('s') ? `${name}'` : `${name}'s`;

export async function generateDutyReportPdf({ duty, orders, user, riderName }: DutyReportData): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 20;

  // Negative margins are red, positive green, zero black.
  const setMarginColor = (n: number) => {
    if (n < 0) doc.setTextColor(200, 30, 30);
    else if (n > 0) doc.setTextColor(22, 130, 60);
    else doc.setTextColor(0, 0, 0);
  };
  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 15) {
      doc.addPage();
      y = 20;
    }
  };
  // Shortens text with ".." so it always fits the given width.
  const fitText = (text: string, maxWidth: number): string => {
    if (doc.getTextWidth(text) <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && doc.getTextWidth(t + '..') > maxWidth) t = t.slice(0, -1);
    return t + '..';
  };

  const name = riderName?.trim();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  const title = name ? `${possessive(name)} Duty` : 'Duty Closing Report';
  doc.text(fitText(title, contentWidth), margin, y);
  y += 7;
  if (name) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(100, 100, 100);
    doc.text('Duty Closing Report', margin, y);
    y += 6;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  const dateStr = new Date(duty.openedAt).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  doc.text(`Date: ${dateStr}`, margin, y);
  y += 5;
  if (user) {
    doc.text(`Delivery Person: ${user.name}`, margin, y);
    y += 5;
    doc.text(`Email: ${user.email}`, margin, y);
    y += 5;
  }
  doc.text(`Duty Opened: ${new Date(duty.openedAt).toLocaleString('en-US')}`, margin, y);
  y += 5;
  if (duty.closedAt) {
    doc.text(`Duty Closed: ${new Date(duty.closedAt).toLocaleString('en-US')}`, margin, y);
    y += 5;
  }
  y += 2;

  doc.setDrawColor(220, 220, 220);
  doc.setLineWidth(0.2);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  const completed = orders.filter((o) => o.status === 'COMPLETED');
  // Same calculation as Duty Details and Duty History.
  const stats = computeStats(orders);

  // Margin of one order, only when the rider received the money.
  const countedMargin = (o: Order): number | null =>
    o.collectedFromCustomer != null ? marginOf(o) : laterMarginOf(o);
  let positiveCount = 0;
  let negativeCount = 0;
  for (const o of completed) {
    const m = countedMargin(o);
    if (m === null) continue;
    if (m >= 0) positiveCount++;
    else negativeCount++;
  }

  // ---------- Summary, drawn as boxes ----------
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Summary', margin, y);
  y += 5;

  const BOX_H = 15;
  const GAP = 3;
  const drawBox = (
    x: number,
    top: number,
    w: number,
    label: string,
    value: string,
    tone: Tone = 'plain',
  ) => {
    const s = toneStyle[tone];
    doc.setLineWidth(0.3);
    doc.setFillColor(s.fill[0], s.fill[1], s.fill[2]);
    doc.setDrawColor(s.border[0], s.border[1], s.border[2]);
    doc.roundedRect(x, top, w, BOX_H, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110, 110, 110);
    doc.text(label.toUpperCase(), x + 3, top + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(s.value[0], s.value[1], s.value[2]);
    doc.text(value, x + 3, top + 12);
  };

  const w3 = (contentWidth - GAP * 2) / 3;
  const w2 = (contentWidth - GAP) / 2;
  const x3 = [margin, margin + w3 + GAP, margin + (w3 + GAP) * 2];
  const x2 = [margin, margin + w2 + GAP];

  // Row 1: order counts
  drawBox(x3[0], y, w3, 'Total Orders', String(orders.length));
  drawBox(x3[1], y, w3, 'Completed Orders', String(completed.length));
  drawBox(x3[2], y, w3, 'Positive / Negative Orders', `${positiveCount} / ${negativeCount}`);
  y += BOX_H + GAP;

  // Row 2: money
  const marginTone: Tone =
    stats.totalMargin < 0 ? 'bad' : stats.totalMargin > 0 ? 'good' : 'plain';
  drawBox(x3[0], y, w3, 'Total Paid to Restaurants', rs(stats.totalPaid));
  drawBox(x3[1], y, w3, 'Total Collected', rs(stats.totalCollected));
  drawBox(x3[2], y, w3, 'Total Delivery Margin', marginText(stats.totalMargin), marginTone);
  y += BOX_H + GAP;

  // Row 3: office
  drawBox(
    x2[0],
    y,
    w2,
    'Office Pending (still owed to rider)',
    rs(stats.officeOwesMe),
    stats.officeOwesMe > 0 ? 'office' : 'plain',
  );
  drawBox(
    x2[1],
    y,
    w2,
    'Collected by Office · Remaining to Give',
    rs(stats.officeCollected),
    stats.officeCollected > 0 ? 'office' : 'plain',
  );
  y += BOX_H + 3;

  if (stats.officeCollected > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    const noteLines = doc.splitTextToSize(
      'Margin counts only orders where you received the money, so Paid minus Collected will not match it.',
      contentWidth,
    ) as string[];
    doc.text(noteLines, margin, y + 1);
    y += noteLines.length * 3.6 + 1;
  }
  y += 5;

  // ---------- Order details, drawn as a real table ----------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text('Order Details', margin, y);
  y += 4;

  const cols = ['Order', 'Restaurant', 'Paid', 'Collected', 'Margin'];
  const colW = [0.12, 0.38, 0.16, 0.18, 0.16].map((f) => f * contentWidth);
  const colX: number[] = [];
  let accX = margin;
  for (const w of colW) {
    colX.push(accX);
    accX += w;
  }
  const ROW_H = 7;
  const PAD = 2;
  const isRightCol = (i: number) => i >= 2;
  // Text anchor inside a cell: left edge + padding, or right edge - padding.
  const cellX = (i: number) => (isRightCol(i) ? colX[i] + colW[i] - PAD : colX[i] + PAD);

  const drawRowFrame = (top: number, fill: RGB | null) => {
    doc.setLineWidth(0.2);
    doc.setDrawColor(205, 209, 216);
    if (fill) {
      doc.setFillColor(fill[0], fill[1], fill[2]);
      doc.rect(margin, top, contentWidth, ROW_H, 'FD');
    } else {
      doc.rect(margin, top, contentWidth, ROW_H, 'S');
    }
    for (let i = 1; i < colX.length; i++) {
      doc.line(colX[i], top, colX[i], top + ROW_H);
    }
  };

  const drawTableHeader = () => {
    drawRowFrame(y, [236, 239, 244]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(50, 50, 50);
    cols.forEach((c, i) => {
      doc.text(c, cellX(i), y + 4.7, { align: isRightCol(i) ? 'right' : 'left' });
    });
    y += ROW_H;
  };
  drawTableHeader();

  completed.forEach((o, idx) => {
    if (y + ROW_H > pageHeight - 15) {
      doc.addPage();
      y = 20;
      drawTableHeader();
    }
    const isOffice = o.collectionMode === 'office';
    const rowMargin = countedMargin(o);
    const received = o.officeReceivedAmount;

    let collectedCell = 'Office';
    if (o.collectedFromCustomer != null) collectedCell = rs(o.collectedFromCustomer);
    else if (rowMargin !== null && received != null) collectedCell = rs(received);

    let marginCell = 'Later';
    if (rowMargin !== null) marginCell = marginText(rowMargin);
    else if (o.officeSettlementStatus === 'pending') {
      marginCell = `Owes ${o.paidToRestaurant.toLocaleString('en-IN')}`;
    } else if (received != null) marginCell = 'By office';

    drawRowFrame(y, idx % 2 === 1 ? [249, 250, 252] : null);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const prefix = isOffice ? '[Office] ' : '';
    const available = colW[1] - PAD * 2 - doc.getTextWidth(prefix);
    const row = [
      o.orderNumber,
      prefix + fitText(o.restaurantName, available),
      rs(o.paidToRestaurant),
      collectedCell,
      marginCell,
    ];
    row.forEach((text, i) => {
      if (i === 4 && rowMargin !== null) setMarginColor(rowMargin);
      else doc.setTextColor(0, 0, 0);
      doc.text(text, cellX(i), y + 4.7, { align: isRightCol(i) ? 'right' : 'left' });
    });
    doc.setTextColor(0, 0, 0);
    y += ROW_H;
  });

  // Money the company (office) received for orders the rider paid for.
  if (stats.officeCollectedOrders.length > 0) {
    y += 6;
    ensureSpace(25);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('Collected by Office (Remaining to Give)', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      'You paid the restaurant for these orders. The company (office) received the money, so they are in Paid only.',
      margin,
      y,
    );
    y += 5;
    doc.setFontSize(9);
    for (const o of stats.officeCollectedOrders) {
      ensureSpace(6);
      doc.setTextColor(0, 0, 0);
      doc.text(`${o.orderNumber}  ${o.restaurantName}`, margin, y);
      doc.text(rs(o.officeReceivedAmount ?? 0), pageWidth - margin, y, { align: 'right' });
      y += 5;
    }
    ensureSpace(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text('Total', margin, y);
    doc.text(rs(stats.officeCollected), pageWidth - margin, y, { align: 'right' });
    y += 5;
    doc.setFont('helvetica', 'normal');
  }

  // A note of what happened for every order the office paid after this
  // duty closed. Generated from the current records, so a report downloaded
  // later includes settlements made after the duty closed.
  const laterOrders = completed.filter((o) => isOfficeSettledLater(o));
  if (laterOrders.length > 0) {
    y += 4;
    ensureSpace(25);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('Settled After the Duty Closed', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    for (const o of laterOrders) {
      const m = laterMarginOf(o);
      const lines = doc.splitTextToSize(laterSettlementNote(o) ?? '', contentWidth) as string[];
      ensureSpace(5 + lines.length * 4 + 3);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(`${o.orderNumber}  ${o.restaurantName}`, margin, y);
      if (m !== null) {
        setMarginColor(m);
        doc.text(`Margin ${marginText(m)}`, pageWidth - margin, y, { align: 'right' });
      } else if (o.officeReceivedBy === 'company' && o.officeReceivedAmount != null) {
        doc.setTextColor(90, 90, 90);
        doc.text('Paid only', pageWidth - margin, y, { align: 'right' });
      }
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(90, 90, 90);
      doc.text(lines, margin, y);
      y += lines.length * 4 + 3;
    }
    doc.setTextColor(0, 0, 0);
  }

  // Legend so anyone reading understands the office rows.
  y += 3;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const legendLines = doc.splitTextToSize(
    '[Office] = customer paid the office. Owes = still pending from the office. By office = the company (office) received the money. Later = settled after the duty closed with no recorded amount, so it is not counted in any total.',
    contentWidth,
  ) as string[];
  ensureSpace(legendLines.length * 3.6 + 4);
  doc.setTextColor(120, 120, 120);
  doc.text(legendLines, margin, y);

  doc.setFontSize(8);
  doc.setTextColor(150, 150, 150);
  doc.text(`Generated on ${new Date().toLocaleString('en-US')}`, margin, pageHeight - 8);

  doc.save(`duty-report-${duty.date}.pdf`);
}

interface MonthlyReportData {
  report: MonthlyReport;
  user?: User | null;
}

export async function generateMonthlyReportPdf({ report, user }: MonthlyReportData): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  let y = 20;

  const setMarginColor = (n: number) => {
    if (n < 0) doc.setTextColor(200, 30, 30);
    else if (n > 0) doc.setTextColor(22, 130, 60);
    else doc.setTextColor(0, 0, 0);
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Monthly Report', margin, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  doc.text(`Month: ${formatMonthLabel(report.month)}`, margin, y);
  y += 5;
  if (user) {
    doc.text(`Delivery Person: ${user.name}`, margin, y);
    y += 5;
    doc.text(`Email: ${user.email}`, margin, y);
    y += 5;
  }
  y += 2;

  doc.setDrawColor(220, 220, 220);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Delivery Activity', margin, y);
  y += 6;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  const deliveryLines: { label: string; value: string; marginValue?: number }[] = [
    { label: 'Total Orders', value: String(report.totalOrders) },
    { label: 'Completed Orders', value: String(report.completedOrders) },
    { label: 'Total Paid to Restaurants', value: rs(report.totalPaid) },
    { label: 'Total Collected from Customers', value: rs(report.totalCollected) },
    { label: 'Delivery Margin', value: marginText(report.deliveryMargin), marginValue: report.deliveryMargin },
  ];
  if (report.officeOrders > 0) {
    deliveryLines.push({
      label: 'Office Pending (still owed to rider)',
      value: rs(report.officePending),
    });
  }
  if (report.officeCollectedOrders > 0) {
    deliveryLines.push({
      label: 'Collected by Office (remaining to give)',
      value: rs(report.officeCollected),
    });
  }
  for (const line of deliveryLines) {
    doc.setTextColor(0, 0, 0);
    doc.text(line.label, margin, y);
    if (line.marginValue !== undefined) setMarginColor(line.marginValue);
    doc.text(line.value, pageWidth - margin, y, { align: 'right' });
    y += 5;
  }
  doc.setTextColor(0, 0, 0);
  if (report.officeCollectedOrders > 0) {
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      'Margin counts only orders where you received the money. Orders the company (office) received are in Paid only.',
      margin,
      y,
    );
    y += 4;
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
  }
  y += 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Salary Settlement', margin, y);
  y += 6;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  const salaryLines: [string, string][] = [
    ['Monthly Salary', report.salary != null ? rs(report.salary) : 'Not set'],
    ['Salary Advances', rs(report.totalAdvances)],
    ['Company Money Used', rs(report.totalLiabilities)],
  ];
  for (const [label, val] of salaryLines) {
    doc.text(label, margin, y);
    doc.text(val, pageWidth - margin, y, { align: 'right' });
    y += 5;
  }

  doc.setDrawColor(220, 220, 220);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  const settlement = report.salary != null ? report.salary - report.totalAdvances - report.totalLiabilities : 0;
  if (settlement < 0) {
    doc.text(`${rs(Math.abs(settlement))} payable to company`, margin, y);
  } else {
    doc.text(`Amount to Receive: ${rs(settlement)}`, margin, y);
  }

  doc.setFontSize(8);
  doc.setTextColor(150, 150, 150);
  doc.text(`Generated on ${new Date().toLocaleString('en-US')}`, margin, pageHeight - 8);

  doc.save(`monthly-report-${report.month}.pdf`);
}