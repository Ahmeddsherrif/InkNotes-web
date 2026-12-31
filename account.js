// Sign-in with e-mail code, lock screen, connection settings, realtime push, connected devices and the sync center.
const Account = (() => {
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
    verified = false; stopRealtime(); devices = []; paintChip();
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
    $('o_device').value = Sync.deviceName(); $('url').value = c.url || ''; $('pw').value = c.pass || '';
    $('pw').type = 'password'; $('pw-toggle').textContent = 'Show';
    $('rtsame').checked = localStorage.getItem('inknotes.rtSame') === '1'; $('rtsecret').value = ''; $('rturl').value = rtUrl;
    syncSame();
    const on = !!(c.url && c.tok);
    $('sdstatus').className = `sd-status${on ? '' : ' off'}`;
    $('sdstatus-t').textContent = on ? 'Connected to Google Drive' : c.url ? 'Waiting for the e-mail code' : 'Not connected. Paste your web app link and password.';
    $('mfa-s').textContent = on ? 'On. This device is verified' : c.url ? 'On. This device is not verified yet' : 'Connect first';
    $('mfa-out').hidden = !on; $('dforget').disabled = !c.url;
    $('rtstatus-t').textContent = { off: rtUrl ? 'Set up, not connected' : 'Not set up', connecting: 'Connecting…', live: 'Live: changes arrive instantly' }[rtState];
    if (on) Sync.call('rtinfo').then((i) => { rtUrl = i.url || ''; rtPassword = !!i.hasPassword; $('rturl').value = rtUrl; syncSame(); }).catch(() => {});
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
    const c = await Sync.connection(), url = $('url').value.trim(), pass = $('pw').value, name = $('o_device').value.trim();
    const rturl = $('rturl').value.trim(), same = $('rtsame').checked, secret = same ? pass : $('rtsecret').value.trim();
    const changed = [], linkChanged = url !== (c.url || '') || pass !== (c.pass || '');
    const rtChanged = rturl !== rtUrl || !!$('rtsecret').value || same !== (localStorage.getItem('inknotes.rtSame') === '1');
    if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the web app link that ends in /exec.');
    if (url && !pass) throw new Error('Enter the web app password.');
    if (rturl && !url) throw new Error('Connect the web app before the realtime database.');
    if (rtChanged && rturl && !secret && !rtPassword) throw new Error('Enter a realtime database password, or use the web app password.');
    if (name !== Sync.deviceName()) { localStorage.setItem('inknotes.deviceName', name); changed.push('device name'); }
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
  function signOutLocal() { verified = false; rtUrl = ''; stopRealtime(); devices = []; signedIn = null; paintChip(); unlock(); Sync.status(); }

  // ---------- realtime push ----------
  function stopRealtime() { clearTimeout(rtTimer); stream?.close(); stream = null; setLive('off'); }
  function setLive(value) {
    if (rtState === value) return;
    if (value === 'live') Log.info('Realtime push connected', 'realtime');
    else if (rtState === 'live') Log.warn('Realtime push disconnected', 'realtime');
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
    beating = false; paintChip(); if (tab === 'devices') render();
  }
  function paintChip() {
    const chip = $('devchip');
    chip.hidden = !verified || !devices.length;
    chip.textContent = `● ${devices.length}`;
    chip.title = `${devices.length} connected: ${devices.map((d) => d.name).join(', ')}`;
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
  const row = (icon, tone, name, what, extra) => node('li', {}, glyph(icon, tone), node('div', {}, node('b', { textContent: name }), node('span', { textContent: what })), typeof extra === 'string' ? node('em', { textContent: extra }) : extra);
  const card = (title, note, ...kids) => node('section', { className: 'sy-card' }, node('h4', {}, node('span', { textContent: title }), node('em', { textContent: note })), ...kids);
  const list = (title, note, rows, empty) => card(title, note, rows.length ? node('ul', {}, ...rows) : node('p', { className: 'sy-empty', textContent: empty }));
  const tiles = (items) => node('div', { className: 'sy-tiles' }, ...items.map(([label, value]) => node('div', {}, node('span', { textContent: label }), node('b', { textContent: value }))));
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

  let drawing = false, redraw = false, shown = '', lastShare = 0, ticker = 0;
  async function render() {
    const box = $('syncPanel');
    if (!box.open) return;
    if (drawing) { redraw = true; return; }
    drawing = true;
    const c = await Sync.connection(), w = await Sync.waiting(), info = await Sync.activity(), s = Sync.info, count = w.up.length + w.down.length;
    const failed = info.rows.filter((r) => r.error), syncing = s.state === 'Syncing', online = navigator.onLine;
    const [tone, icon, head, sub] = !c.tok ? ['warn', 'off', c.url ? 'Verification needed' : 'Not connected', 'Everything is saved on this device and queued.']
      : !online ? ['warn', 'off', 'You are offline', 'Changes are sent when you are back online.']
      : syncing ? ['busy', 'sync', 'Syncing', s.progress?.label || 'Starting']
      : s.paused ? ['warn', 'pause', 'Sync is paused', s.resumeAt ? `Resumes at ${clock(s.resumeAt)}.` : 'Changes are queued until you resume.']
      : s.problem ? ['bad', 'error', explain(s.problem)[0], explain(s.problem)[1]]
      : count ? ['busy', 'wait', `${count} item${count === 1 ? '' : 's'} waiting`, 'They upload after a short pause in writing.']
      : ['good', 'ok', 'Everything is in sync', s.last ? `Last synced at ${clock(s.last)}.` : 'Ready.'];

    const share = syncing && s.progress?.total ? Math.round((s.progress.done / s.progress.total) * 100) : syncing ? 0 : !count && c.tok && !s.problem ? 100 : 0;
    const fill = node('i'); fill.style.width = `${syncing ? lastShare : share}%`; lastShare = syncing ? share : 0;
    const bar = node('div', { className: `sy-bar${syncing && !s.progress?.total ? ' loop' : ''}` }, fill);
    bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuenow', share);
    const retry = s.problem && s.retryAt > Date.now() && !s.paused && !syncing ? node('span', { className: 'sy-retry', textContent: `Retrying in ${countdown(s.retryAt)}` }) : null;
    const main = !c.url ? button('Connect…', () => { box.close(); Settings.open('conn'); }, { className: 'primary' })
      : !c.tok ? button('Enter code…', () => { box.close(); openCode(); }, { className: 'primary' })
      : button(syncing ? 'Syncing…' : s.problem ? 'Retry now' : 'Sync now', () => Sync.syncNow(), { className: 'primary', disabled: !online || syncing });
    const hero = node('div', { className: `sy-hero ${tone}` }, glyph(icon, tone), node('div', { className: 'sy-text' }, node('b', { textContent: head }), node('span', { textContent: sub })),
      node('div', { className: 'sy-meter' }, bar, node('small', { textContent: syncing && s.progress?.total ? `${s.progress.done} of ${s.progress.total} changes · ${share}%` : count ? `${count} waiting` : 'Nothing waiting' }), retry),
      node('div', { className: 'sy-actions' }, main, s.paused ? button('Resume', () => Sync.setPaused(false)) : button('Pause', () => Sync.setPaused(true))));

    let body = [];
    if (tab === 'overview') {
      body = [hero,
        card('Connection', '', tiles([['Status', c.tok ? (!online ? 'Offline' : s.problem ? 'Not syncing' : 'Connected') : 'Not connected'], ['Last synced', s.last ? clock(s.last) : 'Not yet'], ['Realtime', { off: 'Off', connecting: 'Connecting', live: 'Live' }[rtState]], ['Devices online', String(devices.length || '—')]])),
        card('Data today', '', tiles([['Uploaded', Sync.size(info.up)], ['Downloaded', Sync.size(info.down)], ['Saved by compression', Sync.size(info.saved)]])),
        card('Pause for', '', node('div', { className: 'chips' }, button('15 minutes', () => Sync.setPaused(true, 15)), button('1 hour', () => Sync.setPaused(true, 60)), button('Until I resume', () => Sync.setPaused(true))))];
    } else if (tab === 'queue') {
      const group = (title, items, icon, empty) => list(title, items.length ? `${items.length} · ${Sync.size(items.reduce((n, x) => n + (x.size || 0), 0))}` : '', items.map((x) => row(icon, '', x.name, x.what, x.size ? `≈ ${Sync.size(x.size)}` : '')), empty);
      body = [hero,
        group('Notebooks, sections and templates', w.up.filter((x) => x.type === 'list'), 'up', 'Nothing to upload.'),
        group('Page ink and text', w.up.filter((x) => x.type === 'ink'), 'up', 'Nothing to upload.'),
        group('Downloads', w.down, 'down', 'Nothing to download.')];
    } else if (tab === 'problems') {
      body = failed.length ? failed.map((r) => {
        const [title, fix] = explain(r.text);
        return node('section', { className: 'sy-card sy-problem' }, node('div', { className: 'sy-line' }, glyph('error', 'bad'), node('div', { className: 'sy-text' }, node('b', { textContent: title }), node('span', { textContent: `${day(r.at)}, ${clock(r.at)}${r.count ? ` · happened ${r.count} times` : ''}` }))),
          node('p', { textContent: fix }), node('code', { textContent: r.text }),
          node('div', { className: 'chips' }, button('Retry', () => Sync.syncNow(), { disabled: !c.tok || !online || syncing }), button('Connection settings…', () => { box.close(); Settings.open('conn'); }), button('Copy message', () => copy(r.text))));
      }) : [node('div', { className: 'sy-none' }, glyph('ok', 'good'), node('b', { textContent: 'No problems' }), node('span', { textContent: 'Sync errors appear here with what to do about them.' }))];
    } else if (tab === 'activity') {
      const rows = info.rows.filter((r) => filter === 'all' || (filter === 'failed') === !!r.error), days = [...new Set(rows.map((r) => day(r.at)))];
      body = [node('div', { className: 'chips' }, ...[['all', 'All'], ['done', 'Completed'], ['failed', 'Failed']].map(([key, label]) => button(label, () => { filter = key; render(); }, { className: filter === key ? 'on' : '' })),
        button('Clear', () => Sync.clearActivity()), button('Open activity log', () => { box.close(); $('open-logs').click(); })),
        ...(days.length ? days.map((d) => list(d, '', rows.filter((r) => day(r.at) === d).map((r) => row(r.error ? 'error' : 'ok', r.error ? 'bad' : 'good', r.error ? explain(r.text)[0] : r.text, clock(r.at) + (r.count ? ` · ${r.count} times` : ''), r.error ? 'Failed' : `↑ ${Sync.size(r.sentUp || 0)}  ↓ ${Sync.size(r.got || 0)}`)), '')) : [node('p', { className: 'sy-empty', textContent: 'Nothing yet.' })])];
    } else {
      const trusted = Array.isArray(signedIn) ? signedIn.map((d) => row('device', '', d.name + (d.self ? ' · this device' : ''), `Signed in ${when(d.since)} · last used ${when(d.used)}`,
        d.self ? button('Sign out', signOut) : button('Sign out', async () => {
          if (!(await confirmBox(`Sign out “${d.name}”?`))) return;
          await Sync.call('mfarevoke', { id: d.id }).then(() => Log.warn(`Signed out device “${d.name}”`, 'auth', 'audit')).catch((e) => toast(e.message));
          loadSignedIn();
        }))) : [];
      body = !verified ? [node('div', { className: 'sy-none' }, glyph('device'), node('b', { textContent: 'No devices yet' }), node('span', { textContent: 'Connect and verify this device to see your devices.' }))] : [
        list('Online now', String(devices.length), devices.map((d) => row('device', 'good', d.name + (d.self ? ' · this device' : ''), d.kind === 'web' ? 'Browser' : 'Desktop app', d.self || d.age < 90000 ? 'Online' : 'Reconnecting…')), 'No devices online.'),
        list('Signed-in devices', '', trusted, typeof signedIn === 'string' ? signedIn : 'Loading…'),
        node('div', { className: 'chips' }, button('Refresh', () => { beat(); loadSignedIn(); }), button('Sign out all devices', signOutAll, { className: 'danger' }))];
    }
    const scroll = box.querySelector('.scrolling')?.scrollTop || 0, scroller = node('div', { className: shown === tab ? 'scrolling' : 'scrolling fresh' }, ...body);
    shown = tab;
    box.replaceChildren(
      node('header', {}, node('div', {}, node('h2', { textContent: 'Sync center' }), node('p', { textContent: head })), button('✕', () => box.close(), { title: 'Close' })),
      node('nav', {}, ...[['overview', 'Overview', 0], ['queue', 'Queue', count], ['problems', 'Problems', failed.length], ['activity', 'Activity', 0], ['devices', 'Devices', 0]]
        .map(([key, label, n]) => { const b = button(label, () => open(key), { className: tab === key ? 'on' : '' }); if (n) b.append(node('sup', { textContent: String(n), className: key === 'problems' ? 'bad' : '' })); return b; })),
      scroller,
      node('footer', {}, button('Connection settings…', () => { box.close(); Settings.open('conn'); }), button('Activity log', () => { box.close(); $('open-logs').click(); })));
    scroller.scrollTop = scroll;
    requestAnimationFrame(() => { fill.style.width = `${share}%`; });
    // the retry countdown ticks without redrawing the whole panel
    clearInterval(ticker);
    if (retry) ticker = setInterval(() => { if (!box.open || !retry.isConnected || Date.now() >= s.retryAt) clearInterval(ticker); else retry.textContent = `Retrying in ${countdown(s.retryAt)}`; }, 1000);
    drawing = false;
    if (redraw) { redraw = false; render(); }
  }
  function open(key = 'overview') {
    tab = key;
    if (!$('syncPanel').open) $('syncPanel').showModal();
    if (key === 'devices' && verified) { beat(); loadSignedIn(); }
    render();
  }

  // ---------- quick menu (right-click or long-press the Sync button) ----------
  async function quickMenu(anchor) {
    const c = await Sync.connection(), s = Sync.info, m = $('menu'), r = anchor.getBoundingClientRect();
    const item = (label, run) => (run ? button(label, () => { m.hidden = true; run(); }) : node('h4', { textContent: label }));
    m.replaceChildren(...[
      item(s.problem || s.state),
      c.tok && item('Sync now', () => Sync.syncNow()),
      s.paused ? item('Resume sync', () => Sync.setPaused(false)) : item('Pause for 1 hour', () => Sync.setPaused(true, 60)),
      !s.paused && item('Pause until I resume', () => Sync.setPaused(true)),
      item('Views'), item('Sync center', () => open()), item('Waiting changes', () => open('queue')), item('Devices', () => open('devices')), item('Activity log', () => $('open-logs').click()),
      item('Account'), item('Connection settings…', () => Settings.open('conn')),
      c.tok ? item('Sign out this device', signOut) : c.url && item('Enter code…', openCode)
    ].filter(Boolean));
    m.hidden = false;
    m.style.left = `${Math.max(4, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 4))}px`;
    m.style.top = `${r.bottom + 4}px`;
  }

  async function init(h) {
    host = h;
    Sync.hooks.changed = render;
    Sync.hooks.lock = () => { lock(); Sync.status(); };
    const sync = $('sync');
    let held = 0, long = false;
    sync.onclick = () => { if (long) long = false; else open(); };
    sync.oncontextmenu = (e) => { e.preventDefault(); quickMenu(sync); };
    sync.addEventListener('pointerdown', (e) => { long = false; if (e.pointerType !== 'mouse') held = setTimeout(() => { long = true; quickMenu(sync); }, 500); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) sync.addEventListener(type, () => clearTimeout(held));
    $('devchip').onclick = () => open('devices');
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
