import type { Duty, Order, User, MonthlyReport } from '@/types';
import { marginOf, laterMarginOf, laterSettlementNote } from '@/types';
import { computeLaterSettlements } from '@/utils/stats';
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

  // "Normal" money = orders with a collected amount (rider orders AND office
  // orders the office paid before the duty closed). Office orders without a
  // collected amount are tracked separately and never counted as a loss.
  let totalPaid = 0;
  let totalCollected = 0;
  let officePending = 0;
  let officeSettledLater = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  for (const o of completed) {
    if (o.collectedFromCustomer != null) {
      totalPaid += o.paidToRestaurant;
      totalCollected += o.collectedFromCustomer;
      if (marginOf(o) >= 0) positiveCount++;
      else negativeCount++;
    } else if (o.collectionMode === 'office') {
      if (o.officeSettlementStatus === 'pending') officePending += o.paidToRestaurant;
      else if (o.officeSettlementStatus === 'settled') officeSettledLater += o.paidToRestaurant;
    }
  }
  const totalMargin = totalCollected - totalPaid;
  const later = computeLaterSettlements(orders);
  const laterRecorded = later.count - later.unrecorded;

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
    { label: 'Total Paid to Restaurants', value: rs(totalPaid) },
    { label: 'Total Collected', value: rs(totalCollected) },
    { label: 'Total Delivery Margin', value: marginText(totalMargin), marginValue: totalMargin },
    { label: 'Office Pending (still owed to rider)', value: rs(officePending) },
    { label: 'Office Settled After Close', value: rs(officeSettledLater) },
    { label: 'Positive-Margin Orders', value: String(positiveCount) },
    { label: 'Negative-Margin Orders', value: String(negativeCount) },
  ];
  if (laterRecorded > 0) {
    // Not part of the day's totals above: shown as separate lines.
    summaryLines.splice(
      7,
      0,
      { label: 'Office Gave (settled after close)', value: rs(later.received) },
      {
        label: 'Margin From Later Settlements',
        value: marginText(later.margin),
        marginValue: later.margin,
      },
    );
  }
  for (const line of summaryLines) {
    doc.setTextColor(0, 0, 0);
    doc.text(line.label, margin, y);
    if (line.marginValue !== undefined) setMarginColor(line.marginValue);
    doc.text(line.value, pageWidth - margin, y, { align: 'right' });
    y += 5;
  }
  doc.setTextColor(0, 0, 0);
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
    if (y > pageHeight - 15) {
      doc.addPage();
      y = 20;
    }
    const isOffice = o.collectionMode === 'office';
    const hasAmount = o.collectedFromCustomer != null;
    const nameMax = isOffice ? 18 : 24;
    const name =
      o.restaurantName.length > nameMax
        ? o.restaurantName.slice(0, nameMax - 2) + '..'
        : o.restaurantName;

    let marginCell: string;
    let marginValue: number | null = null;
    if (hasAmount) {
      marginValue = marginOf(o);
      marginCell = marginText(marginValue);
    } else if (o.officeSettlementStatus === 'pending') {
      marginCell = `Owes ${o.paidToRestaurant.toLocaleString('en-IN')}`;
    } else {
      marginCell = 'Later';
    }

    const row = [
      o.orderNumber,
      (isOffice ? '[Office] ' : '') + name,
      rs(o.paidToRestaurant),
      hasAmount ? rs(o.collectedFromCustomer as number) : 'Office',
      marginCell,
    ];
    for (let i = 0; i < row.length; i++) {
      if (i === 4 && marginValue !== null) setMarginColor(marginValue);
      else doc.setTextColor(0, 0, 0);
      doc.text(row[i], colX[i] + 1.5, y, { align: i >= 2 ? 'right' : 'left' });
    }
    doc.setTextColor(0, 0, 0);
    y += 5;
    doc.setDrawColor(240, 240, 240);
    doc.line(margin, y - 1, pageWidth - margin, y - 1);
  }

  // Office orders the office paid after this duty closed, each with a note
  // of what happened. Generated from the current records, so a report
  // downloaded later includes settlements made after the duty closed.
  const laterOrders = completed.filter(
    (o) =>
      o.collectionMode === 'office' &&
      o.officeSettlementStatus === 'settled' &&
      !o.settledInDuty,
  );
  if (laterOrders.length > 0) {
    y += 4;
    if (y > pageHeight - 35) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('Settled After the Duty Closed', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      "These are not part of this day's Paid, Collected and Margin totals.",
      margin,
      y,
    );
    y += 5;

    doc.setFontSize(9);
    for (const o of laterOrders) {
      const m = laterMarginOf(o);
      const lines = doc.splitTextToSize(laterSettlementNote(o) ?? '', contentWidth) as string[];
      const needed = 5 + lines.length * 4 + 3;
      if (y + needed > pageHeight - 15) {
        doc.addPage();
        y = 20;
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(`${o.orderNumber}  ${o.restaurantName}`, margin, y);
      if (m !== null) {
        setMarginColor(m);
        doc.text(`Margin ${marginText(m)}`, pageWidth - margin, y, { align: 'right' });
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
  if (y > pageHeight - 25) {
    doc.addPage();
    y = 20;
  }
  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  doc.text(
    '[Office] = customer paid the office. A Collected amount means the office paid you before the duty closed.',
    margin,
    y,
  );
  y += 4;
  doc.text(
    'Owes = still pending from the office. Later = paid by the office after the duty closed (details above).',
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
    deliveryLines.push(
      { label: 'Office Pending (still owed to rider)', value: rs(report.officePending) },
      { label: 'Office Settled After Close', value: rs(report.officeSettled) },
    );
  }
  if (report.laterOrders > 0) {
    // Paid by the office this month for orders whose duty had already closed.
    deliveryLines.push(
      { label: 'Office Orders Paid This Month (settled later)', value: String(report.laterOrders) },
      { label: 'Office Gave', value: rs(report.laterReceived) },
      { label: 'Received by You', value: rs(report.laterByRider) },
      { label: 'Received by Company', value: rs(report.laterByCompany) },
      {
        label: 'Margin From Later Settlements',
        value: marginText(report.laterMargin),
        marginValue: report.laterMargin,
      },
    );
  }
  for (const line of deliveryLines) {
    doc.setTextColor(0, 0, 0);
    doc.text(line.label, margin, y);
    if (line.marginValue !== undefined) setMarginColor(line.marginValue);
    doc.text(line.value, pageWidth - margin, y, { align: 'right' });
    y += 5;
  }
  doc.setTextColor(0, 0, 0);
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