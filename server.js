const express = require('express');
require('dotenv').config();
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Razorpay = require('razorpay');
const { optimizeAndSaveImage, safeDeleteFile } = require('./lib/imageOptimizer');
const { buildParticipantsPdfBuffer } = require('./lib/pdfGenerator');

const app = express();
const PORT = process.env.PORT || 3000;
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';
const DEFAULT_REGISTRATION_AMOUNT_INR = Number(process.env.REGISTRATION_AMOUNT_INR || 499);

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const SECRET_PATH = path.join(DATA_DIR, '.session-secret');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const GALLERY_UPLOADS_DIR = path.join(__dirname, 'gallery_uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const VIEWS_DIR = path.join(__dirname, 'views');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(GALLERY_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(VIEWS_DIR, { recursive: true });

function loadSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (fs.existsSync(SECRET_PATH)) {
    const existing = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_PATH, generated, 'utf8');
  return generated;
}

// Serializes all database read-modify-write transactions to prevent race conditions / overbooking
let dbLockChain = Promise.resolve();
function withDbLock(fn) {
  const next = dbLockChain.then(() => fn());
  dbLockChain = next.catch(() => {});
  return next;
}

const PAYMENT_STATUS = {
  PENDING: 'Payment Pending',
  SUCCESS: 'Payment Successful',
  FAILED: 'Payment Failed',
  NOT_REQUIRED: 'No Payment Required',
  REFUND_PENDING: 'Refund Pending',
  REFUNDED: 'Refunded'
};

const REG_STATUS = {
  PAYMENT_PENDING: 'Payment Pending',
  PAYMENT_SUCCESSFUL: 'Payment Successful',
  ADMIN_REVIEW: 'Admin Review',
  WAITING_LIST: 'Waiting List',
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected'
};

const DEFAULT_SESSION_TEMPLATES = [
  {
    sessionNumber: 1,
    sessionLabel: 'Meetup 1 – Morning Session',
    format: 'Hello Strangers',
    name: 'Meetup 1 – Morning Session',
    date: 'Upcoming Sunday',
    timings: '9:00 AM – 11:30 AM',
    venue: 'Madurai',
    description: 'Morning ice-breaker meetup to meet new people and build genuine connections.',
    maleSlotsTotal: 15,
    femaleSlotsTotal: 15,
    isFeatured: true
  },
  {
    sessionNumber: 2,
    sessionLabel: 'Meetup 2 – Afternoon Session',
    format: 'Cinepile Strangers',
    name: 'Meetup 2 – Afternoon Session',
    date: 'Upcoming Sunday',
    timings: '2:00 PM – 4:30 PM',
    venue: 'Madurai',
    description: 'Afternoon interactive meetup with curated conversations, cinema talks, and group games.',
    maleSlotsTotal: 15,
    femaleSlotsTotal: 15,
    isFeatured: false
  },
  {
    sessionNumber: 3,
    sessionLabel: 'Meetup 3 – Evening Session',
    format: 'Social & Turf Meetups',
    name: 'Meetup 3 – Evening Session',
    date: 'Upcoming Sunday',
    timings: '6:00 PM – 8:30 PM',
    venue: 'Madurai',
    description: 'Evening social meetup with high-energy activities and team games.',
    maleSlotsTotal: 15,
    femaleSlotsTotal: 15,
    isFeatured: false
  }
];

const SESSION_SECRET = loadSessionSecret();
const DEFAULT_ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

// Simple in-memory rate limiter for login attempts
const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (now - entry.firstAttempt > LOGIN_WINDOW_MS) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    const retryAfterSec = Math.ceil((LOGIN_WINDOW_MS - (now - entry.firstAttempt)) / 1000);
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAttempt > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, firstAttempt: now });
  } else {
    entry.count += 1;
  }
}

function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  const hashBuf = Buffer.from(hash, 'hex');
  const expBuf = Buffer.from(expectedHash, 'hex');
  if (hashBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(hashBuf, expBuf);
}

function timingSafeEqualString(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

const DEFAULT_STORIES = [
  {
    id: 'story-1',
    category: 'HELLO STRANGERS',
    name: '[NAME 1]',
    occupation: '[OCCUPATION]',
    quote: '[One-line quote from their video review]',
    duration: '0:30',
    thumbnail: 'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE'
  },
  {
    id: 'story-2',
    category: 'CINEPILE STRANGERS',
    name: '[NAME 2]',
    occupation: '[OCCUPATION]',
    quote: '[One-line quote from their video review]',
    duration: '0:30',
    thumbnail: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
    videoUrl: 'https://youtu.be/aqz-KE-bpKQ'
  },
  {
    id: 'story-3',
    category: 'SOCIAL & TURF',
    name: '[NAME 3]',
    occupation: '[OCCUPATION]',
    quote: '[One-line quote from their video review]',
    duration: '0:30',
    thumbnail: 'https://i.ytimg.com/vi/YE7VzlLtp-4/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/watch?v=YE7VzlLtp-4'
  },
  {
    id: 'story-4',
    category: 'HELLO STRANGERS',
    name: '[NAME 4]',
    occupation: '[OCCUPATION]',
    quote: '[One-line quote from their video review]',
    duration: '0:45',
    thumbnail: 'https://i.ytimg.com/vi/eRsGyueVLvQ/hqdefault.jpg',
    videoUrl: 'https://youtu.be/eRsGyueVLvQ'
  },
  {
    id: 'story-5',
    category: 'CINEPILE STRANGERS',
    name: '[NAME 5]',
    occupation: '[OCCUPATION]',
    quote: '[One-line quote from their video review]',
    duration: '0:38',
    thumbnail: 'https://i.ytimg.com/vi/R6MlUcmOul8/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/watch?v=R6MlUcmOul8'
  },
  {
    id: 'story-6',
    category: 'SOCIAL & TURF',
    name: '[NAME 6]',
    occupation: '[OCCUPATION]',
    quote: '[One-line quote from their video review]',
    duration: '0:52',
    thumbnail: 'https://i.ytimg.com/vi/Y-rmzh0PI3c/hqdefault.jpg',
    videoUrl: 'https://youtu.be/Y-rmzh0PI3c'
  }
];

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
  return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
}

function formatEventDateTime(date, timings, fallback) {
  const d = String(date || '').trim();
  const t = String(timings || '').trim();
  if (d && t) return `${d} · ${t}`;
  if (d) return d;
  if (t) return t;
  return String(fallback || '').trim();
}

function createInitialDb() {
  const adminCreds = hashPassword(DEFAULT_ADMIN_PASSWORD);
  const now = new Date().toISOString();
  const initialCycleId = 'cycle-1';
  return {
    admin: {
      username: DEFAULT_ADMIN_USERNAME,
      displayName: 'KonvoKrew Admin',
      salt: adminCreds.salt,
      passwordHash: adminCreds.hash
    },
    sitePhotos: {
      heroPhoto: ''
    },
    activeCycleId: initialCycleId,
    cycles: [
      {
        id: initialCycleId,
        name: 'Event Cycle 1 · Madurai',
        status: 'active',
        createdAt: now,
        completedAt: null
      }
    ],
    archivedMeetups: [],
    upcomingEvents: DEFAULT_SESSION_TEMPLATES.map((tpl, idx) => ({
      id: `evt-${initialCycleId}-m${idx + 1}`,
      cycleId: initialCycleId,
      sessionNumber: tpl.sessionNumber,
      sessionLabel: tpl.sessionLabel,
      format: tpl.format,
      name: tpl.name,
      date: tpl.date,
      timings: tpl.timings,
      dateTime: formatEventDateTime(tpl.date, tpl.timings),
      venue: tpl.venue,
      description: tpl.description,
      maleSlotsTotal: 15,
      femaleSlotsTotal: 15,
      registrationAmount: DEFAULT_REGISTRATION_AMOUNT_INR,
      isFeatured: tpl.isFeatured,
      createdAt: now
    })),
    pastEvents: [
      {
        id: 'past-1',
        category: 'Hello Strangers',
        name: '[EVENT NAME]',
        date: '[DATE]',
        venue: '[VENUE, MADURAI]',
        linkedEventId: '',
        strangersMet: '[X]',
        placeholderText: '[ Photo: Hello Strangers ]',
        photo: '',
        photos: [],
        published: true,
        createdAt: new Date().toISOString()
      },
      {
        id: 'past-2',
        category: 'Cinepile Strangers',
        name: '[EVENT NAME]',
        date: '[DATE]',
        venue: '[VENUE, MADURAI]',
        linkedEventId: '',
        strangersMet: '[X]',
        placeholderText: '[ Photo: Cinepile Strangers ]',
        photo: '',
        photos: [],
        published: true,
        createdAt: new Date().toISOString()
      },
      {
        id: 'past-3',
        category: 'Social & Turf Meetups',
        name: '[EVENT NAME]',
        date: '[DATE]',
        venue: '[VENUE, MADURAI]',
        linkedEventId: '',
        strangersMet: '[X]',
        placeholderText: '[ Photo: Social & Turf Meetup ]',
        photo: '',
        photos: [],
        published: true,
        createdAt: new Date().toISOString()
      }
    ],
    stories: DEFAULT_STORIES.map((s) => ({ ...s })),
    board: [
      {
        id: 'board-1',
        role: 'FOUNDER',
        name: 'Vishal [SURNAME]',
        occupation: '[OCCUPATION]',
        phone: '[PHONE NUMBER]',
        email: '[EMAIL ADDRESS]',
        placeholderText: '[ Photo: Founder ]',
        photo: ''
      },
      {
        id: 'board-2',
        role: 'FOUNDER',
        name: 'Sri Harini [SURNAME]',
        occupation: '[OCCUPATION]',
        phone: '[PHONE NUMBER]',
        email: '[EMAIL ADDRESS]',
        placeholderText: '[ Photo: Founder ]',
        photo: ''
      },
      {
        id: 'board-3',
        role: 'BOARD MEMBER',
        name: '[FULL NAME]',
        occupation: '[OCCUPATION]',
        phone: '[PHONE NUMBER]',
        email: '[EMAIL ADDRESS]',
        placeholderText: '[ Photo: Board member ]',
        photo: ''
      }
    ],
    registrations: []
  };
}

function normalizeCategory(cat) {
  const val = String(cat || '').trim().toLowerCase();
  if (val.includes('cinepile')) return 'Cinepile Strangers';
  if (val.includes('turf') || val.includes('social')) return 'Social & Turf Meetups';
  if (val.includes('hello')) return 'Hello Strangers';
  return cat ? String(cat).trim() : 'Hello Strangers';
}

function normalizePaymentStatus(raw, regStatusLegacy) {
  const val = String(raw || '').trim();
  if (Object.values(PAYMENT_STATUS).includes(val)) return val;
  if (val.toUpperCase() === 'SUCCESS' || val.toUpperCase() === 'PAID') return PAYMENT_STATUS.SUCCESS;
  if (val.toUpperCase() === 'FAILED') return PAYMENT_STATUS.FAILED;
  if (val.toUpperCase() === 'REFUNDED') return PAYMENT_STATUS.REFUNDED;
  if (regStatusLegacy === 'CONFIRMED' || regStatusLegacy === 'confirmed') return PAYMENT_STATUS.SUCCESS;
  return PAYMENT_STATUS.PENDING;
}

function normalizeRegistrationStatus(raw, legacyStatus, paymentStatus) {
  const val = String(raw || '').trim();
  if (Object.values(REG_STATUS).includes(val)) return val;
  if (val === 'CONFIRMED' || legacyStatus === 'confirmed' || legacyStatus === 'checked-in') {
    return REG_STATUS.CONFIRMED;
  }
  if (val === 'ADMIN_REVIEW') return REG_STATUS.ADMIN_REVIEW;
  if (val === 'WAITING_LIST') return REG_STATUS.WAITING_LIST;
  if (legacyStatus === 'cancelled') return REG_STATUS.CANCELLED;
  if (val === 'PAYMENT_FAILED' || paymentStatus === PAYMENT_STATUS.FAILED) return REG_STATUS.PAYMENT_PENDING;
  return REG_STATUS.PAYMENT_PENDING;
}

function normalizeDb(db) {
  let dirty = false;
  const now = new Date().toISOString();
  if (!db.admin) {
    const creds = hashPassword(DEFAULT_ADMIN_PASSWORD);
    db.admin = {
      username: DEFAULT_ADMIN_USERNAME,
      displayName: 'KonvoKrew Admin',
      salt: creds.salt,
      passwordHash: creds.hash
    };
    dirty = true;
  } else {
    if (!db.admin.username) {
      db.admin.username = DEFAULT_ADMIN_USERNAME;
      dirty = true;
    }
    if (!db.admin.displayName) {
      db.admin.displayName = 'KonvoKrew Admin';
      dirty = true;
    }
  }

  if (!Array.isArray(db.cycles) || db.cycles.length === 0) {
    const cycleId = 'cycle-1';
    db.cycles = [
      {
        id: cycleId,
        name: 'Event Cycle 1 · Madurai',
        status: 'active',
        createdAt: now,
        completedAt: null
      }
    ];
    db.activeCycleId = cycleId;
    dirty = true;
  }
  if (!db.activeCycleId || !db.cycles.some((c) => c.id === db.activeCycleId)) {
    const active = db.cycles.find((c) => c.status === 'active') || db.cycles[db.cycles.length - 1];
    db.activeCycleId = active.id;
    dirty = true;
  }
  if (!Array.isArray(db.archivedMeetups)) {
    db.archivedMeetups = [];
    dirty = true;
  }

  if (!Array.isArray(db.upcomingEvents)) {
    db.upcomingEvents = [];
    dirty = true;
  }
  if (!Array.isArray(db.pastEvents)) {
    db.pastEvents = [];
    dirty = true;
  }
  if (!Array.isArray(db.registrations)) {
    db.registrations = [];
    dirty = true;
  }

  // Ensure 3 meetup sessions exist for the active cycle with 15 Male + 15 Female slots each
  const activeCycle = db.cycles.find((c) => c.id === db.activeCycleId);
  const migratedEvents = db.upcomingEvents.map((event, idx) => {
    const updated = { ...event };
    const tpl = DEFAULT_SESSION_TEMPLATES[idx] || DEFAULT_SESSION_TEMPLATES[0];
    if (!updated.cycleId) {
      updated.cycleId = db.activeCycleId;
      dirty = true;
    }
    if (!updated.sessionNumber) {
      updated.sessionNumber = idx + 1;
      dirty = true;
    }
    if (!updated.sessionLabel) {
      updated.sessionLabel = tpl.sessionLabel;
      dirty = true;
    }
    if (updated.date === undefined) {
      updated.date = updated.dateTime || tpl.date;
      dirty = true;
    }
    if (updated.timings === undefined) {
      updated.timings = tpl.timings;
      dirty = true;
    }
    if (updated.description === undefined) {
      updated.description = tpl.description;
      dirty = true;
    }
    if (!updated.dateTime) {
      updated.dateTime = formatEventDateTime(updated.date, updated.timings);
      dirty = true;
    }
    if (!updated.capacityConfigured) {
      if (Number(updated.maleSlotsTotal) !== 15) {
        updated.maleSlotsTotal = 15;
      }
      if (Number(updated.femaleSlotsTotal) !== 15) {
        updated.femaleSlotsTotal = 15;
      }
      updated.capacityConfigured = true;
      dirty = true;
    }
    const amount = Number(updated.registrationAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      updated.registrationAmount = DEFAULT_REGISTRATION_AMOUNT_INR;
      dirty = true;
    }
    return updated;
  });

  // Pad to 3 sessions if fewer than 3 exist in active cycle
  const activeCycleEvents = migratedEvents.filter((e) => e.cycleId === db.activeCycleId);
  for (let s = 1; s <= 3; s++) {
    if (!activeCycleEvents.some((e) => Number(e.sessionNumber) === s)) {
      const tpl = DEFAULT_SESSION_TEMPLATES[s - 1];
      const created = {
        id: `evt-${db.activeCycleId}-m${s}`,
        cycleId: db.activeCycleId,
        sessionNumber: tpl.sessionNumber,
        sessionLabel: tpl.sessionLabel,
        format: tpl.format,
        name: tpl.name,
        date: tpl.date,
        timings: tpl.timings,
        dateTime: formatEventDateTime(tpl.date, tpl.timings),
        venue: tpl.venue,
        description: tpl.description,
        maleSlotsTotal: 15,
        femaleSlotsTotal: 15,
        capacityConfigured: true,
        registrationAmount: DEFAULT_REGISTRATION_AMOUNT_INR,
        isFeatured: s === 1 && !activeCycleEvents.some((e) => e.isFeatured),
        createdAt: now
      };
      migratedEvents.push(created);
      activeCycleEvents.push(created);
      dirty = true;
    }
  }
  db.upcomingEvents = migratedEvents;

  const allMeetups = [...db.upcomingEvents, ...db.archivedMeetups];
  db.registrations = db.registrations.map((registration) => {
    const updated = { ...registration };
    const matchedEvent = allMeetups.find((item) => item.id === updated.eventId);
    if (!updated.cycleId) {
      updated.cycleId = matchedEvent?.cycleId || db.activeCycleId;
      dirty = true;
    }
    if (!updated.cycleName) {
      const cyc = db.cycles.find((c) => c.id === updated.cycleId);
      updated.cycleName = cyc?.name || activeCycle?.name || 'Event Cycle 1';
      dirty = true;
    }
    if (!updated.sessionNumber && matchedEvent?.sessionNumber) {
      updated.sessionNumber = matchedEvent.sessionNumber;
      dirty = true;
    }
    if (!updated.sessionLabel && matchedEvent?.sessionLabel) {
      updated.sessionLabel = matchedEvent.sessionLabel;
      dirty = true;
    }
    const nextPaymentStatus = normalizePaymentStatus(updated.paymentStatus, updated.registrationStatus);
    if (updated.paymentStatus !== nextPaymentStatus) {
      updated.paymentStatus = nextPaymentStatus;
      dirty = true;
    }
    const nextRegStatus = normalizeRegistrationStatus(
      updated.registrationStatus,
      updated.status,
      updated.paymentStatus
    );
    if (updated.registrationStatus !== nextRegStatus) {
      updated.registrationStatus = nextRegStatus;
      dirty = true;
    }
    if (!updated.address && updated.location) {
      updated.address = updated.location;
      dirty = true;
    }
    if (!updated.location && updated.address) {
      updated.location = updated.address;
      dirty = true;
    }
    if (!updated.registrationAmount) {
      updated.registrationAmount = matchedEvent?.registrationAmount || DEFAULT_REGISTRATION_AMOUNT_INR;
      dirty = true;
    }
    if (!Array.isArray(updated.approvalHistory)) {
      updated.approvalHistory = [];
      dirty = true;
    }
    if (!Array.isArray(updated.notifications)) {
      updated.notifications = [];
      dirty = true;
    }
    if (updated.peopleCount !== 1) {
      updated.peopleCount = 1;
      dirty = true;
    }
    if (!updated.updatedAt) {
      updated.updatedAt = updated.createdAt || now;
      dirty = true;
    }
    return updated;
  });

  if (!Array.isArray(db.stories)) {
    db.stories = DEFAULT_STORIES.map((s) => ({ ...s }));
    dirty = true;
  } else if (db.stories.length < 6) {
    for (const def of DEFAULT_STORIES) {
      if (db.stories.length >= 6) break;
      if (!db.stories.some((s) => s.id === def.id)) {
        db.stories.push({ ...def });
        dirty = true;
      }
    }
  }

  db.pastEvents = db.pastEvents.map((item) => {
    const updated = { ...item };
    if (updated.published === undefined) {
      updated.published = true;
      dirty = true;
    }
    if (!Array.isArray(updated.photos)) {
      updated.photos = updated.photo
        ? [
            {
              id: 'ph-' + crypto.randomBytes(4).toString('hex'),
              url: updated.photo,
              caption: '',
              createdAt: updated.createdAt || new Date().toISOString()
            }
          ]
        : [];
      dirty = true;
    }
    if (updated.linkedEventId === undefined) {
      updated.linkedEventId = '';
      dirty = true;
    }
    return updated;
  });

  return { db, dirty };
}

function readDb() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = createInitialDb();
    writeDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  const { db, dirty } = normalizeDb(parsed);
  if (dirty) {
    writeDb(db);
  }
  return db;
}

function writeDb(db) {
  const tempPath = DB_PATH + '.tmp';
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_PATH);
}

function getActiveCycle(db) {
  return (
    (db.cycles || []).find((c) => c.id === db.activeCycleId) ||
    (db.cycles || []).find((c) => c.status === 'active') ||
    null
  );
}

function isConfirmedSeat(r) {
  return r && r.registrationStatus === REG_STATUS.CONFIRMED;
}

function getConfirmedCount(db, cycleId, eventId, gender) {
  return db.registrations.filter(
    (r) =>
      r.cycleId === cycleId &&
      r.eventId === eventId &&
      r.gender === gender &&
      isConfirmedSeat(r)
  ).length;
}

function computeEventsWithSlots(db, cycleId = db.activeCycleId) {
  const events = db.upcomingEvents
    .filter((evt) => !cycleId || evt.cycleId === cycleId)
    .slice()
    .sort((a, b) => Number(a.sessionNumber || 0) - Number(b.sessionNumber || 0));

  return events.map((evt) => {
    const evtRegs = db.registrations.filter(
      (r) => r.cycleId === evt.cycleId && r.eventId === evt.id
    );
    const confirmedRegs = evtRegs.filter((r) => isConfirmedSeat(r));
    const maleBooked = confirmedRegs.filter((r) => r.gender === 'Male').length;
    const femaleBooked = confirmedRegs.filter((r) => r.gender === 'Female').length;

    const maleTotal = Math.max(0, Number(evt.maleSlotsTotal ?? 15));
    const femaleTotal = Math.max(0, Number(evt.femaleSlotsTotal ?? 15));

    const maleSlotsLeft = Math.max(0, maleTotal - maleBooked);
    const femaleSlotsLeft = Math.max(0, femaleTotal - femaleBooked);

    const maleReviewCount = evtRegs.filter(
      (r) => r.gender === 'Male' && r.registrationStatus === REG_STATUS.ADMIN_REVIEW
    ).length;
    const femaleReviewCount = evtRegs.filter(
      (r) => r.gender === 'Female' && r.registrationStatus === REG_STATUS.ADMIN_REVIEW
    ).length;

    const maleWaitlistCount = evtRegs.filter(
      (r) => r.gender === 'Male' && r.registrationStatus === REG_STATUS.WAITING_LIST
    ).length;
    const femaleWaitlistCount = evtRegs.filter(
      (r) => r.gender === 'Female' && r.registrationStatus === REG_STATUS.WAITING_LIST
    ).length;

    const totalPaidCount = evtRegs.filter(
      (r) => r.paymentStatus === PAYMENT_STATUS.SUCCESS
    ).length;

    return {
      ...evt,
      dateTime: formatEventDateTime(evt.date, evt.timings, evt.dateTime),
      maleSlotsTotal: maleTotal,
      femaleSlotsTotal: femaleTotal,
      maleBooked,
      femaleBooked,
      totalRegistered: maleBooked + femaleBooked,
      totalBookings: confirmedRegs.length,
      maleSlotsLeft,
      femaleSlotsLeft,
      isMaleFull: maleSlotsLeft === 0,
      isFemaleFull: femaleSlotsLeft === 0,
      maleReviewCount,
      femaleReviewCount,
      maleWaitlistCount,
      femaleWaitlistCount,
      totalPaidCount
    };
  });
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const d = new Date(dateStr + 'T00:00:00');
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    }
  }
  return dateStr;
}

function enrichGallery(gallery, db) {
  const photos = Array.isArray(gallery.photos) ? gallery.photos : [];
  let registrationCount = null;

  if (gallery.linkedEventId) {
    const activeRegs = db.registrations.filter(
      (r) => r.eventId === gallery.linkedEventId && isConfirmedSeat(r)
    );
    registrationCount = activeRegs.length;
  }

  const displayCount =
    registrationCount !== null
      ? String(registrationCount)
      : String(gallery.strangersMet || '0');

  return {
    ...gallery,
    displayCategory: String(gallery.category || 'HELLO STRANGERS').toUpperCase(),
    displayDate: formatDisplayDate(gallery.date),
    photos,
    photo: photos[0]?.url || gallery.photo || '',
    photoCount: photos.length,
    registrationCount,
    strangersMet: displayCount
  };
}

// Cookie & auth helpers
function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

function signSessionToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getAdminSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const session = verifySessionToken(cookies.kk_admin);
  if (session && session.role === 'admin') {
    return session;
  }
  return null;
}

function isAdminAuthenticated(req) {
  return Boolean(getAdminSession(req));
}

function requireAdmin(req, res, next) {
  if (!isAdminAuthenticated(req)) {
    return res.status(401).json({ error: 'Unauthorized. Please log in as admin.' });
  }
  next();
}

// Multer storage for general uploads (videos/thumbnails/board)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
    const safeExt = ext || '.bin';
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
    cb(null, name);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/');
    if (!ok) {
      return cb(new Error('Only image and video files are allowed.'));
    }
    cb(null, true);
  }
});

// Memory storage for Sharp-optimized gallery photo uploads
const galleryImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 30 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed for gallery uploads.'));
    }
    cb(null, true);
  }
});

function getRazorpayClient() {
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) return null;
  return new Razorpay({
    key_id: RAZORPAY_KEY_ID,
    key_secret: RAZORPAY_KEY_SECRET
  });
}

function normalizeIndianMobile(rawMobile) {
  const digits = String(rawMobile || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits;
}

function isValidIndianMobile(rawMobile) {
  return /^[6-9]\d{9}$/.test(normalizeIndianMobile(rawMobile));
}

function generateConfirmationId(db) {
  for (let i = 0; i < 12; i++) {
    const candidate = 'KKC-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    if (!db.registrations.some((r) => r.confirmationId === candidate)) {
      return candidate;
    }
  }
  return 'KKC-' + Date.now().toString(36).toUpperCase();
}

function recomputeWaitingListPositions(db, cycleId, eventId, gender) {
  const waiting = db.registrations
    .filter(
      (r) =>
        r.cycleId === cycleId &&
        r.eventId === eventId &&
        r.gender === gender &&
        r.registrationStatus === REG_STATUS.WAITING_LIST
    )
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const posMap = new Map();
  waiting.forEach((r, idx) => posMap.set(r.id, idx + 1));

  db.registrations.forEach((r) => {
    if (r.cycleId === cycleId && r.eventId === eventId && r.gender === gender) {
      if (r.registrationStatus === REG_STATUS.WAITING_LIST) {
        r.waitingListPosition = posMap.get(r.id) || null;
      } else {
        r.waitingListPosition = null;
      }
    }
  });
}

function getEventById(db, eventId) {
  return (
    db.upcomingEvents.find((e) => e.id === eventId) ||
    (db.archivedMeetups || []).find((e) => e.id === eventId) ||
    null
  );
}

function getGenderLimit(event, gender) {
  if (!event) return 15;
  return gender === 'Male'
    ? Math.max(0, Number(event.maleSlotsTotal ?? 15))
    : Math.max(0, Number(event.femaleSlotsTotal ?? 15));
}

function processVerifiedPaymentInDb(db, registration, paymentId, orderId) {
  // Idempotent: do not overwrite if already processed past Payment Pending
  if (
    registration.paymentStatus === PAYMENT_STATUS.SUCCESS &&
    [REG_STATUS.ADMIN_REVIEW, REG_STATUS.WAITING_LIST, REG_STATUS.CONFIRMED].includes(
      registration.registrationStatus
    )
  ) {
    return registration;
  }

  const now = new Date().toISOString();
  const event = getEventById(db, registration.eventId);
  const limit = getGenderLimit(event, registration.gender);
  const confirmedCount = getConfirmedCount(
    db,
    registration.cycleId,
    registration.eventId,
    registration.gender
  );

  registration.paymentStatus = PAYMENT_STATUS.SUCCESS;
  registration.razorpayPaymentId = paymentId || registration.razorpayPaymentId || '';
  registration.razorpayOrderId = orderId || registration.razorpayOrderId || '';
  registration.paymentVerifiedAt = registration.paymentVerifiedAt || now;
  registration.paymentFailureReason = '';
  registration.updatedAt = now;

  if (confirmedCount < limit) {
    registration.registrationStatus = REG_STATUS.ADMIN_REVIEW;
    registration.status = 'admin-review';
    registration.waitingListPosition = null;
    const msg = `Payment successful (Payment ID: ${registration.razorpayPaymentId}). Your registration for ${registration.eventName} is now in Admin Review and awaiting confirmation.`;
    registration.notificationMessage = msg;
    registration.notifications.push({ type: 'payment_success_review', message: msg, sentAt: now });
  } else {
    registration.registrationStatus = REG_STATUS.WAITING_LIST;
    registration.status = 'waiting-list';
    recomputeWaitingListPositions(db, registration.cycleId, registration.eventId, registration.gender);
    const pos = registration.waitingListPosition || 1;
    const msg = `Payment successful (Payment ID: ${registration.razorpayPaymentId}). All ${limit} confirmed ${registration.gender} seats for ${registration.eventName} are currently occupied. You have been placed on the Waiting List at position #${pos}.`;
    registration.notificationMessage = msg;
    registration.notifications.push({ type: 'payment_success_waitlist', message: msg, sentAt: now });
  }

  registration.approvalHistory.push({
    action: 'payment_verified',
    by: 'system',
    at: now,
    status: registration.registrationStatus,
    note: `Verified Razorpay payment ${registration.razorpayPaymentId}`
  });

  writeDb(db);
  return registration;
}

function moveExcessAdminReviewToWaitlist(db, cycleId, eventId, gender) {
  const now = new Date().toISOString();
  const reviews = db.registrations
    .filter(
      (r) =>
        r.cycleId === cycleId &&
        r.eventId === eventId &&
        r.gender === gender &&
        r.registrationStatus === REG_STATUS.ADMIN_REVIEW
    )
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  if (reviews.length === 0) return;

  for (const r of reviews) {
    r.registrationStatus = REG_STATUS.WAITING_LIST;
    r.status = 'waiting-list';
    r.updatedAt = now;
    r.approvalHistory.push({
      action: 'moved_to_waitlist_capacity_full',
      by: 'system',
      at: now,
      status: REG_STATUS.WAITING_LIST,
      note: 'All confirmed seats filled; placed in waiting list in registration order'
    });
  }
  recomputeWaitingListPositions(db, cycleId, eventId, gender);
  for (const r of reviews) {
    const msg = `All confirmed ${r.gender} seats for ${r.eventName} are now full. Your paid registration has been placed on the Waiting List at position #${r.waitingListPosition}.`;
    r.notificationMessage = msg;
    r.notifications.push({ type: 'waitlisted', message: msg, sentAt: now });
  }
}

function confirmParticipantInDb(db, registration, adminUsername, actionLabel = 'admin_confirmed') {
  if (
    registration.paymentStatus !== PAYMENT_STATUS.SUCCESS &&
    registration.paymentStatus !== PAYMENT_STATUS.NOT_REQUIRED
  ) {
    throw Object.assign(new Error('Cannot confirm a participant with pending or failed payment.'), {
      statusCode: 400
    });
  }
  if (registration.registrationStatus === REG_STATUS.CONFIRMED) {
    return registration;
  }

  const event = getEventById(db, registration.eventId);
  const limit = getGenderLimit(event, registration.gender);
  const confirmedCount = getConfirmedCount(
    db,
    registration.cycleId,
    registration.eventId,
    registration.gender
  );
  if (confirmedCount >= limit) {
    throw Object.assign(
      new Error(
        `Slots Full: All ${limit} ${registration.gender} confirmed seats for ${registration.eventName} are already occupied.`
      ),
      { statusCode: 409 }
    );
  }

  const now = new Date().toISOString();
  registration.registrationStatus = REG_STATUS.CONFIRMED;
  registration.status = 'confirmed';
  registration.waitingListPosition = null;
  registration.confirmedAt = now;
  registration.confirmedBy = adminUsername || 'admin';
  registration.confirmationId = registration.confirmationId || generateConfirmationId(db);
  registration.updatedAt = now;

  const eventWhen = formatEventDateTime(
    event?.date || registration.eventDate,
    event?.timings || registration.eventTimings,
    registration.eventDateTime
  );
  const eventVenue = event?.venue || registration.eventVenue;

  const confirmMsg = `Registration Confirmed! Confirmation ID: ${registration.confirmationId} · Meetup: ${registration.eventName} · Date & Time: ${eventWhen} · Venue: ${eventVenue}.`;
  registration.notificationMessage = confirmMsg;
  registration.notifications.push({
    type: 'confirmation',
    message: confirmMsg,
    sentAt: now
  });
  registration.approvalHistory.push({
    action: actionLabel,
    by: adminUsername || 'admin',
    at: now,
    status: REG_STATUS.CONFIRMED,
    confirmationId: registration.confirmationId,
    note:
      actionLabel === 'promoted_from_waitlist'
        ? 'Promoted from waiting list (original payment preserved)'
        : 'Approved from admin review queue'
  });

  recomputeWaitingListPositions(db, registration.cycleId, registration.eventId, registration.gender);

  // If this confirmation fills the last seat, move remaining Admin Review candidates in same category to Waiting List
  if (confirmedCount + 1 >= limit) {
    moveExcessAdminReviewToWaitlist(db, registration.cycleId, registration.eventId, registration.gender);
  }

  writeDb(db);
  return registration;
}

app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '2mb' }), async (req, res) => {
  const signature = req.get('x-razorpay-signature') || '';
  if (!RAZORPAY_WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
  }
  const expected = crypto
    .createHmac('sha256', RAZORPAY_WEBHOOK_SECRET)
    .update(req.body)
    .digest('hex');
  if (!signature || !timingSafeEqualString(signature, expected)) {
    return res.status(400).json({ error: 'Invalid webhook signature.' });
  }

  let payload;
  try {
    payload = JSON.parse(req.body.toString('utf8'));
  } catch (_error) {
    return res.status(400).json({ error: 'Invalid webhook payload.' });
  }

  const event = payload.event;
  const paymentEntity =
    payload.payload?.payment?.entity ||
    payload.payload?.order?.entity ||
    null;
  const orderId = paymentEntity?.order_id || payload.payload?.order?.entity?.id || '';
  const paymentId = payload.payload?.payment?.entity?.id || '';

  if (event === 'payment.captured' || event === 'order.paid') {
    await withDbLock(async () => {
      const db = readDb();
      const registration = db.registrations.find((item) => item.razorpayOrderId === orderId);
      if (registration) {
        processVerifiedPaymentInDb(db, registration, paymentId, orderId);
      }
    });
  }
  return res.status(200).json({ received: true });
});

app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true }));

// Protect legacy admin.html URLs before static middleware
app.get('/admin.html', (_req, res) => {
  res.redirect('/admin');
});
app.get('/admin-login.html', (_req, res) => {
  res.redirect('/admin/login');
});

// Protected gallery media endpoint (enforces published visibility!)
app.get('/media/gallery/:galleryId/:filename', (req, res) => {
  const { galleryId, filename } = req.params;
  const safeName = path.basename(filename);
  const db = readDb();
  const gallery = db.pastEvents.find((g) => g.id === galleryId);
  if (!gallery) {
    return res.status(404).send('Not found');
  }

  const expectedUrl = `/media/gallery/${galleryId}/${safeName}`;
  const hasPhoto = (gallery.photos || []).some((p) => p.url === expectedUrl);
  if (!hasPhoto) {
    return res.status(404).send('Not found');
  }

  if (!gallery.published && !isAdminAuthenticated(req)) {
    return res.status(404).send('Not found');
  }

  const filePath = path.join(GALLERY_UPLOADS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Not found');
  }

  res.setHeader(
    'Cache-Control',
    gallery.published ? 'public, max-age=86400' : 'private, no-store'
  );
  return res.sendFile(filePath);
});

// Static assets
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(express.static(PUBLIC_DIR));

// Clean public page routes
app.get('/', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/register', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'register.html'));
});

app.get('/ticket', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'ticket.html'));
});

// Clean admin page routes
app.get('/admin/login', (req, res) => {
  if (isAdminAuthenticated(req)) {
    return res.redirect('/admin');
  }
  res.sendFile(path.join(VIEWS_DIR, 'admin-login.html'));
});

app.get('/admin', (req, res) => {
  if (!isAdminAuthenticated(req)) {
    return res.redirect('/admin/login');
  }
  res.sendFile(path.join(VIEWS_DIR, 'admin.html'));
});

app.get(/^\/admin\/.+/, (req, res) => {
  if (!isAdminAuthenticated(req)) {
    return res.redirect('/admin/login');
  }
  res.sendFile(path.join(VIEWS_DIR, 'admin.html'));
});

// Public Data API (ONLY active cycle & published galleries are visible!)
app.get('/api/public-data', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const db = readDb();
  const activeCycle = getActiveCycle(db);
  const publishedGalleries = db.pastEvents
    .filter((g) => g.published === true)
    .map((g) => {
      const enriched = enrichGallery(g, db);
      return {
        id: enriched.id,
        category: enriched.displayCategory,
        rawCategory: normalizeCategory(enriched.category),
        name: enriched.name,
        date: enriched.displayDate,
        rawDate: enriched.date,
        venue: enriched.venue,
        strangersMet: enriched.strangersMet,
        placeholderText: enriched.placeholderText || `[ Photo: ${enriched.name} ]`,
        photo: enriched.photo,
        photos: enriched.photos.map((p) => ({
          id: p.id,
          url: p.url,
          caption: p.caption || ''
        })),
        photoCount: enriched.photoCount
      };
    });

  res.json({
    sitePhotos: db.sitePhotos,
    activeCycle: activeCycle
      ? { id: activeCycle.id, name: activeCycle.name, status: activeCycle.status }
      : null,
    upcomingEvents: computeEventsWithSlots(db, db.activeCycleId),
    pastEvents: publishedGalleries,
    stories: db.stories,
    board: db.board
  });
});

// Public Registration API
app.post('/api/registrations', async (req, res) => {
  const {
    eventId,
    gender,
    peopleCount,
    name,
    dob,
    instagramId,
    email,
    whatsapp,
    address,
    location,
    occupation,
    agreed
  } = req.body || {};

  const fullAddress = String(address || location || '').trim();
  if (!eventId || !gender || !name || !dob || !email || !whatsapp || !fullAddress || !occupation) {
    return res.status(400).json({ error: 'Please fill in all required fields including residential address.' });
  }
  if (!agreed) {
    return res.status(400).json({ error: 'You must agree to the meetup rules and refund policy.' });
  }
  if (!isValidIndianMobile(whatsapp)) {
    return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
  }
  if (gender !== 'Male' && gender !== 'Female') {
    return res.status(400).json({ error: 'Please select a valid gender slot.' });
  }

  const count = Number(peopleCount || 1);
  if (count !== 1) {
    return res.status(400).json({ error: 'One participant can occupy only one seat per meetup.' });
  }

  const normalizedMobile = normalizeIndianMobile(whatsapp);

  try {
    const result = await withDbLock(async () => {
      const db = readDb();
      const activeCycle = getActiveCycle(db);
      const eventsWithSlots = computeEventsWithSlots(db, db.activeCycleId);
      const targetEvent = eventsWithSlots.find((e) => e.id === eventId);

      if (!targetEvent) {
        return { status: 404, body: { error: 'Selected meetup is not available in the active cycle.' } };
      }

      // A mobile number can register once per event cycle, regardless of meetup.
      // Registrations in earlier cycles do not prevent a new registration.
      const existingActive = db.registrations.find(
        (r) =>
          r.cycleId === targetEvent.cycleId &&
          normalizeIndianMobile(r.registeredMobileNumber || r.whatsapp) === normalizedMobile &&
          (r.paymentStatus === PAYMENT_STATUS.SUCCESS ||
            [REG_STATUS.ADMIN_REVIEW, REG_STATUS.WAITING_LIST, REG_STATUS.CONFIRMED].includes(
              r.registrationStatus
            ))
      );

      if (existingActive) {
        return {
          status: 409,
          body: {
            error: 'This mobile number is already registered for this event cycle.'
          }
        };
      }

      const available = gender === 'Male' ? targetEvent.maleSlotsLeft : targetEvent.femaleSlotsLeft;
      if (available <= 0) {
        return {
          status: 409,
          body: {
            error: `Slots Full: All ${gender.toLowerCase()} seats (${gender === 'Male' ? targetEvent.maleSlotsTotal : targetEvent.femaleSlotsTotal}) for ${targetEvent.name} are filled.`
          }
        };
      }

      const now = new Date().toISOString();
      const confirmationId = generateConfirmationId(db);
      const eventWhen = formatEventDateTime(
        targetEvent.date,
        targetEvent.timings,
        targetEvent.dateTime
      );
      const confirmMsg = `Registration Confirmed! Confirmation ID: ${confirmationId} · Meetup: ${targetEvent.name} · Date & Time: ${eventWhen} · Venue: ${targetEvent.venue}.`;

      const registration = {
        id: 'KK-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
        cycleId: targetEvent.cycleId,
        cycleName: activeCycle?.name || 'Event Cycle 1',
        sessionNumber: targetEvent.sessionNumber,
        sessionLabel: targetEvent.sessionLabel,
        eventId: targetEvent.id,
        eventName: targetEvent.name,
        eventDate: targetEvent.date || '',
        eventTimings: targetEvent.timings || '',
        eventDateTime: targetEvent.dateTime,
        eventVenue: targetEvent.venue,
        gender,
        peopleCount: 1,
        name: String(name).trim(),
        dob: String(dob).trim(),
        instagramId: String(instagramId || '').trim(),
        email: String(email).trim(),
        whatsapp: String(whatsapp).trim(),
        location: fullAddress,
        address: fullAddress,
        occupation: String(occupation).trim(),
        registeredMobileNumber: normalizedMobile,
        registrationAmount: Number(targetEvent.registrationAmount || DEFAULT_REGISTRATION_AMOUNT_INR),
        paymentStatus: PAYMENT_STATUS.NOT_REQUIRED,
        registrationStatus: REG_STATUS.CONFIRMED,
        waitingListPosition: null,
        confirmationId,
        confirmedAt: now,
        confirmedBy: 'auto',
        paymentVerifiedAt: '',
        razorpayOrderId: '',
        razorpayPaymentId: '',
        refundId: '',
        refundAmount: 0,
        refundStatus: '',
        refundedAt: '',
        refundReason: '',
        notificationMessage: confirmMsg,
        notifications: [{ type: 'confirmation', message: confirmMsg, sentAt: now }],
        approvalHistory: [
          {
            action: 'registration_confirmed',
            by: 'system',
            at: now,
            status: REG_STATUS.CONFIRMED,
            confirmationId,
            note: 'Confirmed directly without Razorpay payment'
          }
        ],
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      };
      db.registrations.unshift(registration);

      writeDb(db);
      const updatedEvents = computeEventsWithSlots(db, db.activeCycleId);
      const updatedEvent = updatedEvents.find((e) => e.id === eventId);
      return {
        status: 201,
        body: {
          success: true,
          paymentRequired: false,
          registration,
          event: updatedEvent
        }
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not process registration.' });
  }
});

app.post('/api/payments/create-order', async (req, res) => {
  const { registrationId } = req.body || {};
  if (!registrationId) {
    return res.status(400).json({ error: 'Registration ID is required.' });
  }
  const razorpay = getRazorpayClient();
  if (!razorpay) {
    return res.status(503).json({ error: 'Razorpay is not configured on the server.' });
  }

  const db = readDb();
  const registration = db.registrations.find((item) => item.id === registrationId);
  if (!registration) {
    return res.status(404).json({ error: 'Registration not found.' });
  }
  if (
    registration.paymentStatus === PAYMENT_STATUS.SUCCESS ||
    [REG_STATUS.ADMIN_REVIEW, REG_STATUS.WAITING_LIST, REG_STATUS.CONFIRMED].includes(
      registration.registrationStatus
    )
  ) {
    return res.json({
      success: true,
      registration,
      keyId: RAZORPAY_KEY_ID,
      alreadyPaid: true
    });
  }

  // Recheck gender seat availability before opening Razorpay Checkout
  const eventsWithSlots = computeEventsWithSlots(db, registration.cycleId);
  const targetEvent = eventsWithSlots.find((e) => e.id === registration.eventId);
  if (!targetEvent || registration.cycleId !== db.activeCycleId) {
    return res.status(409).json({ error: 'This meetup session is no longer open for registration.' });
  }
  const available =
    registration.gender === 'Male' ? targetEvent.maleSlotsLeft : targetEvent.femaleSlotsLeft;
  if (available <= 0) {
    return res.status(409).json({
      error: `Slots Full: No ${registration.gender.toLowerCase()} seats remaining for ${targetEvent.name}.`
    });
  }

  const amountPaise = Math.round(Number(registration.registrationAmount) * 100);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    return res.status(400).json({ error: 'Invalid registration amount.' });
  }

  try {
    if (registration.razorpayOrderId) {
      try {
        const existingOrder = await razorpay.orders.fetch(registration.razorpayOrderId);
        if (existingOrder.status === 'created') {
          if (Number(existingOrder.amount) !== amountPaise) {
            return res.status(409).json({ error: 'Registration amount changed. Please retry.' });
          }
          return res.json({
            success: true,
            keyId: RAZORPAY_KEY_ID,
            order: existingOrder,
            registration
          });
        }
      } catch (_error) {
        // Create a fresh order if the previous one no longer exists or is inaccessible.
      }
    }

    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: registration.id,
      notes: {
        registration_id: registration.id,
        cycle_id: registration.cycleId,
        event_id: registration.eventId,
        participant_name: registration.name,
        registered_mobile: registration.registeredMobileNumber || registration.whatsapp
      }
    });

    const updatedReg = await withDbLock(async () => {
      const freshDb = readDb();
      const reg = freshDb.registrations.find((item) => item.id === registration.id);
      if (!reg) return null;
      reg.razorpayOrderId = order.id;
      reg.paymentStatus = PAYMENT_STATUS.PENDING;
      reg.registrationStatus = REG_STATUS.PAYMENT_PENDING;
      reg.status = 'pending';
      reg.updatedAt = new Date().toISOString();
      writeDb(freshDb);
      return reg;
    });

    return res.json({
      success: true,
      keyId: RAZORPAY_KEY_ID,
      order,
      registration: updatedReg || registration
    });
  } catch (error) {
    return res.status(502).json({ error: 'Could not create Razorpay order.', detail: error.message });
  }
});

app.post('/api/payments/verify', async (req, res) => {
  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    registration_id
  } = req.body || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !registration_id) {
    return res.status(400).json({ error: 'Incomplete payment verification details.' });
  }
  if (!RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ error: 'Razorpay secret is not configured on the server.' });
  }

  const dbSnapshot = readDb();
  const registrationSnapshot = dbSnapshot.registrations.find((item) => item.id === registration_id);
  if (!registrationSnapshot) {
    return res.status(404).json({ error: 'Registration not found.' });
  }
  if (registrationSnapshot.razorpayOrderId !== razorpay_order_id) {
    return res.status(400).json({ error: 'Payment does not belong to this registration.' });
  }
  if (
    registrationSnapshot.paymentStatus === PAYMENT_STATUS.SUCCESS &&
    [REG_STATUS.ADMIN_REVIEW, REG_STATUS.WAITING_LIST, REG_STATUS.CONFIRMED].includes(
      registrationSnapshot.registrationStatus
    )
  ) {
    return res.json({
      success: true,
      verified: true,
      registration: registrationSnapshot
    });
  }

  const expectedSignature = crypto
    .createHmac('sha256', RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (!timingSafeEqualString(expectedSignature, razorpay_signature)) {
    await withDbLock(async () => {
      const freshDb = readDb();
      const reg = freshDb.registrations.find((item) => item.id === registration_id);
      if (reg && reg.paymentStatus !== PAYMENT_STATUS.SUCCESS) {
        reg.paymentStatus = PAYMENT_STATUS.FAILED;
        reg.registrationStatus = REG_STATUS.PAYMENT_PENDING;
        reg.status = 'payment-failed';
        reg.paymentFailureReason = 'Signature verification failed';
        reg.updatedAt = new Date().toISOString();
        writeDb(freshDb);
      }
    });
    return res.status(400).json({ error: 'Payment signature verification failed.' });
  }

  const razorpay = getRazorpayClient();
  if (!razorpay) {
    return res.status(503).json({ error: 'Razorpay is not configured on the server.' });
  }

  try {
    const [order, payment] = await Promise.all([
      razorpay.orders.fetch(razorpay_order_id),
      razorpay.payments.fetch(razorpay_payment_id)
    ]);
    const expectedAmount = Math.round(Number(registrationSnapshot.registrationAmount) * 100);
    if (
      payment.order_id !== razorpay_order_id ||
      (payment.status !== 'captured' && order.status !== 'paid') ||
      Number(payment.amount) !== expectedAmount ||
      Number(order.amount) !== expectedAmount ||
      order.receipt !== registrationSnapshot.id
    ) {
      return res.status(400).json({ error: 'Payment amount or status could not be verified.' });
    }

    const updatedRegistration = await withDbLock(async () => {
      const freshDb = readDb();
      const reg = freshDb.registrations.find((item) => item.id === registration_id);
      if (!reg) return null;
      return processVerifiedPaymentInDb(freshDb, reg, razorpay_payment_id, razorpay_order_id);
    });

    const freshAfter = readDb();
    const updatedEvent = computeEventsWithSlots(freshAfter, freshAfter.activeCycleId).find(
      (e) => e.id === updatedRegistration?.eventId
    );

    return res.json({
      success: true,
      verified: true,
      registration: updatedRegistration,
      event: updatedEvent
    });
  } catch (error) {
    return res.status(502).json({ error: 'Could not verify payment with Razorpay.', detail: error.message });
  }
});

app.post('/api/payments/payment-failed', async (req, res) => {
  const { registrationId, reason } = req.body || {};
  if (!registrationId) {
    return res.status(400).json({ error: 'Registration ID is required.' });
  }

  const result = await withDbLock(async () => {
    const db = readDb();
    const registration = db.registrations.find((item) => item.id === registrationId);
    if (!registration) return null;
    if (registration.paymentStatus !== PAYMENT_STATUS.SUCCESS) {
      const cancellation = /cancel|closed|dismiss/i.test(String(reason || ''));
      registration.paymentStatus = cancellation ? PAYMENT_STATUS.PENDING : PAYMENT_STATUS.FAILED;
      registration.registrationStatus = REG_STATUS.PAYMENT_PENDING;
      registration.status = cancellation ? 'pending' : 'payment-failed';
      registration.paymentFailureReason = String(reason || 'Payment failed or was cancelled').slice(0, 500);
      registration.updatedAt = new Date().toISOString();
      writeDb(db);
    }
    return registration;
  });

  if (!result) {
    return res.status(404).json({ error: 'Registration not found.' });
  }
  return res.json({ success: true, registration: result });
});

app.get('/api/registrations/:id/payment-status', (req, res) => {
  const db = readDb();
  const registration = db.registrations.find(
    (item) => item.id === req.params.id || item.confirmationId === req.params.id
  );
  if (!registration) {
    return res.status(404).json({ error: 'Registration not found.' });
  }
  return res.json({
    id: registration.id,
    confirmationId: registration.confirmationId || '',
    participantName: registration.name,
    cycleName: registration.cycleName || '',
    eventName: registration.eventName,
    eventDate: registration.eventDate || '',
    eventTimings: registration.eventTimings || '',
    eventDateTime: registration.eventDateTime,
    eventVenue: registration.eventVenue,
    gender: registration.gender,
    registrationAmount: registration.registrationAmount,
    paymentStatus: registration.paymentStatus,
    registrationStatus: registration.registrationStatus,
    waitingListPosition: registration.waitingListPosition || null,
    notificationMessage: registration.notificationMessage || '',
    razorpayOrderId: registration.razorpayOrderId,
    razorpayPaymentId: registration.razorpayPaymentId,
    paymentVerifiedAt: registration.paymentVerifiedAt,
    confirmedAt: registration.confirmedAt || ''
  });
});

app.get('/api/registrations/lookup', (req, res) => {
  const { query, contact } = req.query || {};
  const q = String(query || '').trim().toUpperCase();
  const contactRaw = String(contact || '').trim().toLowerCase();
  const contactMobile = normalizeIndianMobile(contactRaw);

  if (!q) {
    return res.status(400).json({ error: 'Please enter your Registration ID or Confirmation ID.' });
  }

  const db = readDb();
  const registration = db.registrations.find(
    (item) =>
      String(item.id || '').toUpperCase() === q ||
      String(item.confirmationId || '').toUpperCase() === q
  );

  if (!registration) {
    return res.status(404).json({ error: 'No registration found with that ID.' });
  }

  let participantVerified = false;
  if (contactRaw) {
    const emailMatch = String(registration.email || '').trim().toLowerCase() === contactRaw;
    const mobileMatch = contactMobile && registration.registeredMobileNumber === contactMobile;
    participantVerified = Boolean(emailMatch || mobileMatch);
    if (!participantVerified) {
      return res.status(403).json({ error: 'Contact details do not match this Registration ID.' });
    }
  }

  const response = {
    id: registration.id,
    confirmationId: registration.confirmationId || '',
    participantName: registration.name,
    cycleName: registration.cycleName || '',
    sessionLabel: registration.sessionLabel || '',
    eventName: registration.eventName,
    eventDate: registration.eventDate || '',
    eventTimings: registration.eventTimings || '',
    eventDateTime: registration.eventDateTime,
    eventVenue: registration.eventVenue,
    gender: registration.gender,
    registrationAmount: registration.registrationAmount,
    paymentStatus: registration.paymentStatus,
    registrationStatus: registration.registrationStatus,
    waitingListPosition: registration.waitingListPosition || null,
    notificationMessage: registration.notificationMessage || '',
    razorpayPaymentId: registration.razorpayPaymentId || '',
    confirmedAt: registration.confirmedAt || '',
    createdAt: registration.createdAt
  };

  // Ticket details are returned only after the participant proves ownership
  // with the email or mobile number. Current no-payment registrations are confirmed directly.
  if (
    participantVerified &&
    (registration.paymentStatus === PAYMENT_STATUS.SUCCESS ||
      (registration.paymentStatus === PAYMENT_STATUS.NOT_REQUIRED &&
        registration.registrationStatus === REG_STATUS.CONFIRMED))
  ) {
    response.ticket = {
      id: registration.confirmationId || registration.id,
      participantName: registration.name,
      eventName: registration.eventName,
      eventDateTime: registration.eventDateTime,
      eventVenue: registration.eventVenue,
      gender: registration.gender,
      paymentStatus: registration.paymentStatus,
      registrationStatus: registration.registrationStatus
    };
  }

  return res.json(response);
});

// Admin Auth API
app.get('/api/admin/me', (req, res) => {
  const session = getAdminSession(req);
  if (!session) {
    return res.json({ authenticated: false });
  }
  const db = readDb();
  res.json({
    authenticated: true,
    admin: {
      username: db.admin.username,
      displayName: db.admin.displayName || 'KonvoKrew Admin'
    }
  });
});

app.post('/api/admin/login', (req, res) => {
  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  const rate = checkLoginRateLimit(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      error: `Too many login attempts. Please wait ${rate.retryAfterSec} seconds and try again.`
    });
  }

  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Admin username and password are required.' });
  }

  const db = readDb();
  const expectedUsername = String(db.admin.username || DEFAULT_ADMIN_USERNAME).trim().toLowerCase();
  const providedUsername = String(username).trim().toLowerCase();

  const userOk = timingSafeEqualString(providedUsername, expectedUsername);
  const passOk = verifyPassword(String(password), db.admin.salt, db.admin.passwordHash);

  if (!userOk || !passOk) {
    recordFailedLogin(clientIp);
    return res.status(401).json({ error: 'Invalid admin username or password.' });
  }

  clearLoginAttempts(clientIp);

  const token = signSessionToken({
    role: 'admin',
    username: db.admin.username,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  });

  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  res.setHeader(
    'Set-Cookie',
    `kk_admin=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 24 * 3600}${
      isSecure ? '; Secure' : ''
    }`
  );
  res.json({
    success: true,
    admin: {
      username: db.admin.username,
      displayName: db.admin.displayName || 'KonvoKrew Admin'
    }
  });
});

app.post('/api/admin/logout', (_req, res) => {
  res.setHeader('Set-Cookie', 'kk_admin=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  res.json({ success: true });
});

app.post('/api/admin/change-password', requireAdmin, (req, res) => {
  const { currentPassword, newPassword, newUsername } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  const db = readDb();
  if (!verifyPassword(String(currentPassword), db.admin.salt, db.admin.passwordHash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  const nextCreds = hashPassword(String(newPassword));
  db.admin = {
    ...db.admin,
    username: newUsername ? String(newUsername).trim() : db.admin.username,
    salt: nextCreds.salt,
    passwordHash: nextCreds.hash
  };
  writeDb(db);
  res.json({ success: true, username: db.admin.username });
});

function filterRegistrations(regs, query = {}, defaultCycleId = null) {
  const { cycleId, eventId, sessionNumber, gender, status, registrationStatus, paymentStatus, search } =
    query;
  let list = regs.slice();

  const targetCycleId = cycleId === 'all' ? null : cycleId || defaultCycleId;
  if (targetCycleId) {
    list = list.filter((r) => r.cycleId === targetCycleId);
  }
  if (eventId && eventId !== 'all') {
    list = list.filter((r) => r.eventId === eventId);
  }
  if (sessionNumber && sessionNumber !== 'all') {
    list = list.filter((r) => String(r.sessionNumber) === String(sessionNumber));
  }
  if (gender && gender !== 'all') {
    list = list.filter((r) => r.gender === gender);
  }
  if (paymentStatus && paymentStatus !== 'all') {
    list = list.filter((r) => r.paymentStatus === paymentStatus);
  }

  const regFilter = registrationStatus || status;
  if (regFilter && regFilter !== 'all') {
    if (regFilter === 'Payment Successful') {
      list = list.filter((r) => r.paymentStatus === PAYMENT_STATUS.SUCCESS);
    } else if (regFilter === 'Pending Admin Approval' || regFilter === 'Admin Review') {
      list = list.filter((r) => r.registrationStatus === REG_STATUS.ADMIN_REVIEW);
    } else if (regFilter === 'confirmed') {
      list = list.filter((r) => r.registrationStatus === REG_STATUS.CONFIRMED);
    } else if (regFilter === 'checked-in') {
      list = list.filter((r) => r.status === 'checked-in');
    } else if (regFilter === 'cancelled') {
      list = list.filter(
        (r) => r.registrationStatus === REG_STATUS.CANCELLED || r.registrationStatus === REG_STATUS.REJECTED
      );
    } else {
      list = list.filter((r) => r.registrationStatus === regFilter || r.status === regFilter);
    }
  }

  if (search) {
    const q = String(search).trim().toLowerCase();
    list = list.filter((r) =>
      [
        r.id,
        r.confirmationId,
        r.name,
        r.email,
        r.whatsapp,
        r.registeredMobileNumber,
        r.instagramId,
        r.eventName,
        r.sessionLabel,
        r.address,
        r.location,
        r.occupation,
        r.razorpayPaymentId,
        r.cycleName
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }

  return list;
}

function buildCycleSummary(cycle, db) {
  const cycleRegs = db.registrations.filter((r) => r.cycleId === cycle.id);
  const meetups =
    cycle.id === db.activeCycleId
      ? computeEventsWithSlots(db, cycle.id)
      : (cycle.meetupsSnapshot && cycle.meetupsSnapshot.length > 0
          ? cycle.meetupsSnapshot
          : (db.archivedMeetups || []).filter((m) => m.cycleId === cycle.id));

  const paid = cycleRegs.filter((r) => r.paymentStatus === PAYMENT_STATUS.SUCCESS);
  const confirmed = cycleRegs.filter((r) => r.registrationStatus === REG_STATUS.CONFIRMED);
  const waitingList = cycleRegs.filter((r) => r.registrationStatus === REG_STATUS.WAITING_LIST);
  const adminReview = cycleRegs.filter((r) => r.registrationStatus === REG_STATUS.ADMIN_REVIEW);

  return {
    ...cycle,
    meetups: meetups.map((m) => ({
      id: m.id,
      sessionNumber: m.sessionNumber,
      sessionLabel: m.sessionLabel,
      name: m.name,
      date: m.date,
      timings: m.timings,
      dateTime: formatEventDateTime(m.date, m.timings, m.dateTime),
      venue: m.venue,
      description: m.description || '',
      registrationAmount: m.registrationAmount,
      maleSlotsTotal: m.maleSlotsTotal ?? 15,
      femaleSlotsTotal: m.femaleSlotsTotal ?? 15
    })),
    counts: {
      totalRegistrations: cycleRegs.length,
      totalPaid: paid.length,
      totalConfirmed: confirmed.length,
      totalWaitingList: waitingList.length,
      pendingAdminApprovals: adminReview.length,
      maleConfirmed: confirmed.filter((r) => r.gender === 'Male').length,
      femaleConfirmed: confirmed.filter((r) => r.gender === 'Female').length
    }
  };
}

// Admin Dashboard Data (scoped to active cycle for live operations, plus cycle list)
app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
  const db = readDb();
  const activeCycle = getActiveCycle(db);
  const upcomingEvents = computeEventsWithSlots(db, db.activeCycleId);
  const galleries = db.pastEvents.map((g) => enrichGallery(g, db));
  const activeCycleRegs = db.registrations.filter((r) => r.cycleId === db.activeCycleId);

  const paidRegs = activeCycleRegs.filter((r) => r.paymentStatus === PAYMENT_STATUS.SUCCESS);
  const confirmedRegs = activeCycleRegs.filter((r) => isConfirmedSeat(r));
  const waitingRegs = activeCycleRegs.filter(
    (r) => r.registrationStatus === REG_STATUS.WAITING_LIST
  );
  const reviewRegs = activeCycleRegs.filter(
    (r) => r.registrationStatus === REG_STATUS.ADMIN_REVIEW
  );

  // Male / Female counts among active registrations (Confirmed + Admin Review + Waiting List)
  const activeActiveRegs = activeCycleRegs.filter((r) =>
    [REG_STATUS.CONFIRMED, REG_STATUS.ADMIN_REVIEW, REG_STATUS.WAITING_LIST].includes(
      r.registrationStatus
    )
  );
  const maleParticipants = activeActiveRegs.filter((r) => r.gender === 'Male').length;
  const femaleParticipants = activeActiveRegs.filter((r) => r.gender === 'Female').length;
  const maleConfirmed = confirmedRegs.filter((r) => r.gender === 'Male').length;
  const femaleConfirmed = confirmedRegs.filter((r) => r.gender === 'Female').length;

  const cycles = (db.cycles || [])
    .slice()
    .reverse()
    .map((c) => buildCycleSummary(c, db));

  res.json({
    admin: {
      username: db.admin.username,
      displayName: db.admin.displayName || 'KonvoKrew Admin'
    },
    activeCycle: activeCycle ? buildCycleSummary(activeCycle, db) : null,
    cycles,
    stats: {
      totalEvents: upcomingEvents.length + galleries.filter((g) => g.published).length,
      upcomingEventsCount: upcomingEvents.length,
      pastEventsCount: galleries.filter((g) => g.published).length,
      totalGalleriesCount: galleries.length,
      totalBookings: activeCycleRegs.length,
      totalPaidParticipants: paidRegs.length,
      totalConfirmedParticipants: confirmedRegs.length,
      totalWaitingListParticipants: waitingRegs.length,
      pendingAdminApprovals: reviewRegs.length,
      totalParticipants: confirmedRegs.length,
      maleParticipants,
      femaleParticipants,
      maleConfirmed,
      femaleConfirmed,
      totalHistoricalRegistrations: db.registrations.length
    },
    registrations: activeCycleRegs,
    upcomingEvents,
    pastEvents: galleries,
    stories: db.stories,
    board: db.board,
    sitePhotos: db.sitePhotos
  });
});

// Admin Participants List API
app.get('/api/admin/participants', requireAdmin, (req, res) => {
  const db = readDb();
  const list = filterRegistrations(db.registrations, req.query || {}, db.activeCycleId);

  const confirmed = list.filter((r) => isConfirmedSeat(r));
  const summary = {
    totalBookings: list.length,
    totalPaid: list.filter((r) => r.paymentStatus === PAYMENT_STATUS.SUCCESS).length,
    totalConfirmed: confirmed.length,
    totalWaitingList: list.filter((r) => r.registrationStatus === REG_STATUS.WAITING_LIST).length,
    pendingAdminApprovals: list.filter((r) => r.registrationStatus === REG_STATUS.ADMIN_REVIEW).length,
    totalParticipants: confirmed.length,
    maleParticipants: confirmed.filter((r) => r.gender === 'Male').length,
    femaleParticipants: confirmed.filter((r) => r.gender === 'Female').length
  };

  res.json({ participants: list, summary });
});

// Admin Participants PDF Download (supports active cycle, specific historical cycle, all/confirmed/male/female/waitlist/individual meetup)
app.get('/api/admin/participants/pdf', requireAdmin, async (req, res, next) => {
  try {
    const { cycleId, eventId, gender, status, registrationStatus, reportTitle } = req.query || {};
    const db = readDb();
    const effectiveCycleId = cycleId === 'all' ? null : cycleId || db.activeCycleId;
    const isAllEvents = !eventId || eventId === 'all';

    let targetEvent = null;
    if (!isAllEvents) {
      targetEvent = getEventById(db, eventId);
    }

    const list = filterRegistrations(
      db.registrations,
      { cycleId: cycleId || db.activeCycleId, eventId, gender, status, registrationStatus },
      db.activeCycleId
    );

    if (!isAllEvents && !targetEvent) {
      if (list.length > 0) {
        targetEvent = {
          id: eventId,
          name: list[0].eventName,
          dateTime: list[0].eventDateTime,
          venue: list[0].eventVenue
        };
      } else {
        return res.status(404).json({ error: 'Selected meetup not found.' });
      }
    }

    const cycleObj = effectiveCycleId
      ? (db.cycles || []).find((c) => c.id === effectiveCycleId)
      : null;

    // Chronological order (oldest first)
    const ordered = list.slice().reverse();

    const pdfBuffer = await buildParticipantsPdfBuffer({
      event: targetEvent,
      cycle: cycleObj,
      registrations: ordered,
      isAllEvents,
      filterMeta: {
        gender: gender || 'all',
        status: registrationStatus || status || 'all',
        reportTitle: reportTitle || ''
      }
    });

    const slugParts = [];
    if (cycleObj) slugParts.push(cycleObj.name);
    slugParts.push(isAllEvents ? 'all-meetups' : targetEvent.name || 'meetup');
    if (gender && gender !== 'all') slugParts.push(gender);
    if (registrationStatus && registrationStatus !== 'all') slugParts.push(registrationStatus);
    else if (status && status !== 'all') slugParts.push(status);

    const slug = slugParts
      .join('-')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="konvokrew-${slug || 'participants'}.pdf"`
    );
    res.setHeader('Content-Length', pdfBuffer.length);
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

// Admin Registrations Management: Confirm, Promote from Waiting List, Move to Waitlist, Cancel/Release, Razorpay Refund
app.post('/api/admin/registrations/:id/confirm', requireAdmin, async (req, res) => {
  try {
    const admin = getAdminSession(req);
    const updated = await withDbLock(async () => {
      const db = readDb();
      const reg = db.registrations.find((r) => r.id === req.params.id);
      if (!reg) {
        throw Object.assign(new Error('Registration not found.'), { statusCode: 404 });
      }
      return confirmParticipantInDb(db, reg, admin?.username || 'admin', 'admin_confirmed');
    });
    return res.json({ success: true, registration: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/admin/registrations/:id/promote', requireAdmin, async (req, res) => {
  try {
    const admin = getAdminSession(req);
    const updated = await withDbLock(async () => {
      const db = readDb();
      const reg = db.registrations.find((r) => r.id === req.params.id);
      if (!reg) {
        throw Object.assign(new Error('Registration not found.'), { statusCode: 404 });
      }
      if (reg.registrationStatus !== REG_STATUS.WAITING_LIST) {
        throw Object.assign(
          new Error('Only participants currently on the Waiting List can be promoted here.'),
          { statusCode: 400 }
        );
      }
      // Preserves original payment record; does not charge again
      return confirmParticipantInDb(db, reg, admin?.username || 'admin', 'promoted_from_waitlist');
    });
    return res.json({ success: true, registration: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/admin/registrations/:id/waitlist', requireAdmin, async (req, res) => {
  try {
    const admin = getAdminSession(req);
    const updated = await withDbLock(async () => {
      const db = readDb();
      const reg = db.registrations.find((r) => r.id === req.params.id);
      if (!reg) {
        throw Object.assign(new Error('Registration not found.'), { statusCode: 404 });
      }
      if (
        reg.paymentStatus !== PAYMENT_STATUS.SUCCESS &&
        reg.paymentStatus !== PAYMENT_STATUS.NOT_REQUIRED
      ) {
        throw Object.assign(new Error('Only eligible registrations can be placed on the Waiting List.'), {
          statusCode: 400
        });
      }
      const now = new Date().toISOString();
      reg.registrationStatus = REG_STATUS.WAITING_LIST;
      reg.status = 'waiting-list';
      reg.updatedAt = now;
      recomputeWaitingListPositions(db, reg.cycleId, reg.eventId, reg.gender);
      const msg = `Your registration for ${reg.eventName} has been placed on the Waiting List at position #${reg.waitingListPosition}.`;
      reg.notificationMessage = msg;
      reg.notifications.push({ type: 'waitlisted', message: msg, sentAt: now });
      reg.approvalHistory.push({
        action: 'moved_to_waitlist',
        by: admin?.username || 'admin',
        at: now,
        status: REG_STATUS.WAITING_LIST,
        note: `Assigned waiting list position #${reg.waitingListPosition}`
      });
      writeDb(db);
      return reg;
    });
    return res.json({ success: true, registration: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/admin/registrations/:id/cancel', requireAdmin, async (req, res) => {
  try {
    const admin = getAdminSession(req);
    const { reason, actionType } = req.body || {};
    const targetStatus = actionType === 'reject' ? REG_STATUS.REJECTED : REG_STATUS.CANCELLED;

    const updated = await withDbLock(async () => {
      const db = readDb();
      const reg = db.registrations.find((r) => r.id === req.params.id);
      if (!reg) {
        throw Object.assign(new Error('Registration not found.'), { statusCode: 404 });
      }
      const now = new Date().toISOString();
      const wasConfirmed = reg.registrationStatus === REG_STATUS.CONFIRMED;
      reg.registrationStatus = targetStatus;
      reg.status = 'cancelled';
      reg.waitingListPosition = null;
      reg.updatedAt = now;

      const msg =
        targetStatus === REG_STATUS.REJECTED
          ? `Your registration for ${reg.eventName} was not approved.${reason ? ' Reason: ' + reason : ''}`
          : `Your registration for ${reg.eventName} has been cancelled and your seat has been released.${reason ? ' Reason: ' + reason : ''}`;
      reg.notificationMessage = msg;
      reg.notifications.push({ type: 'cancellation', message: msg, sentAt: now });
      reg.approvalHistory.push({
        action: targetStatus === REG_STATUS.REJECTED ? 'admin_rejected' : 'seat_released_cancelled',
        by: admin?.username || 'admin',
        at: now,
        status: targetStatus,
        note: reason || (wasConfirmed ? 'Released confirmed seat' : 'Cancelled registration')
      });

      recomputeWaitingListPositions(db, reg.cycleId, reg.eventId, reg.gender);
      writeDb(db);
      return reg;
    });

    return res.json({ success: true, registration: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/admin/registrations/:id/refund', requireAdmin, async (req, res) => {
  const admin = getAdminSession(req);
  const { refundPercent, refundAmount, reason, cancelRegistration = true, actionType = 'cancel' } =
    req.body || {};

  const dbSnapshot = readDb();
  const regSnapshot = dbSnapshot.registrations.find((r) => r.id === req.params.id);
  if (!regSnapshot) {
    return res.status(404).json({ error: 'Registration not found.' });
  }
  if (regSnapshot.paymentStatus !== PAYMENT_STATUS.SUCCESS) {
    return res.status(400).json({ error: 'Only verified successful payments can be refunded.' });
  }
  if (!regSnapshot.razorpayPaymentId) {
    return res.status(400).json({ error: 'No Razorpay payment ID is recorded for this registration.' });
  }

  const paidAmountInr = Number(regSnapshot.registrationAmount || 0);
  let targetRefundInr = paidAmountInr;
  if (refundAmount !== undefined && refundAmount !== null && refundAmount !== '') {
    targetRefundInr = Number(refundAmount);
  } else if (refundPercent !== undefined && refundPercent !== null && refundPercent !== '') {
    targetRefundInr = (paidAmountInr * Number(refundPercent)) / 100;
  }

  if (!Number.isFinite(targetRefundInr) || targetRefundInr <= 0 || targetRefundInr > paidAmountInr) {
    return res.status(400).json({
      error: `Refund amount must be between ₹1 and ₹${paidAmountInr}.`
    });
  }

  const refundPaise = Math.round(targetRefundInr * 100);
  const razorpay = getRazorpayClient();
  if (!razorpay) {
    return res.status(503).json({
      error: 'Razorpay is not configured on the server to process refunds.'
    });
  }

  try {
    const refund = await razorpay.payments.refund(regSnapshot.razorpayPaymentId, {
      amount: refundPaise,
      notes: {
        registration_id: regSnapshot.id,
        reason: String(reason || 'Admin cancellation / rejection refund').slice(0, 200),
        processed_by: admin?.username || 'admin'
      }
    });

    const updated = await withDbLock(async () => {
      const db = readDb();
      const reg = db.registrations.find((r) => r.id === req.params.id);
      if (!reg) return null;
      const now = new Date().toISOString();
      reg.refundId = refund.id || '';
      reg.refundAmount = refundPaise / 100;
      reg.refundStatus = refund.status || 'processed';
      reg.refundedAt = now;
      reg.refundReason = String(reason || '').trim();
      reg.paymentStatus =
        refund.status === 'processed' ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.REFUND_PENDING;

      if (cancelRegistration) {
        const nextRegStatus = actionType === 'reject' ? REG_STATUS.REJECTED : REG_STATUS.CANCELLED;
        reg.registrationStatus = nextRegStatus;
        reg.status = 'cancelled';
        reg.waitingListPosition = null;
        recomputeWaitingListPositions(db, reg.cycleId, reg.eventId, reg.gender);
      }

      const msg = `Refund of ₹${(refundPaise / 100).toFixed(2)} initiated via Razorpay (Refund ID: ${refund.id}).`;
      reg.notificationMessage = msg;
      reg.notifications.push({ type: 'refund', message: msg, sentAt: now });
      reg.approvalHistory.push({
        action: 'razorpay_refund_issued',
        by: admin?.username || 'admin',
        at: now,
        status: reg.registrationStatus,
        refundId: refund.id,
        note: `Refunded ₹${(refundPaise / 100).toFixed(2)} (${refund.status}). ${reason || ''}`.trim()
      });
      reg.updatedAt = now;
      writeDb(db);
      return reg;
    });

    return res.json({ success: true, refund, registration: updated });
  } catch (error) {
    return res.status(502).json({
      error: 'Razorpay refund failed.',
      detail: error?.error?.description || error.message
    });
  }
});

app.patch('/api/admin/registrations/:id', requireAdmin, async (req, res) => {
  try {
    const admin = getAdminSession(req);
    const { status } = req.body || {};
    if (!['confirmed', 'checked-in', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const updated = await withDbLock(async () => {
      const db = readDb();
      const reg = db.registrations.find((r) => r.id === req.params.id);
      if (!reg) {
        throw Object.assign(new Error('Registration not found.'), { statusCode: 404 });
      }
      if (status === 'confirmed') {
        return confirmParticipantInDb(db, reg, admin?.username || 'admin', 'admin_confirmed');
      }
      if (status === 'checked-in') {
        if (reg.registrationStatus !== REG_STATUS.CONFIRMED) {
          throw Object.assign(new Error('Only Confirmed participants can be marked Checked-in.'), {
            statusCode: 400
          });
        }
        reg.status = 'checked-in';
        reg.checkedIn = true;
        reg.updatedAt = new Date().toISOString();
        writeDb(db);
        return reg;
      }
      // cancelled
      reg.registrationStatus = REG_STATUS.CANCELLED;
      reg.status = 'cancelled';
      reg.waitingListPosition = null;
      reg.updatedAt = new Date().toISOString();
      reg.approvalHistory.push({
        action: 'seat_released_cancelled',
        by: admin?.username || 'admin',
        at: reg.updatedAt,
        status: REG_STATUS.CANCELLED,
        note: 'Cancelled by admin'
      });
      recomputeWaitingListPositions(db, reg.cycleId, reg.eventId, reg.gender);
      writeDb(db);
      return reg;
    });
    res.json({ success: true, registration: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.delete('/api/admin/registrations/:id', requireAdmin, async (req, res) => {
  await withDbLock(async () => {
    const db = readDb();
    const target = db.registrations.find((r) => r.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Registration not found.' });
      return;
    }
    db.registrations = db.registrations.filter((r) => r.id !== req.params.id);
    recomputeWaitingListPositions(db, target.cycleId, target.eventId, target.gender);
    writeDb(db);
    res.json({ success: true });
  });
});

// Admin Event Cycles & Permanent Event History APIs
app.get('/api/admin/cycles', requireAdmin, (_req, res) => {
  const db = readDb();
  const cycles = (db.cycles || [])
    .slice()
    .reverse()
    .map((c) => buildCycleSummary(c, db));
  res.json({ activeCycleId: db.activeCycleId, cycles });
});

app.get('/api/admin/cycles/:cycleId/participants', requireAdmin, (req, res) => {
  const db = readDb();
  const cycle = (db.cycles || []).find((c) => c.id === req.params.cycleId);
  if (!cycle) {
    return res.status(404).json({ error: 'Event cycle not found.' });
  }
  const participants = filterRegistrations(
    db.registrations,
    { ...req.query, cycleId: cycle.id },
    cycle.id
  );
  res.json({
    cycle: buildCycleSummary(cycle, db),
    participants
  });
});

app.post('/api/admin/cycles/complete-and-create', requireAdmin, async (req, res) => {
  const admin = getAdminSession(req);
  const { previousCompletedConfirmed, cycleName, meetups } = req.body || {};

  if (previousCompletedConfirmed !== true) {
    return res.status(400).json({
      error: 'Please confirm that the previous 3 meetups have been completed before creating a new cycle.'
    });
  }
  const trimmedCycleName = String(cycleName || '').trim();
  if (!trimmedCycleName) {
    return res.status(400).json({ error: 'Please enter the next Event Cycle Name.' });
  }
  if (!Array.isArray(meetups) || meetups.length !== 3) {
    return res.status(400).json({ error: 'Please provide details for all 3 meetup sessions.' });
  }

  for (let i = 0; i < 3; i++) {
    const m = meetups[i] || {};
    if (!String(m.name || '').trim() || !String(m.date || '').trim() || !String(m.timings || '').trim()) {
      return res.status(400).json({
        error: `Please provide name, date, and timings for Meetup ${i + 1}.`
      });
    }
    const fee = Number(m.registrationAmount ?? DEFAULT_REGISTRATION_AMOUNT_INR);
    if (!Number.isFinite(fee) || fee <= 0) {
      return res.status(400).json({
        error: `Please enter a valid registration fee for Meetup ${i + 1}.`
      });
    }
  }

  const result = await withDbLock(async () => {
    const db = readDb();
    const now = new Date().toISOString();
    const prevCycle = getActiveCycle(db);

    if (prevCycle) {
      prevCycle.status = 'completed';
      prevCycle.completedAt = now;
      prevCycle.completedBy = admin?.username || 'admin';
      const prevEvents = db.upcomingEvents.filter((e) => e.cycleId === prevCycle.id);
      prevCycle.meetupsSnapshot = prevEvents.map((e) => ({ ...e }));

      for (const evt of prevEvents) {
        if (!db.archivedMeetups.some((m) => m.id === evt.id)) {
          db.archivedMeetups.push({ ...evt });
        }
      }
    }

    const newCycleId = 'cycle-' + Date.now();
    const newCycle = {
      id: newCycleId,
      name: trimmedCycleName,
      status: 'active',
      createdAt: now,
      createdBy: admin?.username || 'admin',
      completedAt: null
    };
    db.cycles.push(newCycle);
    db.activeCycleId = newCycleId;

    const newEvents = meetups.map((m, idx) => {
      const tpl = DEFAULT_SESSION_TEMPLATES[idx];
      const dateStr = String(m.date).trim();
      const timingsStr = String(m.timings).trim();
      const venueStr = String(m.venue || 'Madurai').trim();
      const descStr = String(m.description || tpl.description).trim();
      const feeNum = Number(m.registrationAmount ?? DEFAULT_REGISTRATION_AMOUNT_INR);
      return {
        id: `evt-${newCycleId}-m${idx + 1}`,
        cycleId: newCycleId,
        sessionNumber: idx + 1,
        sessionLabel: tpl.sessionLabel,
        format: String(m.format || tpl.format).trim(),
        name: String(m.name).trim(),
        date: dateStr,
        timings: timingsStr,
        dateTime: formatEventDateTime(dateStr, timingsStr),
        venue: venueStr,
        description: descStr,
        maleSlotsTotal: 15,
        femaleSlotsTotal: 15,
        capacityConfigured: true,
        registrationAmount: feeNum,
        isFeatured: idx === 0,
        createdAt: now
      };
    });

    db.upcomingEvents = newEvents;
    writeDb(db);
    return {
      newCycle: buildCycleSummary(newCycle, db),
      upcomingEvents: computeEventsWithSlots(db, newCycleId)
    };
  });

  return res.status(201).json({ success: true, ...result });
});

app.get('/api/admin/registrations/export', requireAdmin, (req, res) => {
  const db = readDb();
  const regs = filterRegistrations(db.registrations, req.query || {}, db.activeCycleId);

  const headers = [
    'S.No',
    'Participant ID',
    'Confirmation ID',
    'Cycle',
    'Name',
    'Meetup Session',
    'Date & Time',
    'Venue',
    'Gender',
    'DOB',
    'Instagram ID',
    'Email',
    'Mobile Number',
    'Residential Address',
    'Occupation',
    'Fee (INR)',
    'Payment Status',
    'Registration Status',
    'Waiting List Pos',
    'Razorpay Payment ID',
    'Registered At'
  ];
  const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const rows = regs.map((r, i) =>
    [
      i + 1,
      r.id,
      r.confirmationId || '',
      r.cycleName || '',
      r.name,
      r.eventName,
      r.eventDateTime,
      r.eventVenue,
      r.gender,
      r.dob,
      r.instagramId,
      r.email,
      r.whatsapp,
      r.address || r.location,
      r.occupation,
      r.registrationAmount,
      r.paymentStatus,
      r.registrationStatus,
      r.waitingListPosition || '',
      r.razorpayPaymentId || '',
      r.createdAt
    ]
      .map(escapeCsv)
      .join(',')
  );
  const csv = [headers.map(escapeCsv).join(','), ...rows].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="konvokrew-registrations.csv"');
  res.send(csv);
});

// Admin Upload Endpoint (for hero, board, stories)
app.post('/api/admin/upload', requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }
  res.json({ url: `/uploads/${req.file.filename}` });
});

// Admin Site Photos
app.put('/api/admin/site-photos', requireAdmin, (req, res) => {
  const { heroPhoto } = req.body || {};
  const db = readDb();
  if (typeof heroPhoto === 'string') {
    db.sitePhotos.heroPhoto = heroPhoto;
  }
  writeDb(db);
  res.json({ success: true, sitePhotos: db.sitePhotos });
});

// Admin Board Members (Founder, Co-founder, Board Member)
app.post('/api/admin/board', requireAdmin, (req, res) => {
  const { role, name, occupation, phone, email, photo } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Name is required.' });
  const db = readDb();
  const member = {
    id: 'board-' + Date.now(),
    role: String(role || 'BOARD MEMBER').toUpperCase(),
    name: String(name).trim(),
    occupation: String(occupation || '').trim(),
    phone: String(phone || '').trim(),
    email: String(email || '').trim(),
    placeholderText: '[ Photo: Board member ]',
    photo: String(photo || '')
  };
  db.board.push(member);
  writeDb(db);
  res.status(201).json({ success: true, member });
});

app.put('/api/admin/board/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const member = db.board.find((b) => b.id === req.params.id);
  if (!member) return res.status(404).json({ error: 'Board member not found.' });

  const { role, name, occupation, phone, email, photo } = req.body || {};
  if (role !== undefined) member.role = String(role).toUpperCase();
  if (name !== undefined) member.name = String(name).trim();
  if (occupation !== undefined) member.occupation = String(occupation).trim();
  if (phone !== undefined) member.phone = String(phone).trim();
  if (email !== undefined) member.email = String(email).trim();
  if (photo !== undefined) member.photo = String(photo);

  writeDb(db);
  res.json({ success: true, member });
});

app.delete('/api/admin/board/:id', requireAdmin, (req, res) => {
  const db = readDb();
  db.board = db.board.filter((b) => b.id !== req.params.id);
  writeDb(db);
  res.json({ success: true });
});

// Admin Upcoming Events
app.post('/api/admin/events', requireAdmin, async (req, res) => {
  const {
    format,
    name,
    date,
    timings,
    dateTime,
    venue,
    description,
    registrationAmount,
    maleSlotsTotal,
    femaleSlotsTotal,
    isFeatured
  } = req.body || {};
  const finalDateTime = formatEventDateTime(date, timings, dateTime);
  if (!name || !finalDateTime || !venue) {
    return res.status(400).json({ error: 'Event name, date/timings, and venue are required.' });
  }
  const fee = Number(registrationAmount ?? DEFAULT_REGISTRATION_AMOUNT_INR);
  if (!Number.isFinite(fee) || fee <= 0) {
    return res.status(400).json({ error: 'Registration fee must be a positive number.' });
  }

  const evt = await withDbLock(async () => {
    const db = readDb();
    if (isFeatured) {
      db.upcomingEvents.forEach((e) => {
        e.isFeatured = false;
      });
    }
    const nextSessionNum = db.upcomingEvents.length + 1;
    const created = {
      id: 'evt-' + Date.now(),
      cycleId: db.activeCycleId,
      sessionNumber: nextSessionNum,
      sessionLabel: `Meetup ${nextSessionNum}`,
      format: String(format || 'Hello Strangers').trim(),
      name: String(name).trim(),
      date: String(date || finalDateTime).trim(),
      timings: String(timings || '').trim(),
      dateTime: finalDateTime,
      venue: String(venue).trim(),
      description: String(description || '').trim(),
      maleSlotsTotal: Math.max(0, Number(maleSlotsTotal ?? 15)),
      femaleSlotsTotal: Math.max(0, Number(femaleSlotsTotal ?? 15)),
      capacityConfigured: true,
      registrationAmount: fee,
      isFeatured: Boolean(isFeatured),
      createdAt: new Date().toISOString()
    };
    db.upcomingEvents.push(created);
    writeDb(db);
    return created;
  });
  res.status(201).json({ success: true, event: evt });
});

app.put('/api/admin/events/:id', requireAdmin, async (req, res) => {
  const result = await withDbLock(async () => {
    const db = readDb();
    const evt = db.upcomingEvents.find((e) => e.id === req.params.id);
    if (!evt) return null;

    const {
      format,
      name,
      date,
      timings,
      dateTime,
      venue,
      description,
      registrationAmount,
      maleSlotsTotal,
      femaleSlotsTotal,
      isFeatured
    } = req.body || {};

    if (isFeatured) {
      db.upcomingEvents.forEach((e) => {
        e.isFeatured = false;
      });
      evt.isFeatured = true;
    } else if (isFeatured === false) {
      evt.isFeatured = false;
    }
    if (format !== undefined) evt.format = String(format).trim();
    if (name !== undefined) evt.name = String(name).trim();
    if (date !== undefined) evt.date = String(date).trim();
    if (timings !== undefined) evt.timings = String(timings).trim();
    if (date !== undefined || timings !== undefined) {
      evt.dateTime = formatEventDateTime(evt.date, evt.timings, evt.dateTime);
    } else if (dateTime !== undefined) {
      evt.dateTime = String(dateTime).trim();
    }
    if (venue !== undefined) evt.venue = String(venue).trim();
    if (description !== undefined) evt.description = String(description).trim();
    if (registrationAmount !== undefined) {
      const fee = Number(registrationAmount);
      if (Number.isFinite(fee) && fee > 0) {
        evt.registrationAmount = fee;
      }
    }
    if (maleSlotsTotal !== undefined) {
      evt.maleSlotsTotal = Math.max(0, Number(maleSlotsTotal));
      evt.capacityConfigured = true;
    }
    if (femaleSlotsTotal !== undefined) {
      evt.femaleSlotsTotal = Math.max(0, Number(femaleSlotsTotal));
      evt.capacityConfigured = true;
    }

    writeDb(db);
    return evt;
  });

  if (!result) return res.status(404).json({ error: 'Event not found.' });
  res.json({ success: true, event: result });
});

app.delete('/api/admin/events/:id', requireAdmin, async (req, res) => {
  await withDbLock(async () => {
    const db = readDb();
    db.upcomingEvents = db.upcomingEvents.filter((e) => e.id !== req.params.id);
    writeDb(db);
  });
  res.json({ success: true });
});

// ============================================================================
// Admin Moments / Gallery Management APIs
// ============================================================================

app.get('/api/admin/galleries', requireAdmin, (_req, res) => {
  const db = readDb();
  res.json({
    galleries: db.pastEvents.map((g) => enrichGallery(g, db))
  });
});

app.post(
  '/api/admin/galleries',
  requireAdmin,
  galleryImageUpload.array('photos', 30),
  async (req, res, next) => {
    try {
      const { category, name, date, venue, linkedEventId, strangersMet, published, captions } =
        req.body || {};

      if (!name || !date || !venue) {
        return res.status(400).json({ error: 'Event name, date, and venue are required.' });
      }

      const galleryId = 'gal-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex');
      let parsedCaptions = [];
      if (captions) {
        try {
          parsedCaptions = Array.isArray(captions) ? captions : JSON.parse(captions);
        } catch {
          parsedCaptions = [];
        }
      }

      const uploadedPhotos = [];
      const files = Array.isArray(req.files) ? req.files : [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const saved = await optimizeAndSaveImage(
          file.buffer,
          file.originalname,
          GALLERY_UPLOADS_DIR,
          galleryId
        );
        uploadedPhotos.push({
          id: 'ph-' + crypto.randomBytes(5).toString('hex'),
          url: `/media/gallery/${galleryId}/${saved.filename}`,
          filename: saved.filename,
          caption: String(parsedCaptions[i] || '').trim(),
          width: saved.width,
          height: saved.height,
          sizeBytes: saved.sizeBytes,
          createdAt: new Date().toISOString()
        });
      }

      const isPublished = published === true || published === 'true';
      const now = new Date().toISOString();
      const db = readDb();

      const gallery = {
        id: galleryId,
        category: normalizeCategory(category),
        name: String(name).trim(),
        date: String(date).trim(),
        venue: String(venue).trim(),
        linkedEventId: String(linkedEventId || '').trim(),
        strangersMet: String(strangersMet || '0').trim(),
        placeholderText: `[ Photo: ${String(name).trim()} ]`,
        photo: uploadedPhotos[0]?.url || '',
        photos: uploadedPhotos,
        published: isPublished,
        publishedAt: isPublished ? now : null,
        createdAt: now,
        updatedAt: now
      };

      db.pastEvents.unshift(gallery);
      writeDb(db);

      res.status(201).json({
        success: true,
        gallery: enrichGallery(gallery, db)
      });
    } catch (err) {
      next(err);
    }
  }
);

app.put('/api/admin/galleries/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const gallery = db.pastEvents.find((g) => g.id === req.params.id);
  if (!gallery) return res.status(404).json({ error: 'Event gallery not found.' });

  const { category, name, date, venue, linkedEventId, strangersMet, published, photoUpdates } =
    req.body || {};

  if (category !== undefined) gallery.category = normalizeCategory(category);
  if (name !== undefined) gallery.name = String(name).trim();
  if (date !== undefined) gallery.date = String(date).trim();
  if (venue !== undefined) gallery.venue = String(venue).trim();
  if (linkedEventId !== undefined) gallery.linkedEventId = String(linkedEventId).trim();
  if (strangersMet !== undefined) gallery.strangersMet = String(strangersMet).trim();

  if (Array.isArray(photoUpdates)) {
    const captionMap = new Map(photoUpdates.map((u) => [u.id, u.caption]));
    gallery.photos = (gallery.photos || []).map((p) =>
      captionMap.has(p.id) ? { ...p, caption: String(captionMap.get(p.id) || '').trim() } : p
    );
  }

  if (published !== undefined) {
    gallery.published = Boolean(published);
    if (gallery.published && !gallery.publishedAt) {
      gallery.publishedAt = new Date().toISOString();
    }
  }

  gallery.photo = (gallery.photos && gallery.photos[0]?.url) || '';
  gallery.updatedAt = new Date().toISOString();

  writeDb(db);
  res.json({ success: true, gallery: enrichGallery(gallery, db) });
});

app.patch('/api/admin/galleries/:id/publish', requireAdmin, (req, res) => {
  const db = readDb();
  const gallery = db.pastEvents.find((g) => g.id === req.params.id);
  if (!gallery) return res.status(404).json({ error: 'Event gallery not found.' });

  const nextPublished =
    req.body && typeof req.body.published === 'boolean'
      ? req.body.published
      : !gallery.published;

  gallery.published = nextPublished;
  if (nextPublished) {
    gallery.publishedAt = new Date().toISOString();
  }
  gallery.updatedAt = new Date().toISOString();
  writeDb(db);

  res.json({ success: true, gallery: enrichGallery(gallery, db) });
});

app.post(
  '/api/admin/galleries/:id/photos',
  requireAdmin,
  galleryImageUpload.array('photos', 30),
  async (req, res, next) => {
    try {
      const db = readDb();
      const gallery = db.pastEvents.find((g) => g.id === req.params.id);
      if (!gallery) return res.status(404).json({ error: 'Event gallery not found.' });

      let parsedCaptions = [];
      if (req.body && req.body.captions) {
        try {
          parsedCaptions = Array.isArray(req.body.captions)
            ? req.body.captions
            : JSON.parse(req.body.captions);
        } catch {
          parsedCaptions = [];
        }
      }

      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Please select at least one photograph to upload.' });
      }

      if (!Array.isArray(gallery.photos)) gallery.photos = [];

      const added = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const saved = await optimizeAndSaveImage(
          file.buffer,
          file.originalname,
          GALLERY_UPLOADS_DIR,
          gallery.id
        );
        const photoObj = {
          id: 'ph-' + crypto.randomBytes(5).toString('hex'),
          url: `/media/gallery/${gallery.id}/${saved.filename}`,
          filename: saved.filename,
          caption: String(parsedCaptions[i] || '').trim(),
          width: saved.width,
          height: saved.height,
          sizeBytes: saved.sizeBytes,
          createdAt: new Date().toISOString()
        };
        gallery.photos.push(photoObj);
        added.push(photoObj);
      }

      gallery.photo = gallery.photos[0]?.url || '';
      gallery.updatedAt = new Date().toISOString();
      writeDb(db);

      res.status(201).json({
        success: true,
        added,
        gallery: enrichGallery(gallery, db)
      });
    } catch (err) {
      next(err);
    }
  }
);

app.patch('/api/admin/galleries/:id/photos/:photoId', requireAdmin, (req, res) => {
  const db = readDb();
  const gallery = db.pastEvents.find((g) => g.id === req.params.id);
  if (!gallery) return res.status(404).json({ error: 'Event gallery not found.' });

  const idx = (gallery.photos || []).findIndex((p) => p.id === req.params.photoId);
  if (idx === -1) return res.status(404).json({ error: 'Photograph not found.' });

  const { caption, makeCover } = req.body || {};
  if (caption !== undefined) {
    gallery.photos[idx].caption = String(caption).trim();
  }
  if (makeCover === true && idx > 0) {
    const [picked] = gallery.photos.splice(idx, 1);
    gallery.photos.unshift(picked);
  }

  gallery.photo = gallery.photos[0]?.url || '';
  gallery.updatedAt = new Date().toISOString();
  writeDb(db);

  res.json({ success: true, gallery: enrichGallery(gallery, db) });
});

app.delete('/api/admin/galleries/:id/photos/:photoId', requireAdmin, (req, res) => {
  const db = readDb();
  const gallery = db.pastEvents.find((g) => g.id === req.params.id);
  if (!gallery) return res.status(404).json({ error: 'Event gallery not found.' });

  const photo = (gallery.photos || []).find((p) => p.id === req.params.photoId);
  if (!photo) return res.status(404).json({ error: 'Photograph not found.' });

  if (photo.filename) {
    safeDeleteFile(GALLERY_UPLOADS_DIR, photo.filename);
  }
  gallery.photos = gallery.photos.filter((p) => p.id !== req.params.photoId);
  gallery.photo = gallery.photos[0]?.url || '';
  gallery.updatedAt = new Date().toISOString();
  writeDb(db);

  res.json({ success: true, gallery: enrichGallery(gallery, db) });
});

app.delete('/api/admin/galleries/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const gallery = db.pastEvents.find((g) => g.id === req.params.id);
  if (!gallery) return res.status(404).json({ error: 'Event gallery not found.' });

  // Delete gallery image files only; NEVER modify registrations or events
  for (const photo of gallery.photos || []) {
    if (photo.filename) {
      safeDeleteFile(GALLERY_UPLOADS_DIR, photo.filename);
    }
  }

  db.pastEvents = db.pastEvents.filter((g) => g.id !== req.params.id);
  writeDb(db);
  res.json({ success: true });
});

// Legacy Admin Past Events endpoints kept compatible
app.post('/api/admin/past-events', requireAdmin, (req, res) => {
  const { category, name, date, venue, strangersMet, photo, published } = req.body || {};
  const db = readDb();
  const past = {
    id: 'past-' + Date.now(),
    category: normalizeCategory(category),
    name: String(name || '[EVENT NAME]').trim(),
    date: String(date || '[DATE]').trim(),
    venue: String(venue || '[VENUE, MADURAI]').trim(),
    linkedEventId: '',
    strangersMet: String(strangersMet || '0').trim(),
    placeholderText: '[ Photo: Meetup ]',
    photo: String(photo || ''),
    photos: photo
      ? [{ id: 'ph-' + Date.now(), url: String(photo), caption: '', createdAt: new Date().toISOString() }]
      : [],
    published: Boolean(published),
    createdAt: new Date().toISOString()
  };
  db.pastEvents.unshift(past);
  writeDb(db);
  res.status(201).json({ success: true, pastEvent: enrichGallery(past, db) });
});

app.put('/api/admin/past-events/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const past = db.pastEvents.find((p) => p.id === req.params.id);
  if (!past) return res.status(404).json({ error: 'Past event not found.' });

  const { category, name, date, venue, strangersMet, photo, published } = req.body || {};
  if (category !== undefined) past.category = normalizeCategory(category);
  if (name !== undefined) past.name = String(name).trim();
  if (date !== undefined) past.date = String(date).trim();
  if (venue !== undefined) past.venue = String(venue).trim();
  if (strangersMet !== undefined) past.strangersMet = String(strangersMet).trim();
  if (published !== undefined) past.published = Boolean(published);
  if (photo !== undefined) {
    past.photo = String(photo);
    if (photo && (!past.photos || past.photos.length === 0)) {
      past.photos = [{ id: 'ph-' + Date.now(), url: String(photo), caption: '' }];
    } else if (!photo) {
      past.photos = [];
    }
  }

  writeDb(db);
  res.json({ success: true, pastEvent: enrichGallery(past, db) });
});

app.delete('/api/admin/past-events/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const gallery = db.pastEvents.find((p) => p.id === req.params.id);
  if (gallery) {
    for (const photo of gallery.photos || []) {
      if (photo.filename) safeDeleteFile(GALLERY_UPLOADS_DIR, photo.filename);
    }
  }
  db.pastEvents = db.pastEvents.filter((p) => p.id !== req.params.id);
  writeDb(db);
  res.json({ success: true });
});

// Admin Stories
app.put('/api/admin/stories/:id', requireAdmin, (req, res) => {
  const db = readDb();
  const story = db.stories.find((s) => s.id === req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found.' });

  const { category, name, occupation, quote, duration, thumbnail, videoUrl, youtubeUrl } = req.body || {};
  if (category !== undefined) story.category = String(category).trim().toUpperCase();
  if (name !== undefined) story.name = String(name).trim();
  if (occupation !== undefined) story.occupation = String(occupation).trim();
  if (quote !== undefined) story.quote = String(quote).trim();
  if (duration !== undefined) story.duration = String(duration).trim();

  const nextVideoUrl = videoUrl !== undefined ? videoUrl : youtubeUrl;
  const previousYtId = extractYouTubeVideoId(story.videoUrl);
  if (nextVideoUrl !== undefined) {
    story.videoUrl = String(nextVideoUrl).trim();
  }

  const currentYtId = extractYouTubeVideoId(story.videoUrl);
  if (thumbnail !== undefined) {
    const trimmedThumb = String(thumbnail).trim();
    story.thumbnail = trimmedThumb || getYouTubeThumbnailUrl(currentYtId);
  } else if (
    nextVideoUrl !== undefined &&
    currentYtId &&
    (!story.thumbnail ||
      story.thumbnail === getYouTubeThumbnailUrl(previousYtId) ||
      /^https?:\/\/(i\.ytimg\.com|img\.youtube\.com)\/vi\//i.test(story.thumbnail))
  ) {
    story.thumbnail = getYouTubeThumbnailUrl(currentYtId);
  }

  writeDb(db);
  res.json({ success: true, story });
});

// Error handler
app.use((err, _req, res, _next) => {
  if (err && err.message) {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: 'Internal server error.' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`KonvoKrew server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
