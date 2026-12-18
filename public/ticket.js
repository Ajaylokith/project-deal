(function () {
  const container = document.getElementById('ticketContent');
  const downloadButton = document.getElementById('downloadTicketBtn');
  let ticket;
  try {
    ticket = JSON.parse(sessionStorage.getItem('konvokrew-registration-ticket') || 'null');
  } catch (_error) {
    ticket = null;
  }

  if (!ticket) {
    container.innerHTML = '<p>Your ticket details are not available in this tab. Please check your registration status on the registration page.</p>';
    downloadButton.disabled = true;
    return;
  }

  const escapeHtml = (value) => String(value || '-').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const rows = [
    ['Participant', ticket.participantName],
    ['Meetup', ticket.eventName],
    ['Date & time', ticket.eventDateTime],
    ['Venue', ticket.eventVenue],
    ['Gender slot', ticket.gender],
    ['Registration', ticket.registrationStatus]
  ];
  container.innerHTML = `<section class="participant-ticket" aria-label="Registration ticket"><div class="participant-ticket-heading"><span>REGISTRATION TICKET</span><strong>${escapeHtml(ticket.id)}</strong></div><div class="participant-ticket-details">${rows.map(([label, value]) => `<div><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div></section>`;

  downloadButton.addEventListener('click', () => {
    const printableTicket = `<article class="ticket"><h1>KonvoKrew · Registration Ticket</h1><p><strong>Ticket ID:</strong> ${escapeHtml(ticket.id)}</p>${rows.map(([label, value]) => `<p><span>${label}</span><strong>${escapeHtml(value)}</strong></p>`).join('')}</article>`;
    const file = `<!doctype html><html><head><meta charset="utf-8"><title>KonvoKrew ticket ${escapeHtml(ticket.id)}</title><style>body{font:16px Arial,sans-serif;padding:30px;color:#211544}.ticket{max-width:650px;margin:auto;border:2px dashed #7866cf;border-radius:14px;padding:24px}h1{font-size:20px;color:#4f46e5}.ticket p{padding:10px 0;border-bottom:1px solid #ddd}.ticket span{display:block;font-size:12px;color:#665f7b;margin-bottom:4px}</style></head><body>${printableTicket}</body></html>`;
    const url = URL.createObjectURL(new Blob([file], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `KonvoKrew-ticket-${String(ticket.id).replace(/[^a-z0-9_-]/gi, '-')}.html`;
    link.click();
    URL.revokeObjectURL(url);
  });
})();
