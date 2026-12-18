(function () {
  // Keep link feedback visible during a touch, including on Android browsers.
  let pressedFooterLink = null;
  let footerPressTimer;
  const clearFooterPress = () => {
    pressedFooterLink?.classList.remove('is-touch-pressed');
    pressedFooterLink = null;
    clearTimeout(footerPressTimer);
  };
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return;
    clearFooterPress();
    const link = event.target.closest('.footer-links a');
    if (!link) return;
    pressedFooterLink = link;
    link.classList.add('is-touch-pressed');
  }, { passive: true });
  document.addEventListener('pointerup', () => {
    if (pressedFooterLink) footerPressTimer = setTimeout(clearFooterPress, 160);
  }, { passive: true });
  document.addEventListener('pointercancel', clearFooterPress, { passive: true });
  window.addEventListener('pagehide', clearFooterPress);

  const mobileBtn = document.getElementById('mobileMenuBtn');
  const mobileDrawer = document.getElementById('mobileNavDrawer');
  const mobileBackdrop = document.getElementById('mobileNavBackdrop');
  const mobileCloseBtn = document.getElementById('mobileNavCloseBtn');

  if (mobileBtn && mobileDrawer) {
    const setMobileMenuOpen = (open) => {
      mobileDrawer.classList.toggle('open', open);
      mobileBackdrop?.classList.toggle('open', open);
      mobileBtn.setAttribute('aria-expanded', String(open));
      mobileBtn.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
      mobileDrawer.setAttribute('aria-hidden', String(!open));
      mobileDrawer.inert = !open;
      document.body.classList.toggle('mobile-menu-open', open);
      if (open) mobileCloseBtn?.focus();
      else mobileBtn.focus();
    };

    mobileBtn.addEventListener('click', () => {
      setMobileMenuOpen(mobileBtn.getAttribute('aria-expanded') !== 'true');
    });
    mobileCloseBtn?.addEventListener('click', () => setMobileMenuOpen(false));
    mobileBackdrop?.addEventListener('click', () => setMobileMenuOpen(false));

    mobileDrawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        if (link.classList.contains('mobile-nav-link')) {
          mobileDrawer.querySelectorAll('.mobile-nav-link').forEach((navLink) => {
            const selected = navLink === link;
            navLink.classList.toggle('is-active', selected);
            if (selected) navLink.setAttribute('aria-current', 'page');
            else navLink.removeAttribute('aria-current');
          });
        }
        setMobileMenuOpen(false);
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && mobileBtn.getAttribute('aria-expanded') === 'true') {
        setMobileMenuOpen(false);
      }
    });
  }

  const heroRsvpForm = document.getElementById('heroRsvpForm');
  if (heroRsvpForm) {
    heroRsvpForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('heroRsvpName').value.trim();
      const email = document.getElementById('heroRsvpEmail').value.trim();
      try {
        sessionStorage.setItem('konvokrew-registration-prefill', JSON.stringify({ name, email }));
      } catch (_error) {
        // Continue to registration even when session storage is unavailable.
      }
      const params = new URLSearchParams();
      if (heroRsvpForm.dataset.eventId) params.set('eventId', heroRsvpForm.dataset.eventId);
      const query = params.toString();
      window.location.href = query ? `/register?${query}` : '/register';
    });
  }

  document.querySelectorAll('.nav-links a:not(.nav-cta)').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-links a:not(.nav-cta)').forEach((navLink) => {
        const selected = navLink === link;
        navLink.classList.toggle('is-active', selected);
        if (selected) navLink.setAttribute('aria-current', 'page');
        else navLink.removeAttribute('aria-current');
      });
    });
  });

  const contentModal = document.getElementById('contentModal');
  const modalBox = contentModal ? contentModal.querySelector('.modal-box') : null;
  const modalTitle = document.getElementById('modalTitle');
  const modalBody = document.getElementById('modalBody');
  const modalCloseBtn = document.getElementById('modalCloseBtn');

  function openModal(title, htmlContent, options = {}) {
    if (!contentModal) return;
    if (modalBox) {
      modalBox.classList.toggle('modal-box--video', Boolean(options.isVideo));
    }
    modalTitle.textContent = title;
    modalBody.innerHTML = htmlContent;
    contentModal.classList.add('open');
    contentModal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    if (!contentModal) return;
    contentModal.classList.remove('open');
    contentModal.setAttribute('aria-hidden', 'true');
    if (modalBox) {
      modalBox.classList.remove('modal-box--video');
    }
    modalBody.innerHTML = '';
    document.body.style.overflow = '';
  }

  if (modalCloseBtn) {
    modalCloseBtn.addEventListener('click', closeModal);
  }
  if (contentModal) {
    contentModal.addEventListener('click', (e) => {
      if (e.target === contentModal) closeModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && contentModal && contentModal.classList.contains('open')) {
      closeModal();
    }
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getGalleryPhotos(item) {
    if (Array.isArray(item.photos) && item.photos.length > 0) {
      return item.photos;
    }
    if (item.photo) {
      return [{ id: 'cover', url: item.photo, caption: '' }];
    }
    return [];
  }

  function renderPastCard(item) {
    const photos = getGalleryPhotos(item);
    const coverUrl = photos[0]?.url || item.photo || '';
    const mediaHtml = coverUrl
      ? `<img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(item.name)}" />`
      : `<span>${escapeHtml(item.placeholderText || '[ Photo: Meetup ]')}</span>`;

    const badgeHtml =
      photos.length > 1
        ? `<span class="photo-count-badge">${photos.length} photos</span>`
        : '';

    const interactiveClass = photos.length > 0 ? ' photo-card--interactive' : '';

    return `
      <article class="photo-card${interactiveClass}" data-past-id="${escapeHtml(item.id)}">
        <div class="photo-card-media" style="position:relative;">
          ${mediaHtml}
          ${badgeHtml}
        </div>
        <div class="dashed-lime-divider"></div>
        <div class="photo-card-body">
          <div class="eyebrow">${escapeHtml(item.category)}</div>
          <h3 class="photo-card-title">${escapeHtml(item.name)}</h3>
          <p class="photo-card-meta">${escapeHtml(item.date)} · ${escapeHtml(item.venue)}</p>
          <p class="photo-card-count">${escapeHtml(item.strangersMet)} strangers met</p>
        </div>
      </article>
    `;
  }

  function openGalleryModal(item, backToArchiveFn) {
    const photos = getGalleryPhotos(item);
    if (photos.length === 0) return;

    const backBtnHtml = backToArchiveFn
      ? `<button type="button" id="galleryBackBtn" class="gallery-back-btn">← Back to all past events</button>`
      : '';

    const photosHtml = photos
      .map(
        (ph) => `
      <figure class="gallery-modal-item">
        <a href="${escapeHtml(ph.url)}" target="_blank" rel="noopener">
          <img src="${escapeHtml(ph.url)}" alt="${escapeHtml(ph.caption || item.name)}" loading="lazy" />
        </a>
        ${ph.caption ? `<figcaption class="gallery-modal-caption">${escapeHtml(ph.caption)}</figcaption>` : ''}
      </figure>
    `
      )
      .join('');

    openModal(
      item.name,
      `
        ${backBtnHtml}
        <p class="gallery-modal-meta">
          <strong>${escapeHtml(item.category)}</strong> · ${escapeHtml(item.date)} · ${escapeHtml(item.venue)} · <strong>${escapeHtml(item.strangersMet)} strangers met</strong>
        </p>
        <div class="gallery-modal-grid">${photosHtml}</div>
      `
    );

    if (backToArchiveFn) {
      const backBtn = document.getElementById('galleryBackBtn');
      if (backBtn) backBtn.addEventListener('click', backToArchiveFn);
    }
  }

  function attachPastCardClicks(container, pastEvents, backToArchiveFn) {
    container.querySelectorAll('.photo-card[data-past-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.getAttribute('data-past-id');
        const item = pastEvents.find((p) => p.id === id);
        if (!item || getGalleryPhotos(item).length === 0) return;
        openGalleryModal(item, backToArchiveFn);
      });
    });
  }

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

  function getYouTubeThumbnailUrl(videoId) {
    return videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : '';
  }

  function getYouTubeEmbedUrl(videoId) {
    return videoId
      ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`
      : '';
  }

  function renderStoryCard(story) {
    const rawVideoUrl = story.youtubeUrl || story.videoUrl || '';
    const ytId = extractYouTubeVideoId(rawVideoUrl);
    const ytThumb = getYouTubeThumbnailUrl(ytId);
    const thumbSrc = (story.thumbnail && String(story.thumbnail).trim()) || ytThumb;

    const bgHtml = thumbSrc
      ? `<img class="story-card-bg" src="${escapeHtml(thumbSrc)}" alt="${escapeHtml(story.name)} — ${escapeHtml(story.category)}" loading="lazy" data-yt-fallback="${escapeHtml(ytThumb)}" />
         <div class="story-card-overlay" aria-hidden="true"></div>`
      : '';
    const fallbackClass = thumbSrc ? '' : ' story-card--fallback';

    return `
      <article class="story-card${fallbackClass}" data-story-id="${escapeHtml(story.id)}" tabindex="0" role="button" aria-label="Play video review by ${escapeHtml(story.name)}">
        ${bgHtml}
        <div class="story-card-top">
          <span class="duration-badge">${escapeHtml(story.duration || '0:30')}</span>
        </div>
        <div class="story-card-play">
          <div class="play-circle" aria-label="Play review">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="8 5 19 12 8 19 8 5" />
            </svg>
          </div>
        </div>
        <div class="story-card-bottom">
          <div class="eyebrow">${escapeHtml(story.category)}</div>
          <div class="story-person">${escapeHtml(story.name)} · ${escapeHtml(story.occupation)}</div>
          <p class="story-quote">"${escapeHtml(story.quote)}"</p>
        </div>
      </article>
    `;
  }

  function renderBoardCard(member) {
    const defaultPlaceholder =
      member.role === 'FOUNDER'
        ? '[ Photo: Founder ]'
        : member.role === 'CO-FOUNDER'
        ? '[ Photo: Co-founder ]'
        : '[ Photo: Board member ]';

    const mediaHtml = member.photo
      ? `<img src="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)}" />`
      : `<span>${escapeHtml(member.placeholderText || defaultPlaceholder)}</span>`;

    return `
      <article class="photo-card">
        <div class="photo-card-media photo-card-media--tall">${mediaHtml}</div>
        <div class="dashed-lime-divider"></div>
        <div class="photo-card-body">
          <div class="eyebrow">${escapeHtml(member.role)}</div>
          <h3 class="board-name">${escapeHtml(member.name)}</h3>
          <div class="board-meta-list">
            <div class="board-meta-row">
              <span class="board-meta-key">Occupation</span>
              <span class="board-meta-val">${escapeHtml(member.occupation)}</span>
            </div>
            <div class="board-meta-row">
              <span class="board-meta-key">Phone</span>
              <span class="board-meta-val">${escapeHtml(member.phone)}</span>
            </div>
            <div class="board-meta-row">
              <span class="board-meta-key">Email</span>
              <span class="board-meta-val">${escapeHtml(member.email)}</span>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  async function loadPublicData() {
    try {
      const res = await fetch('/api/public-data', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();

      // Featured / Next Meetup card
      const activeCycle = data.activeCycle;
      const events = data.upcomingEvents || [];
      const featured = events.find((e) => e.isFeatured) || events[0];
      if (featured) {
        const titleEl = document.getElementById('heroEventTitle');
        const venueEl = document.getElementById('heroEventVenue');
        if (titleEl) titleEl.textContent = featured.name;
        if (venueEl) venueEl.textContent = `${featured.dateTime} · ${featured.venue}`;
        if (heroRsvpForm) heroRsvpForm.dataset.eventId = featured.id;
      }

      // Active Cycle & Live 3 Meetup Sessions
      const cycleEyebrow = document.getElementById('activeCycleEyebrow');
      const cycleTitle = document.getElementById('activeCycleTitle');
      const liveGrid = document.getElementById('liveSessionsGrid');
      if (cycleEyebrow && activeCycle && activeCycle.name) {
        cycleEyebrow.textContent = `ACTIVE EVENT CYCLE · ${activeCycle.name.toUpperCase()}`;
      }
      if (cycleTitle) {
        cycleTitle.textContent = activeCycle?.name
          ? `${activeCycle.name} — Live Meetup Sessions`
          : 'Live Meetup Sessions';
      }
      if (liveGrid) {
        liveGrid.innerHTML = events
          .map((evt) => {
            const maleFull = Number(evt.maleSlotsLeft) <= 0;
            const femaleFull = Number(evt.femaleSlotsLeft) <= 0;
            const bothFull = maleFull && femaleFull;
            const maleText = maleFull
              ? 'Slots Full'
              : `${evt.maleBooked}/${evt.maleSlotsTotal} filled · ${evt.maleSlotsLeft} remaining`;
            const femaleText = femaleFull
              ? 'Slots Full'
              : `${evt.femaleBooked}/${evt.femaleSlotsTotal} filled · ${evt.femaleSlotsLeft} remaining`;

            return `
              <article class="session-live-card">
                <div class="session-live-top">
                  <span class="eyebrow">${escapeHtml(evt.sessionLabel || `Meetup ${evt.sessionNumber || ''}`)}</span>
                  <span class="session-status-badge ${bothFull ? 'session-status-badge--full' : 'session-status-badge--open'}">
                    ${bothFull ? 'Slots Full' : 'Registration Open'}
                  </span>
                </div>
                <h4 class="session-live-name">${escapeHtml(evt.name)}</h4>
                <p class="session-live-meta">
                  ${escapeHtml(evt.dateTime)} · ${escapeHtml(evt.venue)}
                </p>
                ${
                  evt.description
                    ? `<p class="session-live-desc">${escapeHtml(evt.description)}</p>`
                    : ''
                }
                <div class="session-fee-row">
                  <span>Registration Fee</span>
                  <strong>₹${escapeHtml(Number(evt.registrationAmount || 499))}</strong>
                </div>
                <div class="slots-grid" style="margin-top:12px;">
                  <div class="slot-box ${maleFull ? 'slot-box--full' : ''}">
                    <div class="slot-label">Male (${evt.maleBooked}/${evt.maleSlotsTotal})</div>
                    <div class="slot-value" style="font-size:13.5px;">${maleFull ? 'Slots Full' : `${evt.maleSlotsLeft} remaining`}</div>
                  </div>
                  <div class="slot-box ${femaleFull ? 'slot-box--full' : ''}">
                    <div class="slot-label">Female (${evt.femaleBooked}/${evt.femaleSlotsTotal})</div>
                    <div class="slot-value" style="font-size:13.5px;">${femaleFull ? 'Slots Full' : `${evt.femaleSlotsLeft} remaining`}</div>
                  </div>
                </div>
                <a href="/register?eventId=${encodeURIComponent(evt.id)}" class="btn-indigo-full" style="margin-top:14px;">
                  ${bothFull ? 'Check Status / Details' : 'Register for this meetup'}
                </a>
              </article>
            `;
          })
          .join('');
      }

      // Past Events (3 visible by default, full archive on "View all past events ->")
      const pastGrid = document.getElementById('pastEventsGrid');
      const pastEvents = data.pastEvents || [];
      if (pastGrid) {
        pastGrid.innerHTML = pastEvents.slice(0, 3).map(renderPastCard).join('');
        attachPastCardClicks(pastGrid, pastEvents, null);
      }

      const openAllPastModal = () => {
        const listHtml = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;">${pastEvents
          .map(renderPastCard)
          .join('')}</div>`;
        openModal('All Past Meetups', listHtml);
        attachPastCardClicks(modalBody, pastEvents, openAllPastModal);
      };

      const viewAllPastBtn = document.getElementById('viewAllPastBtn');
      if (viewAllPastBtn) {
        viewAllPastBtn.addEventListener('click', (e) => {
          e.preventDefault();
          openAllPastModal();
        });
      }

      // Stranger Stories
      const storiesGrid = document.getElementById('storiesGrid');
      const stories = data.stories || [];
      if (storiesGrid) {
        storiesGrid.innerHTML = stories.map(renderStoryCard).join('');

        // Thumbnail fallback handling if a custom or YouTube thumbnail fails to load
        storiesGrid.querySelectorAll('.story-card-bg').forEach((img) => {
          const activateFallback = () => {
            const fallbackUrl = img.getAttribute('data-yt-fallback') || '';
            if (fallbackUrl && img.getAttribute('src') !== fallbackUrl && !img.dataset.triedFallback) {
              img.dataset.triedFallback = '1';
              img.src = fallbackUrl;
              return;
            }
            const card = img.closest('.story-card');
            if (card) {
              card.classList.add('story-card--fallback');
              const overlay = card.querySelector('.story-card-overlay');
              if (overlay) overlay.remove();
            }
            img.remove();
          };

          img.addEventListener('error', activateFallback);
          img.addEventListener('load', () => {
            // YouTube returns a 120x90 grey placeholder when a requested thumbnail resolution is missing
            if (img.naturalWidth > 0 && img.naturalWidth <= 120) {
              activateFallback();
            }
          });
        });

        const openStoryModal = (story) => {
          const rawVideoUrl = story.youtubeUrl || story.videoUrl || '';
          const ytId = extractYouTubeVideoId(rawVideoUrl);

          let mediaHtml = '';
          if (ytId) {
            const embedUrl = getYouTubeEmbedUrl(ytId);
            mediaHtml = `
              <div class="video-modal-frame-wrap">
                <iframe
                  class="video-modal-iframe"
                  src="${escapeHtml(embedUrl)}"
                  title="${escapeHtml(story.name)} — ${escapeHtml(story.category)}"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerpolicy="strict-origin-when-cross-origin"
                  allowfullscreen
                ></iframe>
              </div>
            `;
          } else if (rawVideoUrl) {
            mediaHtml = `
              <div class="video-modal-frame-wrap">
                <video class="video-modal-native" src="${escapeHtml(rawVideoUrl)}" controls autoplay playsinline></video>
              </div>
            `;
          } else {
            mediaHtml = `
              <div style="background:#190e4f;color:#fff;padding:48px 20px;border-radius:12px;text-align:center;border:2px dashed #A6F700;">
                <p style="font-weight:700;font-size:16px;">${escapeHtml(story.name)} · ${escapeHtml(story.occupation)}</p>
                <p style="margin-top:8px;color:#dad6ef;">"${escapeHtml(story.quote)}"</p>
                <p style="margin-top:14px;font-size:12px;color:#A6F700;">No YouTube video connected yet for this story.</p>
              </div>
            `;
          }

          const bodyHtml = `
            <div class="video-modal-player">
              ${mediaHtml}
              <div class="video-modal-details">
                <div class="eyebrow eyebrow--lime">${escapeHtml(story.category)}</div>
                <div class="video-modal-person">${escapeHtml(story.name)} · ${escapeHtml(story.occupation)}</div>
                <p class="video-modal-quote">"${escapeHtml(story.quote)}"</p>
              </div>
            </div>
          `;

          openModal(`${story.category} · ${story.name}`, bodyHtml, { isVideo: true });
        };

        storiesGrid.querySelectorAll('.story-card').forEach((card) => {
          const handleOpen = () => {
            const id = card.getAttribute('data-story-id');
            const story = stories.find((s) => s.id === id);
            if (story) openStoryModal(story);
          };

          card.addEventListener('click', handleOpen);
          card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpen();
            }
          });
        });
      }

      // Board Members
      const boardGrid = document.getElementById('boardGrid');
      if (boardGrid && data.board) {
        boardGrid.innerHTML = data.board.map(renderBoardCard).join('');
      }
    } catch (err) {
      console.error('Failed to load KonvoKrew data:', err);
    }
  }

  loadPublicData();
  window.addEventListener('focus', loadPublicData);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadPublicData();
  });
  setInterval(loadPublicData, 20000);
})();
