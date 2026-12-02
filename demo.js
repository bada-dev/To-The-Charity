// The live hall-booking demo: a visitor books, staff approve.
// Everything is stored in this browser (localStorage) and kept in step across tabs (BroadcastChannel).
const root = document.querySelector('[data-demo]');
if (root) {
  const KEY = 'badadev-hall-demo-v1';
  const STAFF = 'badadev-hall-demo-staff';
  const CODE = '2468';
  const OPEN = 9, CLOSE = 21;
  const ROOMS = [{ id: 'hall', name: 'Main hall' }, { id: 'room', name: 'Small room' }];
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;

  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dateOf = k => new Date(`${k}T12:00:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() + i); return keyOf(d); });
  const dayName = (k, long) => dateOf(k).toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  const time = h => `${pad(h)}:00`;
  const roomName = id => ROOMS.find(r => r.id === id)?.name ?? id;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => `£${n.toLocaleString('en-GB', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

  // made-up bookings so the week is not empty
  const seed = () => {
    const b = (i, room, from, to, who, what, status) => ({ id: uid(), day: days[i], room, from, to, who, email: '', what, status, at: Date.now() - (7 - i) * 3.6e6 });
    return {
      rate: 12,
      bookings: [
        b(0, 'hall', 18, 20, 'Scouts', 'Club or class', 'approved'),
        b(1, 'room', 10, 12, 'Toddler group', 'Club or class', 'approved'),
        b(2, 'hall', 19, 21, 'Chair yoga', 'Club or class', 'approved'),
        b(3, 'room', 19, 21, 'Residents’ meeting', 'Meeting', 'pending'),
        b(5, 'hall', 13, 16, 'Priya’s birthday party', 'Party', 'pending'),
        b(6, 'hall', 10, 12, 'Coffee morning', 'Other', 'approved'),
      ],
    };
  };

  let state;
  const load = () => {
    try { state = JSON.parse(localStorage.getItem(KEY)); } catch { state = null; }
    if (!state || !Array.isArray(state.bookings) || typeof state.rate !== 'number') state = seed();
    state.bookings = state.bookings.filter(b => b.day >= days[0]);
  };
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: the demo still works in this tab */ }
    channel?.postMessage('changed');
  };

  const LEN_MAX = 8;                                                            // the For list always runs 1 to 8 hours
  const ui = { room: 'hall', day: days[0], from: null, want: 1, len: 1, sel: null, staff: sessionStorage.getItem(STAFF) === '1', fresh: new Set() };

  const el = {
    room: root.querySelector('[data-room]'), date: root.querySelector('[data-date]'), start: root.querySelector('[data-start]'), len: root.querySelector('[data-len]'),
    sum: root.querySelector('[data-sum]'), form: root.querySelector('[data-book]'), msg: root.querySelector('[data-book-msg]'),
    staff: root.querySelector('[data-staff]'),
  };
  el.date.min = days[0]; el.date.max = days[days.length - 1];

  // on a phone the two sides take turns: one switch, two views
  const setView = v => { root.dataset.view = v; root.querySelectorAll('.bk__switch [data-view]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.view === v))); };
  root.querySelector('.bk__switch')?.addEventListener('click', e => { const t = e.target.closest('[data-view]'); if (t) setView(t.dataset.view); });

  const live = () => state.bookings.filter(b => b.status !== 'declined');
  const at = (room, day, h) => live().find(b => b.room === room && b.day === day && h >= b.from && h < b.to);
  const clash = (room, day, from, to) => live().find(b => b.room === room && b.day === day && from < b.to && to > b.from);

  const say = (node, text, kind) => { node.textContent = text; node.className = node.className.replace(/\s?is-(err|ok)/g, '') + (kind ? ` is-${kind}` : ''); };

  /* ---------------- visitor side: one short form ---------------- */
  const endFrom = h => { for (let x = h; x < CLOSE; x++) if (at(ui.room, ui.day, x)) return x; return CLOSE; };
  const hours = n => `${n} hour${n === 1 ? '' : 's'}`;
  function drawVisitor() {
    el.room.value = ui.room; el.date.value = ui.day;
    const free = h => !at(ui.room, ui.day, h);
    if (ui.from == null || !free(ui.from)) { ui.from = null; for (let h = OPEN; h < CLOSE; h++) if (free(h)) { ui.from = h; break; } }
    let opts = '';
    for (let h = OPEN; h < CLOSE; h++) opts += `<option value="${h}"${free(h) ? '' : ' disabled'}>${time(h)}${free(h) ? '' : ' (taken)'}</option>`;
    el.start.innerHTML = opts;
    if (ui.from == null) { ui.sel = null; el.len.innerHTML = ''; el.sum.innerHTML = '<span class="bk__hint">That day is fully booked. Pick another date.</span>'; return; }
    el.start.value = ui.from;
    const fit = endFrom(ui.from) - ui.from;                                     // hours free before the next booking or closing
    ui.len = Math.min(ui.want, fit);
    el.len.innerHTML = Array.from({ length: LEN_MAX }, (_, i) => {
      const n = i + 1, ok = n <= fit;
      return `<option value="${n}"${ok ? '' : ' disabled'}>${hours(n)}${ok ? '' : ui.from + n > CLOSE ? ' (past closing)' : ' (already booked)'}</option>`;
    }).join('');
    el.len.value = ui.len;
    ui.sel = { from: ui.from, to: ui.from + ui.len };
    el.sum.innerHTML = `<span><strong>${esc(dayName(ui.day, true))}, ${time(ui.sel.from)} to ${time(ui.sel.to)}</strong></span><span>${hours(ui.len)} at ${money(state.rate)} = <strong>${money(ui.len * state.rate)}</strong></span>${ui.len < ui.want ? `<span class="bk__hint">Only ${hours(fit)} free from ${time(ui.from)}.</span>` : ''}`;
  }
  el.room.addEventListener('change', () => { ui.room = el.room.value; say(el.msg, ''); drawVisitor(); });
  el.date.addEventListener('change', () => {
    if (!days.includes(el.date.value)) { say(el.msg, `Pick a date in the next 7 days, ${dayName(days[0])} to ${dayName(days[6])}.`, 'err'); el.date.value = ui.day; return; }
    ui.day = el.date.value; say(el.msg, ''); drawVisitor();
  });
  el.start.addEventListener('change', () => { ui.from = +el.start.value; say(el.msg, ''); drawVisitor(); });
  el.len.addEventListener('change', () => { ui.want = +el.len.value; drawVisitor(); });

  el.form.addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(el.form);
    const who = String(f.get('who') || '').trim(), email = String(f.get('email') || '').trim(), what = String(f.get('what') || 'Other');
    const bad = (input, text) => { input.setAttribute('aria-invalid', 'true'); input.focus(); say(el.msg, text, 'err'); };
    el.form.querySelectorAll('[aria-invalid]').forEach(i => i.removeAttribute('aria-invalid'));
    if (!ui.sel) { say(el.msg, 'That day is fully booked. Pick another date.', 'err'); el.date.focus(); return; }
    if (!who) return bad(el.form.who, 'Write the name the booking is under.');
    if (!email.includes('@')) return bad(el.form.email, 'Your email needs an @ in it.');
    load();                                                                     // another tab may have booked it a moment ago
    const hit = clash(ui.room, ui.day, ui.sel.from, ui.sel.to);
    if (hit) { say(el.msg, `Sorry, ${time(hit.from)} has just been taken. Pick another time.`, 'err'); ui.sel = null; drawAll(); return; }
    const b = { id: uid(), day: ui.day, room: ui.room, from: ui.sel.from, to: ui.sel.to, who, email, what, status: 'pending', at: Date.now() };
    state.bookings.push(b);
    ui.fresh.add(b.id);
    save();
    say(el.msg, `Request sent for ${dayName(b.day)}, ${time(b.from)} to ${time(b.to)}. Now approve it as staff.`, 'ok');
    el.form.who.value = ''; el.form.email.value = ''; ui.from = null; ui.want = 1;
    drawAll();
  });

  /* ---------------- staff side ---------------- */
  const lockSvg = '<svg class="ic ic-svg ic-28" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  const dlSvg = '<svg class="ic ic-svg ic-16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10l5 5l5-5"/></svg>';
  const resetSvg = '<svg class="ic ic-svg ic-16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';

  function drawStaff() {
    el.staff.classList.toggle('is-locked', !ui.staff);
    if (!ui.staff) {
      el.staff.innerHTML = `<div class="bk__gate"><div class="bk__peek" aria-hidden="true" inert>${staffView(true)}</div><form class="bk__lock" data-signin novalidate>
        ${lockSvg}
        <div><p class="bk__label">Staff sign-in</p><p class="t-small">Requests, totals and settings sit behind a code. On a real site it's a proper account and password for each person.</p></div>
        <div class="field"><label for="bk-code">Staff code (for the demo: 2468)</label><input id="bk-code" name="code" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div>
        <div class="btn-row"><button class="btn btn--primary" type="submit">Sign in as staff</button></div>
        <p class="bk__msg" role="status" data-signin-msg></p>
      </form></div>`;
      return;
    }
    el.staff.innerHTML = staffView(false);
    if (ui.fresh.size) setTimeout(() => { ui.fresh.clear(); el.staff.querySelectorAll('.is-new').forEach(n => n.classList.remove('is-new')); }, 2400);
  }

  // The staff dashboard. Signed out, a blurred copy sits behind the sign-in card (no ids, nothing focusable).
  function staffView(peek) {
    const week = live().filter(b => b.status === 'approved');
    const hours = week.reduce((n, b) => n + (b.to - b.from), 0);
    const pending = live().filter(b => b.status === 'pending');
    const list = live().slice().sort((a, b) => (a.status === b.status ? 0 : a.status === 'pending' ? -1 : 1) || a.day.localeCompare(b.day) || a.from - b.from);
    const html = `
      <div class="bk__stats">
        <div class="bk__stat"><b>${hours}</b><span>hours booked this week</span></div>
        <div class="bk__stat"><b>${money(hours * state.rate)}</b><span>in hire fees</span></div>
        <div class="bk__stat"><b>${pending.length}</b><span>waiting for you</span></div>
      </div>
      <div>
        <p class="bk__label">Requests and bookings</p>
        <div class="bk__list" data-list>${list.length ? list.map(b => `
          <div class="bk__item${ui.fresh.has(b.id) ? ' is-new' : ''}" data-id="${b.id}">
            <span class="bk__who">${esc(b.who)}<span class="bk__chip ${b.status === 'pending' ? 'bk__chip--wait">Pending' : 'bk__chip--ok">Approved'}</span></span>
            <p>${esc(roomName(b.room))}, ${esc(dayName(b.day))}, ${time(b.from)} to ${time(b.to)}. ${esc(b.what)}</p>
            <span class="bk__acts">${b.status === 'pending'
              ? `<button class="bk__mini bk__mini--ok" type="button" data-act="approve" aria-label="Approve ${esc(b.who)}">Approve</button><button class="bk__mini" type="button" data-act="decline" aria-label="Decline ${esc(b.who)}">Decline</button>`
              : `<button class="bk__mini" type="button" data-act="cancel" aria-label="Cancel ${esc(b.who)}">Cancel</button>`}</span>
          </div>`).join('') : '<p class="bk__empty">No bookings this week yet. Make one on the left.</p>'}</div>
      </div>
      <div class="bk__tools">
        <div class="field"><label for="bk-rate">Hire rate an hour</label><input id="bk-rate" type="number" min="0" max="500" step="0.5" inputmode="decimal" value="${state.rate}"></div>
        <button class="bk__mini ext" type="button" data-act="csv">${dlSvg}Download CSV</button>
        <button class="bk__mini ext" type="button" data-act="reset">${resetSvg}Reset demo</button>
        <button class="bk__mini" type="button" data-act="out">Sign out</button>
      </div>
      <p class="bk__msg" role="status" data-staff-msg></p>`;
    return peek ? html.replace(/ (id|for)="bk-rate"| role="status"| data-[a-z-]+(="[^"]*")?| type="button"| aria-label="[^"]*"/g, '').replace(/<button\b/g, '<span').replace(/<\/button>/g, '</span>') : html;
  }

  el.staff.addEventListener('submit', e => {
    if (!e.target.matches('[data-signin]')) return;
    e.preventDefault();
    const input = e.target.code, msg = e.target.querySelector('[data-signin-msg]');
    if (input.value.trim() === CODE) { ui.staff = true; sessionStorage.setItem(STAFF, '1'); drawStaff(); el.staff.querySelector('.bk__list button, .bk__tools button')?.focus(); }
    else { input.setAttribute('aria-invalid', 'true'); input.select(); say(msg, 'That code is wrong. For this demo it is 2468.', 'err'); }
  });

  el.staff.addEventListener('change', e => {
    if (e.target.id !== 'bk-rate') return;
    const v = Math.min(500, Math.max(0, Math.round(parseFloat(e.target.value) * 2) / 2 || 0));
    state.rate = v; save(); drawAll();
    say(el.staff.querySelector('[data-staff-msg]'), `Hire rate set to ${money(v)} an hour. Visitors see the new price straight away.`, 'ok');
  });

  el.staff.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const act = btn.dataset.act, id = btn.closest('[data-id]')?.dataset.id;
    const b = id && state.bookings.find(x => x.id === id);
    let note = '';
    if (act === 'approve' && b) {
      const hit = live().find(x => x !== b && x.status === 'approved' && x.room === b.room && x.day === b.day && b.from < x.to && b.to > x.from);
      if (hit) { note = `Can't approve: it clashes with ${hit.who}.`; }
      else { b.status = 'approved'; note = `Approved ${b.who}. It now shows as booked.`; }
    } else if ((act === 'decline' || act === 'cancel') && b) {
      state.bookings = state.bookings.filter(x => x.id !== id);
      note = `${act === 'decline' ? 'Declined' : 'Cancelled'} ${b.who}. That time is free again.`;
    } else if (act === 'csv') {
      const rows = [['Room', 'Date', 'From', 'To', 'Hours', 'Fee (£)', 'Name', 'Email', 'For', 'Status']]
        .concat(live().map(x => [roomName(x.room), dateOf(x.day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), time(x.from), time(x.to), x.to - x.from, (x.to - x.from) * state.rate, x.who, x.email, x.what, x.status === 'pending' ? 'Pending' : 'Approved']));
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `hall-bookings-${days[0]}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      note = 'Bookings downloaded as a spreadsheet file.';
    } else if (act === 'reset') {
      state = seed(); ui.from = null; ui.want = 1; note = 'Demo reset to its sample week.';
    } else if (act === 'out') {
      ui.staff = false; sessionStorage.removeItem(STAFF); drawStaff(); return;
    }
    if (act !== 'csv') save();
    drawAll();
    if (note) say(el.staff.querySelector('[data-staff-msg]'), note, note.startsWith("Can't") ? 'err' : 'ok');
  });

  function drawAll() { drawVisitor(); drawStaff(); }

  const EXAMPLES = [['Scouts', 'Club or class'], ['Brownies', 'Club or class'], ['Toddler group', 'Club or class'], ['Chair yoga', 'Club or class'],
    ['Choir practice', 'Club or class'], ['Karate club', 'Club or class'], ['Craft group', 'Club or class'], ['Book club', 'Meeting'],
    ['Parish council', 'Meeting'], ['Tenants’ meeting', 'Meeting'], ['Food bank sort', 'Other'], ['Coffee morning', 'Other'],
    ['Sam’s 40th', 'Party'], ['Baby shower', 'Party'], ['Kids’ party', 'Party'], ['Quiz night', 'Party']];
  const pick = a => a[Math.floor(Math.random() * a.length)];
  document.querySelector('[data-fill]')?.addEventListener('click', () => {
    load();
    let added = 0;
    for (const day of days) for (const r of ROOMS) {
      for (let tries = 0, want = 1 + Math.floor(Math.random() * 3); tries < 12 && want > 0; tries++) {
        const len = 1 + Math.floor(Math.random() * 3), from = OPEN + Math.floor(Math.random() * (CLOSE - OPEN - len + 1));
        if (clash(r.id, day, from, from + len)) continue;
        const [who, what] = pick(EXAMPLES);
        state.bookings.push({ id: uid(), day, room: r.id, from, to: from + len, who, email: `${who.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@mail.example`, what, status: Math.random() < 0.7 ? 'approved' : 'pending', at: Date.now() });
        added++; want--;
      }
    }
    save(); drawAll();
    say(el.msg, added ? `Added ${added} example bookings across the week.` : 'The week is already full.', 'ok');
  });

  // another tab changed something: reload and mark what is new
  const sync = () => {
    const before = new Set(state.bookings.map(b => b.id));
    load();
    state.bookings.forEach(b => { if (!before.has(b.id)) ui.fresh.add(b.id); });
    if (ui.sel && clash(ui.room, ui.day, ui.sel.from, ui.sel.to)) ui.sel = null;
    drawAll();
  };
  channel?.addEventListener('message', sync);
  window.addEventListener('storage', e => { if (e.key === KEY) sync(); });

  load(); drawAll();
}
