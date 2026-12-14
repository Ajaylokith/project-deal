(function () {
  const toastEl = document.getElementById('toast');
  const sidebar = document.getElementById('adminSidebar');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const mobileSidebarBtn = document.getElementById('mobileSidebarBtn');
  const topbarTitle = document.getElementById('topbarTitle');
  const topbarEyebrow = document.getElementById('topbarEyebrow');

  const SECTION_META = {
    dashboardSection: { title: 'Dashboard', eyebrow: 'ADMIN OVERVIEW' },
    eventsSection: { title: 'Manage Events', eyebrow: 'SCHEDULE, FEES & SLOTS' },
    participantsSection: { title: 'Participants', eyebrow: 'REGISTRATION DATABASE' },
    waitlistSection: { title: 'Waiting List', eyebrow: 'QUEUE & PROMOTION' },
    historySection: { title: 'Event History', eyebrow: 'PERMANENT ARCHIVE' },
    gallerySection: { title: 'Moments / Gallery', eyebrow: 'PAST MEETUPS & PHOTOS' }
  };

  let state = {
    admin: { username: 'admin', displayName: 'KonvoKrew Admin' },
    activeCycle: null,
    cycles: [],
    stats: {},
    registrations: [],
    upcomingEvents: [],
    pastEvents: [],
    stories: [],
    board: [],
    sitePhotos: { heroPhoto: '' }
  };

  let galleryFilter = 'all';
  let stagedGalleryFiles = []; // { file, previewUrl, caption }
  let selectedWaitlistId = '';
  let selectedHistoryCycleId = '';
  let historyCycleData = null;

  function statusSlug(val) {
    return String(val || 'payment-pending')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3000);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }) + ' · ' + d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatBytes(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function api(url, options = {}) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      window.location.href = '/admin/login';
      throw new Error(data.error || 'Unauthorized');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  async function uploadSingleFile(file) {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      body: formData
    });
    if (res.status === 401) {
      window.location.href = '/admin/login';
      throw new Error('Unauthorized');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data.url;
  }

  // Sidebar & Navigation
  function closeMobileSidebar() {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('open');
  }

  if (mobileSidebarBtn) {
    mobileSidebarBtn.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      sidebarBackdrop.classList.toggle('open');
    });
  }
  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', closeMobileSidebar);
  }

  function switchSection(sectionId) {
    document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === sectionId);
    });
    document.querySelectorAll('.admin-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === sectionId);
    });
    const meta = SECTION_META[sectionId] || SECTION_META.dashboardSection;
    topbarTitle.textContent = meta.title;
    topbarEyebrow.textContent = meta.eyebrow;
    closeMobileSidebar();
  }

  document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });

  document.querySelectorAll('[data-goto-section]').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.gotoSection));
  });

  // Logout
  document.getElementById('sidebarLogoutBtn').addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    window.location.href = '/admin/login';
  });

  // Modals
  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
  }

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // Settings Modal Tabs
  document.querySelectorAll('[data-settings-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-settings-tab]').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.settings-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      const panel = document.getElementById(btn.dataset.settingsTab);
      if (panel) panel.classList.add('active');
    });
  });

  document.getElementById('openSettingsModalBtn').addEventListener('click', () => {
    openModal('siteSettingsModal');
  });

  document.getElementById('refreshAllBtn').addEventListener('click', async () => {
    await loadDashboard();
    showToast('Dashboard data refreshed');
  });

  // Load Dashboard Data
  async function loadDashboard() {
    state = await api('/api/admin/dashboard');
    document.getElementById('adminUsernameBadge').textContent = state.admin?.username || 'admin';
    renderDashboard();
    populateEventSelects();
    renderEventsEditor();
    renderParticipantsSection();
    renderWaitlistSection();
    renderHistorySection();
    renderGalleriesList();
    renderHeroPhoto();
    renderBoardEditor();
    renderStoriesEditor();
  }

  // ============================================================================
  // SECTION 1: DASHBOARD
  // ============================================================================
  function renderDashboard() {
    const stats = state.stats || {};
    const activeCycle = state.activeCycle;
    const totalConfirmed = stats.totalConfirmedParticipants ?? 0;
    const totalPaid = stats.totalPaidParticipants ?? 0;
    const totalWaitlist = stats.totalWaitingListParticipants ?? 0;
    const pendingApprovals = stats.pendingAdminApprovals ?? 0;
    const maleTotal = stats.maleParticipants ?? 0;
    const femaleTotal = stats.femaleParticipants ?? 0;
    const maleConfirmed = stats.maleConfirmed ?? 0;
    const femaleConfirmed = stats.femaleConfirmed ?? 0;

    const bannerName = document.getElementById('activeCycleBannerName');
    const bannerSub = document.getElementById('activeCycleBannerSub');
    if (bannerName) {
      bannerName.textContent = activeCycle ? activeCycle.name : 'Active Event Cycle';
    }
    if (bannerSub) {
      bannerSub.textContent = `Cycle ID: ${activeCycle?.id || '-'} · ${totalConfirmed}/90 confirmed seats · ${state.upcomingEvents.length} meetup sessions · ${pendingApprovals} pending review · ${totalWaitlist} waitlisted`;
    }

    document.getElementById('dashboardKpiGrid').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Paid Participants</div>
        <div class="kpi-value">${totalPaid}</div>
        <div class="kpi-sub">Verified Razorpay payments in active cycle</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Confirmed Participants</div>
        <div class="kpi-value">${totalConfirmed} <span style="font-size:15px;color:#5c5775;">/ 90</span></div>
        <div class="kpi-sub">Approved across all 3 meetup sessions</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Waiting List</div>
        <div class="kpi-value">${totalWaitlist}</div>
        <div class="kpi-sub">Paid participants awaiting seat release</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Male Participants</div>
        <div class="kpi-value">${maleTotal}</div>
        <div class="kpi-sub">${maleConfirmed}/45 confirmed across 3 meetups</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Female Participants</div>
        <div class="kpi-value">${femaleTotal}</div>
        <div class="kpi-sub">${femaleConfirmed}/45 confirmed across 3 meetups</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pending Admin Approvals</div>
        <div class="kpi-value">${pendingApprovals}</div>
        <div class="kpi-sub">Paid registrations awaiting review</div>
      </div>
    `;

    // Separate Meetup Dashboards for all 3 sessions
    const meetupGrid = document.getElementById('meetupDashboardsGrid');
    if (meetupGrid) {
      meetupGrid.innerHTML = state.upcomingEvents
        .map((ev) => {
          const maleFull = Number(ev.maleSlotsLeft) <= 0;
          const femaleFull = Number(ev.femaleSlotsLeft) <= 0;
          const totalReview = Number(ev.maleReviewCount || 0) + Number(ev.femaleReviewCount || 0);
          const totalWait = Number(ev.maleWaitlistCount || 0) + Number(ev.femaleWaitlistCount || 0);
          return `
            <div class="meetup-dash-card">
              <div>
                <div class="eyebrow">${escapeHtml(ev.sessionLabel || `Meetup ${ev.sessionNumber || ''}`)}</div>
                <h3 style="margin-top:4px;">${escapeHtml(ev.name)}</h3>
                <div class="meetup-dash-meta">${escapeHtml(ev.dateTime)} · ${escapeHtml(ev.venue)} · ₹${escapeHtml(ev.registrationAmount)}</div>
              </div>
              <div class="meetup-dash-badges">
                <span class="status-pill ${maleFull ? 'status-cancelled' : 'status-confirmed'}">
                  Male: ${ev.maleBooked}/${ev.maleSlotsTotal} ${maleFull ? '(Slots Full)' : `(${ev.maleSlotsLeft} left)`}
                </span>
                <span class="status-pill ${femaleFull ? 'status-cancelled' : 'status-confirmed'}">
                  Female: ${ev.femaleBooked}/${ev.femaleSlotsTotal} ${femaleFull ? '(Slots Full)' : `(${ev.femaleSlotsLeft} left)`}
                </span>
              </div>
              <div style="font-size:12.5px;color:#5c5775;">
                Admin Review: <strong>${totalReview}</strong> &nbsp;·&nbsp; Waiting List: <strong>${totalWait}</strong>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;">
                <button type="button" class="btn btn-indigo btn-sm" data-dash-ev-participants="${escapeHtml(ev.id)}">Participants</button>
                <button type="button" class="btn btn-outline btn-sm" data-dash-ev-waitlist="${escapeHtml(ev.id)}">Waitlist</button>
                <button type="button" class="btn btn-outline btn-sm" data-dash-ev-pdf="${escapeHtml(ev.id)}">PDF</button>
              </div>
            </div>
          `;
        })
        .join('');

      meetupGrid.querySelectorAll('[data-dash-ev-participants]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById('filterEvent').value = btn.getAttribute('data-dash-ev-participants');
          switchSection('participantsSection');
          renderParticipantsSection();
        });
      });
      meetupGrid.querySelectorAll('[data-dash-ev-waitlist]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById('waitlistFilterEvent').value = btn.getAttribute('data-dash-ev-waitlist');
          switchSection('waitlistSection');
          renderWaitlistSection();
        });
      });
      meetupGrid.querySelectorAll('[data-dash-ev-pdf]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const evId = btn.getAttribute('data-dash-ev-pdf');
          window.location.href = `/api/admin/participants/pdf?eventId=${encodeURIComponent(evId)}`;
        });
      });
    }

    // Recent Registrations (latest 8)
    const recent = state.registrations.slice(0, 8);
    const tbody = document.getElementById('recentRegistrationsTbody');
    const mobileList = document.getElementById('recentRegistrationsMobile');

    if (recent.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#5c5775;padding:24px;">No registrations in this cycle yet.</td></tr>`;
      mobileList.innerHTML = `<div style="text-align:center;color:#5c5775;padding:20px;">No registrations in this cycle yet.</div>`;
    } else {
      tbody.innerHTML = recent
        .map(
          (r) => `
        <tr>
          <td><strong>${escapeHtml(r.id)}</strong></td>
          <td>
            <strong>${escapeHtml(r.name)}</strong><br/>
            <span style="font-size:11.5px;color:#5c5775;">${escapeHtml(r.whatsapp)}</span>
          </td>
          <td>${escapeHtml(r.gender)}</td>
          <td>${escapeHtml(r.eventName)}</td>
          <td><span class="status-pill status-${statusSlug(r.paymentStatus)}">${escapeHtml(r.paymentStatus)}</span></td>
          <td><span class="status-pill status-${statusSlug(r.registrationStatus)}">${escapeHtml(r.registrationStatus)}</span></td>
        </tr>
      `
        )
        .join('');

      mobileList.innerHTML = recent
        .map(
          (r) => `
        <div class="reg-mobile-card">
          <div class="reg-mobile-top">
            <div>
              <strong>${escapeHtml(r.name)}</strong>
              <div style="font-size:12px;color:#5c5775;">${escapeHtml(r.id)} · ${escapeHtml(r.eventName)}</div>
            </div>
            <span class="status-pill status-${statusSlug(r.registrationStatus)}">${escapeHtml(r.registrationStatus)}</span>
          </div>
          <div style="margin-top:8px;font-size:12px;color:#5c5775;">
            ${escapeHtml(r.gender)} · ${escapeHtml(r.paymentStatus)} · ${escapeHtml(formatDateTime(r.createdAt))}
          </div>
        </div>
      `
        )
        .join('');
    }

    // Live Slot Occupancy
    const occList = document.getElementById('dashboardOccupancyList');
    if (state.upcomingEvents.length === 0) {
      occList.innerHTML = `<p style="font-size:13px;color:#5c5775;">No meetup sessions scheduled.</p>`;
    } else {
      occList.innerHTML = state.upcomingEvents
        .map((ev) => {
          const mTotal = Math.max(1, Number(ev.maleSlotsTotal || 0));
          const fTotal = Math.max(1, Number(ev.femaleSlotsTotal || 0));
          const mPct = Math.min(100, Math.round((Number(ev.maleBooked || 0) / mTotal) * 100));
          const fPct = Math.min(100, Math.round((Number(ev.femaleBooked || 0) / fTotal) * 100));
          return `
            <div class="occupancy-card">
              <div class="occupancy-card-head">
                <div>
                  <strong>${escapeHtml(ev.name)}</strong><br/>
                  <span>${escapeHtml(ev.dateTime)} · ${escapeHtml(ev.venue)}</span>
                </div>
                <button type="button" class="btn btn-outline btn-sm" data-view-event-participants="${escapeHtml(ev.id)}">
                  Participants
                </button>
              </div>
              <div class="slot-bar-row">
                <div class="slot-bar-labels">
                  <span>Male Slots</span>
                  <strong>${ev.maleBooked || 0} / ${ev.maleSlotsTotal} (${ev.maleSlotsLeft === 0 ? 'Slots Full' : `${ev.maleSlotsLeft} left`})</strong>
                </div>
                <div class="slot-bar-track"><div class="slot-bar-fill" style="width:${mPct}%"></div></div>
              </div>
              <div class="slot-bar-row">
                <div class="slot-bar-labels">
                  <span>Female Slots</span>
                  <strong>${ev.femaleBooked || 0} / ${ev.femaleSlotsTotal} (${ev.femaleSlotsLeft === 0 ? 'Slots Full' : `${ev.femaleSlotsLeft} left`})</strong>
                </div>
                <div class="slot-bar-track"><div class="slot-bar-fill slot-bar-fill--lime" style="width:${fPct}%"></div></div>
              </div>
            </div>
          `;
        })
        .join('');

      occList.querySelectorAll('[data-view-event-participants]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const evId = btn.getAttribute('data-view-event-participants');
          document.getElementById('filterEvent').value = evId;
          switchSection('participantsSection');
          renderParticipantsSection();
        });
      });
    }
  }

  // ============================================================================
  // SECTION 2: MANAGE EVENTS
  // ============================================================================
  const newEventForm = document.getElementById('newEventForm');
  document.getElementById('toggleNewEventFormBtn').addEventListener('click', () => {
    const visible = newEventForm.style.display !== 'none';
    newEventForm.style.display = visible ? 'none' : 'block';
  });
  document.getElementById('cancelNewEventBtn').addEventListener('click', () => {
    newEventForm.style.display = 'none';
    newEventForm.reset();
  });

  newEventForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      format: document.getElementById('newEvFormat').value,
      name: document.getElementById('newEvName').value.trim(),
      dateTime: document.getElementById('newEvDateTime').value.trim(),
      venue: document.getElementById('newEvVenue').value.trim(),
      maleSlotsTotal: Number(document.getElementById('newEvMaleSlots').value),
      femaleSlotsTotal: Number(document.getElementById('newEvFemaleSlots').value),
      isFeatured: document.getElementById('newEvFeatured').checked
    };
    try {
      await api('/api/admin/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      newEventForm.reset();
      newEventForm.style.display = 'none';
      showToast('Upcoming event created');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  function renderEventsEditor() {
    const grid = document.getElementById('eventsEditorGrid');
    if (state.upcomingEvents.length === 0) {
      grid.innerHTML = `<p style="color:#5c5775;">No meetup sessions in active cycle.</p>`;
      return;
    }

    grid.innerHTML = state.upcomingEvents
      .map(
        (ev) => `
      <div class="editor-card" data-event-card="${escapeHtml(ev.id)}">
        <div class="editor-fields">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="eyebrow">${escapeHtml(ev.sessionLabel || `Meetup ${ev.sessionNumber || ''}`)} ${ev.isFeatured ? '· ★ Featured' : ''}</span>
            <span style="font-size:12px;color:#5c5775;">
              Confirmed: <strong>${ev.totalRegistered || 0}/30</strong> (M ${ev.maleBooked || 0}/${ev.maleSlotsTotal} · F ${ev.femaleBooked || 0}/${ev.femaleSlotsTotal})
            </span>
          </div>
          <div class="field-group">
            <label>Category / Format</label>
            <select class="select" data-ev-field="format">
              <option value="Hello Strangers" ${ev.format === 'Hello Strangers' ? 'selected' : ''}>Hello Strangers</option>
              <option value="Cinepile Strangers" ${ev.format === 'Cinepile Strangers' ? 'selected' : ''}>Cinepile Strangers</option>
              <option value="Social & Turf Meetups" ${ev.format === 'Social & Turf Meetups' ? 'selected' : ''}>Social &amp; Turf Meetups</option>
            </select>
          </div>
          <div class="field-group">
            <label>Meetup Name</label>
            <input type="text" class="input" data-ev-field="name" value="${escapeHtml(ev.name)}" />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="field-group">
              <label>Date</label>
              <input type="text" class="input" data-ev-field="date" value="${escapeHtml(ev.date || ev.dateTime || '')}" placeholder="e.g. Sun, 20 Dec 2026" />
            </div>
            <div class="field-group">
              <label>Timings</label>
              <input type="text" class="input" data-ev-field="timings" value="${escapeHtml(ev.timings || '')}" placeholder="e.g. 9:00 AM – 11:30 AM" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1.3fr 0.7fr;gap:10px;">
            <div class="field-group">
              <label>Venue</label>
              <input type="text" class="input" data-ev-field="venue" value="${escapeHtml(ev.venue)}" />
            </div>
            <div class="field-group">
              <label>Registration Fee (₹)</label>
              <input type="number" class="input" data-ev-field="registrationAmount" value="${escapeHtml(ev.registrationAmount || 499)}" min="1" />
            </div>
          </div>
          <div class="field-group">
            <label>Description</label>
            <textarea class="textarea" rows="2" data-ev-field="description">${escapeHtml(ev.description || '')}</textarea>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="field-group">
              <label>Male Seat Limit</label>
              <input type="number" class="input" data-ev-field="maleSlotsTotal" value="${escapeHtml(ev.maleSlotsTotal)}" min="0" />
            </div>
            <div class="field-group">
              <label>Female Seat Limit</label>
              <input type="number" class="input" data-ev-field="femaleSlotsTotal" value="${escapeHtml(ev.femaleSlotsTotal)}" min="0" />
            </div>
          </div>
          <div style="background:#f4f3fc;border:1px solid #e3e0f2;border-radius:10px;padding:10px 12px;font-size:12px;color:#160c3c;">
            <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:#362872;margin-bottom:4px;">Live Public View</div>
            <div><strong>${escapeHtml(ev.name)}</strong> · ${escapeHtml(ev.dateTime)} · ₹${escapeHtml(ev.registrationAmount || 499)}</div>
            <div>Male: ${ev.maleSlotsLeft === 0 ? 'Slots Full' : `${ev.maleSlotsLeft} remaining`} &nbsp;|&nbsp; Female: ${ev.femaleSlotsLeft === 0 ? 'Slots Full' : `${ev.femaleSlotsLeft} remaining`}</div>
          </div>
          <label class="checkbox-inline" style="margin-top:4px;">
            <input type="checkbox" data-ev-field="isFeatured" ${ev.isFeatured ? 'checked' : ''} />
            Show as Next Meetup on Home Hero
          </label>
          <div class="card-footer-actions">
            <button type="button" class="btn btn-lime btn-sm" data-ev-save="${escapeHtml(ev.id)}">Save Meetup</button>
            <button type="button" class="btn btn-outline btn-sm" data-ev-participants="${escapeHtml(ev.id)}">Participants</button>
          </div>
        </div>
      </div>
    `
      )
      .join('');

    grid.querySelectorAll('[data-ev-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-ev-save');
        const card = grid.querySelector(`[data-event-card="${id}"]`);
        const payload = {
          format: card.querySelector('[data-ev-field="format"]').value,
          name: card.querySelector('[data-ev-field="name"]').value.trim(),
          date: card.querySelector('[data-ev-field="date"]').value.trim(),
          timings: card.querySelector('[data-ev-field="timings"]').value.trim(),
          venue: card.querySelector('[data-ev-field="venue"]').value.trim(),
          description: card.querySelector('[data-ev-field="description"]').value.trim(),
          registrationAmount: Number(card.querySelector('[data-ev-field="registrationAmount"]').value),
          maleSlotsTotal: Number(card.querySelector('[data-ev-field="maleSlotsTotal"]').value),
          femaleSlotsTotal: Number(card.querySelector('[data-ev-field="femaleSlotsTotal"]').value),
          isFeatured: card.querySelector('[data-ev-field="isFeatured"]').checked
        };
        try {
          await api(`/api/admin/events/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          showToast('Meetup updated');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    grid.querySelectorAll('[data-ev-participants]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-ev-participants');
        document.getElementById('filterEvent').value = id;
        switchSection('participantsSection');
        renderParticipantsSection();
      });
    });
  }

  // ============================================================================
  // SECTION 3: PARTICIPANTS MANAGEMENT & PDF EXPORT
  // ============================================================================
  const searchInput = document.getElementById('searchInput');
  const filterEvent = document.getElementById('filterEvent');
  const filterGender = document.getElementById('filterGender');
  const filterStatus = document.getElementById('filterStatus');

  function getEventOptionsList() {
    const map = new Map();
    state.upcomingEvents.forEach((ev) => {
      const prefix = ev.sessionNumber ? `Meetup ${ev.sessionNumber} — ` : '';
      map.set(ev.id, { id: ev.id, label: `${prefix}${ev.name} (${ev.dateTime})`, event: ev });
    });
    state.registrations.forEach((r) => {
      if (r.eventId && !map.has(r.eventId)) {
        map.set(r.eventId, { id: r.eventId, label: `${r.eventName} (${r.eventDateTime})`, event: null });
      }
    });
    return Array.from(map.values());
  }

  function populateEventSelects() {
    const options = getEventOptionsList();
    const curFilter = filterEvent.value;
    filterEvent.innerHTML = '<option value="">All Meetups (1, 2 &amp; 3)</option>';
    options.forEach((optItem) => {
      const opt = document.createElement('option');
      opt.value = optItem.id;
      opt.textContent = optItem.label;
      filterEvent.appendChild(opt);
    });
    filterEvent.value = curFilter;

    const wlFilter = document.getElementById('waitlistFilterEvent');
    if (wlFilter) {
      const curWl = wlFilter.value;
      wlFilter.innerHTML = '<option value="">All Meetups (1, 2 &amp; 3)</option>';
      options.forEach((optItem) => {
        const opt = document.createElement('option');
        opt.value = optItem.id;
        opt.textContent = optItem.label;
        wlFilter.appendChild(opt);
      });
      wlFilter.value = curWl;
    }

    // Also populate Gallery Linked Event select
    const galLinkSelect = document.getElementById('galLinkedEvent');
    if (galLinkSelect) {
      const curGalLink = galLinkSelect.value;
      galLinkSelect.innerHTML = '<option value="">None (use manual count)</option>';
      options.forEach((optItem) => {
        const opt = document.createElement('option');
        opt.value = optItem.id;
        opt.textContent = optItem.label;
        galLinkSelect.appendChild(opt);
      });
      galLinkSelect.value = curGalLink;
    }
  }

  function getFilteredParticipants() {
    const q = searchInput.value.trim().toLowerCase();
    const evId = filterEvent.value;
    const gender = filterGender.value;
    const status = filterStatus.value;

    return state.registrations.filter((r) => {
      if (evId && r.eventId !== evId) return false;
      if (gender && r.gender !== gender) return false;
      if (status) {
        if (status === 'Payment Successful') {
          if (r.paymentStatus !== 'Payment Successful') return false;
        } else if (status === 'Pending Admin Approval') {
          if (r.registrationStatus !== 'Admin Review') return false;
        } else if (status === 'cancelled') {
          if (!['Cancelled', 'Rejected'].includes(r.registrationStatus)) return false;
        } else if (r.registrationStatus !== status && r.status !== status) {
          return false;
        }
      }
      if (q) {
        const hay = [
          r.id,
          r.confirmationId,
          r.name,
          r.email,
          r.whatsapp,
          r.instagramId,
          r.address,
          r.location,
          r.occupation,
          r.eventName,
          r.razorpayPaymentId
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function openParticipantDetailModal(reg) {
    if (!reg) return;
    document.getElementById('participantModalName').textContent = reg.name;
    const historyHtml = (reg.approvalHistory || [])
      .slice()
      .reverse()
      .map(
        (h) => `
      <div style="font-size:12px;padding:6px 0;border-bottom:1px solid #eceaf6;">
        <strong>${escapeHtml(h.action)}</strong> · by <em>${escapeHtml(h.by || 'system')}</em> · ${escapeHtml(formatDateTime(h.at))}
        ${h.note ? `<div style="color:#5c5775;">${escapeHtml(h.note)}</div>` : ''}
      </div>
    `
      )
      .join('');

    const waText = reg.notificationMessage
      ? `https://wa.me/91${encodeURIComponent(reg.registeredMobileNumber || '')}?text=${encodeURIComponent(reg.notificationMessage)}`
      : '';

    document.getElementById('participantModalBody').innerHTML = `
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-item-label">Participant ID</div><div class="detail-item-val">${escapeHtml(reg.id)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Confirmation ID</div><div class="detail-item-val">${escapeHtml(reg.confirmationId || '-')}</div></div>
        <div class="detail-item"><div class="detail-item-label">Payment Status</div><div class="detail-item-val"><span class="status-pill status-${statusSlug(reg.paymentStatus)}">${escapeHtml(reg.paymentStatus)}</span></div></div>
        <div class="detail-item"><div class="detail-item-label">Registration Status</div><div class="detail-item-val"><span class="status-pill status-${statusSlug(reg.registrationStatus)}">${escapeHtml(reg.registrationStatus)}</span>${reg.waitingListPosition ? ` (#${escapeHtml(reg.waitingListPosition)})` : ''}</div></div>
        <div class="detail-item"><div class="detail-item-label">Selected Meetup</div><div class="detail-item-val">${escapeHtml(reg.eventName)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Date, Timings &amp; Venue</div><div class="detail-item-val">${escapeHtml(reg.eventDateTime)} · ${escapeHtml(reg.eventVenue)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Gender</div><div class="detail-item-val">${escapeHtml(reg.gender)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Date of Birth</div><div class="detail-item-val">${escapeHtml(reg.dob)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Mobile Number</div><div class="detail-item-val">${escapeHtml(reg.whatsapp)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Email</div><div class="detail-item-val">${escapeHtml(reg.email)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Instagram ID</div><div class="detail-item-val">${escapeHtml(reg.instagramId || '-')}</div></div>
        <div class="detail-item"><div class="detail-item-label">Occupation</div><div class="detail-item-val">${escapeHtml(reg.occupation)}</div></div>
        <div class="detail-item" style="grid-column:1 / -1;"><div class="detail-item-label">Complete Residential Address</div><div class="detail-item-val">${escapeHtml(reg.address || reg.location)}</div></div>
        <div class="detail-item"><div class="detail-item-label">Registration Amount</div><div class="detail-item-val">₹${escapeHtml(Number(reg.registrationAmount || 0).toFixed(2))}</div></div>
        <div class="detail-item"><div class="detail-item-label">Registration Date</div><div class="detail-item-val">${escapeHtml(formatDateTime(reg.createdAt))}</div></div>
        <div class="detail-item"><div class="detail-item-label">Razorpay Order ID</div><div class="detail-item-val">${escapeHtml(reg.razorpayOrderId || '-')}</div></div>
        <div class="detail-item"><div class="detail-item-label">Razorpay Payment ID</div><div class="detail-item-val">${escapeHtml(reg.razorpayPaymentId || '-')}</div></div>
        ${
          reg.refundId
            ? `<div class="detail-item" style="grid-column:1 / -1;"><div class="detail-item-label">Razorpay Refund</div><div class="detail-item-val">Refund ID: ${escapeHtml(reg.refundId)} · ₹${escapeHtml(Number(reg.refundAmount || 0).toFixed(2))} (${escapeHtml(reg.refundStatus)})</div></div>`
            : ''
        }
      </div>
      ${
        reg.notificationMessage
          ? `<div style="margin-top:14px;background:#f4f3fc;border:1px solid #e3e0f2;border-radius:12px;padding:12px;font-size:12.5px;">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#362872;margin-bottom:4px;">Participant Notification</div>
              <div>${escapeHtml(reg.notificationMessage)}</div>
              ${
                waText && reg.registeredMobileNumber
                  ? `<a href="${waText}" target="_blank" rel="noopener" class="btn btn-lime btn-sm" style="margin-top:8px;">Send via WhatsApp ↗</a>`
                  : ''
              }
            </div>`
          : ''
      }
      ${
        historyHtml
          ? `<div style="margin-top:14px;">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#5c5775;margin-bottom:6px;">Approval &amp; Status History</div>
              ${historyHtml}
            </div>`
          : ''
      }
    `;
    openModal('participantDetailModal');
  }

  function openRefundModal(reg, defaultAction = 'cancel') {
    if (!reg) return;
    document.getElementById('refundRegId').value = reg.id;
    document.getElementById('refundActionType').value = defaultAction;
    document.getElementById('refundReasonInput').value = '';
    document.getElementById('refundModalMsg').textContent = '';

    const paid = reg.paymentStatus === 'Payment Successful' && reg.razorpayPaymentId;
    const pctSelect = document.getElementById('refundPercentSelect');
    pctSelect.value = paid ? '100' : '0';
    pctSelect.disabled = !paid;
    document.getElementById('customRefundAmountWrap').style.display = 'none';
    document.getElementById('customRefundAmountInput').value = reg.registrationAmount || '';

    document.getElementById('refundRegSummary').innerHTML = `
      <strong>${escapeHtml(reg.name)}</strong> (${escapeHtml(reg.id)})<br/>
      Meetup: <strong>${escapeHtml(reg.eventName)}</strong> · ${escapeHtml(reg.gender)}<br/>
      Status: <strong>${escapeHtml(reg.registrationStatus)}</strong> · Payment: <strong>${escapeHtml(reg.paymentStatus)}</strong><br/>
      Amount Paid: <strong>₹${escapeHtml(Number(reg.registrationAmount || 0).toFixed(2))}</strong>
      ${reg.razorpayPaymentId ? ` · Razorpay ID: <strong>${escapeHtml(reg.razorpayPaymentId)}</strong>` : ''}
    `;
    openModal('refundModal');
  }

  function renderParticipantsSection() {
    const selectedEventId = filterEvent.value;
    const selectedEvent = state.upcomingEvents.find((e) => e.id === selectedEventId);
    const pdfBtnLabel = document.getElementById('downloadPdfBtnLabel');
    pdfBtnLabel.textContent = selectedEventId ? 'Selected Meetup PDF' : 'Filtered PDF';

    const rows = getFilteredParticipants();
    const confirmedRows = rows.filter((r) => r.registrationStatus === 'Confirmed');
    const paidRows = rows.filter((r) => r.paymentStatus === 'Payment Successful');
    const reviewRows = rows.filter((r) => r.registrationStatus === 'Admin Review');
    const waitRows = rows.filter((r) => r.registrationStatus === 'Waiting List');

    const maleOccText = selectedEvent
      ? `${selectedEvent.maleBooked || 0}/${selectedEvent.maleSlotsTotal} (${selectedEvent.maleSlotsLeft === 0 ? 'Slots Full' : `${selectedEvent.maleSlotsLeft} left`})`
      : `${confirmedRows.filter((r) => r.gender === 'Male').length} confirmed`;
    const femaleOccText = selectedEvent
      ? `${selectedEvent.femaleBooked || 0}/${selectedEvent.femaleSlotsTotal} (${selectedEvent.femaleSlotsLeft === 0 ? 'Slots Full' : `${selectedEvent.femaleSlotsLeft} left`})`
      : `${confirmedRows.filter((r) => r.gender === 'Female').length} confirmed`;

    document.getElementById('participantsOccupancyBar').innerHTML = `
      <div class="summary-chip">
        <div class="summary-chip-label">Matching / Confirmed</div>
        <div class="summary-chip-val">${rows.length} / ${confirmedRows.length}</div>
      </div>
      <div class="summary-chip">
        <div class="summary-chip-label">Male Occupancy</div>
        <div class="summary-chip-val">${maleOccText}</div>
      </div>
      <div class="summary-chip">
        <div class="summary-chip-label">Female Occupancy</div>
        <div class="summary-chip-val">${femaleOccText}</div>
      </div>
      <div class="summary-chip">
        <div class="summary-chip-label">Paid / Review / Waitlist</div>
        <div class="summary-chip-val">${paidRows.length} / ${reviewRows.length} / ${waitRows.length}</div>
      </div>
    `;

    const tbody = document.getElementById('registrationsTbody');
    const mobileList = document.getElementById('registrationsMobileList');

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;color:#5c5775;padding:28px;">No matching participants found.</td></tr>`;
      mobileList.innerHTML = `<div style="text-align:center;color:#5c5775;padding:24px;">No matching participants found.</div>`;
      return;
    }

    const renderActionButtons = (r) => {
      const btns = [];
      if (r.registrationStatus === 'Admin Review') {
        btns.push(`<button type="button" class="btn btn-lime btn-sm" data-reg-confirm="${escapeHtml(r.id)}">Confirm</button>`);
        btns.push(`<button type="button" class="btn btn-outline btn-sm" data-reg-waitlist="${escapeHtml(r.id)}">Waitlist</button>`);
      } else if (r.registrationStatus === 'Waiting List') {
        btns.push(`<button type="button" class="btn btn-lime btn-sm" data-reg-promote="${escapeHtml(r.id)}">Promote</button>`);
      }
      if (['Admin Review', 'Waiting List', 'Confirmed'].includes(r.registrationStatus)) {
        btns.push(`<button type="button" class="btn btn-danger btn-sm" data-reg-refund="${escapeHtml(r.id)}">${r.paymentStatus === 'Payment Successful' ? 'Cancel / Refund' : 'Cancel'}</button>`);
      }
      btns.push(`<button type="button" class="btn btn-outline btn-sm" data-reg-view="${escapeHtml(r.id)}">View</button>`);
      btns.push(`<button type="button" class="btn btn-danger btn-sm" data-reg-delete="${escapeHtml(r.id)}">Delete</button>`);
      return btns.join('');
    };

    tbody.innerHTML = rows
      .map(
        (r) => `
      <tr>
        <td>
          <strong>${escapeHtml(r.id)}</strong>
          ${r.confirmationId ? `<br/><span style="font-size:11px;color:#365314;font-weight:700;">${escapeHtml(r.confirmationId)}</span>` : ''}
        </td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td style="font-size:12px;">${escapeHtml(r.email)}</td>
        <td style="font-size:12px;">${escapeHtml(r.whatsapp)}</td>
        <td><strong>${escapeHtml(r.gender)}</strong></td>
        <td>
          <strong>${escapeHtml(r.eventName)}</strong><br/>
          <span style="font-size:11px;color:#5c5775;">${escapeHtml(r.sessionLabel || '')}</span>
        </td>
        <td><span class="status-pill status-${statusSlug(r.paymentStatus)}">${escapeHtml(r.paymentStatus)}</span></td>
        <td>
          <span class="status-pill status-${statusSlug(r.registrationStatus)}">${escapeHtml(r.registrationStatus)}</span>
          ${r.waitingListPosition ? `<div style="font-size:11px;color:#3730a3;font-weight:700;margin-top:2px;">Queue #${escapeHtml(r.waitingListPosition)}</div>` : ''}
        </td>
        <td style="font-size:12px;">${escapeHtml(formatDateTime(r.createdAt))}</td>
        <td style="font-size:12px;max-width:190px;">${escapeHtml(r.address || r.location)}</td>
        <td>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${renderActionButtons(r)}
          </div>
        </td>
      </tr>
    `
      )
      .join('');

    mobileList.innerHTML = rows
      .map(
        (r) => `
      <div class="reg-mobile-card">
        <div class="reg-mobile-top">
          <div>
            <strong>${escapeHtml(r.name)}</strong>
            <div style="font-size:11.5px;color:#5c5775;">${escapeHtml(r.id)} ${r.confirmationId ? `· ${escapeHtml(r.confirmationId)}` : ''}</div>
          </div>
          <span class="status-pill status-${statusSlug(r.registrationStatus)}">${escapeHtml(r.registrationStatus)}</span>
        </div>
        <div class="reg-mobile-grid">
          <div><strong>Meetup:</strong> ${escapeHtml(r.eventName)}</div>
          <div><strong>Gender:</strong> ${escapeHtml(r.gender)}</div>
          <div><strong>Mobile:</strong> ${escapeHtml(r.whatsapp)}</div>
          <div><strong>Email:</strong> ${escapeHtml(r.email)}</div>
          <div><strong>Payment:</strong> ${escapeHtml(r.paymentStatus)}</div>
          <div><strong>Reg Date:</strong> ${escapeHtml(formatDateTime(r.createdAt))}</div>
          <div style="grid-column:1/-1;"><strong>Address:</strong> ${escapeHtml(r.address || r.location)}</div>
        </div>
        <div class="reg-mobile-actions">
          ${renderActionButtons(r)}
        </div>
      </div>
    `
      )
      .join('');

    wireParticipantActionButtons();
  }

  function wireParticipantActionButtons() {
    document.querySelectorAll('[data-reg-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-reg-view');
        const reg = state.registrations.find((r) => r.id === id);
        openParticipantDetailModal(reg);
      });
    });

    document.querySelectorAll('[data-reg-confirm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-reg-confirm');
        try {
          const res = await api(`/api/admin/registrations/${id}/confirm`, { method: 'POST' });
          showToast(`Confirmed! ID: ${res.registration?.confirmationId || id}`);
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    document.querySelectorAll('[data-reg-promote]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-reg-promote');
        try {
          const res = await api(`/api/admin/registrations/${id}/promote`, { method: 'POST' });
          showToast(`Promoted to Confirmed! ID: ${res.registration?.confirmationId || id}`);
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    document.querySelectorAll('[data-reg-waitlist]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-reg-waitlist');
        try {
          await api(`/api/admin/registrations/${id}/waitlist`, { method: 'POST' });
          showToast('Moved to Waiting List');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    document.querySelectorAll('[data-reg-refund]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-reg-refund');
        const reg = state.registrations.find((r) => r.id === id);
        openRefundModal(reg, reg?.registrationStatus === 'Admin Review' ? 'reject' : 'cancel');
      });
    });

    document.querySelectorAll('[data-reg-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-reg-delete');
        if (!confirm('Delete this registration permanently?')) return;
        try {
          await api(`/api/admin/registrations/${id}`, { method: 'DELETE' });
          showToast('Registration deleted');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  searchInput.addEventListener('input', renderParticipantsSection);
  filterEvent.addEventListener('change', renderParticipantsSection);
  filterGender.addEventListener('change', renderParticipantsSection);
  filterStatus.addEventListener('change', renderParticipantsSection);
  document.getElementById('clearFiltersBtn').addEventListener('click', () => {
    searchInput.value = '';
    filterEvent.value = '';
    filterGender.value = '';
    filterStatus.value = '';
    renderParticipantsSection();
  });

  // PDF & CSV Downloads
  function triggerPdfDownload(opts = {}) {
    const params = new URLSearchParams();
    params.set('eventId', opts.eventId || 'all');
    if (opts.gender) params.set('gender', opts.gender);
    if (opts.registrationStatus) params.set('registrationStatus', opts.registrationStatus);
    if (opts.reportTitle) params.set('reportTitle', opts.reportTitle);
    if (opts.cycleId) params.set('cycleId', opts.cycleId);
    window.location.href = `/api/admin/participants/pdf?${params.toString()}`;
  }

  document.getElementById('downloadAllPdfBtn').addEventListener('click', () => {
    triggerPdfDownload({ eventId: 'all', reportTitle: 'All Participants' });
  });
  document.getElementById('downloadConfirmedPdfBtn').addEventListener('click', () => {
    triggerPdfDownload({
      eventId: 'all',
      registrationStatus: 'Confirmed',
      reportTitle: 'Confirmed Participants'
    });
  });
  document.getElementById('downloadMalePdfBtn').addEventListener('click', () => {
    triggerPdfDownload({ eventId: 'all', gender: 'Male', reportTitle: 'Male Participants' });
  });
  document.getElementById('downloadFemalePdfBtn').addEventListener('click', () => {
    triggerPdfDownload({ eventId: 'all', gender: 'Female', reportTitle: 'Female Participants' });
  });
  document.getElementById('downloadWaitlistPdfBtn').addEventListener('click', () => {
    triggerPdfDownload({
      eventId: 'all',
      registrationStatus: 'Waiting List',
      reportTitle: 'Waiting-List Participants'
    });
  });
  document.getElementById('downloadEventPdfBtn').addEventListener('click', () => {
    triggerPdfDownload({
      eventId: filterEvent.value || 'all',
      gender: filterGender.value || undefined,
      registrationStatus: filterStatus.value || undefined
    });
  });

  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    const ev = filterEvent.value || 'all';
    window.location.href = `/api/admin/registrations/export?eventId=${encodeURIComponent(ev)}`;
  });

  // ============================================================================
  // SECTION 3B: WAITING LIST MANAGEMENT
  // ============================================================================
  function renderWaitlistSection() {
    const availStrip = document.getElementById('waitlistAvailabilityStrip');
    const tbody = document.getElementById('waitlistTbody');
    const mobileList = document.getElementById('waitlistMobileList');
    const promoteBtn = document.getElementById('promoteSelectedWaitlistBtn');
    if (!availStrip || !tbody) return;

    const wlEvFilter = document.getElementById('waitlistFilterEvent')?.value || '';
    const wlGenderFilter = document.getElementById('waitlistFilterGender')?.value || '';
    const wlSearch = (document.getElementById('waitlistSearchInput')?.value || '').trim().toLowerCase();

    availStrip.innerHTML = state.upcomingEvents
      .map((ev) => {
        const mAvail = ev.maleSlotsLeft > 0;
        const fAvail = ev.femaleSlotsLeft > 0;
        return `
          <div class="summary-chip">
            <div class="summary-chip-label">${escapeHtml(ev.name)}</div>
            <div style="font-size:12.5px;margin-top:4px;">
              Male: <strong style="color:${mAvail ? '#365314' : '#991b1b'};">${ev.maleBooked}/${ev.maleSlotsTotal} (${mAvail ? `${ev.maleSlotsLeft} open` : 'Full'})</strong> · Waitlist: ${ev.maleWaitlistCount || 0}<br/>
              Female: <strong style="color:${fAvail ? '#365314' : '#991b1b'};">${ev.femaleBooked}/${ev.femaleSlotsTotal} (${fAvail ? `${ev.femaleSlotsLeft} open` : 'Full'})</strong> · Waitlist: ${ev.femaleWaitlistCount || 0}
            </div>
          </div>
        `;
      })
      .join('');

    let waitlistRows = state.registrations
      .filter((r) => r.registrationStatus === 'Waiting List')
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    if (wlEvFilter) waitlistRows = waitlistRows.filter((r) => r.eventId === wlEvFilter);
    if (wlGenderFilter) waitlistRows = waitlistRows.filter((r) => r.gender === wlGenderFilter);
    if (wlSearch) {
      waitlistRows = waitlistRows.filter((r) =>
        [r.id, r.name, r.email, r.whatsapp, r.eventName, r.razorpayPaymentId]
          .join(' ')
          .toLowerCase()
          .includes(wlSearch)
      );
    }

    if (!waitlistRows.some((r) => r.id === selectedWaitlistId)) {
      selectedWaitlistId = '';
    }
    promoteBtn.disabled = !selectedWaitlistId;

    if (waitlistRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:#5c5775;padding:28px;">No participants on the waiting list for this filter.</td></tr>`;
      mobileList.innerHTML = `<div style="text-align:center;color:#5c5775;padding:24px;">No participants on the waiting list.</div>`;
      return;
    }

    tbody.innerHTML = waitlistRows
      .map((r, idx) => {
        const evt = state.upcomingEvents.find((e) => e.id === r.eventId);
        const slotsOpen = evt
          ? (r.gender === 'Male' ? evt.maleSlotsLeft : evt.femaleSlotsLeft)
          : 0;
        const canPromote = slotsOpen > 0;
        return `
          <tr>
            <td>
              <input
                type="radio"
                name="waitlistSelect"
                value="${escapeHtml(r.id)}"
                ${selectedWaitlistId === r.id ? 'checked' : ''}
              />
            </td>
            <td><strong>#${escapeHtml(r.waitingListPosition || idx + 1)}</strong></td>
            <td><strong>${escapeHtml(r.id)}</strong></td>
            <td><strong>${escapeHtml(r.name)}</strong></td>
            <td><strong>${escapeHtml(r.gender)}</strong></td>
            <td>
              <strong>${escapeHtml(r.eventName)}</strong><br/>
              <span style="font-size:11.5px;color:${canPromote ? '#365314' : '#991b1b'};font-weight:700;">
                ${canPromote ? `${slotsOpen} seat(s) available` : 'Category Full (15/15)'}
              </span>
            </td>
            <td style="font-size:12px;">${escapeHtml(r.whatsapp)}<br/>${escapeHtml(r.email)}</td>
            <td style="font-size:12px;">
              <span class="status-pill status-${statusSlug(r.paymentStatus)}">${escapeHtml(r.paymentStatus)}</span><br/>
              <span style="font-size:11px;color:#5c5775;">₹${escapeHtml(r.registrationAmount)} · ${escapeHtml(r.razorpayPaymentId || '-')}</span>
            </td>
            <td style="font-size:12px;">${escapeHtml(formatDateTime(r.createdAt))}</td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-lime btn-sm" data-wl-promote="${escapeHtml(r.id)}" ${!canPromote ? 'disabled' : ''}>
                  Promote to Confirmation
                </button>
                <button type="button" class="btn btn-danger btn-sm" data-wl-refund="${escapeHtml(r.id)}">
                  Reject / Refund
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    mobileList.innerHTML = waitlistRows
      .map((r, idx) => {
        const evt = state.upcomingEvents.find((e) => e.id === r.eventId);
        const slotsOpen = evt ? (r.gender === 'Male' ? evt.maleSlotsLeft : evt.femaleSlotsLeft) : 0;
        const canPromote = slotsOpen > 0;
        return `
          <div class="reg-mobile-card">
            <div class="reg-mobile-top">
              <div>
                <strong>#${escapeHtml(r.waitingListPosition || idx + 1)} · ${escapeHtml(r.name)}</strong>
                <div style="font-size:12px;color:#5c5775;">${escapeHtml(r.id)} · ${escapeHtml(r.eventName)} (${escapeHtml(r.gender)})</div>
              </div>
              <span class="status-pill status-waiting-list">${canPromote ? `${slotsOpen} open` : 'Full'}</span>
            </div>
            <div style="margin-top:8px;font-size:12px;color:#5c5775;">
              ${escapeHtml(r.whatsapp)} · Paid ₹${escapeHtml(r.registrationAmount)} (${escapeHtml(r.razorpayPaymentId || '-')})
            </div>
            <div class="reg-mobile-actions">
              <button type="button" class="btn btn-lime btn-sm" data-wl-promote="${escapeHtml(r.id)}" ${!canPromote ? 'disabled' : ''}>
                Promote to Confirmation
              </button>
              <button type="button" class="btn btn-danger btn-sm" data-wl-refund="${escapeHtml(r.id)}">
                Reject / Refund
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    tbody.querySelectorAll('input[name="waitlistSelect"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        selectedWaitlistId = radio.value;
        promoteBtn.disabled = !selectedWaitlistId;
      });
    });

    document.querySelectorAll('[data-wl-promote]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-wl-promote');
        try {
          const res = await api(`/api/admin/registrations/${id}/promote`, { method: 'POST' });
          showToast(`Promoted! Confirmation ID: ${res.registration?.confirmationId || id}`);
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    document.querySelectorAll('[data-wl-refund]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-wl-refund');
        const reg = state.registrations.find((r) => r.id === id);
        openRefundModal(reg, 'reject');
      });
    });
  }

  document.getElementById('promoteSelectedWaitlistBtn')?.addEventListener('click', async () => {
    if (!selectedWaitlistId) return;
    try {
      const res = await api(`/api/admin/registrations/${selectedWaitlistId}/promote`, {
        method: 'POST'
      });
      selectedWaitlistId = '';
      showToast(`Promoted to Confirmed! ID: ${res.registration?.confirmationId || ''}`);
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });
  document.getElementById('waitlistFilterEvent')?.addEventListener('change', renderWaitlistSection);
  document.getElementById('waitlistFilterGender')?.addEventListener('change', renderWaitlistSection);
  document.getElementById('waitlistSearchInput')?.addEventListener('input', renderWaitlistSection);
  document.getElementById('waitlistResetBtn')?.addEventListener('click', () => {
    document.getElementById('waitlistFilterEvent').value = '';
    document.getElementById('waitlistFilterGender').value = '';
    document.getElementById('waitlistSearchInput').value = '';
    renderWaitlistSection();
  });
  document.getElementById('waitlistDownloadPdfBtn')?.addEventListener('click', () => {
    triggerPdfDownload({
      eventId: document.getElementById('waitlistFilterEvent')?.value || 'all',
      gender: document.getElementById('waitlistFilterGender')?.value || undefined,
      registrationStatus: 'Waiting List',
      reportTitle: 'Waiting-List Participants'
    });
  });

  // ============================================================================
  // SECTION 3C: EVENT HISTORY (COMPLETED CYCLES)
  // ============================================================================
  async function loadCycleHistoryParticipants(cycleId) {
    selectedHistoryCycleId = cycleId;
    const panel = document.getElementById('historyDetailPanel');
    if (!panel) return;
    panel.style.display = 'block';
    historyCycleData = await api(`/api/admin/cycles/${encodeURIComponent(cycleId)}/participants`);
    const cycle = historyCycleData.cycle;

    document.getElementById('historyCycleIdLabel').textContent = `CYCLE ID: ${cycle.id} · ${cycle.status.toUpperCase()}`;
    document.getElementById('historyCycleTitle').textContent = `${cycle.name} — Participants`;

    const meetupSel = document.getElementById('historyFilterMeetup');
    meetupSel.innerHTML = '<option value="">All Meetups in Cycle</option>';
    (cycle.meetups || []).forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name} (${m.dateTime})`;
      meetupSel.appendChild(opt);
    });

    renderHistoryParticipantsTable();
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderHistoryParticipantsTable() {
    if (!historyCycleData) return;
    const q = (document.getElementById('historySearchInput')?.value || '').trim().toLowerCase();
    const meetupId = document.getElementById('historyFilterMeetup')?.value || '';
    const gender = document.getElementById('historyFilterGender')?.value || '';
    const status = document.getElementById('historyFilterStatus')?.value || '';

    let rows = (historyCycleData.participants || []).slice();
    if (meetupId) rows = rows.filter((r) => r.eventId === meetupId);
    if (gender) rows = rows.filter((r) => r.gender === gender);
    if (status) rows = rows.filter((r) => r.registrationStatus === status);
    if (q) {
      rows = rows.filter((r) =>
        [
          r.id,
          r.confirmationId,
          r.name,
          r.email,
          r.whatsapp,
          r.address,
          r.location,
          r.eventName,
          r.cycleName
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }

    const tbody = document.getElementById('historyParticipantsTbody');
    const mobile = document.getElementById('historyParticipantsMobile');
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#5c5775;padding:24px;">No participants match this filter in this cycle.</td></tr>`;
      mobile.innerHTML = `<div style="text-align:center;color:#5c5775;padding:20px;">No participants match this filter.</div>`;
      return;
    }

    tbody.innerHTML = rows
      .map(
        (r) => `
      <tr>
        <td>
          <strong>${escapeHtml(r.eventName)}</strong><br/>
          <span style="font-size:11px;color:#5c5775;">${escapeHtml(r.eventDateTime)}</span>
        </td>
        <td><strong>${escapeHtml(r.name)}</strong><br/><span style="font-size:11px;color:#5c5775;">${escapeHtml(r.id)}</span></td>
        <td>${escapeHtml(r.gender)}</td>
        <td style="font-size:12px;">${escapeHtml(r.whatsapp)}<br/>${escapeHtml(r.email)}</td>
        <td style="font-size:12px;max-width:180px;">${escapeHtml(r.address || r.location)}</td>
        <td><span class="status-pill status-${statusSlug(r.paymentStatus)}">${escapeHtml(r.paymentStatus)}</span></td>
        <td><span class="status-pill status-${statusSlug(r.registrationStatus)}">${escapeHtml(r.registrationStatus)}</span></td>
        <td><strong>${escapeHtml(r.confirmationId || '-')}</strong></td>
        <td style="font-size:12px;">${escapeHtml(formatDateTime(r.createdAt))}</td>
      </tr>
    `
      )
      .join('');

    mobile.innerHTML = rows
      .map(
        (r) => `
      <div class="reg-mobile-card">
        <div class="reg-mobile-top">
          <div>
            <strong>${escapeHtml(r.name)}</strong>
            <div style="font-size:11.5px;color:#5c5775;">${escapeHtml(r.eventName)} · ${escapeHtml(r.eventDateTime)}</div>
          </div>
          <span class="status-pill status-${statusSlug(r.registrationStatus)}">${escapeHtml(r.registrationStatus)}</span>
        </div>
        <div class="reg-mobile-grid">
          <div><strong>Gender:</strong> ${escapeHtml(r.gender)}</div>
          <div><strong>Conf ID:</strong> ${escapeHtml(r.confirmationId || '-')}</div>
          <div><strong>Contact:</strong> ${escapeHtml(r.whatsapp)}</div>
          <div><strong>Payment:</strong> ${escapeHtml(r.paymentStatus)}</div>
          <div style="grid-column:1/-1;"><strong>Address:</strong> ${escapeHtml(r.address || r.location)}</div>
        </div>
      </div>
    `
      )
      .join('');
  }

  function renderHistorySection() {
    const container = document.getElementById('cyclesHistoryList');
    if (!container) return;
    const cycles = state.cycles || [];
    if (cycles.length === 0) {
      container.innerHTML = `<p style="color:#5c5775;">No event cycles recorded yet.</p>`;
      return;
    }

    container.innerHTML = cycles
      .map((c) => {
        const meetupNames = (c.meetups || [])
          .map((m) => `<div>• <strong>${escapeHtml(m.name)}</strong> (${escapeHtml(m.dateTime)})</div>`)
          .join('');
        return `
          <div class="cycle-history-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="eyebrow">${escapeHtml(c.id)}</span>
              <span class="status-pill ${c.status === 'active' ? 'status-confirmed' : 'status-draft'}">
                ${c.status === 'active' ? 'Active Cycle' : 'Completed'}
              </span>
            </div>
            <h3 style="font-size:17px;">${escapeHtml(c.name)}</h3>
            <div style="font-size:12px;color:#5c5775;">
              Created: ${escapeHtml(formatDateTime(c.createdAt))}
              ${c.completedAt ? `<br/>Completed: ${escapeHtml(formatDateTime(c.completedAt))}` : ''}
            </div>
            <div style="font-size:12.5px;color:#160c3c;display:flex;flex-direction:column;gap:3px;">
              ${meetupNames}
            </div>
            <div style="font-size:12px;color:#5c5775;padding-top:6px;border-top:1px solid #e3e0f2;">
              Paid: <strong>${c.counts?.totalPaid || 0}</strong> · Confirmed: <strong>${c.counts?.totalConfirmed || 0}</strong> · Waitlist: <strong>${c.counts?.totalWaitingList || 0}</strong>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;">
              <button type="button" class="btn btn-indigo btn-sm" data-history-view="${escapeHtml(c.id)}">
                View Participants
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-history-pdf="${escapeHtml(c.id)}">
                Download PDF
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-history-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadCycleHistoryParticipants(btn.getAttribute('data-history-view')).catch((e) =>
          showToast(e.message)
        );
      });
    });

    container.querySelectorAll('[data-history-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-history-pdf');
        triggerPdfDownload({ cycleId: cid, eventId: 'all', reportTitle: `Cycle ${cid} Participants` });
      });
    });
  }

  document.getElementById('historySearchInput')?.addEventListener('input', renderHistoryParticipantsTable);
  document.getElementById('historyFilterMeetup')?.addEventListener('change', renderHistoryParticipantsTable);
  document.getElementById('historyFilterGender')?.addEventListener('change', renderHistoryParticipantsTable);
  document.getElementById('historyFilterStatus')?.addEventListener('change', renderHistoryParticipantsTable);
  document.getElementById('historyResetBtn')?.addEventListener('click', () => {
    document.getElementById('historySearchInput').value = '';
    document.getElementById('historyFilterMeetup').value = '';
    document.getElementById('historyFilterGender').value = '';
    document.getElementById('historyFilterStatus').value = '';
    renderHistoryParticipantsTable();
  });
  document.getElementById('historyDownloadPdfBtn')?.addEventListener('click', () => {
    if (!selectedHistoryCycleId) return;
    triggerPdfDownload({
      cycleId: selectedHistoryCycleId,
      eventId: document.getElementById('historyFilterMeetup')?.value || 'all',
      gender: document.getElementById('historyFilterGender')?.value || undefined,
      registrationStatus: document.getElementById('historyFilterStatus')?.value || undefined
    });
  });

  // ============================================================================
  // NEW EVENT CYCLE MODAL & REFUND MODAL
  // ============================================================================
  function openNewCycleWizard() {
    const container = document.getElementById('newCycleMeetupsInputs');
    const defaults = [
      {
        label: 'Meetup 1 – Morning Session',
        format: 'Hello Strangers',
        name: 'Meetup 1 – Morning Session',
        timings: '9:00 AM – 11:30 AM'
      },
      {
        label: 'Meetup 2 – Afternoon Session',
        format: 'Cinepile Strangers',
        name: 'Meetup 2 – Afternoon Session',
        timings: '2:00 PM – 4:30 PM'
      },
      {
        label: 'Meetup 3 – Evening Session',
        format: 'Social & Turf Meetups',
        name: 'Meetup 3 – Evening Session',
        timings: '6:00 PM – 8:30 PM'
      }
    ];
    const currentEvents = state.upcomingEvents || [];
    container.innerHTML = defaults
      .map((def, idx) => {
        const cur = currentEvents[idx] || {};
        return `
        <div class="cycle-meetup-subcard" data-cycle-meetup="${idx}">
          <div class="eyebrow">${escapeHtml(def.label)} (15M + 15F)</div>
          <div class="field-group">
            <label>Meetup Name</label>
            <input type="text" class="input" data-cm-field="name" value="${escapeHtml(def.name)}" required />
          </div>
          <div class="field-group">
            <label>Date</label>
            <input type="text" class="input" data-cm-field="date" value="${escapeHtml(cur.date || 'Upcoming Sunday')}" required />
          </div>
          <div class="field-group">
            <label>Timings</label>
            <input type="text" class="input" data-cm-field="timings" value="${escapeHtml(cur.timings || def.timings)}" required />
          </div>
          <div class="field-group">
            <label>Venue / City</label>
            <input type="text" class="input" data-cm-field="venue" value="${escapeHtml(cur.venue || 'Madurai')}" required />
          </div>
          <div class="field-group">
            <label>Registration Fee (₹)</label>
            <input type="number" class="input" data-cm-field="registrationAmount" value="${escapeHtml(cur.registrationAmount || 499)}" min="1" required />
          </div>
          <div class="field-group">
            <label>Description</label>
            <textarea class="textarea" rows="2" data-cm-field="description">${escapeHtml(cur.description || '')}</textarea>
          </div>
          <input type="hidden" data-cm-field="format" value="${escapeHtml(cur.format || def.format)}" />
        </div>
      `;
      })
      .join('');

    document.getElementById('cyclePrevCompletedCheck').checked = false;
    document.getElementById('nextCycleNameInput').value = `Event Cycle ${(state.cycles?.length || 1) + 1}`;
    document.getElementById('newCycleFinalConfirmBox').style.display = 'none';
    document.getElementById('newCycleStep1Actions').style.display = 'flex';
    openModal('newCycleModal');
  }

  document.getElementById('openNewCycleModalBtn')?.addEventListener('click', openNewCycleWizard);
  document.getElementById('eventsNewCycleBtn')?.addEventListener('click', openNewCycleWizard);

  document.getElementById('proceedNewCycleConfirmBtn')?.addEventListener('click', () => {
    if (!document.getElementById('cyclePrevCompletedCheck').checked) {
      showToast('Please confirm that the previous 3 meetups have been completed.');
      return;
    }
    if (!document.getElementById('nextCycleNameInput').value.trim()) {
      showToast('Please enter the next Event Cycle Name.');
      return;
    }
    document.getElementById('newCycleFinalConfirmBox').style.display = 'block';
    document.getElementById('newCycleStep1Actions').style.display = 'none';
  });

  document.getElementById('cancelFinalCycleConfirmBtn')?.addEventListener('click', () => {
    document.getElementById('newCycleFinalConfirmBox').style.display = 'none';
    document.getElementById('newCycleStep1Actions').style.display = 'flex';
  });

  document.getElementById('newCycleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const meetups = Array.from(document.querySelectorAll('[data-cycle-meetup]')).map((card) => ({
      name: card.querySelector('[data-cm-field="name"]').value.trim(),
      date: card.querySelector('[data-cm-field="date"]').value.trim(),
      timings: card.querySelector('[data-cm-field="timings"]').value.trim(),
      venue: card.querySelector('[data-cm-field="venue"]').value.trim(),
      registrationAmount: Number(card.querySelector('[data-cm-field="registrationAmount"]').value),
      description: card.querySelector('[data-cm-field="description"]').value.trim(),
      format: card.querySelector('[data-cm-field="format"]').value
    }));

    try {
      await api('/api/admin/cycles/complete-and-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previousCompletedConfirmed: document.getElementById('cyclePrevCompletedCheck').checked,
          cycleName: document.getElementById('nextCycleNameInput').value.trim(),
          meetups
        })
      });
      closeModal('newCycleModal');
      showToast('New event cycle activated with 90 fresh seats!');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('refundPercentSelect')?.addEventListener('change', (e) => {
    document.getElementById('customRefundAmountWrap').style.display =
      e.target.value === 'custom' ? 'flex' : 'none';
  });

  document.getElementById('refundForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const regId = document.getElementById('refundRegId').value;
    const actionType = document.getElementById('refundActionType').value;
    const pctVal = document.getElementById('refundPercentSelect').value;
    const reason = document.getElementById('refundReasonInput').value.trim();
    const msgEl = document.getElementById('refundModalMsg');
    msgEl.textContent = '';

    try {
      if (pctVal === '0') {
        await api(`/api/admin/registrations/${regId}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actionType, reason })
        });
        showToast('Seat released / registration cancelled');
      } else {
        const body = { actionType, reason, cancelRegistration: true };
        if (pctVal === 'custom') {
          body.refundAmount = Number(document.getElementById('customRefundAmountInput').value);
        } else {
          body.refundPercent = Number(pctVal);
        }
        const res = await api(`/api/admin/registrations/${regId}/refund`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        showToast(`Razorpay refund initiated: ${res.refund?.id || 'Success'}`);
      }
      closeModal('refundModal');
      await loadDashboard();
    } catch (err) {
      msgEl.textContent = err.message;
    }
  });

  // ============================================================================
  // SECTION 4: MOMENTS / GALLERY MANAGEMENT
  // ============================================================================
  const newGalleryForm = document.getElementById('newGalleryForm');
  const newGalleryPhotosInput = document.getElementById('newGalleryPhotosInput');
  const newGalleryDropzone = document.getElementById('newGalleryDropzone');
  const stagedPhotosGrid = document.getElementById('stagedPhotosGrid');
  const newGalleryPreviewWrap = document.getElementById('newGalleryPreviewWrap');

  document.getElementById('toggleNewGalleryBtn').addEventListener('click', () => {
    const visible = newGalleryForm.style.display !== 'none';
    newGalleryForm.style.display = visible ? 'none' : 'block';
  });

  function clearStagedFiles() {
    stagedGalleryFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    stagedGalleryFiles = [];
    renderStagedPhotos();
  }

  document.getElementById('cancelNewGalleryBtn').addEventListener('click', () => {
    newGalleryForm.style.display = 'none';
    newGalleryForm.reset();
    clearStagedFiles();
  });

  document.getElementById('pickGalleryPhotosBtn').addEventListener('click', () => {
    newGalleryPhotosInput.click();
  });

  function addFilesToStaging(fileList) {
    const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) return;
    incoming.forEach((file) => {
      stagedGalleryFiles.push({
        file,
        previewUrl: URL.createObjectURL(file),
        caption: ''
      });
    });
    renderStagedPhotos();
  }

  newGalleryPhotosInput.addEventListener('change', (e) => {
    addFilesToStaging(e.target.files);
    e.target.value = '';
  });

  newGalleryDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    newGalleryDropzone.classList.add('dragover');
  });
  newGalleryDropzone.addEventListener('dragleave', () => {
    newGalleryDropzone.classList.remove('dragover');
  });
  newGalleryDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    newGalleryDropzone.classList.remove('dragover');
    addFilesToStaging(e.dataTransfer.files);
  });

  function renderStagedPhotos() {
    if (stagedGalleryFiles.length === 0) {
      newGalleryPreviewWrap.style.display = 'none';
      stagedPhotosGrid.innerHTML = '';
      return;
    }
    newGalleryPreviewWrap.style.display = 'block';
    document.getElementById('stagedPhotoCountLabel').textContent = `${stagedGalleryFiles.length} photo(s) ready`;
    stagedPhotosGrid.innerHTML = stagedGalleryFiles
      .map(
        (item, idx) => `
      <div class="staged-photo-item">
        <div class="staged-photo-thumb">
          <img src="${escapeHtml(item.previewUrl)}" alt="Preview ${idx + 1}" />
          <button type="button" class="staged-remove-btn" data-remove-staged="${idx}" title="Remove photo">×</button>
        </div>
        <div class="staged-photo-meta">
          <span style="font-size:11px;color:#5c5775;">${escapeHtml(item.file.name)} (${formatBytes(item.file.size)})</span>
          <input
            type="text"
            class="input"
            data-staged-caption="${idx}"
            value="${escapeHtml(item.caption)}"
            placeholder="Optional caption..."
            style="padding:7px 9px;font-size:12px;"
          />
        </div>
      </div>
    `
      )
      .join('');

    stagedPhotosGrid.querySelectorAll('[data-remove-staged]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-staged'));
        URL.revokeObjectURL(stagedGalleryFiles[idx].previewUrl);
        stagedGalleryFiles.splice(idx, 1);
        renderStagedPhotos();
      });
    });

    stagedPhotosGrid.querySelectorAll('[data-staged-caption]').forEach((input) => {
      input.addEventListener('input', (e) => {
        const idx = Number(input.getAttribute('data-staged-caption'));
        if (stagedGalleryFiles[idx]) {
          stagedGalleryFiles[idx].caption = e.target.value;
        }
      });
    });
  }

  async function submitNewGallery(publishNow) {
    const category = document.getElementById('galCategory').value;
    const name = document.getElementById('galName').value.trim();
    const date = document.getElementById('galDate').value;
    const venue = document.getElementById('galVenue').value.trim();
    const linkedEventId = document.getElementById('galLinkedEvent').value;
    const strangersMet = document.getElementById('galManualCount').value;

    if (!name || !date || !venue) {
      showToast('Please enter Event Name, Date, and Venue.');
      return;
    }

    const formData = new FormData();
    formData.append('category', category);
    formData.append('name', name);
    formData.append('date', date);
    formData.append('venue', venue);
    formData.append('linkedEventId', linkedEventId);
    formData.append('strangersMet', strangersMet);
    formData.append('published', String(publishNow));

    const captions = stagedGalleryFiles.map((item) => item.caption || '');
    formData.append('captions', JSON.stringify(captions));
    stagedGalleryFiles.forEach((item) => {
      formData.append('photos', item.file);
    });

    const draftBtn = document.getElementById('saveGalleryDraftBtn');
    const pubBtn = document.getElementById('saveGalleryPublishBtn');
    draftBtn.disabled = true;
    pubBtn.disabled = true;

    try {
      await api('/api/admin/galleries', {
        method: 'POST',
        body: formData
      });
      newGalleryForm.reset();
      newGalleryForm.style.display = 'none';
      clearStagedFiles();
      showToast(publishNow ? 'Gallery published to public website!' : 'Gallery saved as private draft.');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    } finally {
      draftBtn.disabled = false;
      pubBtn.disabled = false;
    }
  }

  newGalleryForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitNewGallery(true);
  });

  document.getElementById('saveGalleryDraftBtn').addEventListener('click', () => {
    submitNewGallery(false);
  });

  document.querySelectorAll('[data-gal-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      galleryFilter = btn.getAttribute('data-gal-filter');
      document.querySelectorAll('[data-gal-filter]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderGalleriesList();
    });
  });

  function renderGalleriesList() {
    const container = document.getElementById('galleriesList');
    const list = state.pastEvents.filter((g) => {
      if (galleryFilter === 'published') return g.published === true;
      if (galleryFilter === 'draft') return g.published !== true;
      return true;
    });

    if (list.length === 0) {
      container.innerHTML = `<div style="text-align:center;color:#5c5775;padding:30px;">No galleries in this filter. Click "+ Add New Event Gallery" to upload meetup photos.</div>`;
      return;
    }

    const eventOpts = getEventOptionsList();

    container.innerHTML = list
      .map((g) => {
        const photos = Array.isArray(g.photos) ? g.photos : [];
        const dateInputVal = /^\d{4}-\d{2}-\d{2}$/.test(g.date) ? g.date : '';
        return `
        <article class="gallery-card" data-gallery-card="${escapeHtml(g.id)}">
          <div class="gallery-card-top">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span class="status-pill ${g.published ? 'status-published' : 'status-draft'}">
                  ${g.published ? 'Published · Live on Site' : 'Draft · Private'}
                </span>
                <span class="eyebrow">${escapeHtml(g.displayCategory || g.category)}</span>
                <span style="font-size:12px;color:#5c5775;">· ${photos.length} photo(s) · ${escapeHtml(g.strangersMet)} participants ${g.linkedEventId ? '(from registrations)' : ''}</span>
              </div>
              <h3 style="font-size:19px;margin-top:6px;">${escapeHtml(g.name)}</h3>
              <p style="font-size:13px;color:#5c5775;">${escapeHtml(g.displayDate || g.date)} · ${escapeHtml(g.venue)}</p>
            </div>

            <div class="gallery-card-actions">
              <button type="button" class="btn btn-outline btn-sm" data-gal-preview="${escapeHtml(g.id)}">
                Preview
              </button>
              <button type="button" class="btn ${g.published ? 'btn-outline' : 'btn-lime'} btn-sm" data-gal-toggle-pub="${escapeHtml(g.id)}" data-gal-pub-state="${g.published ? 'true' : 'false'}">
                ${g.published ? 'Unpublish' : 'Publish to Website'}
              </button>
              <button type="button" class="btn btn-danger btn-sm" data-gal-delete="${escapeHtml(g.id)}">
                Delete Gallery
              </button>
            </div>
          </div>

          <!-- Edit Event Details -->
          <div class="gallery-meta-grid">
            <div class="field-group">
              <label>Category</label>
              <select class="select" data-gal-field="category">
                <option value="Hello Strangers" ${(g.category || '').toLowerCase().includes('hello') ? 'selected' : ''}>Hello Strangers</option>
                <option value="Cinepile Strangers" ${(g.category || '').toLowerCase().includes('cinepile') ? 'selected' : ''}>Cinepile Strangers</option>
                <option value="Social & Turf Meetups" ${(g.category || '').toLowerCase().includes('turf') || (g.category || '').toLowerCase().includes('social') ? 'selected' : ''}>Social &amp; Turf Meetups</option>
              </select>
            </div>
            <div class="field-group">
              <label>Event Name</label>
              <input type="text" class="input" data-gal-field="name" value="${escapeHtml(g.name)}" />
            </div>
            <div class="field-group">
              <label>Event Date</label>
              <input type="${dateInputVal ? 'date' : 'text'}" class="input" data-gal-field="date" value="${escapeHtml(g.date)}" />
            </div>
            <div class="field-group">
              <label>Venue</label>
              <input type="text" class="input" data-gal-field="venue" value="${escapeHtml(g.venue)}" />
            </div>
            <div class="field-group">
              <label>Linked Reg. Event / Count</label>
              <select class="select" data-gal-field="linkedEventId">
                <option value="">Manual (${escapeHtml(g.strangersMet)})</option>
                ${eventOpts
                  .map(
                    (opt) =>
                      `<option value="${escapeHtml(opt.id)}" ${g.linkedEventId === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <label style="font-size:11.5px;font-weight:700;color:#5c5775;">MANUAL COUNT:</label>
              <input type="text" class="input" data-gal-field="strangersMet" value="${escapeHtml(g.strangersMet)}" style="width:90px;padding:6px 10px;" />
            </div>
            <button type="button" class="btn btn-indigo btn-sm" data-gal-save="${escapeHtml(g.id)}">
              Save Event Details
            </button>
          </div>

          <!-- Uploaded Photos Management -->
          <div class="gallery-photos-section">
            <div class="gallery-photos-head">
              <div class="eyebrow">EVENT PHOTOGRAPHS (${photos.length})</div>
              <label class="btn btn-indigo btn-sm" style="cursor:pointer;">
                + Upload More Photos
                <input type="file" accept="image/*" multiple data-gal-add-photos="${escapeHtml(g.id)}" hidden />
              </label>
            </div>

            ${
              photos.length === 0
                ? `<p style="font-size:13px;color:#5c5775;">No photographs uploaded to this gallery yet. Use "+ Upload More Photos" above.</p>`
                : `<div class="gallery-photo-grid">
                    ${photos
                      .map(
                        (ph, idx) => `
                      <div class="gallery-photo-tile" data-photo-tile="${escapeHtml(ph.id)}">
                        <div class="gallery-photo-img-wrap">
                          <img src="${escapeHtml(ph.url)}" alt="${escapeHtml(ph.caption || g.name)}" />
                          ${idx === 0 ? '<span class="cover-badge">Cover</span>' : ''}
                        </div>
                        <div class="gallery-photo-body">
                          <input
                            type="text"
                            class="input"
                            data-photo-caption="${escapeHtml(ph.id)}"
                            value="${escapeHtml(ph.caption || '')}"
                            placeholder="Photo caption..."
                            style="padding:6px 8px;font-size:12px;"
                          />
                          <div class="gallery-photo-btns">
                            <button type="button" class="btn btn-outline btn-sm" data-photo-save="${escapeHtml(g.id)}|${escapeHtml(ph.id)}">Save</button>
                            ${
                              idx > 0
                                ? `<button type="button" class="btn btn-outline btn-sm" data-photo-cover="${escapeHtml(g.id)}|${escapeHtml(ph.id)}">Cover</button>`
                                : ''
                            }
                            <button type="button" class="btn btn-danger btn-sm" data-photo-del="${escapeHtml(g.id)}|${escapeHtml(ph.id)}">Delete</button>
                          </div>
                        </div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </article>
      `;
      })
      .join('');

    // Wire gallery actions
    container.querySelectorAll('[data-gal-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-gal-save');
        const card = container.querySelector(`[data-gallery-card="${id}"]`);
        const payload = {
          category: card.querySelector('[data-gal-field="category"]').value,
          name: card.querySelector('[data-gal-field="name"]').value.trim(),
          date: card.querySelector('[data-gal-field="date"]').value.trim(),
          venue: card.querySelector('[data-gal-field="venue"]').value.trim(),
          linkedEventId: card.querySelector('[data-gal-field="linkedEventId"]').value,
          strangersMet: card.querySelector('[data-gal-field="strangersMet"]').value.trim()
        };
        try {
          await api(`/api/admin/galleries/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          showToast('Gallery details saved');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-gal-toggle-pub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-gal-toggle-pub');
        const currentlyPublished = btn.getAttribute('data-gal-pub-state') === 'true';
        try {
          await api(`/api/admin/galleries/${id}/publish`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ published: !currentlyPublished })
          });
          showToast(!currentlyPublished ? 'Gallery published to website!' : 'Gallery unpublished (now private)');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-gal-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-gal-delete');
        if (!confirm('Delete this entire event gallery and its photos? (Participant registration records will NOT be affected.)')) {
          return;
        }
        try {
          await api(`/api/admin/galleries/${id}`, { method: 'DELETE' });
          showToast('Event gallery deleted');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-gal-add-photos]').forEach((input) => {
      input.addEventListener('change', async (e) => {
        const id = input.getAttribute('data-gal-add-photos');
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        const formData = new FormData();
        files.forEach((f) => formData.append('photos', f));
        try {
          showToast(`Optimizing & uploading ${files.length} photo(s)...`);
          await api(`/api/admin/galleries/${id}/photos`, {
            method: 'POST',
            body: formData
          });
          showToast('Photographs uploaded & optimized!');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        } finally {
          e.target.value = '';
        }
      });
    });

    container.querySelectorAll('[data-photo-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [galId, photoId] = btn.getAttribute('data-photo-save').split('|');
        const tile = container.querySelector(`[data-photo-tile="${photoId}"]`);
        const caption = tile.querySelector(`[data-photo-caption="${photoId}"]`).value.trim();
        try {
          await api(`/api/admin/galleries/${galId}/photos/${photoId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ caption })
          });
          showToast('Caption saved');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-photo-cover]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [galId, photoId] = btn.getAttribute('data-photo-cover').split('|');
        try {
          await api(`/api/admin/galleries/${galId}/photos/${photoId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ makeCover: true })
          });
          showToast('Cover photo updated');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-photo-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [galId, photoId] = btn.getAttribute('data-photo-del').split('|');
        if (!confirm('Delete this photograph from the gallery?')) return;
        try {
          await api(`/api/admin/galleries/${galId}/photos/${photoId}`, { method: 'DELETE' });
          showToast('Photograph deleted');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-gal-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-gal-preview');
        const gal = state.pastEvents.find((g) => g.id === id);
        if (!gal) return;
        document.getElementById('previewModalCategory').textContent = gal.displayCategory || gal.category;
        document.getElementById('previewModalTitle').textContent = gal.name;
        const photos = gal.photos || [];
        document.getElementById('galleryPreviewBody').innerHTML = `
          <p style="font-size:13.5px;color:#5c5775;margin-bottom:16px;">
            ${escapeHtml(gal.displayDate || gal.date)} · ${escapeHtml(gal.venue)} · <strong>${escapeHtml(gal.strangersMet)} strangers met</strong>
          </p>
          ${
            photos.length === 0
              ? `<p style="color:#5c5775;">No photographs uploaded yet.</p>`
              : `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;">
                  ${photos
                    .map(
                      (p) => `
                    <figure style="border:1px solid #e3e0f2;border-radius:12px;overflow:hidden;background:#faf9fe;">
                      <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.caption || gal.name)}" style="width:100%;height:180px;object-fit:cover;display:block;" />
                      ${p.caption ? `<figcaption style="padding:8px 10px;font-size:12.5px;color:#160c3c;">${escapeHtml(p.caption)}</figcaption>` : ''}
                    </figure>
                  `
                    )
                    .join('')}
                </div>`
          }
        `;
        openModal('galleryPreviewModal');
      });
    });
  }

  // ============================================================================
  // SITE CONTENT & SECURITY SETTINGS MODAL
  // ============================================================================
  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msgEl = document.getElementById('passwordMsg');
    msgEl.style.color = '#b91c1c';
    msgEl.textContent = '';

    const newUsername = document.getElementById('newAdminUsername').value.trim();
    const currentPassword = document.getElementById('currentPassword').value;
    const newPassword = document.getElementById('newPassword').value;

    try {
      await api('/api/admin/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, newUsername: newUsername || undefined })
      });
      msgEl.style.color = '#365314';
      msgEl.textContent = 'Admin credentials updated successfully.';
      e.target.reset();
      await loadDashboard();
    } catch (err) {
      msgEl.textContent = err.message;
    }
  });

  // Hero Photo
  function renderHeroPhoto() {
    const preview = document.getElementById('heroPhotoPreview');
    if (state.sitePhotos && state.sitePhotos.heroPhoto) {
      preview.innerHTML = `<img src="${escapeHtml(state.sitePhotos.heroPhoto)}" alt="Hero Meetup" />`;
    } else {
      preview.innerHTML = `<span>[ Photo: KonvoKrew meetup in Madurai ]</span>`;
    }
  }

  document.getElementById('heroPhotoInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const url = await uploadSingleFile(file);
      await api('/api/admin/site-photos', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heroPhoto: url })
      });
      state.sitePhotos.heroPhoto = url;
      renderHeroPhoto();
      showToast('Hero meetup photo updated');
    } catch (err) {
      showToast(err.message);
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('removeHeroPhotoBtn').addEventListener('click', async () => {
    try {
      await api('/api/admin/site-photos', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heroPhoto: '' })
      });
      state.sitePhotos.heroPhoto = '';
      renderHeroPhoto();
      showToast('Hero photo removed');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Board Editor
  function renderBoardEditor() {
    const grid = document.getElementById('boardEditorGrid');
    grid.innerHTML = state.board
      .map(
        (m) => `
      <div class="editor-card" data-board-card="${escapeHtml(m.id)}">
        <div class="photo-preview">
          ${
            m.photo
              ? `<img src="${escapeHtml(m.photo)}" alt="${escapeHtml(m.name)}" />`
              : `<span>${escapeHtml(m.placeholderText || '[ Photo: Board member ]')}</span>`
          }
        </div>
        <div class="photo-actions">
          <label class="btn btn-indigo btn-sm" style="cursor:pointer;">
            Change Photo
            <input type="file" accept="image/*" data-board-upload="${escapeHtml(m.id)}" hidden />
          </label>
          <button type="button" class="btn btn-outline btn-sm" data-board-clear-photo="${escapeHtml(m.id)}">
            Remove Photo
          </button>
        </div>
        <div class="editor-fields">
          <div class="field-group">
            <label>Role</label>
            <select class="select" data-board-field="role">
              <option value="FOUNDER" ${m.role === 'FOUNDER' ? 'selected' : ''}>FOUNDER</option>
              <option value="CO-FOUNDER" ${m.role === 'CO-FOUNDER' ? 'selected' : ''}>CO-FOUNDER</option>
              <option value="BOARD MEMBER" ${m.role === 'BOARD MEMBER' ? 'selected' : ''}>BOARD MEMBER</option>
            </select>
          </div>
          <div class="field-group">
            <label>Full Name</label>
            <input type="text" class="input" data-board-field="name" value="${escapeHtml(m.name)}" />
          </div>
          <div class="field-group">
            <label>Occupation</label>
            <input type="text" class="input" data-board-field="occupation" value="${escapeHtml(m.occupation)}" />
          </div>
          <div class="field-group">
            <label>Phone</label>
            <input type="text" class="input" data-board-field="phone" value="${escapeHtml(m.phone)}" />
          </div>
          <div class="field-group">
            <label>Email</label>
            <input type="email" class="input" data-board-field="email" value="${escapeHtml(m.email)}" />
          </div>
          <div class="card-footer-actions">
            <button type="button" class="btn btn-lime btn-sm" data-board-save="${escapeHtml(m.id)}">Save</button>
            <button type="button" class="btn btn-danger btn-sm" data-board-delete="${escapeHtml(m.id)}">Delete</button>
          </div>
        </div>
      </div>
    `
      )
      .join('');

    grid.querySelectorAll('[data-board-upload]').forEach((input) => {
      input.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const id = input.getAttribute('data-board-upload');
        try {
          const url = await uploadSingleFile(file);
          await api(`/api/admin/board/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ photo: url })
          });
          showToast('Member photo updated');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    grid.querySelectorAll('[data-board-clear-photo]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-board-clear-photo');
        try {
          await api(`/api/admin/board/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ photo: '' })
          });
          showToast('Member photo removed');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    grid.querySelectorAll('[data-board-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-board-save');
        const card = grid.querySelector(`[data-board-card="${id}"]`);
        const payload = {
          role: card.querySelector('[data-board-field="role"]').value,
          name: card.querySelector('[data-board-field="name"]').value.trim(),
          occupation: card.querySelector('[data-board-field="occupation"]').value.trim(),
          phone: card.querySelector('[data-board-field="phone"]').value.trim(),
          email: card.querySelector('[data-board-field="email"]').value.trim()
        };
        try {
          await api(`/api/admin/board/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          showToast('Board member saved');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    grid.querySelectorAll('[data-board-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-board-delete');
        if (!confirm('Remove this board member?')) return;
        try {
          await api(`/api/admin/board/${id}`, { method: 'DELETE' });
          showToast('Board member removed');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  document.getElementById('addBoardMemberBtn').addEventListener('click', async () => {
    try {
      await api('/api/admin/board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'BOARD MEMBER',
          name: 'New Member',
          occupation: 'Community Organizer',
          phone: '+91 ',
          email: 'konvokrew@gmail.com'
        })
      });
      showToast('Added new board member');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Stories Editor
  function extractYouTubeVideoId(rawUrl) {
    if (!rawUrl) return '';
    const input = String(rawUrl).trim();
    if (!input) return '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;
    try {
      const parsed = new URL(input);
      const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      if (host === 'youtu.be') {
        const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
      }
      if (
        host === 'youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'music.youtube.com' ||
        host === 'youtube-nocookie.com'
      ) {
        const vParam = parsed.searchParams.get('v');
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (
          parts.length >= 2 &&
          ['embed', 'shorts', 'live', 'v'].includes(parts[0]) &&
          /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
        ) {
          return parts[1];
        }
      }
    } catch (_err) {
      const match = input.match(
        /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|v\/))([a-zA-Z0-9_-]{11})/i
      );
      return match ? match[1] : '';
    }
    return '';
  }

  function renderStoriesEditor() {
    const grid = document.getElementById('storiesEditorGrid');
    grid.innerHTML = state.stories
      .map((s) => {
        const ytId = extractYouTubeVideoId(s.youtubeUrl || s.videoUrl);
        const previewThumb =
          (s.thumbnail && s.thumbnail.trim()) ||
          (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '');

        return `
      <div class="editor-card" data-story-card="${escapeHtml(s.id)}">
        <div class="photo-preview">
          ${
            previewThumb
              ? `<img src="${escapeHtml(previewThumb)}" alt="${escapeHtml(s.name)}" />`
              : `<span>No thumbnail</span>`
          }
        </div>
        <div class="photo-actions">
          <label class="btn btn-indigo btn-sm" style="cursor:pointer;">
            Upload Thumbnail
            <input type="file" accept="image/*" data-story-thumb="${escapeHtml(s.id)}" hidden />
          </label>
          <label class="btn btn-outline btn-sm" style="cursor:pointer;">
            Upload Video
            <input type="file" accept="video/*" data-story-video="${escapeHtml(s.id)}" hidden />
          </label>
        </div>
        <div class="editor-fields">
          <div class="field-group">
            <label>Category / Event Name</label>
            <input type="text" class="input" data-story-field="category" value="${escapeHtml(s.category)}" />
          </div>
          <div class="field-group">
            <label>Participant Name</label>
            <input type="text" class="input" data-story-field="name" value="${escapeHtml(s.name)}" />
          </div>
          <div class="field-group">
            <label>Occupation</label>
            <input type="text" class="input" data-story-field="occupation" value="${escapeHtml(s.occupation)}" />
          </div>
          <div class="field-group">
            <label>Short Review Quote</label>
            <input type="text" class="input" data-story-field="quote" value="${escapeHtml(s.quote)}" />
          </div>
          <div class="field-group">
            <label>YouTube Video URL</label>
            <input type="url" class="input" data-story-field="videoUrl" placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..." value="${escapeHtml(s.youtubeUrl || s.videoUrl || '')}" />
          </div>
          <div class="field-group">
            <label>Video Thumbnail URL (optional — auto-fills from YouTube)</label>
            <input type="text" class="input" data-story-field="thumbnail" placeholder="Leave blank to auto-use YouTube thumbnail" value="${escapeHtml(s.thumbnail || '')}" />
          </div>
          <div class="field-group">
            <label>Video Duration</label>
            <input type="text" class="input" data-story-field="duration" value="${escapeHtml(s.duration)}" />
          </div>
          <div class="card-footer-actions">
            <button type="button" class="btn btn-lime btn-sm" data-story-save="${escapeHtml(s.id)}">Save Story</button>
          </div>
        </div>
      </div>
    `;
      })
      .join('');

    grid.querySelectorAll('[data-story-thumb]').forEach((input) => {
      input.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const id = input.getAttribute('data-story-thumb');
        try {
          const url = await uploadSingleFile(file);
          await api(`/api/admin/stories/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ thumbnail: url })
          });
          showToast('Story thumbnail updated');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    grid.querySelectorAll('[data-story-video]').forEach((input) => {
      input.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const id = input.getAttribute('data-story-video');
        try {
          const url = await uploadSingleFile(file);
          await api(`/api/admin/stories/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videoUrl: url })
          });
          showToast('Story video uploaded');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    grid.querySelectorAll('[data-story-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-story-save');
        const card = grid.querySelector(`[data-story-card="${id}"]`);
        const payload = {
          category: card.querySelector('[data-story-field="category"]').value.trim(),
          name: card.querySelector('[data-story-field="name"]').value.trim(),
          occupation: card.querySelector('[data-story-field="occupation"]').value.trim(),
          quote: card.querySelector('[data-story-field="quote"]').value.trim(),
          videoUrl: card.querySelector('[data-story-field="videoUrl"]').value.trim(),
          thumbnail: card.querySelector('[data-story-field="thumbnail"]').value.trim(),
          duration: card.querySelector('[data-story-field="duration"]').value.trim()
        };
        try {
          await api(`/api/admin/stories/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          showToast('Story updated');
          await loadDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // Initial load
  loadDashboard().catch(() => {});
})();
