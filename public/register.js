(function () {
  const eventSelect = document.getElementById('eventSelect');
  const genderSelect = document.getElementById('genderSelect');
  const peopleCountInput = document.getElementById('peopleCount');
  const sidebarCycleName = document.getElementById('sidebarCycleName');
  const sidebarEventName = document.getElementById('sidebarEventName');
  const sidebarEventMeta = document.getElementById('sidebarEventMeta');
  const sidebarEventDesc = document.getElementById('sidebarEventDesc');
  const sidebarEventFee = document.getElementById('sidebarEventFee');
  const sidebarSlotsLive = document.getElementById('sidebarSlotsLive');
  const registerForm = document.getElementById('registerForm');
  const feedbackEl = document.getElementById('formFeedback');
  const submitBtn = document.getElementById('submitBtn');
  const statusLookupForm = document.getElementById('statusLookupForm');
  const statusLookupResult = document.getElementById('statusLookupResult');

  let activeCycle = null;
  let events = [];
  let initialSelectionApplied = false;

  function showFeedback(type, html) {
    feedbackEl.className = `form-feedback show ${type}`;
    feedbackEl.innerHTML = html;
  }

  function clearFeedback() {
    feedbackEl.className = 'form-feedback';
    feedbackEl.innerHTML = '';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function updateSelectedEventUI() {
    const selectedId = eventSelect.value;
    const evt = events.find((e) => e.id === selectedId);
    const currentGender = genderSelect.value || 'Male';

    if (sidebarCycleName) {
      sidebarCycleName.textContent = activeCycle?.name
        ? `ACTIVE CYCLE · ${activeCycle.name.toUpperCase()}`
        : 'YOUR EVENT';
    }

    if (!evt) {
      sidebarEventName.textContent = 'Select an upcoming meetup';
      sidebarEventMeta.textContent = 'Choose a meetup session to see live seats';
      if (sidebarEventDesc) sidebarEventDesc.textContent = '';
      if (sidebarEventFee) sidebarEventFee.textContent = '₹499';
      if (sidebarSlotsLive) sidebarSlotsLive.innerHTML = '';
      genderSelect.innerHTML = `
        <option value="Male">Male · Select a meetup first</option>
        <option value="Female">Female · Select a meetup first</option>
      `;
      genderSelect.value = currentGender;
      return;
    }

    sidebarEventName.textContent = evt.name;
    sidebarEventMeta.textContent = `${evt.sessionLabel ? evt.sessionLabel + ' · ' : ''}${evt.dateTime} · ${evt.venue}`;
    if (sidebarEventDesc) sidebarEventDesc.textContent = evt.description || '';
    if (sidebarEventFee) sidebarEventFee.textContent = `₹${Number(evt.registrationAmount || 499)}`;

    const maleFull = Number(evt.maleSlotsLeft) <= 0;
    const femaleFull = Number(evt.femaleSlotsLeft) <= 0;
    const maleLabel = maleFull
      ? `Slots Full (${evt.maleBooked}/${evt.maleSlotsTotal})`
      : `${evt.maleBooked}/${evt.maleSlotsTotal} filled · ${evt.maleSlotsLeft} remaining`;
    const femaleLabel = femaleFull
      ? `Slots Full (${evt.femaleBooked}/${evt.femaleSlotsTotal})`
      : `${evt.femaleBooked}/${evt.femaleSlotsTotal} filled · ${evt.femaleSlotsLeft} remaining`;

    if (sidebarSlotsLive) {
      sidebarSlotsLive.innerHTML = `
        <div class="sidebar-slot-pill ${maleFull ? 'is-full' : ''}">
          <span>Male</span>
          <strong>${maleFull ? 'Slots Full' : `${evt.maleSlotsLeft} remaining (${evt.maleBooked}/${evt.maleSlotsTotal})`}</strong>
        </div>
        <div class="sidebar-slot-pill ${femaleFull ? 'is-full' : ''}">
          <span>Female</span>
          <strong>${femaleFull ? 'Slots Full' : `${evt.femaleSlotsLeft} remaining (${evt.femaleBooked}/${evt.femaleSlotsTotal})`}</strong>
        </div>
      `;
    }

    genderSelect.innerHTML = `
      <option value="Male">Male · ${maleLabel}</option>
      <option value="Female">Female · ${femaleLabel}</option>
    `;
    genderSelect.value = currentGender;

    const selectedGenderFull = currentGender === 'Male' ? maleFull : femaleFull;
    submitBtn.textContent = selectedGenderFull
      ? `Slots Full (${currentGender})`
      : 'Confirm registration';
  }

  async function loadEvents() {
    try {
      const res = await fetch('/api/public-data', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      activeCycle = data.activeCycle || null;
      events = data.upcomingEvents || [];

      const previousValue = eventSelect.value;
      eventSelect.innerHTML = '<option value="">Select meetup session</option>';
      events.forEach((evt) => {
        const opt = document.createElement('option');
        opt.value = evt.id;
        const prefix = evt.sessionLabel ? `${evt.sessionLabel} — ` : '';
        opt.textContent = `${prefix}${evt.name} (${evt.dateTime}) · ₹${Number(evt.registrationAmount || 499)}`;
        eventSelect.appendChild(opt);
      });

      if (!initialSelectionApplied) {
        const params = new URLSearchParams(window.location.search);
        const paramEventId = params.get('eventId');
        const paramFormat = params.get('format');

        if (paramEventId && events.some((e) => e.id === paramEventId)) {
          eventSelect.value = paramEventId;
        } else if (paramFormat) {
          const matched = events.find(
            (e) => e.format.toLowerCase() === paramFormat.toLowerCase()
          );
          if (matched) eventSelect.value = matched.id;
        } else if (events.length > 0) {
          const featured = events.find((e) => e.isFeatured) || events[0];
          eventSelect.value = featured.id;
        }
        initialSelectionApplied = true;
      } else if (previousValue && events.some((e) => e.id === previousValue)) {
        eventSelect.value = previousValue;
      } else if (events.length > 0) {
        const featured = events.find((e) => e.isFeatured) || events[0];
        eventSelect.value = featured.id;
      }

      updateSelectedEventUI();
    } catch (err) {
      console.error('Error loading upcoming events:', err);
    }
  }

  eventSelect.addEventListener('change', () => {
    clearFeedback();
    updateSelectedEventUI();
  });
  genderSelect.addEventListener('change', () => {
    clearFeedback();
    updateSelectedEventUI();
  });

  // Keep live event dates & gender slots synchronized in real time
  window.addEventListener('focus', loadEvents);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadEvents();
  });
  setInterval(loadEvents, 15000);

  function loadRazorpayCheckout() {
    return new Promise((resolve, reject) => {
      if (window.Razorpay) {
        resolve();
        return;
      }
      const existing = document.querySelector('script[data-razorpay-checkout]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Razorpay Checkout could not be loaded.')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.dataset.razorpayCheckout = 'true';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Razorpay Checkout could not be loaded.'));
      document.head.appendChild(script);
    });
  }

  async function reportPaymentFailure(registrationId, reason) {
    try {
      await fetch('/api/payments/payment-failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationId, reason })
      });
    } catch (_error) {
      // The pending registration remains retryable if this best-effort update fails.
    }
  }

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFeedback();

    const addressVal = document.getElementById('locationInput').value.trim();
    const payload = {
      eventId: eventSelect.value,
      gender: genderSelect.value,
      peopleCount: 1,
      name: document.getElementById('fullName').value.trim(),
      dob: document.getElementById('dobInput').value,
      instagramId: document.getElementById('instagramId').value.trim(),
      email: document.getElementById('emailInput').value.trim(),
      whatsapp: document.getElementById('whatsappInput').value.trim(),
      address: addressVal,
      location: addressVal,
      occupation: document.getElementById('occupationInput').value.trim(),
      agreed: document.getElementById('agreeCheck').checked
    };

    if (!payload.eventId) {
      showFeedback('error', 'Please select a meetup session.');
      return;
    }
    const selectedEvt = events.find((ev) => ev.id === payload.eventId);
    if (selectedEvt) {
      const slotsLeft =
        payload.gender === 'Male' ? Number(selectedEvt.maleSlotsLeft) : Number(selectedEvt.femaleSlotsLeft);
      if (slotsLeft <= 0) {
        showFeedback(
          'error',
          `Slots Full: All ${payload.gender.toLowerCase()} seats for ${escapeHtml(selectedEvt.name)} are currently filled.`
        );
        return;
      }
    }
    if (!payload.name || !payload.dob || !payload.email || !payload.whatsapp || !payload.address || !payload.occupation) {
      showFeedback('error', 'Please fill in all required registration details including your complete residential address.');
      return;
    }
    if (!payload.agreed) {
      showFeedback('error', 'Please agree to the meetup rules and refund policy.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Confirming...';

    try {
      const registrationResponse = await fetch('/api/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const registrationResult = await registrationResponse.json();

      if (!registrationResponse.ok) {
        showFeedback('error', escapeHtml(registrationResult.error || 'Could not complete registration.'));
        return;
      }

      const reg = registrationResult.registration;
      if (registrationResult.paymentRequired === false) {
        const regStatus = reg.registrationStatus || 'Confirmed';
        const isConfirmed = regStatus === 'Confirmed';
        const statusHeadline = isConfirmed
          ? 'Registration Confirmed!'
          : regStatus === 'Waiting List'
            ? `Placed on Waiting List (#${reg.waitingListPosition || 1})`
            : 'Registration Submitted';

        const confirmSignHtml = isConfirmed
          ? `<div class="confirm-sign-header">
               <span class="confirm-sign-icon" aria-hidden="true">
                 <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                   <polyline points="20 6 9 17 4 12" />
                 </svg>
               </span>
               <div>
                 <strong style="font-size:16px;display:block;">${escapeHtml(statusHeadline)}</strong>
                 <span style="font-size:12.5px;color:#365314;">Your seat is reserved for this meetup.</span>
               </div>
             </div>`
          : `<strong>${escapeHtml(statusHeadline)}</strong><br/>`;

        showFeedback(
          'success',
          `${confirmSignHtml}
          <div style="margin-top:8px;">
            ${reg.confirmationId ? `Confirmation ID: <strong>${escapeHtml(reg.confirmationId)}</strong><br/>` : ''}
            Registration ID: <strong>${escapeHtml(reg.id)}</strong><br/>
            Participant Name: <strong>${escapeHtml(reg.name)}</strong><br/>
            Meetup: <strong>${escapeHtml(reg.eventName)}</strong> (${escapeHtml(reg.eventDateTime)})<br/>
            Venue: <strong>${escapeHtml(reg.eventVenue)}</strong><br/>
            Gender Slot: <strong>${escapeHtml(reg.gender)}</strong><br/>
            Registration Status: <strong>${escapeHtml(regStatus)}</strong>
          </div>
          <button type="button" class="btn-indigo-full" style="margin-top:12px;" onclick="window.location.href='/'">Continue to Home</button>`
        );
        if (registrationResult.event) {
          events = events.map((ev) => (ev.id === registrationResult.event.id ? registrationResult.event : ev));
        }
        registerForm.reset();
        if (peopleCountInput) peopleCountInput.value = '1';
        await loadEvents();
        return;
      }

      submitBtn.textContent = 'Opening payment...';
      await loadRazorpayCheckout();

      const orderResponse = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationId: reg.id })
      });
      const orderResult = await orderResponse.json();
      if (!orderResponse.ok) {
        await reportPaymentFailure(reg.id, orderResult.error || 'Could not create payment order');
        showFeedback('error', escapeHtml(orderResult.error || 'Could not start Razorpay payment.'));
        return;
      }

      const checkout = new window.Razorpay({
        key: orderResult.keyId,
        amount: orderResult.order.amount,
        currency: orderResult.order.currency || 'INR',
        name: 'KonvoKrew',
        description: reg.eventName,
        order_id: orderResult.order.id,
        prefill: {
          name: reg.name,
          email: reg.email,
          contact: reg.registeredMobileNumber || reg.whatsapp
        },
        notes: {
          registration_id: reg.id,
          event_name: reg.eventName
        },
        theme: {
          color: '#4F46E5'
        },
        handler: async (paymentResponse) => {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Verifying payment...';
          try {
            const verifyResponse = await fetch('/api/payments/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature,
                registration_id: reg.id
              })
            });
            const verifyResult = await verifyResponse.json();
            if (!verifyResponse.ok || !verifyResult.verified) {
              showFeedback('error', escapeHtml(verifyResult.error || 'Payment could not be verified.'));
              return;
            }

            const verifiedReg = verifyResult.registration;
            const regStatus = verifiedReg.registrationStatus || 'Admin Review';
            let statusHeadline = 'Payment Successful! Registration Under Admin Review';
            let statusGuidance =
              'Your payment has been securely verified. Your registration is awaiting admin confirmation. You will receive your unique Confirmation ID once approved.';

            if (regStatus === 'Waiting List') {
              statusHeadline = `Payment Successful! Placed on Waiting List (#${verifiedReg.waitingListPosition || 1})`;
              statusGuidance = `All 15 confirmed ${verifiedReg.gender} seats were occupied. Your paid registration is on the Waiting List at position #${verifiedReg.waitingListPosition || 1}. No extra payment is needed if an admin promotes you.`;
            } else if (regStatus === 'Confirmed') {
              statusHeadline = 'Registration Confirmed!';
              statusGuidance = `Confirmation ID: ${verifiedReg.confirmationId || verifiedReg.id} · ${verifiedReg.eventName} on ${verifiedReg.eventDateTime} at ${verifiedReg.eventVenue}.`;
            }

            showFeedback(
              'success',
              `<strong>${escapeHtml(statusHeadline)}</strong><br/>
              Participant Name: <strong>${escapeHtml(verifiedReg.name)}</strong><br/>
              Meetup: <strong>${escapeHtml(verifiedReg.eventName)}</strong> (${escapeHtml(verifiedReg.eventDateTime)})<br/>
              Registration ID: <strong>${escapeHtml(verifiedReg.id)}</strong><br/>
              ${verifiedReg.confirmationId ? `Confirmation ID: <strong>${escapeHtml(verifiedReg.confirmationId)}</strong><br/>` : ''}
              Razorpay Payment ID: <strong>${escapeHtml(verifiedReg.razorpayPaymentId || '-')}</strong><br/>
              Amount Paid: <strong>₹${escapeHtml(Number(verifiedReg.registrationAmount).toFixed(2))}</strong><br/>
              Payment Status: <strong>${escapeHtml(verifiedReg.paymentStatus || 'Payment Successful')}</strong><br/>
              Registration Status: <strong>${escapeHtml(regStatus)}</strong><br/>
              <span style="display:inline-block;margin-top:6px;">${escapeHtml(statusGuidance)}</span>
              <br/><button type="button" class="btn-indigo-full" style="margin-top:12px;" onclick="window.location.href='/'">Back to Home</button>`
            );

            await loadEvents();
          } catch (_error) {
            showFeedback('error', 'Payment response could not be verified. Please check your registration status before retrying.');
          } finally {
            updateSelectedEventUI();
            submitBtn.disabled = false;
          }
        },
        modal: {
          ondismiss: async () => {
            await reportPaymentFailure(reg.id, 'Payment popup closed by the participant');
            showFeedback('error', 'Payment cancelled. Your registration is pending and you can retry payment.');
            submitBtn.disabled = false;
            updateSelectedEventUI();
          }
        }
      });

      checkout.on('payment.failed', async (response) => {
        await reportPaymentFailure(
          reg.id,
          response?.error?.description || 'Razorpay payment failed'
        );
        showFeedback('error', 'Payment failed. Your registration was not confirmed. Please retry.');
        submitBtn.disabled = false;
        updateSelectedEventUI();
      });
      checkout.open();
    } catch (err) {
      console.error('Registration/payment flow error:', err);
      showFeedback(
        'error',
        escapeHtml(err.message || 'Could not connect to the server. Please try again.')
      );
    } finally {
      submitBtn.disabled = false;
      updateSelectedEventUI();
    }
  });

  if (statusLookupForm && statusLookupResult) {
    statusLookupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = document.getElementById('lookupQueryInput').value.trim();
      const contact = document.getElementById('lookupContactInput').value.trim();
      if (!query) return;

      statusLookupResult.style.display = 'block';
      statusLookupResult.innerHTML = 'Checking status...';
      try {
        const params = new URLSearchParams({ query });
        if (contact) params.set('contact', contact);
        const res = await fetch(`/api/registrations/lookup?${params.toString()}`, {
          cache: 'no-store'
        });
        const data = await res.json();
        if (!res.ok) {
          statusLookupResult.className = 'status-lookup-result is-error';
          statusLookupResult.textContent = data.error || 'Registration not found.';
          return;
        }
        statusLookupResult.className = 'status-lookup-result is-ok';
        statusLookupResult.innerHTML = `
          <div><strong>${escapeHtml(data.participantName)}</strong> (${escapeHtml(data.id)})</div>
          <div style="margin-top:4px;"><strong>Meetup:</strong> ${escapeHtml(data.eventName)}</div>
          <div><strong>Date &amp; Time:</strong> ${escapeHtml(data.eventDateTime)} · ${escapeHtml(data.eventVenue)}</div>
          <div><strong>Payment Status:</strong> ${escapeHtml(data.paymentStatus)}</div>
          <div><strong>Registration Status:</strong> ${escapeHtml(data.registrationStatus)}${
            data.waitingListPosition ? ` (Position #${escapeHtml(data.waitingListPosition)})` : ''
          }</div>
          ${
            data.confirmationId
              ? `<div style="margin-top:4px;color:#365314;"><strong>Confirmation ID:</strong> ${escapeHtml(data.confirmationId)}</div>`
              : ''
          }
          ${
            data.notificationMessage
              ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid #d9d6ea;">${escapeHtml(data.notificationMessage)}</div>`
              : ''
          }
        `;
      } catch (_err) {
        statusLookupResult.className = 'status-lookup-result is-error';
        statusLookupResult.textContent = 'Unable to check status right now.';
      }
    });
  }

  loadEvents();
})();
