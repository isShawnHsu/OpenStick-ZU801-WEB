/* MSM8916 Manager - page renderers */
function get(o, path, def) {
  try {
    var v = path.split('.').reduce(function (a, k) { return a == null ? undefined : a[k]; }, o);
    return v === undefined || v === null ? def : v;
  } catch (e) { return def; }
}

function card(title, body, extra) {
  return '<section class="card">' +
    (title ? '<div class="card-head"><h2>' + esc(title) + '</h2>' + (extra || '') + '</div>' : '') +
    '<div class="card-body">' + body + '</div></section>';
}

function pageHead(title, subtitle, actions) {
  return '<div class="page-head"><div><h1>' + esc(title) + '</h1>' +
    (subtitle ? '<p class="muted">' + esc(subtitle) + '</p>' : '') + '</div>' +
    '<div class="head-actions">' + (actions || '') + '</div></div>';
}

function kv(label, value, kind) {
  return '<div class="kv"><span class="k">' + esc(label) + '</span><span class="v ' + (kind || '') + '">' + value + '</span></div>';
}

// blockingUnlock reports whether an "unlock required" value actually stops the
// modem. PIN2/PUK2 only guard fixed dialing and stay reported after PIN1 is
// unlocked, so showing them as a warning makes a working SIM look locked.
function blockingUnlock(u) {
  u = String(u || '').toLowerCase().trim();
  if (!u || u === 'none') return false;
  return u !== 'sim-pin2' && u !== 'sim-puk2';
}

function field(label, inner, hint, cls) {
  return '<label class="field' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span>' + inner +
    (hint ? '<small class="muted">' + esc(hint) + '</small>' : '') + '</label>';
}

function txt(name, value, ph, type) {
  return '<input type="' + (type || 'text') + '" name="' + attr(name) + '" value="' + attr(value == null ? '' : value) + '" placeholder="' + attr(ph || '') + '">';
}

function sel(name, value, options) {
  var html = '<select name="' + attr(name) + '">';
  options.forEach(function (o) {
    html += '<option value="' + attr(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
  });
  return html + '</select>';
}

function check(name, checked, label) {
  return '<label class="check"><input type="checkbox" name="' + attr(name) + '"' + (checked ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
}

// dataSwitch renders the single cellular-data on/off control. Turning it on
// dials the current APN; turning it off disconnects without touching the APN
// selection or the bridge configuration. It is disabled while flight mode is
// on because the modem is powered down.
function dataSwitch(connected, flightMode) {
  if (flightMode) {
    return '<button class="ghost" type="button" disabled title="' + attr(t('cell.flightActive')) + '">' + esc(t('cell.dataOn')) + '</button>';
  }
  return connected
    ? '<button class="ghost" data-action="modem-disconnect">' + esc(t('cell.dataOff')) + '</button>'
    : '<button class="primary" data-action="modem-connect">' + esc(t('cell.dataOn')) + '</button>';
}

// flightButton toggles the cellular radio while leaving WiFi running.
function flightButton(on) {
  return on
    ? '<button class="primary" data-action="flight-off">' + esc(t('cell.flightDisable')) + '</button>'
    : '<button class="ghost" data-action="flight-on">' + esc(t('cell.flightEnable')) + '</button>';
}

function ifaceTable(net, showAll) {
  var list = get(net, 'interfaces', []);
  if (!showAll) {
    // Keep the status page focused: hide loopback and the unused Qualcomm
    // BAM-DMUX channels (wwan1..wwan7). The network page still shows all.
    list = list.filter(function (i) {
      var name = (i && i.name) || '';
      if (name === 'lo') return false;
      if (/^wwan[1-9][0-9]*$/.test(name) && String((i && i.state) || '').toLowerCase() !== 'up' && !(i && i.address)) return false;
      return true;
    });
  }
  if (!list.length) return '<p class="muted">' + esc(t('common.none')) + '</p>';
  var rows = list.map(function (i) {
    var addr = i.address ? i.address + '/' + i.prefix : '-';
    return '<tr><td><strong>' + esc(i.name) + '</strong>' + (i.default ? ' ' + pill(t('net.default'), 'ok') : '') +
      (i.wireless ? ' ' + pill(t('net.wireless'), '') : '') + '</td>' +
      '<td>' + esc(addr) + '</td><td>' + esc(i.mac || '-') + '</td><td>' + esc(i.state || '-') + '</td>' +
      '<td>' + esc(bytes(i.rx_bytes)) + '<br><span class="muted">' + esc(bytes(i.tx_bytes)) + '</span></td></tr>';
  }).join('');
  return '<div class="table-wrap"><table><thead><tr><th>' + esc(t('common.interface')) + '</th><th>IP</th><th>MAC</th><th>' + esc(t('net.state')) + '</th><th>RX / TX</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}

/* ---------------------------------------------------------------- login */

function loginView() {
  var noPass = state.session && state.session.password_set === false;
  return '<div class="login-wrap"><div class="login-card">' +
    '<div class="brand big"><span class="dot ok"></span> MSM8916 Manager</div>' +
    '<p class="muted">' + esc(t('login.subtitle')) + '</p>' +
    (noPass ? '<div class="note bad">' + esc(t('login.no_password')) + '</div>' : '') +
    '<form data-form="login" class="stack">' +
    field(t('login.username'), '<input type="text" name="username" autocomplete="username" required>') +
    field(t('login.password'), '<input type="password" name="password" autocomplete="current-password" required autofocus>') +
    '<div class="note bad" id="login-error" role="alert" hidden></div>' +
    '<button class="primary wide" type="submit">' + esc(t('login.submit')) + '</button>' +
    '</form>' +
    '<p class="muted small">' + esc(t('login.secure')) + '</p>' +
    '<button class="ghost" data-action="toggle-lang">' + (state.lang === 'zh' ? 'English' : '中文') + '</button>' +
    '</div></div>';
}

/* ---------------------------------------------------------------- dashboard */

function dashboardView(d) {
  var modem = d.modem || {};
  var info = modem.info || {};
  var wifi = d.wifi || {};
  var bridge = d.bridge || {};
  var sys = d.system || {};
  var tr = d.traffic || {};
  var net = d.network || {};
  var clients = d.clients || [];
  var online = clients.filter(function (c) { return c.online; }).length;
  var q = Number(info.signal_quality || 0);
  var cellBody;
  if (modem.flight_mode) {
    cellBody = '<div class="note warn">' + esc(t('cell.flightActive')) + '</div>' +
      '<p class="muted small">' + esc(t('cell.flightHint')) + '</p>' +
      '<div class="btn-row">' + flightButton(true) + '</div>';
  } else if (modem.modem_found) {
    cellBody = kv(t('dash.operator'), esc(info.operator_name || '-')) +
      kv(t('dash.registration'), esc(info.registration || '-')) +
      kv(t('dash.tech'), esc((info.access_tech || []).join(', ') || '-')) +
      kv(t('dash.signal'), '<span class="meter-val">' + bar(q, signalKind(q)) + '<span class="small">' + q + '%</span></span>') +
      kv('IP', esc(modem.ip || '-')) +
      kv('APN', esc(modem.profile || info.apn || '-')) +
      (modem.connected ? pill(t('common.connected'), 'ok') : pill(t('common.disconnected'), 'bad')) +
      '<div class="btn-row">' + dataSwitch(modem.connected) + flightButton(false) + '</div>';
  } else {
    cellBody = '<div class="note warn">' + esc(t('dash.noModem')) + '</div>' +
      '<div class="btn-row">' + flightButton(false) + '</div>';
  }

  var simBody = modem.sim_present
    ? kv('IMSI', esc(shortMask(get(modem, 'sim.imsi', ''), 8))) +
      kv('ICCID', esc(shortMask(get(modem, 'sim.iccid', ''), 10))) +
      kv(t('dash.operator'), esc(get(modem, 'sim.operator_name', '-') || '-')) +
      (blockingUnlock(info.unlock_required) ? '<div class="note warn">' + esc(t('dash.unlock')) + ': ' + esc(info.unlock_required) + '</div>' : '') +
      (info.unlock_note ? '<div class="note small">' + esc(t('dash.pin2Note')) + '</div>' : '')
    : '<div class="note warn">' + esc(t('dash.noSim')) + '</div>' +
      (bridge.active ? '<p class="small muted">' + esc(t('bridge.active')) + '</p>' : '');

  var wifiBody = kv(t('wifi.ssid'), esc(wifi.ssid || '-')) +
    kv(t('common.channel'), esc(wifi.channel || '-')) +
    kv(t('dash.connections'), esc(online)) +
    (wifi.bridge ? pill(t('wifi.bridgeActive'), 'warn') : (wifi.active ? pill(t('common.enabled'), 'ok') : pill(t('common.disabled'), 'bad'))) +
    '<div class="btn-row"><button class="ghost" data-action="wifi-restart">' + esc(wifi.active ? t('dash.restartWifi') : t('wifi.start')) + '</button></div>';

  var bridgeBody = (bridge.active ? pill(t('dash.bridgeOn'), 'ok') : pill(t('dash.bridgeOff'), 'bad')) +
    kv(t('dash.upstream'), esc(bridge.upstream_ssid || get(bridge, 'config.upstream_ssid', '-') || '-')) +
    kv(t('bridge.ap'), esc(bridge.ap_interface || wifi.ap_interface || '-')) +
    kv(t('common.channel'), esc(bridge.channel || '-')) +
    (bridge.last_error ? '<div class="note bad small">' + esc(bridge.last_error) + '</div>' : '') +
    '<div class="btn-row"><button class="' + (bridge.active ? 'ghost' : 'primary') + '" data-action="bridge-toggle">' +
    esc(bridge.active ? t('dash.closeBridge') : t('dash.openBridge')) + '</button>' +
    '<a class="btn ghost" href="#/bridge">' + esc(t('common.details')) + '</a></div>';

  var temp = Number(get(sys, 'cpu.temp_c', 0));
  var tempKind = temp >= 75 ? 'bad' : temp >= 60 ? 'warn' : 'ok';
  var memUsed = Number(get(sys, 'memory.used', 0));
  var memTotal = Number(get(sys, 'memory.total', 0));
  var memPct = memTotal ? (memUsed / memTotal * 100) : 0;
  var sysBody =
    kv(t('dash.temp'), '<span class="' + tempKind + '">' + temp.toFixed(1) + ' °C</span>') +
    kv(t('dash.freq'), esc(get(sys, 'cpu.freq_mhz', '-') + ' MHz')) +
    kv(t('dash.governor'), esc(get(sys, 'cpu.governor', '-'))) +
    kv(t('common.memory'), '<span class="meter-val">' + bar(memPct) + '<span class="small">' + esc(bytes(memUsed)) + ' / ' + esc(bytes(memTotal)) + '</span></span>') +
    kv(t('common.load'), esc(get(sys, 'load_text', '-') || (Number(get(sys, 'load1', 0)).toFixed(2)))) +
    kv(t('dash.uptime'), esc(sys.uptime_text || '-')) +
    kv(t('common.disk'), esc(bytes(sys.disk_used || 0)) + ' / ' + esc(bytes(sys.disk_total || 0)));

  var quota = Number(tr.quota_bytes || 0);
  var quotaPct = Number(tr.quota_percent || 0);
  var trBody = kv(t('traffic.total'), '<strong>' + esc(bytes(tr.total || 0)) + '</strong>') +
    kv(t('traffic.rx'), esc(bytes(tr.rx || 0))) +
    kv(t('traffic.tx'), esc(bytes(tr.tx || 0))) +
    kv(t('dash.now'), esc(rate(tr.rx_rate || 0)) + ' / ' + esc(rate(tr.tx_rate || 0))) +
    (quota > 0 ? kv(t('common.quota'), '<span class="meter-val">' + bar(quotaPct, quotaPct >= 90 ? 'bad' : quotaPct >= 70 ? 'warn' : '') + '<span class="small">' + esc(pct(quotaPct)) + '</span></span>') : '') +
    (tr.quota_blocked ? '<div class="note warn">' + esc(t('traffic.blockedHint')) + ' <a class="btn ghost small" href="#/traffic">' + esc(t('traffic.unblock')) + '</a></div>' : '') +
    '<div class="btn-row"><a class="btn ghost" href="#/traffic">' + esc(t('common.details')) + '</a></div>';

  return pageHead(t('dash.title'), sys.hostname || '', '<button class="ghost" data-action="reload">' + esc(t('dash.refresh')) + '</button>') +
    '<div class="grid">' +
    card(t('dash.wifi'), wifiBody) +
    card(t('dash.bridge'), bridgeBody) +
    card(t('dash.system'), sysBody) +
    card(t('dash.traffic'), trBody) +
    card(t('dash.cellular'), cellBody) +
    card(t('dash.sim'), simBody) +
    '</div>' +
    card(t('dash.interfaces'), ifaceTable(net), '<a class="btn ghost small" href="#/network">' + esc(t('common.details')) + '</a>') +
    card(t('dash.quick'), '<div class="quick">' +
      (modem.flight_mode ? '' : '<button data-action="' + (modem.connected ? 'modem-disconnect' : 'modem-connect') + '">' + esc(modem.connected ? t('cell.dataOff') : t('cell.dataOn')) + '</button>') +
      '<button data-action="' + (modem.flight_mode ? 'flight-off' : 'flight-on') + '">' + esc(modem.flight_mode ? t('cell.flightDisable') : t('cell.flightEnable')) + '</button>' +
      '<button data-action="wifi-restart">' + esc(wifi.active ? t('dash.restartWifi') : t('wifi.start')) + '</button>' +
      '<button data-action="bridge-toggle">' + esc(bridge.active ? t('dash.closeBridge') : t('dash.openBridge')) + '</button>' +
      '<a class="btn ghost" href="#/clients">' + esc(t('nav.clients')) + '</a>' +
      '<a class="btn ghost" href="#/system">' + esc(t('nav.system')) + '</a></div>');
}

/* ---------------------------------------------------------------- network */

function networkView(net) {
  var dns = (net.dns || []).map(function (d) { return '<code>' + esc(d) + '</code>'; }).join(' ') || '-';
  var out = state.cache.toolOutput || '';
  return pageHead(t('net.title'), '', '<button class="ghost" data-action="reload">' + esc(t('common.refresh')) + '</button>') +
    card(t('net.interfaces'), ifaceTable(net, true) + '<p class="muted small">' + esc(t('net.muxNote')) + '</p>') +
    card(t('net.routes'), kv(t('net.gateway'), esc(net.gateway || '-')) + kv(t('net.default'), esc(net.default_iface || '-')) + kv(t('net.dns'), dns)) +
    card(t('net.tools'),
      '<div class="tools-grid">' +
      '<form data-form="ping" class="stack">' +
      '<input type="hidden" name="host" value="' + attr(DEFAULT_PING_HOST) + '">' +
      '<button class="primary" type="submit">' + esc(t('net.ping')) + ' ' + esc(DEFAULT_PING_HOST) + '</button></form>' +
      '<form data-form="dns" class="stack">' +
      '<input type="hidden" name="host" value="' + attr(DEFAULT_DNS_HOST) + '">' +
      '<button class="primary" type="submit">' + esc(t('net.dnsLookup')) + ' ' + esc(DEFAULT_DNS_HOST) + '</button></form>' +
      '</div>' +
      '<p class="muted small">' + esc(t('net.pingNote')) + '</p>' +
      '<h3>' + esc(t('net.output')) + '</h3><pre class="logs">' + esc(out || t('net.noOutput')) + '</pre>');
}

/* ---------------------------------------------------------------- cellular */

function apnForm(p) {
  p = p || {};
  return '<form data-form="apn" class="stack form-box">' +
    '<input type="hidden" name="id" value="' + attr(p.id || '') + '">' +
    '<div class="form-grid">' +
    field(t('cell.profileName'), txt('name', p.name || '', '中国移动')) +
    field('APN', txt('apn', p.apn || '', 'cmnet')) +
    field(t('cell.user'), txt('user', p.user || '', '')) +
    field(t('cell.password'), txt('password', p.password || '', '', 'password')) +
    field(t('cell.auth'), sel('auth', p.auth || 'none', [['none', 'None'], ['pap', 'PAP'], ['chap', 'CHAP'], ['mschap', 'MSCHAP'], ['mschapv2', 'MSCHAPv2']])) +
    field(t('cell.ipType'), sel('ip_type', p.ip_type || 'ipv4', [['ipv4', 'IPv4'], ['ipv4v6', 'IPv4/IPv6'], ['ipv6', 'IPv6']])) +
    '</div>' +
    check('activate', !p.id, t('cell.saveAndConnect')) +
    '<div class="btn-row"><button class="primary" type="submit">' + esc(t('common.save')) + '</button>' +
    '<button class="ghost" type="button" data-action="apn-cancel">' + esc(t('common.cancel')) + '</button></div></form>';
}

function cellularView(r) {
  var st = r.status || {};
  var info = st.info || {};
  var profiles = r.profiles || [];
  var active = r.active_profile || '';
  var editing = state.editingAPN;
  var editProfile = null;
  if (editing && editing !== 'new') {
    profiles.forEach(function (p) { if (p.id === editing) editProfile = p; });
  }
  var rows = profiles.map(function (p) {
    return '<tr><td><strong>' + esc(p.name) + '</strong>' + (p.id === active ? ' ' + pill(t('common.active'), 'ok') : '') + '</td>' +
      '<td><code>' + esc(p.apn) + '</code></td><td>' + esc(p.auth || 'none') + '</td><td>' + esc(p.ip_type || 'ipv4') + '</td>' +
      '<td class="row-actions">' +
      '<button class="small ghost" data-action="apn-connect" data-id="' + attr(p.id) + '">' + esc(t('cell.connect')) + '</button>' +
      '<button class="small ghost" data-action="apn-edit" data-id="' + attr(p.id) + '">' + esc(t('common.edit')) + '</button>' +
      '<button class="small danger" data-action="apn-delete" data-id="' + attr(p.id) + '">' + esc(t('common.delete')) + '</button></td></tr>';
  }).join('');

  var statusBody;
  if (st.flight_mode) {
    statusBody = '<div class="note warn">' + esc(t('cell.flightActive')) + '</div>' +
      '<p class="muted small">' + esc(t('cell.flightHint')) + '</p>' +
      '<div class="btn-row">' + flightButton(true) + '</div>';
  } else if (st.modem_found) {
    statusBody = '<div class="status-line">' + (st.connected ? pill(t('common.connected'), 'ok') : pill(t('common.disconnected'), 'bad')) +
      pill(info.state || t('common.unknown'), '') + '</div>' +
      '<div class="grid two">' +
      kv(t('cell.operator'), esc(info.operator_name || '-')) +
      kv(t('cell.registration'), esc(info.registration || '-')) +
      kv(t('cell.packet'), esc(info.packet_service || '-')) +
      kv(t('cell.tech'), esc((info.access_tech || []).join(', ') || '-')) +
      kv(t('cell.signalQuality'), '<span class="meter-val">' + bar(info.signal_quality || 0, signalKind(info.signal_quality)) + '<span class="small">' + esc(info.signal_quality || 0) + '%</span></span>') +
      kv('IP', esc(st.ip || '-')) +
      kv(t('cell.imei'), esc(info.imei || '-')) +
      kv(t('cell.firmware'), esc(info.revision || '-')) +
      kv(t('cell.connectionManager'), esc(st.connection_manager || '-')) +
      kv(t('cell.activeProfile'), esc(active || '-')) +
      '</div>' +
      '<div class="btn-row">' + dataSwitch(st.connected) + flightButton(false) +
      '<button class="ghost" data-action="modem-reset">' + esc(t('cell.resetModem')) + '</button></div>';
  } else {
    statusBody = '<div class="note warn">' + esc(t('dash.noModem')) + '</div>' +
      '<div class="btn-row">' + flightButton(false) + '</div>';
  }

  var simBody = st.sim_present
    ? kv('IMSI', esc(get(st, 'sim.imsi', '-') || '-')) + kv('ICCID', esc(get(st, 'sim.iccid', '-') || '-')) +
      kv(t('cell.operator'), esc(get(st, 'sim.operator_name', '-') || '-')) +
      (blockingUnlock(get(st, 'info.unlock_required', ''))
        ? '<div class="note warn">' + esc(t('dash.unlock')) + ': ' + esc(get(st, 'info.unlock_required', '')) + '</div>' : '') +
      (get(st, 'info.unlock_note', '') ? '<div class="note small">' + esc(t('dash.pin2Note')) + '</div>' : '')
    : '<div class="note warn">' + esc(t('cell.noSim')) + '</div>';

  var ops = state.cache.operators;
  var opHtml = '';
  if (ops && ops.length) {
    opHtml = '<div class="op-list">' + ops.map(function (o) {
      return '<div class="op"><div><strong>' + esc(o.name || o.code) + '</strong><div class="muted small">' + esc(o.code) + ' · ' + esc((o.tech || []).join(', ')) + ' · ' + esc(o.status || '') + '</div></div>' +
        '<button class="small" data-action="operator-register" data-code="' + attr(o.code) + '">' + esc(t('cell.register')) + '</button></div>';
    }).join('') + '</div>';
  } else {
    opHtml = '<p class="muted">' + esc(t('cell.scanEmpty')) + '</p>';
  }

  return pageHead(t('cell.title'), '', '<button class="ghost" data-action="reload">' + esc(t('common.refresh')) + '</button>') +
    card(t('cell.status'), statusBody) +
    card(t('dash.sim'), simBody) +
    card(t('cell.profiles'), '<div class="btn-row top"><button class="primary small" data-action="apn-new">' + esc(t('cell.addProfile')) + '</button></div>' +
      (rows ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('common.name')) + '</th><th>APN</th><th>' + esc(t('cell.auth')) + '</th><th>IP</th><th class="row-actions">' + esc(t('common.actions')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">' + esc(t('common.none')) + '</p>') +
      (editing ? '<h3>' + esc(editing === 'new' ? t('cell.addProfile') : t('cell.editProfile')) + '</h3>' + apnForm(editProfile) : ''),
      '<button class="ghost small" data-action="modem-scan">' + esc(t('cell.scanOperators')) + '</button>') +
    card(t('cell.modes'),
      '<form data-form="modes" class="inline-form">' +
      sel('modes', r.allowed_modes || 'auto', [['auto', 'Auto'], ['4g', '4G only'], ['4g3g', '4G/3G'], ['3g', '3G only'], ['2g', '2G only']]) +
      '<button class="primary" type="submit">' + esc(t('common.save')) + '</button></form>' +
      '<div class="muted small">' + esc(t('cell.connectionManager')) + ': ' + esc(r.connection_manager || 'auto') + '</div>') +
    card(t('cell.scanOperators'), opHtml, '<button class="ghost small" data-action="operator-home">' + esc(t('cell.registerHome')) + '</button>') +
    card(t('cell.ussd'),
      '<form data-form="ussd" class="inline-form">' + txt('code', '', '*100#') +
      '<button class="primary" type="submit">' + esc(t('common.send')) + '</button></form>' +
      '<p class="muted small">' + esc(t('cell.ussdHint')) + '</p>' +
      '<form data-form="ussd-respond" class="inline-form">' + txt('code', '', t('cell.replyCode')) +
      '<button class="ghost" type="submit">' + esc(t('common.reply')) + '</button></form>' +
      (state.cache.ussd ? '<pre class="logs">' + esc(state.cache.ussd) + '</pre>' : '')) +
    card(t('cell.simPin'),
      '<form data-form="pin" class="form-grid">' +
      field(t('cell.pin'), '<input type="text" name="pin" inputmode="numeric" pattern="[0-9]{4,8}" required>') +
      field(t('cell.puk'), '<input type="text" name="puk" inputmode="numeric" pattern="[0-9]{8}">') +
      '<div class="btn-row"><button class="primary" type="submit">' + esc(t('cell.unlock')) + '</button></div></form>');
}

/* ---------------------------------------------------------------- SMS */

function smsForwardTypeLabel(type) {
  if (type === 'dingtalk') return t('sms.forwardDingtalk');
  if (type === 'feishu') return t('sms.forwardFeishu');
  return t('sms.forwardBark');
}

function smsForwardUrlPlaceholder(type) {
  if (type === 'dingtalk') return t('sms.forwardUrlDingtalk');
  if (type === 'feishu') return t('sms.forwardUrlFeishu');
  return t('sms.forwardUrlBark');
}

// smsForwardDefaultUrl is prefilled when switching channel types, but only if
// the field still holds the previous default (custom URLs are never overwritten).
function smsForwardDefaultUrl(type) {
  return type === 'bark' ? 'https://api.day.app' : '';
}

// smsForwardGuide renders the setup instructions for the selected channel.
function smsForwardGuide(type) {
  var key = 'sms.guideBark', titleKey = 'sms.guideBarkTitle';
  if (type === 'dingtalk') { key = 'sms.guideDingtalk'; titleKey = 'sms.guideDingtalkTitle'; }
  else if (type === 'feishu') { key = 'sms.guideFeishu'; titleKey = 'sms.guideFeishuTitle'; }
  var steps = String(t(key) || '').split('\n').filter(function (line) { return line.trim() !== ''; });
  return '<div class="forward-guide">' +
    '<div class="guide-title">' + esc(t(titleKey)) + '</div>' +
    '<ol>' + steps.map(function (line) {
      return '<li>' + esc(line.replace(/^\s*\d+[.、]\s*/, '')) + '</li>';
    }).join('') + '</ol></div>';
}

function smsForwardTargetForm(p, i) {
  p = p || {};
  var type = p.type || 'bark';
  return '<form data-form="sms-forward-provider" class="forward-item">' +
    '<input type="hidden" name="index" value="' + attr(i) + '">' +
    '<div class="forward-head"><strong>' + esc(p.name || smsForwardTypeLabel(type)) + '</strong>' +
      (p.enabled ? pill(t('common.enabled'), 'ok') : pill(t('common.disabled'), '')) + '</div>' +
    '<div class="form-grid">' +
      field(t('sms.forwardType'), sel('type', type, [['bark', t('sms.forwardBark')], ['dingtalk', t('sms.forwardDingtalk')], ['feishu', t('sms.forwardFeishu')]])) +
      field(t('sms.forwardName'), txt('name', p.name || '', smsForwardTypeLabel(type))) +
      field(t('sms.forwardUrl'), txt('url', p.url || '', smsForwardUrlPlaceholder(type))) +
      field(t('sms.forwardToken'), txt('token', p.token || '', 'Bark device key')) +
      field(t('sms.forwardSecret'), txt('secret', p.secret || '', ''), t('sms.forwardSecretHint')) +
      field(t('sms.forwardGroup'), txt('group', p.group || '', '')) +
      field(t('sms.forwardSound'), txt('sound', p.sound || '', '')) +
    '</div>' +
    '<div class="forward-guide-wrap">' + smsForwardGuide(type) + '</div>' +
    '<div class="btn-row">' + check('enabled', p.enabled, t('sms.forwardEnableItem')) +
      '<button class="primary small" type="submit">' + esc(t('common.save')) + '</button>' +
      '<button class="ghost small" type="button" data-action="sms-forward-test" data-index="' + attr(i) + '">' + esc(t('sms.forwardTest')) + '</button>' +
      '<button class="danger small" type="button" data-action="sms-forward-delete" data-index="' + attr(i) + '">' + esc(t('common.delete')) + '</button>' +
    '</div></form>';
}

function smsForwardView(fwd, error) {
  fwd = fwd || {};
  var providers = fwd.providers || [];
  var items = providers.map(function (p, i) { return smsForwardTargetForm(p, i); }).join('');
  var errNote = error ? '<div class="note bad">' + esc(error) + '</div>' : '';
  return card(t('sms.forward'),
    errNote +
    '<form data-form="sms-forward" class="stack">' +
      check('enabled', fwd.forward_enabled, t('sms.forwardEnable')) +
      field(t('sms.forwardInterval'), '<input type="number" name="poll_seconds" min="15" max="3600" value="' + attr(fwd.poll_seconds || 60) + '">') +
      '<p class="muted small">' + esc(t('sms.forwardHint')) + '</p>' +
      '<button class="primary" type="submit">' + esc(t('common.save')) + '</button>' +
    '</form>' +
    '<div class="forward-list">' + (items || '<p class="muted">' + esc(t('sms.forwardEmpty')) + '</p>') + '</div>' +
    '<form data-form="sms-forward-add" class="stack forward-add">' +
      '<h3>' + esc(t('sms.forwardAdd')) + '</h3>' +
      '<div class="form-grid">' +
        field(t('sms.forwardType'), sel('type', 'bark', [['bark', t('sms.forwardBark')], ['dingtalk', t('sms.forwardDingtalk')], ['feishu', t('sms.forwardFeishu')]])) +
        field(t('sms.forwardName'), txt('name', '', '')) +
        field(t('sms.forwardUrl'), txt('url', '', smsForwardUrlPlaceholder('bark'))) +
        field(t('sms.forwardToken'), txt('token', '', 'Bark device key')) +
        field(t('sms.forwardSecret'), txt('secret', '', ''), t('sms.forwardSecretHint')) +
      '</div>' +
      '<div class="forward-guide-wrap">' + smsForwardGuide('bark') + '</div>' +
      '<p class="muted small">' + esc(t('sms.forwardAddHint')) + '</p>' +
      '<div class="btn-row"><button class="primary" type="submit">' + esc(t('sms.forwardAdd')) + '</button></div>' +
    '</form>');
}

function smsView(r, smsError, fwdError) {
  r = r || {};
  var reasonKey = r.reason_code ? 'sms.reason.' + r.reason_code : '';
  var reasonText = reasonKey ? t(reasonKey) : '';
  if (reasonText === reasonKey) reasonText = '';
  var unavailable = r.available === false
    ? (reasonText || r.reason || t('sms.unavailable'))
    : '';
  var list = r.messages || [];
  var items = list.map(function (m) {
    return '<div class="sms-item' + (m.read ? '' : ' unread') + '">' +
      '<div class="sms-main"><div><strong>' + esc(m.number || '-') + '</strong> ' +
      (!m.read ? pill(t('sms.unread'), 'warn') : '') + '</div>' +
      '<div class="muted small">' + esc(m.timestamp || '') + '</div>' +
      '<div class="sms-preview">' + esc(m.data ? t('sms.dataMessage') : (m.text || '')) + '</div></div>' +
      '<div class="sms-actions"><button class="small" data-action="sms-open" data-id="' + attr(m.id) + '">' + esc(t('common.details')) + '</button>' +
      '<button class="small danger" data-action="sms-delete" data-id="' + attr(m.id) + '">' + esc(t('common.delete')) + '</button></div></div>';
  }).join('');

  var compose = card(t('sms.compose'), '<form data-form="sms" class="stack">' +
    '<div class="form-grid">' +
    field(t('sms.number'), '<input type="text" name="number" inputmode="tel" placeholder="+8613800138000" required>') +
    field(t('sms.text'), '<textarea name="text" rows="4" maxlength="1000" required></textarea>') +
    '</div><button class="primary" type="submit">' + esc(t('sms.send')) + '</button></form>');

  // 没插卡 / ModemManager 不可用时只提示一句，不再把发送框和列表藏起来。
  var notice = smsError
    ? '<div class="note bad">' + esc(smsError) + '</div>'
    : unavailable
      ? '<div class="note warn">' + esc(unavailable) + '</div>'
      : '';

  var actions =
    '<button class="ghost" data-action="sms-read-all">' + esc(t('sms.markAll')) + '</button>' +
    '<button class="danger" data-action="sms-delete-all">' + esc(t('sms.deleteAll')) + '</button>';

  return pageHead(t('sms.title'), r.unread ? r.unread + ' ' + t('sms.unread') : '', actions) +
    notice +
    compose +
    card(t('sms.list'), items || '<p class="muted">' + esc(t('sms.empty')) + '</p>') +
    smsForwardView(state.cache.smsForward, fwdError);
}

/* ---------------------------------------------------------------- WiFi */

function wifiView(r) {
  var st = r.status || {};
  var c = r.config || {};
  var channelOptions = [[0, t('wifi.auto')]];
  for (var ch = 1; ch <= 14; ch++) channelOptions.push([ch, String(ch)]);
  var scan = state.cache.wifiScan;
  var scanHtml = '';
  if (scan && scan.length) {
    scanHtml = '<div class="scan-list">' + scan.map(function (n) {
      return '<div class="scan-item"><div><strong>' + esc(n.ssid) + '</strong>' +
        '<div class="muted small">' + esc(n.security) + ' · ' + esc(n.channel || '-') + ' · ' + esc(n.signal) + '%</div></div>' +
        '<div class="btn-row"><button class="small ghost" data-action="wifi-use-ssid" data-ssid="' + attr(n.ssid) + '">' + esc(t('wifi.useSsid')) + '</button></div></div>';
    }).join('') + '</div>';
  } else {
    scanHtml = '<p class="muted">' + esc(t('wifi.scanEmpty')) + '</p>';
  }
  var wifiActions = st.active
    ? '<button class="ghost" data-action="wifi-restart">' + esc(t('wifi.restart')) + '</button>' +
      '<button class="danger" data-action="wifi-stop">' + esc(t('wifi.stop')) + '</button>'
    : '<button class="primary" data-action="wifi-restart">' + esc(t('wifi.start')) + '</button>';

  return pageHead(t('wifi.title'), st.ssid || '', wifiActions) +
    (st.bridge ? '<div class="note warn">' + esc(t('wifi.bridgeActive')) + '</div>' : '') +
    card(t('wifi.status'),
      '<div class="status-line">' + (st.active ? pill(t('common.enabled'), 'ok') : pill(t('common.disabled'), 'bad')) +
      pill(st.backend || 'auto', '') + '</div>' +
      '<div class="grid two">' +
      kv(t('wifi.ssid'), esc(st.ssid || '-')) + kv(t('common.channel'), esc(st.channel || '-')) +
      kv(t('wifi.clientCount'), esc(st.clients || 0)) + kv(t('wifi.state'), esc(st.state || '-')) +
      kv(t('common.interface'), esc(st.ap_interface || '-')) + kv(t('common.security'), esc(c.security || '-')) +
      '</div>') +
    card(t('wifi.title'), '<form data-form="wifi" class="stack">' +
      '<div class="form-grid">' +
      field(t('wifi.ssid'), txt('ssid', c.ssid || '')) +
      field(t('wifi.password'), '<input type="text" name="password" value="' + attr(c.password || '') + '" autocomplete="new-password">') +
      field(t('wifi.security'), sel('security', c.security || 'wpa2', [['wpa2', t('wifi.wpa2')], ['open', t('wifi.open')]])) +
      field(t('wifi.band'), '<input type="text" name="band" value="2.4 GHz" disabled>') +
      field(t('wifi.channel'), sel('channel', c.channel || 0, channelOptions)) +
      field(t('wifi.maxClients'), '<input type="number" name="max_clients" min="1" max="64" value="' + attr(c.max_clients || 10) + '">') +
      field(t('wifi.country'), txt('country', c.country || 'CN', 'CN')) +
      field(t('wifi.backend'), sel('backend', c.backend || 'auto', [['auto', 'Auto'], ['nmcli', 'NetworkManager'], ['hostapd', 'hostapd'], ['none', 'None']])) +
      '</div>' +
      check('hidden', c.hidden, t('wifi.hidden')) +
      check('apply_on_start', c.apply_on_start, t('wifi.applyOnStart')) +
      '<p class="muted small">' + esc(t('wifi.channelHint')) + '</p>' +
      '<p class="muted small">' + esc(t('wifi.wpa3Hint')) + '</p>' +
      '<p class="muted small">' + esc(t('wifi.note')) + '</p>' +
      '<div class="btn-row"><button class="primary" type="submit">' + esc(t('wifi.apply')) + '</button>' +
      '<button class="ghost" type="button" data-action="wifi-scan">' + esc(t('wifi.scan')) + '</button></div></form>') +
    card(t('wifi.scan'), scanHtml);
}

/* ---------------------------------------------------------------- bridge */

function bridgeView(r) {
  var st = r.status || {};
  var c = r.config || {};
  var cap = st.capability || {};
  var scan = state.cache.bridgeScan;
  var scanHtml = scan && scan.length
    ? '<div class="scan-list">' + scan.map(function (n) {
        return '<div class="scan-item"><div><strong>' + esc(n.ssid) + '</strong><div class="muted small">' + esc(n.security) + ' · ' + esc(n.channel || '-') + ' · ' + esc(n.signal) + '%</div></div>' +
          '<button class="small" data-action="bridge-use" data-ssid="' + attr(n.ssid) + '" data-security="' + attr(n.security || 'wpa2') + '">' + esc(t('bridge.use')) + '</button></div>';
      }).join('') + '</div>'
    : '<p class="muted">' + esc(t('bridge.scanEmpty')) + '</p>';

  var savedMode = c.mode === 'usb_ap' ? 'usb_ap' : 'usb';
  var capBody = '<div class="status-line">' +
    (cap.supported ? pill(t('bridge.supported'), 'ok') : pill(t('bridge.unsupported'), 'warn')) + '</div>' +
    '<p class="muted" data-role="bridge-cap-desc">' + esc(savedMode === 'usb_ap' ? t('bridge.workUsbAp') : t('bridge.workUsb')) + '</p>' +
    (cap.supported ? '' : '<p class="muted small">' + esc(cap.reason || '') + '</p>') +
    (cap.interfaces && cap.interfaces.length ? '<p class="muted small">' + esc(cap.interfaces.join(', ')) + '</p>' : '') +
    '<p class="small muted" data-role="bridge-cap-warn">' + esc(savedMode === 'usb_ap' ? t('bridge.warnUsbAp') : t('bridge.warning')) + '</p>';

  var statusBody = '<div class="status-line">' + (st.active ? pill(t('bridge.active'), 'ok') : pill(t('bridge.inactive'), 'bad')) + '</div>' +
    '<div class="grid two">' +
    kv(t('bridge.mode'), esc(st.mode === 'usb_ap' ? t('bridge.modeUsbAp') : st.mode === 'ap_sta' ? t('bridge.modeApSta') : t('bridge.modeUsb'))) +
    kv(t('bridge.upstream'), esc(st.upstream_ssid || c.upstream_ssid || '-')) +
    kv(t('bridge.upstream') + ' IP', esc(st.upstream_ip || '-')) +
    kv(t('bridge.downstream'), esc(st.downstream_interface || st.ap_interface || '-')) +
    kv(t('bridge.downstream') + ' IP', esc(st.downstream_ip || '-')) +
    kv(t('bridge.started'), esc(st.started_at ? dateText(st.started_at) : '-')) +
    kv(t('bridge.lastError'), esc(st.last_error || '-')) +
    '</div>';

  var portalBody;
  if (!st.active) {
    portalBody = '<p class="muted small">' + esc(t('bridge.portalIdle')) + '</p>';
  } else {
    var portal = state.cache.portal;
    var portalResult = '<p class="muted small">' + esc(t('bridge.portalIdle')) + '</p>';
    if (portal) {
      if (portal.online) {
        portalResult = '<div class="status-line">' + pill(t('bridge.portalOnline'), 'ok') + '</div>';
      } else if (portal.portal_url) {
        // Only http(s) targets become links: the upstream network is
        // untrusted and a Location like "javascript:…" must never render as
        // a clickable link in the admin page.
        var safeURL = /^(https?:\/\/)/i.test(portal.portal_url) ? portal.portal_url : '';
        portalResult = '<div class="status-line">' + pill(t('bridge.portalDetected'), 'warn') + '</div>' +
          (safeURL
            ? '<p><a href="' + attr(safeURL) + '" target="_blank" rel="noopener noreferrer">' + esc(safeURL) + '</a></p>'
            : '<p><code>' + esc(portal.portal_url) + '</code></p>') +
          '<p class="muted small">' + esc(t('bridge.portalHint')) + '</p>';
      } else {
        portalResult = '<div class="note bad">' + esc(portal.error || t('bridge.portalError')) + '</div>';
      }
      if (portal.checked_url) {
        portalResult += '<p class="muted small">' + esc(t('bridge.portalChecked')) + ': ' + esc(portal.checked_url) + '</p>';
      }
    }
    portalBody = '<div class="btn-row"><button class="ghost" data-action="bridge-portal">' + esc(t('bridge.detectPortal')) + '</button></div>' + portalResult;
  }

  var headActions = st.active
    ? '<button class="danger" data-action="bridge-disable">' + esc(t('bridge.disable')) + '</button>'
    : '<button class="primary" data-action="bridge-enable">' + esc(t('bridge.enable')) + '</button>';

  var ua = navigator.userAgent || '';
  var isPhone = /Android|iPhone|iPad|iPod/i.test(ua);
  var clientOS = isPhone ? '' : (/Windows/i.test(ua) ? 'Windows'
    : (/Mac OS X|Macintosh/i.test(ua) ? 'macOS'
      : (/Linux|X11/i.test(ua) ? 'Linux' : '')));
  var pcShareCard = '<div data-role="bridge-pcshare">' + card(t('bridge.pcShare'),
    '<div class="status-line">' + esc(t('bridge.osDetected')) + ' <strong>' + esc(clientOS || t('bridge.osUnknown')) + '</strong></div>' +
    (isPhone ? '<p class="muted small">' + esc(t('bridge.osPhoneHint')) + '</p>' : '') +
    '<p class="muted small">' + esc(t('bridge.pcShareDesc')) + '</p>' +
    '<p class="small"><strong>Windows</strong> · ' + esc(t('bridge.winShareHint')) + '</p>' +
    '<div class="btn-row">' +
    '<a class="btn" href="/static/tools/share-on.cmd" download>' + esc(t('bridge.dlWinOn')) + '</a>' +
    '<a class="btn ghost" href="/static/tools/share-off.cmd" download>' + esc(t('bridge.dlWinOff')) + '</a>' +
    '</div>' +
    '<p class="small"><strong>Linux</strong> · ' + esc(t('bridge.linuxShareHint')) + '</p>' +
    '<div class="btn-row">' +
    '<a class="btn ghost" href="/static/tools/share-on-linux.sh" download>' + esc(t('bridge.dlLinuxOn')) + '</a>' +
    '<a class="btn ghost" href="/static/tools/share-off-linux.sh" download>' + esc(t('bridge.dlLinuxOff')) + '</a>' +
    '</div>' +
    '<p class="small"><strong>macOS</strong> · ' + esc(t('bridge.macShareHint')) + '</p>') + '</div>';

  return pageHead(t('bridge.title'), t('bridge.desc'), headActions) +
    card(t('bridge.capability'), capBody) +
    card(t('bridge.status'), statusBody) +
    card(t('bridge.portal'), portalBody) +
    pcShareCard +
    card(t('bridge.shareCard'), '<form data-form="bridge" data-saved-mode="' + attr(savedMode) + '" class="stack">' +
      '<div class="form-grid">' +
      field(t('bridge.mode'), sel('mode', c.mode === 'usb_ap' ? 'usb_ap' : 'usb', [['usb', t('bridge.modeUsb')], ['usb_ap', t('bridge.modeUsbAp')]])) +
      field(t('bridge.upstreamSsid'), txt('upstream_ssid', c.upstream_ssid || '', 'Upstream WiFi'), '', 'bridge-wifi-only') +
      field(t('bridge.upstreamPassword'), '<input type="text" name="upstream_password" value="' + attr(c.upstream_password || '') + '">', '', 'bridge-wifi-only') +
      field(t('bridge.upstreamSecurity'), sel('upstream_security', c.upstream_security || 'wpa2', [['wpa2', t('wifi.wpa2')], ['open', t('wifi.open')], ['auto', 'Auto']]), '', 'bridge-wifi-only') +
      field(t('bridge.downstream'), '<input type="text" name="downstream_interface" value="' + attr(c.downstream_interface || 'usb0') + '" placeholder="usb0">', '', 'bridge-iface-field') +
      field(t('bridge.routeMetric'), '<input type="number" name="route_metric" min="1" max="99999" value="' + attr(c.route_metric || 50) + '">', '', 'bridge-wifi-only') +
      '</div>' +
      check('auto', c.auto, t('bridge.auto')) +
      '<p class="muted small">' + esc(t('bridge.autoNote')) + '</p>' +
      '<p class="muted small bridge-usbap-only">' + esc(t('bridge.usbApHint')) + '</p>' +
      '<div class="btn-row"><button class="primary" type="submit">' + esc(t('common.save')) + '</button>' +
      '<button class="ghost bridge-wifi-only" type="button" data-action="bridge-scan">' + esc(t('bridge.scan')) + '</button></div></form>') +
    card(t('bridge.scan'), scanHtml);
}

/* ---------------------------------------------------------------- clients */

function clientsView(r) {
  var list = r.clients || [];
  var rows = list.map(function (c) {
    return '<tr class="' + (c.online ? 'online' : '') + (c.blocked ? ' blocked' : '') + '">' +
      '<td><strong>' + esc(c.hostname || c.ip || '-') + '</strong>' + (c.blocked ? ' ' + pill(t('clients.blocked'), 'bad') : '') +
      '<div class="muted small">' + esc(c.ip || '-') + '</div></td>' +
      '<td><code>' + esc(c.mac) + '</code></td>' +
      '<td>' + (c.online ? pill(t('clients.online'), 'ok') : pill(t('clients.offline'), '')) + '</td>' +
      '<td>' + esc(c.signal || '-') + ' dBm</td>' +
      '<td>' + esc(bytes(c.rx_bytes || 0)) + ' / ' + esc(bytes(c.tx_bytes || 0)) + '</td>' +
      '<td class="small">' + (c.last_seen ? dateText(c.last_seen) : '-') + '</td>' +
      '<td class="row-actions">' +
      (c.blocked
        ? '<button class="small" data-action="client-unblock" data-mac="' + attr(c.mac) + '">' + esc(t('clients.unblock')) + '</button>'
        : '<button class="small danger" data-action="client-block" data-mac="' + attr(c.mac) + '">' + esc(t('clients.block')) + '</button>') +
      '<button class="small ghost" data-action="client-rename" data-mac="' + attr(c.mac) + '" data-name="' + attr(c.hostname || '') + '">' + esc(t('clients.rename')) + '</button>' +
      '</td></tr>';
  }).join('');
  var blocked = (r.blocked || []).map(function (m) {
    return '<span class="tag">' + esc(m) + ' <button class="link" data-action="client-unblock" data-mac="' + attr(m) + '">×</button></span>';
  }).join(' ');
  return pageHead(t('clients.title'), list.filter(function (c) { return c.online; }).length + ' ' + t('clients.online'),
    '<button class="ghost" data-action="clients-forget">' + esc(t('clients.forget')) + '</button>' +
    '<button class="ghost" data-action="reload">' + esc(t('common.refresh')) + '</button>') +
    card(t('clients.title'), rows
      ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('clients.hostname')) + '</th><th>MAC</th><th>' + esc(t('common.status')) + '</th><th>' + esc(t('clients.signal')) + '</th><th>RX / TX</th><th>' + esc(t('clients.lastSeen')) + '</th><th class="row-actions">' + esc(t('common.actions')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<p class="muted">' + esc(t('clients.empty')) + '</p>') +
    card(t('clients.filter'), '<p class="muted small">' + esc(t('clients.filterHint')) + '</p>' + (blocked || '<p class="muted">' + esc(t('common.none')) + '</p>'));
}

/* ---------------------------------------------------------------- LAN */

function lanView(c) {
  var ip = c.ip || '', mask = c.netmask || '', start = c.dhcp_start || '', end = c.dhcp_end || '';
  var dns = (c.dns || []).join(', ');
  return pageHead(t('lan.title'), ip + ' / ' + mask) +
    '<div class="note warn">' + esc(t('lan.warning')) + '</div>' +
    card(t('lan.title'), '<form data-form="lan" class="stack">' +
      '<div class="form-grid">' +
      field(t('lan.ip'), txt('ip', ip)) +
      field(t('lan.netmask'), txt('netmask', mask)) +
      field(t('lan.dhcpStart'), txt('dhcp_start', start)) +
      field(t('lan.dhcpEnd'), txt('dhcp_end', end)) +
      field(t('lan.dns'), txt('dns', dns)) +
      field(t('lan.lease'), txt('lease_time', c.lease_time || '12h')) +
      '</div><button class="primary" type="submit">' + esc(t('lan.apply')) + '</button></form>');
}

/* ---------------------------------------------------------------- traffic */

function trafficView(st) {
  var quota = Number(st.quota_bytes || 0);
  var quotaMb = quota > 0 ? (quota / 1048576).toFixed(0) : '0';
  var qp = Number(st.quota_percent || 0);

  var monthRows = (st.months || []).map(function (m) {
    return '<tr><td><strong>' + esc(m.period || '-') + '</strong>' + (m.current ? ' ' + pill(t('traffic.current'), 'ok') : '') + '</td>' +
      '<td>' + esc(bytes(m.rx || 0)) + '</td><td>' + esc(bytes(m.tx || 0)) + '</td><td>' + esc(bytes(m.total || 0)) + '</td></tr>';
  }).join('');

  var dayRows = (st.days || []).map(function (d) {
    return '<tr><td>' + esc(d.date || '-') + '</td>' +
      '<td>' + esc(bytes(d.rx || 0)) + '</td><td>' + esc(bytes(d.tx || 0)) + '</td><td>' + esc(bytes(d.total || 0)) + '</td></tr>';
  }).join('');

  return pageHead(t('traffic.title'), st.period || '',
    '<button class="ghost" data-action="traffic-reset">' + esc(t('traffic.reset')) + '</button>') +
    (st.quota_blocked
      ? '<div class="note warn">' + esc(t('traffic.blockedHint')) +
        ' <button class="ghost small" type="button" data-action="quota-unblock">' + esc(t('traffic.unblock')) + '</button></div>'
      : '') +
    (st.quota_unblocked
      ? '<div class="note">' + esc(t('traffic.unblockedHint')) + '</div>'
      : '') +
    card(t('traffic.title'),
      '<div class="grid two">' +
      kv(t('traffic.total'), '<strong>' + esc(bytes(st.total || 0)) + '</strong>') +
      kv(t('traffic.rx'), esc(bytes(st.rx || 0))) +
      kv(t('traffic.tx'), esc(bytes(st.tx || 0))) +
      kv(t('traffic.rate'), esc(rate(st.rx_rate || 0)) + ' / ' + esc(rate(st.tx_rate || 0))) +
      kv(t('traffic.lifetime'), esc(bytes((st.lifetime_rx || 0) + (st.lifetime_tx || 0)))) +
      kv(t('traffic.period'), esc(st.period || '-')) +
      '</div>' +
      (quota > 0 ? '<div class="quota-box">' + bar(qp, qp >= 90 ? 'bad' : qp >= 70 ? 'warn' : '') +
        '<div class="muted small">' + esc(bytes(st.total || 0)) + ' / ' + esc(bytes(quota)) + ' · ' + esc(pct(qp)) + '</div></div>' : '') +
      '<p class="muted small">' + esc(t('traffic.note')) + '</p>') +
    card(t('traffic.months'), monthRows
      ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('traffic.month')) + '</th><th>' + esc(t('traffic.rx')) + '</th><th>' + esc(t('traffic.tx')) + '</th><th>' + esc(t('traffic.total')) + '</th></tr></thead><tbody>' + monthRows + '</tbody></table></div>'
      : '<p class="muted">' + esc(t('traffic.noHistory')) + '</p>') +
    card(t('traffic.periodDaily'), dayRows
      ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('traffic.date')) + '</th><th>' + esc(t('traffic.rx')) + '</th><th>' + esc(t('traffic.tx')) + '</th><th>' + esc(t('traffic.total')) + '</th></tr></thead><tbody>' + dayRows + '</tbody></table></div>' +
        '<p class="muted small">' + esc(t('traffic.dailyNote')) + '</p>'
      : '<p class="muted">' + esc(t('common.none')) + '</p>') +
    card(t('traffic.title'), '<form data-form="traffic" class="stack">' +
      '<div class="form-grid">' +
      field(t('traffic.interface'), txt('interface', st.interface || '')) +
      field(t('traffic.quotaMb'), '<input type="number" name="quota_mb" min="0" value="' + attr(quotaMb) + '">') +
      field(t('traffic.resetDay'), '<input type="number" name="reset_day" min="1" max="28" value="' + attr(st.reset_day || 1) + '">') +
      '</div>' + check('enforce_quota', st.enforce_quota, t('traffic.enforce')) +
      '<div class="btn-row"><button class="primary" type="submit">' + esc(t('traffic.save')) + '</button>' +
      '<button class="danger" type="button" data-action="traffic-lifetime">' + esc(t('traffic.resetLifetime')) + '</button></div></form>');
}

/* ---------------------------------------------------------------- vpn */

// vpnNodeSync shows the fields the selected protocol/transport actually needs,
// mirroring the v2rayN "add server" dialog.
function vpnNodeSync(el) {
  var form = el && el.closest ? el.closest('form[data-form="vpn-node-manual"]') : null;
  if (!form) return;
  var protoEl = form.querySelector('[name="protocol"]');
  var netEl = form.querySelector('[name="network"]');
  var proto = protoEl ? protoEl.value : 'vmess';
  var net = netEl ? netEl.value : 'ws';
  var nodes = form.querySelectorAll('[data-show]');
  for (var i = 0; i < nodes.length; i++) {
    var want = (nodes[i].getAttribute('data-show') || '').split(',');
    nodes[i].style.display = (want.indexOf(proto) >= 0 || want.indexOf(net) >= 0) ? '' : 'none';
  }
  var cred = form.querySelector('[data-cred-label]');
  if (cred) {
    cred.textContent = (proto === 'trojan' || proto === 'ss') ? t('vpn.password') : t('vpn.userId');
  }
}

// initBridgeForm shows only the fields the selected sharing mode actually uses.
function initBridgeForm(root) {
  var form = root ? root.querySelector('form[data-form="bridge"]') : null;
  if (!form) return;
  var sel = form.querySelector('select[name="mode"]');
  function apply() {
    var mode = sel ? sel.value : 'usb';
    form.querySelectorAll('.bridge-wifi-only').forEach(function (el) {
      el.style.display = mode === 'usb_ap' ? 'none' : '';
    });
    form.querySelectorAll('.bridge-usbap-only').forEach(function (el) {
      el.style.display = mode === 'usb_ap' ? '' : 'none';
    });
    var label = form.querySelector('.bridge-iface-field > span');
    if (label) label.textContent = mode === 'usb_ap' ? t('bridge.usbInterface') : t('bridge.downstream');
    var saved = form.getAttribute('data-saved-mode') || 'usb';
    var desc = document.querySelector('[data-role="bridge-cap-desc"]');
    if (desc) {
      var text = mode === 'usb_ap' ? t('bridge.workUsbAp') : t('bridge.workUsb');
      if (mode !== saved) text += ' ' + t('bridge.notSaved');
      desc.textContent = text;
    }
    var warn = document.querySelector('[data-role="bridge-cap-warn"]');
    if (warn) warn.textContent = mode === 'usb_ap' ? t('bridge.warnUsbAp') : t('bridge.warning');
    var pc = document.querySelector('[data-role="bridge-pcshare"]');
    if (pc) pc.style.display = mode === 'usb_ap' ? '' : 'none';
  }
  if (sel) sel.addEventListener('change', apply);
  apply();
}

function initVPNForms(root) {
  var form = root ? root.querySelector('form[data-form="vpn-node-manual"]') : null;

  // If a geo sync is still running (page reloaded), keep showing its progress.
  api('/api/vpn/geo/status').then(function (st) {
    if (st && st.running) {
      applyVPNGeoState(st);
      pollVPNGeo();
    }
  }).catch(function () { });

  if (!form) return;
  var proto = form.querySelector('[name="protocol"]');
  if (proto) vpnNodeSync(proto);

  // Echo the active config into the empty form so address/UUID are visible
  // without clicking "fill from active config".
  var addr = form.querySelector('[name="address"]');
  if (addr && !addr.value) {
    api('/api/vpn/raw').then(function (res) {
      if (!form.isConnected) return;
      var a = form.querySelector('[name="address"]');
      if (a && !a.value) vpnFillForm(res.config || '');
    }).catch(function () { /* keep the form empty */ });
  }
}

// vpnApplyNodeToForm writes a node object into the manual form.
function vpnApplyNodeToForm(node) {
  var form = document.querySelector('form[data-form="vpn-node-manual"]');
  if (!form || !node) return false;

  function set(name, value) {
    var el = form.querySelector('[name="' + name + '"]');
    if (el && value !== undefined && value !== null) el.value = value;
  }
  function setSel(name, value) {
    var el = form.querySelector('[name="' + name + '"]');
    if (!el || !value) return;
    for (var k = 0; k < el.options.length; k++) {
      if (el.options[k].value === String(value)) { el.value = String(value); return; }
    }
  }

  setSel('protocol', String(node.protocol || 'vmess').toLowerCase());
  setSel('network', node.network || 'tcp');
  set('address', node.address || '');
  set('port', node.port || '');
  set('uuid', node.uuid || '');
  set('sni', node.sni || '');
  set('path', node.path || '');
  set('host', node.host || '');
  set('service_name', node.network === 'grpc' ? (node.path || '') : '');
  set('alter_id', node.alter_id || 0);
  set('flow', node.flow || '');
  setSel('security', node.security || 'auto');
  setSel('method', node.security || 'aes-256-gcm');
  set('reality_pbk', node.reality_pbk || '');
  set('reality_sid', node.reality_sid || '');
  var tlsBox = form.querySelector('[name="tls"]');
  if (tlsBox) tlsBox.checked = !!node.tls;

  var proto = form.querySelector('[name="protocol"]');
  if (proto) vpnNodeSync(proto);
  return true;
}

// vpnFillForm copies the active config's proxy outbound into the manual form.
function vpnFillForm(text) {
  if (!text) return false;
  var doc;
  try { doc = JSON.parse(text); } catch (e) { return false; }
  var list = doc.outbounds || [];
  var ob = null;
  for (var i = 0; i < list.length; i++) {
    var p = String(list[i].protocol || '').toLowerCase();
    if (p && p !== 'freedom' && p !== 'blackhole') { ob = list[i]; break; }
  }
  if (!ob) return false;

  var stream = ob.streamSettings || {};
  var settings = ob.settings || {};
  var node = {
    protocol: String(ob.protocol || 'vmess').toLowerCase(),
    network: stream.network || 'tcp',
    tls: stream.security === 'tls' || stream.security === 'reality',
    sni: (stream.tlsSettings && stream.tlsSettings.serverName) ||
         (stream.realitySettings && stream.realitySettings.serverName) || '',
    path: (stream.wsSettings && stream.wsSettings.path) ||
          (stream.httpSettings && stream.httpSettings.path) ||
          (stream.grpcSettings && stream.grpcSettings.serviceName) || '',
    host: (stream.wsSettings && ((stream.wsSettings.headers && stream.wsSettings.headers.Host) || stream.wsSettings.host)) || ''
  };
  if (stream.realitySettings) {
    node.reality_pbk = stream.realitySettings.publicKey || '';
    node.reality_sid = stream.realitySettings.shortId || '';
  }
  if (settings.vnext && settings.vnext.length) {
    var vnext = settings.vnext[0];
    var user = (vnext.users && vnext.users[0]) || {};
    node.address = vnext.address || '';
    node.port = vnext.port || '';
    node.uuid = user.id || '';
    node.alter_id = user.alterId || 0;
    node.flow = user.flow || '';
    node.security = user.security || 'auto';
  } else if (settings.servers && settings.servers.length) {
    var server = settings.servers[0];
    node.address = server.address || '';
    node.port = server.port || '';
    node.uuid = server.password || '';
    node.security = server.method || '';
  }
  return vpnApplyNodeToForm(node);
}

function vpnView(st) {
  var nodes = st.nodes || [];
  var live = st.live || null;
  var o = live && live.valid ? live.outbound : null;

  var curLine = o
    ? (o.protocol || '').toUpperCase() + ' · ' + (o.address || '') + ':' + (o.port || '') +
      (o.network && o.network !== 'tcp' ? ' · ' + o.network : '') +
      (o.security ? ' · ' + o.security : '')
    : t('vpn.liveDirect');

  var rows = nodes.map(function (n) {
    var meta = (n.protocol || '').toUpperCase() + ' · ' + n.address + ':' + n.port +
      (n.tls ? ' · TLS' : '') + (n.network && n.network !== 'tcp' ? ' · ' + n.network : '');
    var actions;
    if (n.from_config) {
      actions = '<button class="small primary" type="button" data-action="vpn-adopt">' + esc(t('vpn.adopt')) + '</button>';
    } else {
      actions = (n.active ? '' : '<button class="small ghost" type="button" data-action="vpn-select" data-id="' + attr(n.id) + '">' + esc(t('vpn.use')) + '</button>') +
        '<button class="small ghost" type="button" data-action="vpn-edit" data-id="' + attr(n.id) + '">' + esc(t('common.edit')) + '</button>' +
        '<button class="small danger" type="button" data-action="vpn-delete" data-id="' + attr(n.id) + '">' + esc(t('common.delete')) + '</button>';
    }
    return '<tr class="' + (n.active ? 'online' : '') + '">' +
      '<td><strong>' + esc(n.name || (n.address + ':' + n.port)) + '</strong>' +
        (n.active ? ' ' + pill(t('vpn.current'), 'ok') : '') +
        '<div class="muted small">' + esc(meta) + '</div></td>' +
      '<td><code class="small">' + esc(n.secret || '-') + '</code></td>' +
      '<td class="row-actions">' + actions + '</td></tr>';
  }).join('');

  var logs = state.cache.vpnLogs || '';

  return pageHead(t('vpn.title'), '', '<button class="ghost" data-action="reload">' + esc(t('common.refresh')) + '</button>') +
    (st.installed ? '' : '<div class="note warn">' + esc(t('vpn.installHint')) + '</div>') +

    card(t('vpn.status'),
      (st.auto_stop_note ? '<div class="note warn">' + esc(st.auto_stop_note) + '</div>' : '') +
      '<div class="status-line">' +
      (st.active ? pill(t('vpn.running'), 'ok') : pill(t('vpn.stopped'), 'bad')) +
      '<strong>' + esc(curLine) + '</strong>' +
      (o && o.sni ? '<span class="muted small">SNI ' + esc(o.sni) + (o.path ? ' · ' + esc(o.path) : '') + '</span>' : '') +
      (live && live.smart ? '<span class="muted small">' + esc(t('vpn.routingSmart')) + ' · ' + esc(live.rule_count || 0) + ' ' + esc(t('vpn.rules')) + '</span>' : '') +
      '</div>' +
      '<div class="btn-row">' +
      (st.active ? '' :
        '<button class="primary" type="button" data-action="vpn-control" data-act="start"' + (st.installed ? '' : ' disabled') + '>' + esc(t('vpn.start')) + '</button>') +
      '<button class="ghost" type="button" data-action="vpn-control" data-act="restart">' + esc(t('vpn.restart')) + '</button>' +
      '<button class="ghost" type="button" data-action="vpn-certfix">' + esc(t('vpn.certFix')) + '</button>' +
      '<button class="ghost" type="button" data-action="vpn-test">' + esc(t('vpn.testProxy')) + '</button>' +
      (st.active ? '<button class="danger" type="button" data-action="vpn-control" data-act="stop">' + esc(t('vpn.stop')) + '</button>' : '') +
      '<button class="ghost" type="button" data-action="vpn-geo-sync">' + esc(t('vpn.geoSync')) + '</button>' +
      '</div>' +
      '<div class="muted small" data-role="vpn-geo-status"></div>' +
      '<div class="status-line" data-role="vpn-test"></div>' +
      '<pre class="logs" data-role="vpn-geo-logs" style="display:none"></pre>') +

    card(t('vpn.nodes'),
      (rows
        ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('vpn.node')) + '</th><th>' + esc(t('vpn.secret')) + '</th><th class="row-actions">' + esc(t('common.actions')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">' + esc(t('vpn.noNodes')) + '</p>'),
      '<button class="primary small" type="button" data-action="vpn-add">' + esc(t('vpn.addNode')) + '</button>') +

    card(t('vpn.settings'),
      '<form data-form="vpn" class="stack">' +
      '<div class="form-grid">' +
      field(t('vpn.routingMode'), sel('routing_mode', st.routing_mode || 'smart', [['smart', t('vpn.routingSmart')], ['global', t('vpn.routingGlobal')]])) +
      field(t('vpn.socksPort'), '<input type="number" name="socks_port" min="1" max="65535" value="' + attr(st.socks_port || 1080) + '">') +
      field(t('vpn.httpPort'), '<input type="number" name="http_port" min="1" max="65535" value="' + attr(st.http_port || 1081) + '">') +
      '</div>' + check('allow_lan', st.allow_lan, t('vpn.allowLan')) +
      (st.allow_lan ? '<div class="note warn">' + esc(t('vpn.lanWarning')) + '</div>' : '') +
      check('transparent', st.transparent, t('vpn.transparent')) +
      '<div class="form-grid">' +
      field(t('vpn.transparentPort'), '<input type="number" name="transparent_port" min="1" max="65535" value="' + attr(st.transparent_port || 12345) + '">') +
      '</div>' +
      (st.transparent_on ? '<div class="note">' + esc(t('vpn.transparentOn')) + '</div>' : '') +
      '<div class="note warn">' + esc(t('vpn.transparentWarn')) + '</div>' +
      '<p class="muted small">程序 ' + esc(st.binary || '-') +
      ' · 配置 ' + esc(st.config_path || '-') +
      ' · 日志 ' + esc(st.log_path || '-') + '</p>' +
      '<div class="btn-row"><button class="primary" type="submit">' + esc(t('common.save')) + '</button></div></form>') +

    card(t('vpn.logs'),
      '<div class="btn-row">' +
      '<button class="ghost" type="button" data-action="vpn-logs">' + esc(t('system.loadLogs')) + '</button>' +
      '<button class="ghost" type="button" data-action="vpn-raw-open">' + esc(t('vpn.rawConfig')) + '</button>' +
      '</div>' +
      '<pre class="logs">' + esc(logs || t('vpn.logsEmpty')) + '</pre>');
}

// vpnNodeForm renders the manual node form (shown inside the add/edit dialog).
function vpnNodeForm(n) {
  n = n || {};
  function val(name, def) {
    var v = n[name];
    return v === undefined || v === null || v === '' ? def : v;
  }
  var proto = String(n.protocol || 'vmess').toLowerCase();
  var protoOptions = ['vmess', 'vless', 'trojan', 'ss'].map(function (p) {
    return '<option value="' + p + '"' + (p === proto ? ' selected' : '') + '>' + p.toUpperCase() + '</option>';
  }).join('');
  var netCur = n.network || 'ws';
  var netOptions = [['ws', 'WebSocket'], ['tcp', 'TCP'], ['grpc', 'gRPC'], ['h2', 'HTTP/2']].map(function (p) {
    return '<option value="' + p[0] + '"' + (p[0] === netCur ? ' selected' : '') + '>' + p[1] + '</option>';
  }).join('');

  return '<form data-form="vpn-node-manual" class="stack">' +
    '<div class="form-grid">' +
    field(t('vpn.protocol'), '<select name="protocol" onchange="vpnNodeSync(this)">' + protoOptions + '</select>') +
    field(t('vpn.address'), txt('address', val('address', ''), 'example.com')) +
    field(t('vpn.port'), '<input type="number" name="port" min="1" max="65535" value="' + attr(val('port', '')) + '">') +
    '<label class="field"><span data-cred-label>' + esc(t('vpn.userId')) + '</span>' +
    '<input type="text" name="uuid" value="' + attr(val('uuid', '')) + '"></label>' +
    field(t('vpn.transport'), '<select name="network" onchange="vpnNodeSync(this)">' + netOptions + '</select>') +
    '</div>' +
    '<div data-show="ss">' + field(t('vpn.method'),
      '<select name="method"><option>aes-256-gcm</option><option>aes-128-gcm</option>' +
      '<option>chacha20-poly1305</option><option>none</option></select>') + '</div>' +
    check('tls', n.tls !== false, t('vpn.tls')) +
    '<div class="form-grid">' +
    '<div data-show="vmess">' + field(t('vpn.alterId'), '<input type="number" name="alter_id" min="0" max="65535" value="' + attr(val('alter_id', 0)) + '">') + '</div>' +
    '<div data-show="vmess">' + field(t('vpn.encryption'),
      '<select name="security"><option>auto</option><option>none</option>' +
      '<option>aes-128-gcm</option><option>chacha20-poly1305</option></select>') + '</div>' +
    '<div data-show="vless">' + field(t('vpn.flow'), txt('flow', val('flow', ''), 'xtls-rprx-vision')) + '</div>' +
    '<div data-show="vless">' + field(t('vpn.realityPbk'), txt('reality_pbk', val('reality_pbk', ''), '')) + '</div>' +
    '<div data-show="vless">' + field(t('vpn.realitySid'), txt('reality_sid', val('reality_sid', ''), '')) + '</div>' +
    field(t('vpn.sni'), txt('sni', val('sni', ''), 'example.com')) +
    '<div data-show="ws">' + field(t('vpn.wsPath'), txt('path', val('path', ''), '/ws')) + '</div>' +
    '<div data-show="ws">' + field(t('vpn.wsHost'), txt('host', val('host', ''), 'example.com')) + '</div>' +
    '<div data-show="grpc">' + field(t('vpn.grpcService'), txt('service_name', n.network === 'grpc' ? val('path', '') : '', '')) + '</div>' +
    '</div>' +
    '<div class="btn-row">' +
    '<button class="primary" type="submit" data-role="vpn-node-submit">' + esc(n.id ? t('vpn.saveEdit') : t('vpn.addManual')) + '</button>' +
    '<button class="ghost" type="button" data-action="modal-close">' + esc(t('common.cancel')) + '</button>' +
    '</div></form>';
}

// vpnNodeModal opens the add/edit dialog: share-link tab + manual tab.
function vpnNodeModal(node) {
  var editing = !!(node && node.id);
  state.cache.vpnEditing = editing ? node.id : '';
  state.cache.vpnEditingName = editing ? (node.name || node.address + ':' + node.port) : '';
  var body =
    '<div class="btn-row">' +
    '<button class="ghost small" type="button" data-action="vpn-tab" data-tab="link">' + esc(t('vpn.tabLink')) + '</button>' +
    '<button class="ghost small" type="button" data-action="vpn-tab" data-tab="manual">' + esc(t('vpn.tabManual')) + '</button>' +
    '</div>' +
    '<div data-tab-body="link"' + (editing ? ' style="display:none"' : '') + '>' +
    '<form data-form="vpn-node" class="stack">' +
    '<textarea name="link" rows="4" placeholder="vmess:// …  /  vless:// …  /  trojan:// …  /  ss:// …"></textarea>' +
    '<div class="btn-row"><button class="primary" type="submit">' + esc(t('vpn.import')) + '</button>' +
    '<button class="ghost" type="button" data-action="modal-close">' + esc(t('common.cancel')) + '</button></div>' +
    '<p class="muted small">' + esc(t('vpn.importHint')) + '</p></form></div>' +
    '<div data-tab-body="manual"' + (editing ? '' : ' style="display:none"') + '>' + vpnNodeForm(node) + '</div>';
  openModal(editing ? t('vpn.editTitle') : t('vpn.addTitle'), body);
  var form = document.querySelector('form[data-form="vpn-node-manual"]');
  if (form) {
    var p = form.querySelector('[name="protocol"]');
    if (p) vpnNodeSync(p);
  }
}

/* ---------------------------------------------------------------- frpc */

// initFrpcEditor upgrades the TOML textarea to a CodeMirror editor (vendored
// under /static/vendor/codemirror). Falls back to a plain textarea when the
// library is missing.
function initFrpcEditor(root) {
  var ta = root ? root.querySelector('textarea[name="frpc_raw"]') : null;
  if (!ta || typeof CodeMirror === "undefined") return;
  disposeFrpcEditor();
  state.cache.frpcEditor = CodeMirror.fromTextArea(ta, {
    mode: "toml",
    theme: "material-darker",
    lineNumbers: true,
    indentUnit: 2,
    tabSize: 2,
    lineWrapping: false
  });
}

function frpcEditorValue() {
  if (state.cache.frpcEditor) return state.cache.frpcEditor.getValue();
  var ta = document.querySelector('#main textarea[name="frpc_raw"]');
  return ta ? ta.value : "";
}

// restoreFrpcEditorValue puts unsaved edits back after the page was rebuilt
// from disk. "Load logs" and "restart service" must not silently drop what
// the operator is typing in the CodeMirror editor.
function restoreFrpcEditorValue(text) {
  if (text === null || text === undefined || text === "") return;
  if (state.cache.frpcEditor) {
    if (state.cache.frpcEditor.getValue() !== text) {
      state.cache.frpcEditor.setValue(text);
    }
    return;
  }
  var ta = document.querySelector('#main textarea[name="frpc_raw"]');
  if (ta && ta.value !== text) ta.value = text;
}

function disposeFrpcEditor() {
  if (!state.cache.frpcEditor) return;
  try { state.cache.frpcEditor.toTextArea(); } catch (e) { /* ignore */ }
  state.cache.frpcEditor = null;
}

function frpcView(d) {
  var st = d.status || {};
  var cfg = d.config || '';
  var logs = state.cache.frpcLog || '';
  return pageHead(t('frpc.title'), '', '<button class="ghost" data-action="reload">' + esc(t('common.refresh')) + '</button>') +
    card(t('frpc.status'),
      '<div class="grid two">' +
      kv(t('frpc.service'), st.active ? pill(t('vpn.running'), 'ok') : pill(t('vpn.stopped'), 'bad')) +
      kv(t('frpc.version'), esc(st.version || '-')) +
      kv(t('frpc.configPath'), esc(st.config_path || '-')) +
      kv(t('frpc.logPath'), esc(st.log_path || '-')) +
      '</div>' +
      '<div class="btn-row">' +
      '<button class="primary" type="button" data-action="frpc-restart">' + esc(t('frpc.restart')) + '</button>' +
      '</div>') +
    card(t('frpc.configTitle'),
      '<textarea name="frpc_raw" rows="32" class="mono" spellcheck="false">' + esc(cfg) + '</textarea>' +
      '<div class="btn-row">' +
      '<button class="primary" type="button" data-action="frpc-config-save">' + esc(t('frpc.saveApply')) + '</button>' +
      '<button class="ghost" type="button" data-action="frpc-config-load">' + esc(t('frpc.reload')) + '</button>' +
      '</div>' +
      '<p class="muted small">' + esc(t('frpc.configHint')) + '</p>') +
    card(t('frpc.logs'),
      '<div class="btn-row"><button class="ghost" type="button" data-action="frpc-log-load">' + esc(t('system.loadLogs')) + '</button></div>' +
      '<pre class="logs">' + esc(logs || t('system.frpcLogEmpty')) + '</pre>');
}

/* ---------------------------------------------------------------- system */

function systemView(sys, leds, ledControl) {
  var cpu = sys.cpu || {};
  var mem = sys.memory || {};
  var bat = sys.battery || {};
  var info = kv(t('system.hostname'), esc(sys.hostname || '-')) +
    kv(t('system.os'), esc(sys.os || '-')) +
    kv(t('system.kernel'), esc(sys.kernel || '-')) +
    kv(t('system.arch'), esc(sys.arch || '-')) +
    kv(t('system.model'), esc(sys.model || '-')) +
    kv(t('common.uptime'), esc(sys.uptime_text || '-')) +
    kv(t('system.timezone'), esc(sys.timezone || '-')) +
    kv(t('system.time'), esc(sys.time ? dateText(sys.time) : '-')) +
    kv(t('common.temperature'), esc((Number(cpu.temp_c || 0)).toFixed(1)) + ' °C') +
    kv(t('common.memory'), '<span class="nowrap">' + esc(bytes(mem.used || 0)) + ' / ' + esc(bytes(mem.total || 0)) + '</span>') +
    kv(t('common.disk'), '<span class="nowrap">' + esc(bytes(sys.disk_used || 0)) + ' / ' + esc(bytes(sys.disk_total || 0)) + '</span>') +
    (bat.present ? kv(t('system.battery'), esc(bat.capacity || 0) + '% · ' + esc(bat.status || '')) : '');

  var ledc = ledControl || {};
  var ledState = '<div class="status-line">' +
    (ledc.active_off ? pill(t('system.ledsOffNow'), 'warn') : pill(t('system.ledsOnNow'), 'ok')) +
    '</div>';
  var ledControlForm = '<form data-form="led-control" class="stack">' +
    '<div class="form-grid">' +
    check('off', ledc.off, t('system.ledOff')) +
    check('schedule_enabled', ledc.schedule_enabled, t('system.ledSchedule')) +
    field(t('system.ledOffTime'), '<input type="time" name="off_time" value="' + attr(ledc.off_time || '22:00') + '">') +
    field(t('system.ledOnTime'), '<input type="time" name="on_time" value="' + attr(ledc.on_time || '07:00') + '">') +
    '</div>' +
    '<p class="muted small">' + esc(t('system.ledScheduleHint')) + '</p>' +
    '<p class="muted small">' + esc(t('system.ledEmcNote')) + '</p>' +
    '<p class="muted small">' + esc(t('system.ledBoardNote')) + '</p>' +
    '<div class="btn-row"><button class="primary" type="submit">' + esc(t('common.save')) + '</button></div>' +
    '</form>';

  var ledRows = (leds || []).map(function (l) {
    return '<tr><td><code>' + esc(l.name) + '</code></td><td>' + esc(l.trigger || '-') + '</td><td>' + esc(l.brightness) + ' / ' + esc(l.max) + '</td>' +
      '<td class="row-actions"><button class="small ghost" data-action="led-edit" data-name="' + attr(l.name) + '">' + esc(t('common.edit')) + '</button></td></tr>';
  }).join('');

  var logs = state.cache.logs || '';
  var logUnit = state.cache.logUnit || '';
  var logLines = state.cache.logLines || 200;
  var frpcLog = state.cache.frpcLog || '';
  var frpcLogLines = state.cache.frpcLogLines || 200;

  return pageHead(t('system.title'), sys.version ? 'v' + esc(sys.version) : '') +
    card(t('system.info'), '<div class="grid two">' + info + '</div>') +
    card(t('system.password'), '<form data-form="password" class="stack">' +
      '<div class="form-grid">' +
      field(t('system.oldPassword'), '<input type="password" name="old" autocomplete="current-password">') +
      field(t('system.newPassword'), '<input type="password" name="new" autocomplete="new-password" minlength="8" required>') +
      field(t('system.confirmPassword'), '<input type="password" name="confirm" autocomplete="new-password" minlength="8" required>') +
      '</div><button class="primary" type="submit">' + esc(t('common.save')) + '</button></form>') +
    card(t('system.account'), '<form data-form="account" class="stack">' +
      '<div class="form-grid">' +
      field(t('system.adminUser'), txt('user', state.session.user || 'admin')) +
      field(t('system.sessionHours'), '<input type="number" name="hours" min="1" max="720" value="' + attr(sys.session_hours || 12) + '">') +
      '</div><button class="primary" type="submit">' + esc(t('common.save')) + '</button></form>') +
    card(t('system.logs'),
      '<div class="inline-form">' +
      sel('log_unit', logUnit, [['', t('common.all')], ['msm8916d', 'msm8916d'], ['frpc', 'frpc'], ['NetworkManager', 'NetworkManager'], ['ModemManager', 'ModemManager'], ['hostapd', 'hostapd'], ['dnsmasq', 'dnsmasq']]) +
      '<input type="number" name="log_lines" min="10" max="2000" value="' + attr(logLines) + '">' +
      '<button class="primary" data-action="logs-load">' + esc(t('system.loadLogs')) + '</button></div>' +
      '<pre class="logs">' + esc(logs || t('system.logsEmpty')) + '</pre>') +
    card(t('system.leds'), ledState + ledControlForm + (ledRows
      ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('system.ledName')) + '</th><th>' + esc(t('system.trigger')) + '</th><th>' + esc(t('system.brightness')) + '</th><th class="row-actions">' + esc(t('common.actions')) + '</th></tr></thead><tbody>' + ledRows + '</tbody></table></div>'
      : '<p class="muted">' + esc(t('system.noLeds')) + '</p>')) +
    card(t('system.ping'), '<div class="inline-form">' +
      txt('target', '', '223.5.5.5') +
      '<button class="primary" data-action="diag-ping">' + esc(t('system.runPing')) + '</button>' +
      '<button class="ghost" data-action="diag-dns">' + esc(t('system.runDns')) + '</button></div>' +
      '<pre class="logs">' + esc(state.cache.diag || t('net.noOutput')) + '</pre>') +
    card(t('system.danger'), '<div class="btn-row">' +
      '<button class="ghost" data-action="system-reboot">' + esc(t('system.reboot')) + '</button>' +
      '<button class="ghost" data-action="system-poweroff">' + esc(t('system.poweroff')) + '</button>' +
      '<button class="danger" data-action="system-factory">' + esc(t('system.factoryReset')) + '</button></div>');
}
