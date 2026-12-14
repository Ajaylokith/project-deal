const PDFDocument = require('pdfkit');

const COLORS = {
  indigo950: '#160C3C',
  indigo900: '#190E4F',
  indigo850: '#221361',
  lime500: '#A6F700',
  lavender: '#F4F3FC',
  rowAlt: '#FAF9FE',
  border: '#E3E0F2',
  textDark: '#160C3C',
  textMuted: '#5C5775',
  white: '#FFFFFF',
  confirmedText: '#365314',
  checkedInText: '#1E40AF',
  cancelledText: '#991B1B'
};

function formatShortDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function drawKonvoLogo(doc, x, y, scale = 0.85) {
  doc.save();
  doc.translate(x, y);
  doc.scale(scale);

  // Vertical bar of K
  doc
    .moveTo(5, 4)
    .lineTo(5, 30)
    .lineWidth(4)
    .lineCap('round')
    .strokeColor(COLORS.white)
    .stroke();

  // Lower leg of K
  doc
    .moveTo(5, 17)
    .lineTo(16, 29)
    .lineWidth(3.6)
    .lineCap('round')
    .strokeColor(COLORS.white)
    .stroke();

  // Neon lime lightning bolt
  doc
    .moveTo(18.5, 5)
    .lineTo(11, 16.5)
    .lineTo(17.5, 16.5)
    .lineTo(13.5, 25)
    .lineTo(24.5, 13)
    .lineTo(17.5, 13)
    .lineTo(22, 5)
    .closePath()
    .fill(COLORS.lime500);

  doc.restore();
}

function drawHeader(doc, subtitle) {
  const pageWidth = doc.page.width;
  const margin = 36;

  // Purple header bar
  doc.save();
  doc.roundedRect(margin, 28, pageWidth - margin * 2, 56, 10).fill(COLORS.indigo900);

  drawKonvoLogo(doc, margin + 16, 40, 0.9);

  doc
    .fillColor(COLORS.white)
    .font('Helvetica-Bold')
    .fontSize(17)
    .text('KonvoKrew', margin + 52, 39, { lineBreak: false });

  doc
    .fillColor(COLORS.lime500)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(subtitle.toUpperCase(), margin + 52, 61, { lineBreak: false });

  const generatedStr = `Generated ${new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  })}`;
  doc
    .fillColor('#DAD6EF')
    .font('Helvetica')
    .fontSize(8.5)
    .text(generatedStr, margin, 48, {
      width: pageWidth - margin * 2 - 16,
      align: 'right',
      lineBreak: false
    });

  doc.restore();
  return 96;
}

function drawSummaryCard(doc, y, info) {
  const margin = 36;
  const width = doc.page.width - margin * 2;

  doc.save();
  doc.roundedRect(margin, y, width, 74, 10).fillAndStroke(COLORS.lavender, COLORS.border);

  doc
    .fillColor(COLORS.indigo850)
    .font('Helvetica-Bold')
    .fontSize(13)
    .text(info.title, margin + 14, y + 11, { width: width - 28, ellipsis: true, lineBreak: false });

  doc
    .fillColor(COLORS.textMuted)
    .font('Helvetica')
    .fontSize(9.5)
    .text(`Date & Time: ${info.dateTime}   |   Venue: ${info.venue}`, margin + 14, y + 29, {
      width: width - 28,
      ellipsis: true,
      lineBreak: false
    });

  // Metric pills row
  const metrics = [
    { label: 'Total Records', value: String(info.totalBookings) },
    { label: 'Confirmed', value: String(info.confirmedCount) },
    { label: 'Male / Female', value: `${info.maleCount} / ${info.femaleCount}` },
    { label: 'Waiting List', value: String(info.waitlistCount) }
  ];
  const pillW = (width - 28 - 24) / 4;
  metrics.forEach((m, idx) => {
    const px = margin + 14 + idx * (pillW + 8);
    const py = y + 45;
    doc.roundedRect(px, py, pillW, 22, 5).fillAndStroke(COLORS.white, COLORS.border);
    doc
      .fillColor(COLORS.textMuted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(m.label, px + 8, py + 4, { width: pillW - 16, lineBreak: false });
    doc
      .fillColor(COLORS.indigo900)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(m.value, px + 8, py + 11, { width: pillW - 16, align: 'right', lineBreak: false });
  });

  doc.restore();
  return y + 86;
}

function getColumns(isAllEvents) {
  // Total usable width on A4 portrait with 36pt margin = 595.28 - 72 = 523.28pt
  if (isAllEvents) {
    return [
      { key: 'sno', label: '#', width: 24, align: 'center' },
      { key: 'id', label: 'ID / Conf', width: 64, align: 'left' },
      { key: 'name', label: 'Participant', width: 88, align: 'left' },
      { key: 'gender', label: 'Gender', width: 42, align: 'left' },
      { key: 'eventName', label: 'Meetup', width: 78, align: 'left' },
      { key: 'contact', label: 'Contact', width: 88, align: 'left' },
      { key: 'address', label: 'Address', width: 68, align: 'left' },
      { key: 'status', label: 'Status', width: 71, align: 'left' }
    ];
  }
  return [
    { key: 'sno', label: '#', width: 24, align: 'center' },
    { key: 'id', label: 'ID / Conf', width: 68, align: 'left' },
    { key: 'name', label: 'Participant', width: 98, align: 'left' },
    { key: 'gender', label: 'Gender', width: 46, align: 'left' },
    { key: 'contact', label: 'Mobile / Email', width: 108, align: 'left' },
    { key: 'address', label: 'Address', width: 96, align: 'left' },
    { key: 'status', label: 'Status', width: 83, align: 'left' }
  ];
}

function drawTableHeader(doc, y, columns) {
  const margin = 36;
  const totalWidth = columns.reduce((s, c) => s + c.width, 0);

  doc.save();
  doc.rect(margin, y, totalWidth, 24).fill(COLORS.indigo850);

  let cx = margin;
  doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(8);
  for (const col of columns) {
    doc.text(col.label.toUpperCase(), cx + 5, y + 8, {
      width: col.width - 10,
      align: col.align,
      lineBreak: false
    });
    cx += col.width;
  }
  doc.restore();
  return y + 24;
}

/**
 * Generates a PDF Buffer for a single event or all events.
 */
function buildParticipantsPdfBuffer({ event, cycle, registrations, isAllEvents, filterMeta = {} }) {
  return new Promise((resolve, reject) => {
    const filterDescParts = [];
    if (cycle && cycle.name) filterDescParts.push(cycle.name);
    if (filterMeta.gender && filterMeta.gender !== 'all') filterDescParts.push(filterMeta.gender);
    if (filterMeta.status && filterMeta.status !== 'all') filterDescParts.push(filterMeta.status);

    const docTitle = filterMeta.reportTitle
      ? `KonvoKrew - ${filterMeta.reportTitle}`
      : isAllEvents
        ? 'KonvoKrew - Participants List'
        : `KonvoKrew - ${event ? event.name : 'Meetup'} Participants`;

    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      bufferPages: true,
      info: {
        Title: docTitle,
        Author: 'KonvoKrew Admin'
      }
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const confirmedRegs = registrations.filter((r) => r.registrationStatus === 'Confirmed');
    const waitlistRegs = registrations.filter((r) => r.registrationStatus === 'Waiting List');
    const maleCount = registrations.filter((r) => r.gender === 'Male').length;
    const femaleCount = registrations.filter((r) => r.gender === 'Female').length;

    const subtitle =
      filterDescParts.length > 0
        ? `KonvoKrew Meetups · ${filterDescParts.join(' · ')}`
        : 'KonvoKrew Meetups · Participants Report';

    let y = drawHeader(doc, subtitle);

    const summaryTitle = filterMeta.reportTitle
      ? filterMeta.reportTitle
      : isAllEvents
        ? `${cycle ? cycle.name + ' — ' : ''}All Meetup Sessions`
        : `${event ? event.name : 'Selected Meetup'}`;

    y = drawSummaryCard(doc, y, {
      title: summaryTitle,
      dateTime: isAllEvents
        ? filterDescParts.join(' · ') || 'All Meetup Sessions'
        : event
          ? event.dateTime
          : '-',
      venue: isAllEvents ? (cycle?.name || 'All Venues') : event ? event.venue : '-',
      confirmedCount: confirmedRegs.length,
      waitlistCount: waitlistRegs.length,
      maleCount,
      femaleCount,
      totalBookings: registrations.length
    });

    const columns = getColumns(isAllEvents);
    const margin = 36;
    const totalWidth = columns.reduce((s, c) => s + c.width, 0);
    const pageBottom = doc.page.height - 52;

    y = drawTableHeader(doc, y, columns);

    if (registrations.length === 0) {
      doc
        .rect(margin, y, totalWidth, 42)
        .fillAndStroke(COLORS.white, COLORS.border);
      doc
        .fillColor(COLORS.textMuted)
        .font('Helvetica')
        .fontSize(10)
        .text('No participants match this selection yet.', margin, y + 15, {
          width: totalWidth,
          align: 'center'
        });
    } else {
      registrations.forEach((reg, idx) => {
        const rowHeight = 34;
        if (y + rowHeight > pageBottom) {
          doc.addPage();
          y = drawHeader(doc, subtitle);
          y = drawTableHeader(doc, y, columns);
        }

        const bg = idx % 2 === 1 ? COLORS.rowAlt : COLORS.white;
        doc.save();
        doc.rect(margin, y, totalWidth, rowHeight).fill(bg);
        doc
          .moveTo(margin, y + rowHeight)
          .lineTo(margin + totalWidth, y + rowHeight)
          .lineWidth(0.6)
          .strokeColor(COLORS.border)
          .stroke();

        const regStatusLabel = reg.registrationStatus || reg.status || 'Payment Pending';
        const payLabel = reg.paymentStatus || 'Payment Pending';
        const idText = reg.confirmationId ? `${reg.id}\n${reg.confirmationId}` : reg.id || '-';
        const cells = {
          sno: String(idx + 1),
          id: idText,
          name: `${reg.name || '-'}\n${formatShortDate(reg.createdAt)}`,
          gender: reg.gender || '-',
          eventName: reg.eventName || '-',
          contact: `${reg.whatsapp || '-'}\n${reg.email || ''}`,
          address: reg.address || reg.location || '-',
          status: `${regStatusLabel}\n(${payLabel})`
        };

        let cx = margin;
        for (const col of columns) {
          let textColor = COLORS.textDark;
          let fontName = 'Helvetica';
          if (col.key === 'name') fontName = 'Helvetica-Bold';
          if (col.key === 'status') {
            fontName = 'Helvetica-Bold';
            if (regStatusLabel === 'Confirmed') textColor = COLORS.confirmedText;
            else if (regStatusLabel === 'Waiting List' || regStatusLabel === 'Admin Review') {
              textColor = COLORS.checkedInText;
            } else if (regStatusLabel === 'Cancelled' || regStatusLabel === 'Rejected') {
              textColor = COLORS.cancelledText;
            }
          }

          doc.fillColor(textColor).font(fontName).fontSize(7.4);
          const isMultiLine = ['id', 'name', 'contact', 'status'].includes(col.key);
          const textY = isMultiLine ? y + 5 : y + (rowHeight - 9) / 2;
          doc.text(cells[col.key], cx + 4, textY, {
            width: col.width - 8,
            align: col.align,
            height: rowHeight - 6,
            ellipsis: true
          });
          cx += col.width;
        }
        doc.restore();
        y += rowHeight;
      });
    }

    // Add page numbers & footer to every page
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      const footerY = doc.page.height - 32;
      doc
        .fillColor(COLORS.textMuted)
        .font('Helvetica')
        .fontSize(8)
        .text('KonvoKrew · Madurai · Confidential Participants List', margin, footerY, {
          lineBreak: false
        });
      doc.text(`Page ${i + 1} of ${range.count}`, margin, footerY, {
        width: totalWidth,
        align: 'right',
        lineBreak: false
      });
    }

    doc.end();
  });
}

module.exports = {
  buildParticipantsPdfBuffer
};
