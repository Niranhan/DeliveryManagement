import type { Duty, Order, User, MonthlyReport } from '@/types';
import { marginOf, laterMarginOf, laterSettlementNote, isOfficeSettledLater } from '@/types';
import { computeStats } from '@/utils/stats';
import { formatMonthLabel } from '@/utils/month';

const rs = (n: number): string => `Rs. ${n.toLocaleString('en-IN')}`;
const marginText = (n: number): string =>
  `${n < 0 ? '-' : '+'}Rs. ${Math.abs(n).toLocaleString('en-IN')}`;

interface DutyReportData {
  duty: Duty;
  orders: Order[];
  user?: User | null;
}

export async function generateDutyReportPdf({ duty, orders, user }: DutyReportData): Promise<void> {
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

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Duty Closing Report', margin, y);
  y += 7;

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

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Summary', margin, y);
  y += 6;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  const summaryLines: { label: string; value: string; marginValue?: number }[] = [
    { label: 'Total Orders', value: String(orders.length) },
    { label: 'Completed Orders', value: String(completed.length) },
    { label: 'Total Paid to Restaurants', value: rs(stats.totalPaid) },
    { label: 'Total Collected', value: rs(stats.totalCollected) },
    { label: 'Total Delivery Margin', value: marginText(stats.totalMargin), marginValue: stats.totalMargin },
    { label: 'Office Pending (still owed to rider)', value: rs(stats.officeOwesMe) },
    { label: 'Collected by Office (remaining to give)', value: rs(stats.officeCollected) },
    { label: 'Positive-Margin Orders', value: String(positiveCount) },
    { label: 'Negative-Margin Orders', value: String(negativeCount) },
  ];
  for (const line of summaryLines) {
    doc.setTextColor(0, 0, 0);
    doc.text(line.label, margin, y);
    if (line.marginValue !== undefined) setMarginColor(line.marginValue);
    doc.text(line.value, pageWidth - margin, y, { align: 'right' });
    y += 5;
  }
  doc.setTextColor(0, 0, 0);
  if (stats.officeCollected > 0) {
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      'Margin counts only orders where you received the money, so Paid minus Collected will not match it.',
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
  doc.text('Order Details', margin, y);
  y += 6;

  const cols = ['Order', 'Restaurant', 'Paid', 'Collected', 'Margin'];
  const colWidths = [0.16, 0.34, 0.16, 0.18, 0.16].map((w) => w * contentWidth);
  const colX: number[] = [];
  let accX = margin;
  for (let i = 0; i < colWidths.length; i++) {
    colX.push(accX);
    accX += colWidths[i];
  }

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setFillColor(245, 245, 245);
  doc.rect(margin, y - 4, contentWidth, 7, 'F');
  for (let i = 0; i < cols.length; i++) {
    doc.text(cols[i], colX[i] + 1.5, y, { align: i >= 2 ? 'right' : 'left' });
  }
  y += 7;

  doc.setFont('helvetica', 'normal');
  for (const o of completed) {
    ensureSpace(6);
    const isOffice = o.collectionMode === 'office';
    const rowMargin = countedMargin(o);
    const received = o.officeReceivedAmount;
    const nameMax = isOffice ? 18 : 24;
    const name =
      o.restaurantName.length > nameMax
        ? o.restaurantName.slice(0, nameMax - 2) + '..'
        : o.restaurantName;

    let collectedCell = 'Office';
    if (o.collectedFromCustomer != null) collectedCell = rs(o.collectedFromCustomer);
    else if (rowMargin !== null && received != null) collectedCell = rs(received);

    let marginCell = 'Later';
    if (rowMargin !== null) marginCell = marginText(rowMargin);
    else if (o.officeSettlementStatus === 'pending') {
      marginCell = `Owes ${o.paidToRestaurant.toLocaleString('en-IN')}`;
    } else if (received != null) marginCell = 'By office';

    const row = [
      o.orderNumber,
      (isOffice ? '[Office] ' : '') + name,
      rs(o.paidToRestaurant),
      collectedCell,
      marginCell,
    ];
    for (let i = 0; i < row.length; i++) {
      if (i === 4 && rowMargin !== null) setMarginColor(rowMargin);
      else doc.setTextColor(0, 0, 0);
      doc.text(row[i], colX[i] + 1.5, y, { align: i >= 2 ? 'right' : 'left' });
    }
    doc.setTextColor(0, 0, 0);
    y += 5;
    doc.setDrawColor(240, 240, 240);
    doc.line(margin, y - 1, pageWidth - margin, y - 1);
  }

  // Money the company (office) received for orders the rider paid for.
  if (stats.officeCollectedOrders.length > 0) {
    y += 4;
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
  ensureSpace(14);
  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  doc.text(
    '[Office] = customer paid the office. Owes = still pending from the office. By office = the company (office) received the money.',
    margin,
    y,
  );
  y += 4;
  doc.text(
    'Later = settled after the duty closed with no recorded amount, so it is not counted in any total.',
    margin,
    y,
  );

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