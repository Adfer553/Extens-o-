// CRM Pro v5 — Background Service Worker

// ── Google Calendar OAuth ─────────────────────────────────────────────────────
async function getAuthToken(interactive = true) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, token => {
      if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
      else resolve(token);
    });
  });
}

async function calendarRequest(method, path, body = null, interactive = true) {
  const token = await getAuthToken(interactive);
  const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `HTTP ${res.status}`);
  }
  return res.json();
}

// ── Init ──────────────────────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['leads', 'settings'], r => {
    if (!r.leads)    chrome.storage.local.set({ leads: [] });
    if (!r.settings) chrome.storage.local.set({ settings: { sheetsWebhook: '', sheetsLink: '', syncEnabled: false } });
  });
  // Alarme para checar reuniões próximas a cada 15 min
  chrome.alarms.create('checkMeetings', { periodInMinutes: 15 });
});

// ── Alarm: notificações de reunião próxima ────────────────────────────────────
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== 'checkMeetings') return;
  const { leads } = await chrome.storage.local.get(['leads']);
  const now = Date.now();
  (leads || []).forEach(lead => {
    (lead.events || []).forEach(ev => {
      if (!ev.meetingTime) return;
      const mt = new Date(ev.meetingTime).getTime();
      const diff = mt - now;
      if (diff > 0 && diff < 30 * 60 * 1000) { // 30 min antes
        chrome.notifications.create(`meeting-${ev.id}`, {
          type: 'basic',
          iconUrl: 'icons/icon48.png',
          title: `Reunião em ${Math.round(diff / 60000)} min`,
          message: `${lead.name} — ${ev.title || 'Reunião agendada'}`,
          priority: 2,
        });
      }
    });
  });
});

// ── Message handler ───────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

  if (msg.type === 'OPEN_CRM') {
    const url = chrome.runtime.getURL('crm.html');
    chrome.tabs.query({}, tabs => {
      const ex = tabs.find(t => t.url === url);
      if (ex) { chrome.tabs.update(ex.id, { active: true }); chrome.windows.update(ex.windowId, { focused: true }); }
      else chrome.tabs.create({ url });
    });
    sendResponse({ ok: true });
  }

  if (msg.type === 'LEAD_SAVED') {
    // Notifica CRM aberto
    const url = chrome.runtime.getURL('crm.html');
    chrome.tabs.query({ url }, tabs => {
      tabs.forEach(t => chrome.tabs.sendMessage(t.id, { type: 'REFRESH' }).catch(() => {}));
    });
    // Backup sheets
    chrome.storage.local.get(['settings'], r => {
      const s = r.settings || {};
      if (s.syncEnabled && s.sheetsWebhook) syncToSheets(s.sheetsWebhook, msg.lead);
    });
    sendResponse({ ok: true });
  }

  if (msg.type === 'CREATE_CALENDAR_EVENT') {
    createCalendarEvent(msg.event)
      .then(ev => sendResponse({ ok: true, eventId: ev.id, link: ev.htmlLink }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'LIST_CALENDAR_EVENTS') {
    listUpcomingEvents()
      .then(events => sendResponse({ ok: true, events }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'SYNC_ALL') {
    chrome.storage.local.get(['leads', 'settings'], r => {
      const s = r.settings || {};
      if (s.syncEnabled && s.sheetsWebhook) {
        (r.leads || []).forEach(l => syncToSheets(s.sheetsWebhook, l));
        sendResponse({ ok: true, count: (r.leads || []).length });
      } else sendResponse({ ok: false, error: 'Webhook não configurado' });
    });
    return true;
  }

  if (msg.type === 'CHECK_AUTH') {
    getAuthToken(false)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return true;
});

// ── Google Calendar helpers ───────────────────────────────────────────────────
async function createCalendarEvent({ title, description, startTime, endTime, attendeeEmail }) {
  const event = {
    summary: title,
    description,
    start: { dateTime: new Date(startTime).toISOString(), timeZone: 'America/Sao_Paulo' },
    end:   { dateTime: new Date(endTime).toISOString(),   timeZone: 'America/Sao_Paulo' },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }, { method: 'email', minutes: 60 }] },
  };
  if (attendeeEmail) event.attendees = [{ email: attendeeEmail }];
  return calendarRequest('POST', '/calendars/primary/events', event);
}

async function listUpcomingEvents() {
  const now  = new Date().toISOString();
  const week = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const data = await calendarRequest('GET', `/calendars/primary/events?timeMin=${now}&timeMax=${week}&singleEvents=true&orderBy=startTime&maxResults=20`);
  return (data.items || []).map(e => ({
    id: e.id,
    title: e.summary,
    start: e.start?.dateTime || e.start?.date,
    end:   e.end?.dateTime   || e.end?.date,
    link:  e.htmlLink,
    desc:  e.description || '',
  }));
}

// ── Google Sheets sync ────────────────────────────────────────────────────────
async function syncToSheets(webhookUrl, lead) {
  try {
    const fixo = (lead.products || []).reduce((s, p) => s + (p.priceFixed || 0) * (p.qty || 1), 0);
    const rec  = (lead.products || []).reduce((s, p) => s + (p.priceRecurring || 0) * (p.qty || 1), 0);
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: lead.id, name: lead.name, company: lead.company || '',
        phone: lead.phone || '', origin: lead.origin || '',
        stage: lead.stage, responsible: lead.responsible || '',
        notes: lead.notes || '', totalFixo: fixo, totalRecorrente: rec,
        produtos: (lead.products || []).map(p => p.name).join(', '),
        capturedAt: lead.capturedAt, updatedAt: new Date().toISOString(),
      }),
    });
  } catch (e) { console.error('[CRM] Sheets sync error:', e); }
}
