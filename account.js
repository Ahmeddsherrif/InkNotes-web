import { Sync } from './sync.js';
import { Log } from './log.js';
// Sign-in with e-mail code, lock screen, connection settings, realtime push, connected devices and the sync center.
export const Account = (() => {
  const $ = (id) => document.getElementById(id);
  const node = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  let host = null, verified = false, busy = false, sending = false, expires = 0, ttl = 600, next = 0, tick = 0;
  let devices = [], signedIn = null, tab = 'overview', filter = 'all';
  let stream = null, rtUrl = '', rtPassword = false, rtState = 'off', rtPending = null, rtTimer = 0;

  function confirmBox(message) {
    const d = $('dlg'), input = d.querySelector('input');
    d.querySelector('p').textContent = message; input.hidden = true; d.returnValue = ''; d.showModal();
    return new Promise((ok) => d.addEventListener('close', () => ok(d.returnValue === 'ok'), { once: true }));
  }

  // ---------- lock screen ----------
  function lock(message = 'Enter the code we e-mail you to continue.') {
    verified = false; stopRealtime(); devices = []; paint();
    host?.flush();
    for (const id of ['menu', 'pop']) $(id).hidden = true;
    $('syncPanel').close();
    $('lock-hint').textContent = message;
    $('lockscreen').hidden = false;
    for (const e of [$('titlebar'), document.querySelector('main')]) e.inert = true;
  }
  function unlock() {
    $('lockscreen').hidden = true;
    for (const e of [$('titlebar'), document.querySelector('main')]) e.inert = false;
  }
  // Asks the server whether this device is still trusted. Offline, a remembered device keeps working on its own notes.
  async function check() {
    const c = await Sync.connection();
    if (!c.url) { unlock(); return; }
    try {
      const r = await Sync.call('mfastatus');
      if (r.ok) return onVerified();
      if (c.tok) { await Sync.saveConnection({ tok: '' }); Log.warn('This device is no longer trusted', 'auth'); }
      lock();
    } catch (e) {
      if (c.tok && /^Network error/.test(e.message)) { Log.warn(`Could not check verification, working offline: ${e.message}`, 'auth'); unlock(); }
      else lock(`Could not check verification: ${e.message}`);
    }
  }
  async function onVerified() {
    verified = true; unlock();
    if (rtPending) await saveRealtime(rtPending).catch((e) => toast(e.message));
    startRealtime(); beat();
  }
  const toast = (text) => { const d = $('dlg'); d.querySelector('p').textContent = text; d.querySelector('input').hidden = true; if (!d.open) d.showModal(); };

  // ---------- the e-mailed code ----------
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  function paintTime() {
    const now = Date.now(), left = Math.max(0, Math.ceil((expires - now) / 1000)), wait = Math.max(0, Math.ceil((next - now) / 1000));
    $('mfa-time').hidden = !expires; $('mfa-time').classList.toggle('low', left <= 60);
    $('mfa-left').textContent = left ? `Code expires in ${mmss(left)}` : 'Code expired. Send a new one.';
    $('mfa-bar').style.width = `${Math.min(100, (left / ttl) * 100)}%`;
    $('mfa-re').disabled = sending || wait > 0;
    $('mfa-re').textContent = sending ? 'Sending…' : wait ? `Resend in ${mmss(wait)}` : 'Send a new code';
    $('mfa-ok').disabled = busy || (!!expires && !left);
  }
  async function send(force) {
    if (sending || (Date.now() < next && (force || !expires)) || (!force && Date.now() < expires)) return paintTime();
    sending = true; $('mfa-m').textContent = 'Sending code…'; paintTime();
    try {
      const r = await Sync.call('mfarequest', { force: !!force });
      next = Date.now() + (r.wait ?? 60) * 1000;
      ttl = Math.max(600, r.ttl || 600); expires = Date.now() + (r.ttl || 600) * 1000;
      $('mfa-m').textContent = `${r.sent === false ? 'Use the code already e-mailed to' : 'We e-mailed a 6-digit code to'} ${r.to || 'your address'}.`;
      $('mfa-e').textContent = '';
      Log.info('E-mail code requested', 'auth', 'audit');
    } catch (e) { $('mfa-m').textContent = e.message; }
    sending = false; paintTime();
  }
  function openCode() {
    if ($('mfa').open) return;
    $('mfa-i').value = ''; $('mfa-e').textContent = '';
    $('mfa').showModal(); $('mfa-i').focus();
    clearInterval(tick); tick = setInterval(paintTime, 500); paintTime(); send(false);
  }
  async function verify() {
    const code = $('mfa-i').value.replace(/\D/g, '');
    if (code.length !== 6 || busy) return;
    busy = true; paintTime();
    try {
      const r = await Sync.call('mfaverify', { code });
      if (!r.ok) throw new Error(r.error || 'Verification failed');
      await Sync.saveConnection({ tok: r.tok });
      Log.info('Signed in with the e-mail code. This device is remembered.', 'auth', 'audit');
      expires = next = 0; $('mfa').close();
      await onVerified(); Sync.syncNow();
    } catch (e) { $('mfa-e').textContent = e.message; $('mfa-i').select(); Log.warn(`Verification failed: ${e.message}`, 'auth'); }
    busy = false; paintTime();
  }

  // ---------- connection settings ----------
  async function paint() {
    const c = await Sync.connection();
    $('o_device').value = localStorage.getItem('inknotes.deviceName') || ''; $('o_device').placeholder = Sync.kindName(); $('url').value = c.url || ''; $('pw').value = c.pass || '';
    $('pw').type = 'password'; $('pw-toggle').textContent = 'Show';
    $('rtsame').checked = localStorage.getItem('inknotes.rtSame') === '1'; $('rtsecret').value = ''; $('rturl').value = rtUrl;
    syncSame();
    const on = !!(c.url && c.tok);
    $('sdstatus').className = `sd-status${on ? '' : ' off'}`;
    $('sdstatus-t').textContent = on ? 'Connected to Google Drive' : c.url ? 'Waiting for the e-mail code' : 'Not connected. Paste your web app link and password.';
    $('mfa-s').textContent = on ? 'On. This device is verified' : c.url ? 'On. This device is not verified yet' : 'Connect first';
    $('mfa-out').hidden = !on; $('dforget').disabled = !c.url;
    $('rtstatus-t').textContent = { off: rtUrl ? 'Set up, not connected' : 'Not set up', connecting: 'Connecting…', live: 'Live: changes arrive instantly' }[rtState];
    if (on) Sync.call('rtinfo').then((i) => { rtUrl = i.url || ''; rtPassword = !!i.hasPassword; $('rturl').value = rtUrl; syncSame(); }).catch((e) => Log.warn(`Could not read the realtime settings, so the fields may be out of date: ${e.message}`, 'realtime'));
  }
  function syncSame() {
    const same = $('rtsame').checked, i = $('rtsecret');
    i.disabled = same; i.placeholder = same ? 'Uses the web app password' : rtPassword ? 'Saved. Leave blank to keep it' : 'Choose any password';
    if (same) i.value = '';
  }
  async function saveRealtime({ url, password }) {
    const r = await Sync.call('rtconfig', { url, password });
    rtPending = null; rtUrl = r.url || ''; rtPassword = !!password || rtPassword;
    Log.info(rtUrl ? 'Realtime database saved' : 'Realtime database turned off', 'realtime', 'audit');
    if (r.needsKey) toast('Realtime database saved. In Firebase, set the node "channel" to your realtime password and publish the rules.');
    startRealtime();
  }
  // Checks the form, saves it, and returns what still has to happen once the dialog is closed.
  async function save() {
    const c = await Sync.connection(), name = $('o_device').value.trim();
    // An empty box never erases a saved link or password: only "Forget credentials" does.
    const url = $('url').value.trim() || c.url || '', pass = $('pw').value || c.pass || '';
    const rturl = $('rturl').value.trim(), same = $('rtsame').checked, secret = same ? pass : $('rtsecret').value.trim();
    const changed = [], linkChanged = url !== (c.url || '') || pass !== (c.pass || '');
    const rtChanged = rturl !== rtUrl || !!$('rtsecret').value || same !== (localStorage.getItem('inknotes.rtSame') === '1');
    if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the web app link that ends in /exec.');
    if (url && !pass) throw new Error('Enter the web app password.');
    if (rturl && !url) throw new Error('Connect the web app before the realtime database.');
    if (rtChanged && rturl && !secret && !rtPassword) throw new Error('Enter a realtime database password, or use the web app password.');
    if (name !== (localStorage.getItem('inknotes.deviceName') || '')) { localStorage.setItem('inknotes.deviceName', name); changed.push('device name'); }
    localStorage.setItem('inknotes.rtSame', same ? '1' : '0');
    if (rtChanged) { rtPending = { url: rturl, password: rturl ? secret : '' }; changed.push('realtime database'); }
    if (linkChanged) {
      changed.push('connection');
      const last = c.last || c.url;
      await Sync.saveConnection({ url, pass, tok: url === c.url && pass === c.pass ? c.tok || '' : '', last: url || last });
      if (url && last && last !== url) await Sync.moved();
      if (!url) signOutLocal();
    }
    return { changed, after: async () => {
      if (linkChanged && url) { await check(); if (!verified && !$('lockscreen').hidden) openCode(); else Sync.syncNow(); }
      else if (rtPending && verified) await saveRealtime(rtPending).catch((e) => toast(e.message));
    } };
  }
  function signOutLocal() { verified = false; rtUrl = ''; stopRealtime(); devices = []; signedIn = null; paint(); unlock(); Sync.status(); }

  // ---------- realtime push ----------
  function stopRealtime() { clearTimeout(rtTimer); stream?.close(); stream = null; setLive('off'); }
  function setLive(value) {
    if (rtState === value) return;
    if (value === 'live') Log.info('Realtime push connected', 'realtime');
    else if (rtState === 'live') Log.warn('Instant updates disconnected. Changes from other devices now arrive at the slower, regular sync.', 'realtime');
    rtState = value; Sync.hooks.live = value === 'live'; render();
  }
  async function startRealtime() {
    stopRealtime();
    if (!verified) return;
    try {
      const i = await Sync.call('rtinfo');
      rtUrl = i.url || ''; rtPassword = !!i.hasPassword;
      if (!i.url || !i.key) return;
      setLive('connecting');
      stream = new EventSource(`${i.url}/sig/${encodeURIComponent(i.key)}.json`);
      let revision = null;
      const event = (e) => {
        try {
          const m = JSON.parse(e.data), v = m.path === '/' ? m.data?.v : m.path === '/v' ? m.data : undefined;
          const from = m.path === '/' ? m.data?.s : m.path === '/s' ? m.data : undefined;
          if (v === undefined || v === revision) return;
          revision = v;
          if (from !== Sync.id) { Log.debug(`[Drive] Realtime signal: revision ${v}`, 'realtime', 'sync'); Sync.poke(); }
        } catch (err) { Log.debug(`Unreadable realtime event: ${err.message}`, 'realtime'); }
      };
      stream.addEventListener('put', event); stream.addEventListener('patch', event);
      stream.onopen = () => setLive('live');
      stream.onerror = () => { setLive('connecting'); if (stream?.readyState === 2) rtTimer = setTimeout(startRealtime, 30000); };
    } catch (e) { Log.debug(`Realtime not available: ${e.message}`, 'realtime'); rtTimer = setTimeout(startRealtime, 60000); }
  }

  // ---------- connected devices ----------
  let beating = false, lastBeat = 0, lastTry = 0;
  async function beat() {
    if (!verified || beating || !navigator.onLine) return;
    beating = true; lastTry = Date.now();
    try {
      const r = await Sync.call('presence', { kind: window.desktop ? 'desktop' : 'web' });
      const found = (r.devices || []).sort((a, b) => b.self - a.self || a.name.localeCompare(b.name));
      if (devices.length) {
        for (const d of found) if (!devices.some((x) => x.id === d.id)) Log.info(`Device online: ${d.name}`, 'devices', 'sync');
        for (const d of devices) if (!found.some((x) => x.id === d.id)) Log.info(`Device offline: ${d.name}`, 'devices', 'sync');
      }
      devices = found; lastBeat = Date.now();
    } catch (e) { if (Date.now() - lastBeat > 60000) devices = devices.filter((d) => d.self); }
    beating = false; paint(); if (tab === 'devices') render();
  }
  async function loadSignedIn() {
    try { signedIn = (await Sync.call('mfalist')).devices; } catch (e) { signedIn = e.message; }
    render();
  }
  async function signOutAll() {
    if (!(await confirmBox('Sign out all devices?\nEvery device, including this one, will need a new e-mailed code.'))) return;
    try {
      await Sync.call('mfarevoke', { all: true });
      Log.warn('Signed out all devices', 'auth', 'audit');
      await Sync.saveConnection({ tok: '' }); $('cfgDlg').close(); lock(); Sync.status();
    } catch (e) { toast(e.message); }
  }
  async function signOut() {
    await Sync.call('mfarevoke').catch((e) => Log.warn(`Sign-out not confirmed by the server: ${e.message}`, 'auth'));
    await Sync.saveConnection({ tok: '' });
    Log.info('Signed out of this device', 'auth', 'audit'); lock(); Sync.status();
  }

  // ---------- sync center ----------
  const when = (t) => (t ? new Date(t).toLocaleString() : '—');
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const button = (text, onclick, props = {}) => node('button', { type: 'button', textContent: text, onclick, ...props });
  const GLYPH = {
    ok: 'M5 12.5l4.5 4.5L19 7.5', sync: 'M20 11a8 8 0 0 0-14-4.5L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4.5l2-2.5m0 5v-5h-5', pause: 'M9 5v14M15 5v14',
    off: 'M4 4l16 16M8 18h9a4 4 0 0 0 1.5-7.7M6 9.5A4.5 4.5 0 0 0 7 18', error: 'M12 8v5m0 3.5v.1M10.3 4 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z',
    wait: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', up: 'M12 19V5m-6 6 6-6 6 6', down: 'M12 5v14m-6-6 6 6 6-6', device: 'M4 5h16v11H4zM2 20h20'
  };
  const glyph = (name, tone = '') => { const e = node('i', { className: `sy-ic ${tone}` }); e.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${GLYPH[name]}"/></svg>`; return e; };
  // Plain words for what went wrong, and what to do about it.
  const PROBLEMS = [
    [/network error/i, 'Could not reach Apps Script', 'Check your internet connection and that the web app link is correct. Your changes are safe on this device.'],
    [/web page/i, 'The web app link is not answering correctly', 'Use the link ending in /exec, and deploy with access set to “Anyone”.'],
    [/passcode|too many wrong/i, 'The passcode was not accepted', 'Check the passcode in Connection settings. After many wrong tries, wait 10 minutes.'],
    [/verification|expired|sign/i, 'This device needs to be verified', 'Request a new e-mailed code to continue syncing.'],
    [/unknown action/i, 'Apps Script is out of date', 'Paste the latest Code.gs and deploy it as a new version.'],
    [/lock|busy|timeout|timed out/i, 'The server was busy', 'Nothing to do: it will try again by itself.'],
    [/quota|too many times|limit/i, 'A Google daily limit was reached', 'Syncing resumes when the limit resets. Pause sync to stop further attempts.']
  ];
  const explain = (message) => PROBLEMS.find(([test]) => test.test(message))?.slice(1) || ['Sync failed', 'Try again. If it keeps failing, open the activity log for details.'];
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast('Copied.')).catch(() => toast(text));
  const day = (t) => { const d = new Date(t).toDateString(); return d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 864e5).toDateString() ? 'Yesterday' : new Date(t).toLocaleDateString(); };
  const countdown = (t) => mmss(Math.max(0, Math.ceil((t - Date.now()) / 1000)));

  let holding = false, drawing = false, redraw = false, shown = '', ticker = 0;
  // ---------- what the sync is doing, in words ----------
  const full = (t) => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const ago = (t) => {
    const min = Math.floor((Date.now() - t) / 60000);
    return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : day(t) === 'Today' ? `at ${clock(t)}` : `${day(t)}, ${clock(t)}`;
  };
  // A quick sync still shows for a moment, so you see that it happened.
  let busyUntil = 0, wasBusy = false, doneUntil = 0, later = 0;
  function look(c, s, count) {
    if (!c.tok) return ['warn', 'off', c.url ? 'Verification needed' : 'Not connected', 'Not syncing. Everything is saved on this device.', 'Not connected'];
    if (!navigator.onLine) return ['warn', 'off', 'You are offline', 'Not syncing. Changes are sent when you are back online.', 'Offline'];
    if (s.state === 'Syncing' || Date.now() < busyUntil) {
      const p = s.progress, share = p?.total ? Math.round((p.done / p.total) * 100) : 0;
      return ['busy', 'sync', 'Syncing now', p?.label || 'Finishing', share ? `Syncing ${share}%` : 'Syncing…', share];
    }
    if (s.paused) return ['warn', 'pause', 'Sync is paused', s.resumeAt ? `Not syncing until ${clock(s.resumeAt)}.` : 'Not syncing until you resume.', 'Paused'];
    if (s.problem) return ['bad', 'error', ...explain(s.problem), 'Sync failed'];
    if (count) return ['wait', 'wait', `${count} item${count === 1 ? '' : 's'} waiting`, 'They upload a few seconds after you stop writing.', `${count} waiting`];
    return ['good', 'ok', 'Everything is synced', s.last ? `Last synced ${ago(s.last)}.` : 'Ready.', s.last ? `Synced ${ago(s.last)}` : 'Ready'];
  }
  // The button in the top bar: one fixed-size icon. It spins while syncing, and changes shape only when there is something to say.
  let marked = '';
  async function paint() {
    const c = await Sync.connection(), count = await Sync.pending(), s = Sync.info;
    if (s.state === 'Syncing') busyUntil = Math.max(busyUntil, Date.now() + 900);
    let [tone, icon, head, sub, short, share] = look(c, s, count);
    if (wasBusy && tone === 'good') doneUntil = Date.now() + 2000;
    wasBusy = tone === 'busy';
    const done = tone === 'good' && Date.now() < doneUntil;
    if (done) short = 'Synced ✓';
    const b = $('sync');
    b.dataset.tone = tone;
    const mark = done ? 'ok' : tone === 'warn' || tone === 'bad' ? icon : '';
    b.classList.toggle('marked', !!mark);
    // redrawn only when it changes, so its entrance plays once
    if (mark !== marked) { marked = mark; $('syncMark').replaceChildren(...(mark ? [glyph(mark).firstChild] : [])); }
    b.classList.toggle('done', done);
    $('syncState').textContent = short;
    b.title = `${head}. ${sub}${s.last ? `\nLast synced: ${full(s.last)}` : ''}${verified && devices.length ? `\nDevices online: ${devices.length}` : ''}`;
    b.title += '\nClick to sync now · right-click for the sync center';
    b.setAttribute('aria-label', b.title);
    clearTimeout(later);
    const wake = [busyUntil, doneUntil].filter((t) => t > Date.now());
    if (wake.length) later = setTimeout(changed, Math.min(...wake) - Date.now() + 30);
  }
  const changed = () => { paint(); render(); };

  const CATS = { page: 'Pages', list: 'Notebooks', settings: 'Settings' };
  const PAGES = [['transfers', 'Transfers', 'What is uploading and downloading right now'], ['overview', 'Overview', 'Status and details of this device'], ['history', 'Activity', 'Everything that was sent and received'], ['problems', 'Problems', 'Failed syncs and how to fix them'], ['devices', 'Devices', 'Where your notes are signed in']];
  const NAV = {
    transfers: 'M8 20V5m-4 4 4-4 4 4M16 4v15m-4-4 4 4 4-4',
    overview: 'M4 5h7v6H4zM13 5h7v4h-7zM13 11h7v8h-7zM4 13h7v6H4z', history: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4l3 2',
    problems: 'M12 9v4m0 3.5v.1M10.3 4 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z', devices: 'M4 5h16v11H4zM2 20h20'
  };
  const opened = new Set(); // activity rows left expanded across redraws
  const show = { out: true, in: true }; // uploads and downloads are switched on and off separately
  const flowName = { out: 'Uploads', in: 'Downloads' };
  const toggles = (counts) => node('div', { className: 'sc-toggles' }, ...['out', 'in'].map((dir) => {
    const b = button('', () => { show[dir] = !show[dir]; render(); }, { className: `sc-toggle ${dir}${show[dir] ? ' on' : ''}` });
    b.setAttribute('aria-pressed', String(show[dir]));
    b.append(node('span', { textContent: `${dir === 'out' ? '↑' : '↓'} ${flowName[dir]}` }), node('b', { textContent: String(counts[dir]) }));
    return b;
  }));
  const rate = (n) => (n ? `${Sync.size(Math.round(n))}/s` : '—');
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  // A record reads "Name: 2 sent, 5 received": split into its parts for display.
  const parse = (r) => { const m = /^(.*): (\d+) sent, (\d+) received$/s.exec(r.text); return m ? { name: m[1], out: Number(m[2]), in: Number(m[3]) } : { name: r.text, out: 0, in: 0 }; };
  const section = (title, note, ...kids) => node('section', { className: 'sc-section' }, node('h3', {}, node('span', { textContent: title }), typeof note === 'string' ? node('em', { textContent: note }) : note), node('div', { className: 'sc-group' }, ...kids));
  const item = (icon, name, what, extra, tone = '') => node('div', { className: 'sc-row' }, glyph(icon, tone), node('div', { className: 'sc-text' }, node('b', { textContent: name }), node('span', { textContent: what })), typeof extra === 'string' ? node('em', { textContent: extra }) : extra);
  const pair = (label, value, dir = '') => node('div', { className: `sc-pair ${dir}` }, node('span', { textContent: label }), node('b', { textContent: value }));
  const empty = (text) => node('p', { className: 'sc-empty', textContent: text });
  const blank = (icon, title, text) => node('div', { className: 'sc-none' }, glyph(icon), node('b', { textContent: title }), node('span', { textContent: text }));
  const stats = (items) => node('div', { className: 'sc-stats' }, ...items.map(([label, value, tone]) => node('div', { className: tone }, node('span', { textContent: label }), node('b', { textContent: value }))));

  async function render() {
    const box = $('syncPanel');
    if (!box.open || holding) return; // a redraw under a pressed button would swallow the click
    if (drawing) { redraw = true; return; }
    drawing = true;
    const c = await Sync.connection(), w = await Sync.waiting(), info = await Sync.activity(), s = Sync.info, count = w.up.length + w.down.length;
    const failed = info.rows.filter((r) => r.error), done = info.rows.filter((r) => !r.error), online = navigator.onLine;
    const [tone, icon, head, sub, , share] = look(c, s, count), syncing = tone === 'busy';
    const off = !c.tok || !online || syncing;

    const row = (r) => {
      if (r.error) return item('error', explain(r.text)[0], `${clock(r.at)}${r.count ? ` · ${r.count} times` : ''}`, 'Failed', 'bad');
      const p = parse(r), id = `${r.at}|${r.text}`;
      const badge = (dir, text) => node('span', { className: `sc-badge ${dir}`, textContent: text });
      const moved = node('div', { className: 'sc-badges' }, ...(p.out ? [badge('out', `↑ ${p.out}`)] : []), ...(p.in ? [badge('in', `↓ ${p.in}`)] : []));
      const line = item(p.out && p.in ? 'sync' : p.in ? 'down' : 'up', p.name, clock(r.at), moved, p.out && p.in ? 'both' : p.in ? 'in' : 'out');
      line.querySelector('.sc-text span').prepend(node('i', { className: `sc-tag ${r.cat}`, textContent: CATS[r.cat] || 'Other' }));
      const d = node('details', { className: 'sc-entry', open: opened.has(id) },
        node('summary', {}, line),
        node('div', { className: 'sc-detail' }, pair('Items sent', String(p.out), 'out'), pair('Items received', String(p.in), 'in'),
          pair('Data sent', Sync.size(r.sentUp || 0), 'out'), pair('Data received', Sync.size(r.got || 0), 'in'), pair('When', full(r.at))));
      d.ontoggle = () => (d.open ? opened.add(id) : opened.delete(id));
      return d;
    };

    // one row per upload or download: what is moving now, what waits, and what just finished
    const live = Sync.transfers();
    const moving = [...live.jobs, ...[...w.up.map((x) => ({ ...x, dir: 'out' })), ...w.down.map((x) => ({ ...x, dir: 'in' }))]
      .filter((x) => !live.jobs.some((j) => j.status !== 'done' && j.key === x.key && (j.dir === 'up' ? 'out' : 'in') === x.dir))
      .map((x) => ({ ...x, status: 'queued', what: x.type === 'ink' || x.dir === 'in' ? 'Page ink and text' : 'Notebooks and settings' }))]
      .map((j) => ({ ...j, dir: j.dir === 'up' ? 'out' : j.dir === 'down' ? 'in' : j.dir }));
    const pendingRows = moving.filter((j) => j.status !== 'done').length;

    let body = [];
    if (tab === 'transfers') {
      const finished = moving.length - pendingRows;
      const pct = syncing ? share || 0 : moving.length ? Math.round((finished / moving.length) * 100) : 100;
      const state = syncing ? (s.paused ? 'Pausing after this request…' : sub) : s.paused ? 'Paused' : s.problem ? explain(s.problem)[0] : !online ? 'Waiting for the network' : !c.tok ? 'Not connected' : pendingRows ? `${plural(pendingRows, 'transfer')} waiting` : 'Everything is up to date';
      const bar = (cls, width) => { const b = node('div', { className: `sc-bar ${cls}` }, node('i')); if (width !== null) b.firstChild.style.width = `${width}%`; else b.firstChild.style.animationDelay = `-${Date.now() % 1200}ms`; return b; };
      const net = live.net, receiving = net?.phase === 'receive' && net.got;
      const meter = (dir, title, value, note) => node('div', { className: `sc-meter ${dir}` }, node('span', { textContent: title }), node('b', { textContent: value }), node('small', { textContent: note }));
      const control = !c.tok ? button(c.url ? 'Enter code…' : 'Connect…', () => { box.close(); if (c.url) openCode(); else Settings.open('conn'); }, { className: 'primary' })
        : button(s.problem ? 'Retry now' : 'Sync now', () => Sync.syncNow(), { className: 'primary', disabled: off });
      const overall = node('div', { className: `sc-overall ${s.problem && !syncing ? 'bad' : s.paused ? 'warn' : ''}` },
        node('div', { className: 'sc-overall-top' }, node('div', { className: 'sc-text' }, node('b', { textContent: state }), node('span', { textContent: moving.length ? `${finished} of ${moving.length} finished` : s.last ? `Last synced ${ago(s.last)}` : 'Nothing transferred yet' })), node('strong', { textContent: `${pct}%` })),
        bar(syncing && !share ? 'loop' : '', syncing && !share ? null : pct),
        node('div', { className: 'sc-meters' },
          meter('out', '↑ Upload speed', rate(live.speed.up), net?.phase === 'send' ? `Sending ${Sync.size(net.out)}…` : 'Last request'),
          meter('in', '↓ Download speed', rate(receiving ? net.got / Math.max(0.05, (Date.now() - net.since) / 1000) : live.speed.down), receiving ? `${Sync.size(net.got)} received…` : 'Last request')),
        node('div', { className: 'sc-buttons' }, control,
          s.paused ? button('Resume', () => Sync.setPaused(false)) : button('Pause', () => Sync.setPaused(true), { disabled: !c.tok }),
          ...(finished ? [button('Clear finished', () => { Sync.clearTransfers(); render(); }, { className: 'quiet' })] : [])));

      const transfer = (j) => {
        const out = j.dir === 'out', active = j.status === 'active', done = j.status === 'done', failed = j.status === 'failed';
        const words = done ? (out ? 'Uploaded' : 'Downloaded') : failed ? `Failed: ${explain(j.error)[0]}` : active ? (out ? 'Uploading…' : 'Downloading…') : s.paused ? 'Paused' : !online ? 'Waiting for the network' : 'Waiting';
        const details = [words, j.size ? Sync.size(j.size) : '', done && j.speed ? rate(j.speed) : '', j.what, done ? clock(j.at) : ''].filter(Boolean).join(' · ');
        return node('div', { className: `sc-file ${j.dir} ${j.status}` }, glyph(failed ? 'error' : out ? 'up' : 'down', failed ? 'bad' : j.dir),
          node('div', { className: 'sc-text' }, node('b', { textContent: j.name }), node('span', { textContent: details }), bar(active ? 'loop' : '', active ? null : done || failed ? 100 : 0)),
          failed ? button('Retry', () => Sync.syncNow(), { disabled: off }) : done ? node('em', { textContent: '✓' }) : node('em'));
      };
      const group = (dir) => {
        const rows = moving.filter((j) => j.dir === dir).sort((a, b) => (a.status === 'done') - (b.status === 'done'));
        const left = rows.filter((j) => j.status !== 'done').length;
        return section(flowName[dir], rows.length ? `${left} left · ${rows.length - left} finished` : '', ...(rows.length ? rows.map(transfer) : [empty(`No ${flowName[dir].toLowerCase()} yet.`)]));
      };
      body = [overall, toggles({ out: moving.filter((j) => j.dir === 'out').length, in: moving.filter((j) => j.dir === 'in').length }),
        ...['out', 'in'].filter((dir) => show[dir]).map(group),
        ...(!show.out && !show.in ? [blank('wait', 'Both are hidden', 'Switch Uploads or Downloads back on.')] : [])];
    } else if (tab === 'overview') {
      const main = !c.url ? button('Connect…', () => { box.close(); Settings.open('conn'); }, { className: 'primary' })
        : !c.tok ? button('Enter code…', () => { box.close(); openCode(); }, { className: 'primary' })
        : button(syncing ? 'Syncing…' : s.problem ? 'Retry now' : 'Sync now', () => Sync.syncNow(), { className: 'primary', disabled: off });
      const bar = node('div', { className: 'sc-bar' }, node('i'));
      bar.firstChild.style.width = `${share || 0}%`;
      const retry = s.problem && s.retryAt > Date.now() && !s.paused && !syncing ? node('small') : '';
      if (retry) { retry.dataset.until = s.retryAt; retry.dataset.text = 'Retrying in '; }
      const hero = node('div', { className: `sc-hero ${tone}` }, glyph(icon, tone), node('div', { className: 'sc-text' }, node('b', { textContent: head }), node('span', { textContent: sub }), retry), main, ...(syncing ? [bar] : []));

      const next = pair('Next check', !c.tok ? 'Connect first' : !online ? 'When online' : s.paused ? 'Paused' : syncing ? 'Now' : '');
      if (c.tok && online && !s.paused && !syncing) { const b = next.querySelector('b'); b.dataset.until = s.next; b.dataset.text = 'in '; }

      const today = done.filter((r) => day(r.at) === 'Today');
      const table = node('table', { className: 'sc-table' }, node('tr', {}, ...['Category', 'Syncs', 'Sent', 'Received'].map((t) => node('th', { textContent: t }))),
        ...Object.entries(CATS).map(([key, label]) => {
          const rows = today.filter((r) => r.cat === key);
          const sum = (dir, bytes) => `${plural(rows.reduce((n, r) => n + parse(r)[dir], 0), 'item')} · ${Sync.size(rows.reduce((n, r) => n + (r[bytes] || 0), 0))}`;
          return node('tr', {}, node('td', {}, node('i', { className: `sc-tag ${key}`, textContent: label })), node('td', { textContent: String(rows.length) }),
            node('td', { className: 'out', textContent: sum('out', 'sentUp') }), node('td', { className: 'in', textContent: sum('in', 'got') }));
        }));

      body = [hero,
        section('Connection', '', node('div', { className: 'sc-pairs' },
          pair('Last synced', s.last ? ago(s.last) : 'Not yet'), next,
          pair('Live updates', { off: 'Off', connecting: 'Connecting', live: 'On' }[rtState]),
          pair('Devices online', String(devices.length)))),
        section('Today', '', stats([['↑ Uploaded', Sync.size(info.up), 'out'], ['↓ Downloaded', Sync.size(info.down), 'in'], ['Saved by compression', Sync.size(info.saved), 'saved']]), table),
        section('Pause syncing', '', node('div', { className: 'sc-buttons' }, ...(s.paused ? [button('Resume sync', () => Sync.setPaused(false))]
          : [button('15 minutes', () => Sync.setPaused(true, 15)), button('1 hour', () => Sync.setPaused(true, 60)), button('Until I resume', () => Sync.setPaused(true))])))];
    } else if (tab === 'history') {
      const inCat = info.rows.filter((r) => filter === 'all' || (!r.error && r.cat === filter));
      const rows = inCat.filter((r) => (r.error ? show.out && show.in : (show.out && parse(r).out > 0) || (show.in && parse(r).in > 0) || !(parse(r).out || parse(r).in)));
      const flows = node('div', { className: 'sc-flows' }, ...[['out', 'up', 'Uploaded', 'sentUp'], ['in', 'down', 'Downloaded', 'got']].map(([dir, icon, label, bytes]) => {
        const b = button('', () => { show[dir] = !show[dir]; render(); }, { className: `sc-flow ${dir}${show[dir] ? ' on' : ' hiddenflow'}`, title: show[dir] ? `Hide ${flowName[dir].toLowerCase()}` : `Show ${flowName[dir].toLowerCase()}` });
        const ok = inCat.filter((r) => !r.error);
        b.setAttribute('aria-pressed', String(show[dir]));
        b.append(glyph(icon, dir), node('span', { className: 'sc-text' }, node('span', { textContent: label }), node('b', { textContent: plural(ok.reduce((n, r) => n + parse(r)[dir], 0), 'item') })),
          node('em', { textContent: Sync.size(ok.reduce((n, r) => n + (r[bytes] || 0), 0)) }));
        return b;
      }));
      const days = [...new Set(rows.map((r) => day(r.at)))];
      const filters = node('div', { className: 'sc-tools' },
        node('div', { className: 'sc-segment' }, ...[['all', 'All'], ...Object.entries(CATS)].map(([key, label]) => button(label, () => { filter = key; render(); }, { className: `${key}${filter === key ? ' on' : ''}` }))),
        button('Clear history', () => Sync.clearActivity(), { className: 'quiet' }));
      body = [flows, filters, ...(!rows.length ? [blank('wait', 'Nothing here', !show.out || !show.in || filter !== 'all' ? 'Nothing matches this filter.' : 'What was synced appears here.')]
        : days.map((d) => {
          const list = rows.filter((r) => day(r.at) === d), total = (k) => Sync.size(list.reduce((n, r) => n + (r[k] || 0), 0));
          const sums = node('em', {}, node('span', { textContent: plural(list.length, 'sync') }), node('span', { className: 'out', textContent: `↑ ${total('sentUp')}` }), node('span', { className: 'in', textContent: `↓ ${total('got')}` }));
          return section(d, sums, ...list.map(row));
        }))];
    } else if (tab === 'problems') {
      body = !failed.length ? [blank('ok', 'No problems', 'Every recorded sync finished without errors.')] : failed.map((r) => {
        const [title, fix] = explain(r.text);
        return section(`${day(r.at)}, ${clock(r.at)}`, r.count ? `Happened ${r.count} times` : '',
          item('error', title, fix, '', 'bad'), node('code', { textContent: r.text }),
          node('div', { className: 'sc-buttons' }, button('Retry', () => Sync.syncNow(), { disabled: off }), button('Connection settings…', () => { box.close(); Settings.open('conn'); }), button('Copy message', () => copy(r.text))));
      });
    } else {
      const trusted = Array.isArray(signedIn) ? signedIn.map((d) => item('device', d.name + (d.self ? ' · this device' : ''), `Signed in ${when(d.since)} · last used ${when(d.used)}`,
        d.self ? button('Sign out', signOut) : button('Sign out', async () => {
          if (!(await confirmBox(`Sign out “${d.name}”?`))) return;
          await Sync.call('mfarevoke', { id: d.id }).then(() => Log.warn(`Signed out device “${d.name}”`, 'auth', 'audit')).catch((e) => toast(e.message));
          loadSignedIn();
        }))) : [empty(typeof signedIn === 'string' ? signedIn : 'Loading…')];
      body = !verified ? [blank('device', 'No devices yet', 'Connect and verify this device to see your devices.')] : [
        section('Online now', String(devices.length), ...(devices.length ? devices.map((d) => item('device', d.name + (d.self ? ' · this device' : ''), d.kind === 'web' ? 'Browser' : 'Desktop app', d.self || d.age < 90000 ? 'Online' : 'Reconnecting…')) : [empty('No devices online.')])),
        section('Signed-in devices', '', ...trusted),
        node('div', { className: 'sc-buttons' }, button('Refresh', () => { beat(); loadSignedIn(); }), button('Sign out all devices', signOutAll, { className: 'danger' }))];
    }
    const scroll = box.querySelector('.scrolling')?.scrollTop || 0, scroller = node('div', { className: shown === tab ? 'scrolling' : 'scrolling fresh' }, ...body);
    shown = tab;
    const [, title, about] = PAGES.find(([key]) => key === tab) || PAGES[0];
    const nav = node('nav', {}, ...PAGES.map(([key, label]) => {
      const b = button('', () => open(key), { className: tab === key ? 'on' : '' }), n = key === 'transfers' ? pendingRows : key === 'problems' ? failed.length : 0;
      b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${NAV[key]}"/></svg>`;
      b.append(node('span', { textContent: label }), ...(n ? [node('sup', { textContent: String(n) })] : []));
      return b;
    }));
    box.replaceChildren(
      node('aside', {}, node('h2', { textContent: 'Sync center' }), nav,
        node('footer', {}, button('Connection settings', () => { box.close(); Settings.open('conn'); }))),
      node('main', {}, node('header', {}, node('div', {}, node('h2', { textContent: title }), node('p', { textContent: about })), button('✕', () => box.close(), { title: 'Close' })), scroller));
    scroller.scrollTop = scroll;
    // countdowns tick without redrawing the whole panel
    const tick = () => { for (const e of box.querySelectorAll('[data-until]')) e.textContent = Number(e.dataset.until) > Date.now() ? e.dataset.text + countdown(Number(e.dataset.until)) : 'Any moment'; };
    tick(); clearInterval(ticker); ticker = setInterval(() => (box.open ? tick() : clearInterval(ticker)), 1000);
    drawing = false;
    if (redraw) { redraw = false; render(); }
  }
  function open(key = 'transfers') {
    tab = { queue: 'overview', activity: 'history' }[key] || key;
    if (!$('syncPanel').open) $('syncPanel').showModal();
    if (tab === 'devices' && verified) { beat(); loadSignedIn(); }
    render();
  }
  // One click on the Sync button syncs right away; it opens the sync center only when syncing is impossible until set up.
  async function force() {
    const c = await Sync.connection();
    if (!c.tok) return open('overview');
    if (!navigator.onLine) return toast('You are offline. Changes are sent when you are back online.');
    busyUntil = Date.now() + 900; // even an instant sync is seen to run
    Sync.syncNow();
    paint();
  }

  async function init(h) {
    host = h;
    Sync.hooks.changed = changed;
    setInterval(() => { if (!document.hidden) paint(); }, 15000); // "2 min ago" stays true
    for (const type of ['online', 'offline']) addEventListener(type, changed);
    changed();
    Sync.hooks.lock = () => { lock(); Sync.status(); };
    const sync = $('sync');
    let held = 0, long = false;
    sync.onclick = () => { if (long) long = false; else force(); };
    // right-click, or press and hold, opens the sync center
    sync.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); open(); };
    sync.addEventListener('pointerdown', (e) => { long = false; if (e.pointerType !== 'mouse') held = setTimeout(() => { long = true; open(); }, 500); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) sync.addEventListener(type, () => clearTimeout(held));
    $('syncPanel').addEventListener('pointerdown', () => { holding = true; });
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { if (holding) setTimeout(() => { holding = false; render(); }, 50); });
    $('lock-go').onclick = openCode;
    $('lock-set').onclick = () => Settings.open('conn');
    $('mfa-ok').onclick = verify;
    $('mfa-re').onclick = () => { send(true); $('mfa-i').focus(); };
    $('mfa-x').onclick = () => $('mfa').close();
    $('mfa').addEventListener('close', () => clearInterval(tick));
    $('mfa-i').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); $('mfa-e').textContent = ''; if (e.target.value.length === 6) verify(); };
    $('mfa-i').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); verify(); } };
    $('pw-toggle').onclick = () => { const show = $('pw').type === 'password'; $('pw').type = show ? 'text' : 'password'; $('pw-toggle').textContent = show ? 'Hide' : 'Show'; };
    $('rtsame').onchange = syncSame;
    $('mfa-out').onclick = signOutAll;
    $('dforget').onclick = async () => {
      if (!(await confirmBox('Forget credentials?\nThe saved link and password are removed. Your notes stay on this device.'))) return;
      const c = await Sync.connection();
      await Sync.saveConnection({ url: '', pass: '', tok: '', last: c.url || c.last });
      Log.info('Saved connection was removed', 'auth', 'audit'); $('cfgDlg').close(); signOutLocal();
    };
    const c = await Sync.connection();
    if (c.url && !c.tok) lock();
  }
  function ready() {
    check();
    setInterval(() => { if (!document.hidden && Date.now() - lastTry >= (tab === 'devices' ? 20000 : 55000)) beat(); }, 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastTry > 20000) beat(); });
    addEventListener('online', () => (verified ? (startRealtime(), beat()) : check()));
    addEventListener('offline', () => stopRealtime());
    addEventListener('pagehide', () => { if (verified) Sync.call('presence', { bye: true }, true).catch(() => {}); });
  }

  return { init, ready, paint, save, center: open };
})();
