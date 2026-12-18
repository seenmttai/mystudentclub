/*
 * Courses & payments admin (/admin-courses.html), updated 8 Dec 2026.
 *
 * Super admins only. Every read and write goes through the admin_* database functions in
 * supabase/migrations/202611200001_payments_course_admin.sql and
 * supabase/migrations/202612080001_admin_devices_watchtime_reg_filter.sql, ...0002 (lets the watch-time
 * reset past the rollback trigger on video_watch_time) and ...0003 (Activity log entries); each one checks
 * is_super_admin() on the server, so hiding this page is not the security boundary.
 *
 * Student data is always written with textContent (the h() helper), never as HTML.
 */
(function () {
  'use strict';

  var COURSES = [
    { id: 'industrial-training-mastery', label: 'Industrial Training', price: 2499 },
    { id: 'msc-ca-freshers-program', label: 'CA Freshers', price: 2999 },
    { id: 'msc-ca-freshers-program-legacy', label: 'CA Freshers (2025-26 batch)', price: 0 },
    { id: 'msc-articleship-program', label: 'Articleship', price: 1499 }
  ];
  var STATUS = {
    paid: { label: 'Paid, no access yet', tone: 'warn' },
    enrolled: { label: 'Has access', tone: 'ok' },
    needs_review: { label: 'Needs review', tone: 'warn' },
    duplicate: { label: 'Paid twice?', tone: 'info' },
    refunded: { label: 'Refunded', tone: 'muted' },
    ignored: { label: 'Ignored', tone: 'muted' },
    revoked: { label: 'Access removed', tone: 'bad' }
  };
  var SOURCE = { 'return': 'PayU return', reconcile: 'PayU check', admin: 'Added here' };
  var REG_STATUS = {
    paid: { label: 'Paid', tone: 'ok' },
    free: { label: 'Free (coupon)', tone: 'ok' },
    pending: { label: 'Pending', tone: 'muted' },
    failed: { label: 'Failed', tone: 'bad' }
  };
  var LOG_ACTIONS = {
    grant: 'Gave a course',
    revoke: 'Removed a course',
    payment_retry: 'Retried a payment',
    payment_give_access: 'Gave access from a payment',
    payment_set_email: 'Corrected the email',
    payment_refunded: 'Marked refunded',
    payment_ignored: 'Ignored a payment',
    payment_resend_mail: 'Asked for the welcome mail again',
    payment_note: 'Edited a note',
    payment_add: 'Added a payment or access',
    devices_check: 'Checked registered devices',
    devices_reset: 'Reset registered devices',
    watch_time_check: 'Checked video watch time',
    watch_time_reset: 'Reset video watch time'
  };
  // Colour for the Activity log "What" badge: resets are loud, lookups are quiet.
  var LOG_TONE = { devices_reset: 'bad', watch_time_reset: 'bad', revoke: 'bad', payment_refunded: 'bad', devices_check: 'muted', watch_time_check: 'muted', grant: 'ok', payment_give_access: 'ok', payment_add: 'ok' };
  var PAGE = 50;
  var REFUND_MARKER = 'refunded-payu-txn';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var db = null;
  var loaded = {};

  // ---------------------------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------------------------

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /** h('td', { class: 'x', text: 'y' }, child, ...). Text is always set as textContent. */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var a = attrs || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') el.textContent = String(v);
      else if (k === 'class') el.className = v;
      else if (k === 'on') Object.keys(v).forEach(function (ev) { el.addEventListener(ev, v[ev]); });
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) el.append(x); });
      else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  var istFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true
  });
  function ist(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : istFmt.format(d);
  }
  function money(n) {
    var v = Number(n || 0);
    return '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
  function formatSeconds(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    if (s === 0) return '0s';
    var hrs = Math.floor(s / 3600);
    var mins = Math.floor((s % 3600) / 60);
    var rem = s % 60;
    var parts = [];
    if (hrs) parts.push(hrs + 'h');
    if (mins) parts.push(mins + 'm');
    if (rem || !parts.length) parts.push(rem + 's');
    return parts.join(' ') + ' (' + s + 's)';
  }
  function courseLabel(id) {
    var c = COURSES.find(function (x) { return x.id === id; });
    return c ? c.label : (id || 'Not set');
  }
  function badge(map, key) {
    var s = map[key] || { label: key || '–', tone: 'muted' };
    return h('span', { class: 'badge badge-' + s.tone, text: s.label });
  }
  function courseOptions(select, opts) {
    var o = opts || {};
    if (o.blank) select.append(h('option', { value: '', text: o.blank }));
    COURSES.forEach(function (c) {
      if (o.exclude && o.exclude.indexOf(c.id) !== -1) return;
      select.append(h('option', { value: c.id, text: c.label }));
    });
    return select;
  }
  function howLabel(batch, paymentStatus) {
    if (!batch) return 'Given by hand (old)';
    if (batch === 'manual') return 'Given by hand';
    return 'Payment ' + batch + (paymentStatus ? ' · ' + (STATUS[paymentStatus] || { label: paymentStatus }).label : '');
  }

  function isMissingFunctionError(msg) {
    return /Could not find the function|does not exist|schema cache/i.test(String(msg || ''));
  }

  async function rpc(name, args) {
    var res = await db.rpc(name, args || {});
    if (res.error) {
      var msg = res.error.message || 'Request failed';
      if (isMissingFunctionError(msg)) $('#setup-banner').hidden = false;
      throw new Error(msg);
    }
    return res.data;
  }

  var toastTimer = null;
  function toast(msg, bad) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' toast-bad' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, bad ? 7000 : 4000);
  }

  function setBusy(btn, busy) {
    if (!btn) return;
    btn.disabled = !!busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      toast((label || 'Record') + ' copied to clipboard.');
    } catch (_) {
      toast('Could not copy automatically — select the text and copy manually.', true);
    }
  }

  function inspectStudent(email) {
    if (!email) return;
    $('#stu-search').value = email;
    loaded.students = true;
    showTab('students');
    findStudents(email);
  }

  function buildRecordBox(title, data, onDismiss) {
    var jsonText = JSON.stringify(data, null, 2);
    return h('div', { class: 'record-box' },
      h('div', { class: 'record-head' },
        h('strong', { text: title }),
        h('div', { class: 'actions-inline' },
          actionButton('Copy record', function () { copyText(jsonText, 'Undo record'); }),
          actionButton('Hide', function () { if (onDismiss) onDismiss(); }))),
      h('pre', { class: 'record-pre', text: jsonText }));
  }

  // ---------------------------------------------------------------------------------------------
  // Dialog
  // ---------------------------------------------------------------------------------------------

  var modalState = null;

  /**
   * openDialog({ title, intro, fields: [{ name, label, type, value, options, required, placeholder, hint }],
   *              ok, danger, run: async (values) => message })
   */
  function openDialog(cfg) {
    var body = $('#modal-body');
    body.replaceChildren();
    if (cfg.intro) body.append(h('p', { class: 'modal-intro', text: cfg.intro }));
    (cfg.fields || []).forEach(function (f) {
      var id = 'm-' + f.name;
      var input;
      if (f.type === 'select') {
        input = h('select', { id: id, name: f.name, required: f.required || null });
        (f.options || []).forEach(function (o) {
          input.append(h('option', { value: o.value, text: o.label, selected: o.value === f.value || null }));
        });
      } else if (f.type === 'textarea') {
        input = h('textarea', { id: id, name: f.name, rows: 3, placeholder: f.placeholder || null, required: f.required || null, maxlength: 500 });
        input.value = f.value || '';
      } else {
        input = h('input', {
          id: id, name: f.name, type: f.type || 'text', placeholder: f.placeholder || null, required: f.required || null,
          autocomplete: 'off', inputmode: f.inputmode || null, min: f.min, step: f.step
        });
        input.value = f.value === undefined || f.value === null ? '' : String(f.value);
      }
      body.append(h('label', { class: 'field', for: id },
        h('span', { text: f.label + (f.required ? '' : ' (optional)') }),
        input,
        f.hint ? h('small', { class: 'hint', text: f.hint }) : null));
    });
    $('#modal-title').textContent = cfg.title;
    var ok = $('#modal-ok');
    ok.textContent = cfg.ok || 'Save';
    ok.className = 'btn ' + (cfg.danger ? 'btn-danger' : 'btn-primary');
    $('#modal-error').hidden = true;
    modalState = { cfg: cfg, opener: document.activeElement };
    $('#modal').hidden = false;
    document.body.classList.add('modal-open');
    var first = body.querySelector('input, select, textarea') || ok;
    first.focus();
  }

  function closeDialog() {
    $('#modal').hidden = true;
    document.body.classList.remove('modal-open');
    var opener = modalState && modalState.opener;
    modalState = null;
    if (opener && opener.focus && document.contains(opener)) opener.focus();
  }

  async function submitDialog(ev) {
    ev.preventDefault();
    if (!modalState) return;
    var cfg = modalState.cfg;
    var values = {};
    var missing = null;
    (cfg.fields || []).forEach(function (f) {
      var el = $('#m-' + f.name);
      var v = el.value.trim();
      values[f.name] = v;
      if (f.required && !v && !missing) missing = f;
    });
    var errBox = $('#modal-error');
    if (missing) {
      errBox.textContent = 'Fill in: ' + missing.label;
      errBox.hidden = false;
      $('#m-' + missing.name).focus();
      return;
    }
    if (cfg.validate) {
      var problem = cfg.validate(values);
      if (problem) {
        errBox.textContent = problem;
        errBox.hidden = false;
        return;
      }
    }
    var ok = $('#modal-ok');
    setBusy(ok, true);
    try {
      var msg = await cfg.run(values);
      closeDialog();
      if (msg) toast(msg);
    } catch (e) {
      errBox.textContent = e.message || String(e);
      errBox.hidden = false;
    } finally {
      setBusy(ok, false);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------------------------

  async function loadSummary() {
    try {
      var s = await rpc('admin_course_summary');
      $all('[data-stat]').forEach(function (el) {
        var v = s[el.dataset.stat];
        el.textContent = v === undefined || v === null ? '0' : String(v);
      });
      $all('[data-student]').forEach(function (el) {
        el.textContent = String((s.students || {})[el.dataset.student] || 0);
      });
      var att = $('#stat-attention');
      att.classList.toggle('stat-alert', Number(s.attention) > 0);
      $all('.nav-count').forEach(function (el) { el.hidden = !(Number(s[el.dataset.stat]) > 0); });
    } catch (e) {
      toast('Summary: ' + e.message, true);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Payments
  // ---------------------------------------------------------------------------------------------

  var pay = { offset: 0, total: 0 };

  async function loadPayments(reset) {
    var tbody = $('#pay-rows');
    var more = $('#pay-more');
    if (reset !== false) { pay.offset = 0; pay.total = 0; tbody.replaceChildren(); }
    setBusy(more, true);
    try {
      var rows = await rpc('admin_payments_list', {
        p_filter: $('#pay-filter').value,
        p_course: $('#pay-course').value || null,
        p_search: $('#pay-search').value.trim() || null,
        p_limit: PAGE,
        p_offset: pay.offset
      }) || [];
      if (rows.length) pay.total = Number(rows[0].total) || rows.length;
      rows.forEach(function (r) { tbody.append(paymentRow(r)); });
      pay.offset += rows.length;
      listFooter('pay', pay.offset, pay.total, 'payment', 'No payments match.');
    } catch (e) {
      listFooter('pay', 0, 0, 'payment', 'Could not load payments: ' + e.message);
    } finally {
      setBusy(more, false);
    }
  }

  function listFooter(prefix, shown, total, noun, emptyText, suffix) {
    var base = total ? ('Showing ' + shown + ' of ' + total + ' ' + noun + (total === 1 ? '' : 's')) : '';
    $('#' + prefix + '-count').textContent = base + (suffix ? (base ? ' · ' + suffix : suffix) : '');
    var empty = $('#' + prefix + '-empty');
    empty.hidden = shown > 0;
    empty.textContent = emptyText;
    $('#' + prefix + '-more').hidden = !(shown > 0 && shown < total);
  }

  function paymentRow(r) {
    var student = h('td', { class: 'cell-student' },
      h('div', { class: 'strong', text: r.email }),
      r.firstname || r.phone ? h('div', { class: 'muted', text: [r.firstname, r.phone].filter(Boolean).join(' · ') }) : null,
      r.account_email && r.account_email.toLowerCase() !== String(r.email).toLowerCase()
        ? h('div', { class: 'muted', text: 'Account: ' + r.account_email }) : null);
    var status = h('td', {},
      badge(STATUS, r.status),
      h('div', { class: 'muted small', text: SOURCE[r.source] || r.source }),
      r.welcome_mail_at ? h('div', { class: 'muted small', text: 'Welcome mail sent' }) : null,
      r.whatsapp_at ? h('div', { class: 'muted small', text: 'WhatsApp sent' }) : null,
      r.resend_mail ? h('div', { class: 'muted small', text: 'Mail again: waiting for the Worker' }) : null);
    var info = h('td', { class: 'cell-info' },
      r.attempts ? h('div', { class: 'muted small', text: r.attempts + (r.attempts === 1 ? ' try' : ' tries') + (r.last_attempt_at ? ', last ' + ist(r.last_attempt_at) : '') }) : null,
      r.last_error ? h('div', { class: 'error-text', text: r.last_error }) : null,
      r.note ? h('div', { class: 'note-text', text: r.note }) : null);
    return h('tr', { dataset: { txnid: r.txnid } },
      h('td', { class: 'cell-date' }, h('div', { text: ist(r.paid_at || r.created_at) }), h('div', { class: 'muted small mono', text: r.txnid })),
      student,
      h('td', {}, r.course ? h('span', { class: 'course-chip', text: courseLabel(r.course) }) : h('span', { class: 'muted', text: 'Not set' })),
      h('td', { class: 'nowrap strong', text: money(r.amount) }),
      status,
      info,
      h('td', { class: 'cell-actions' }, paymentActions(r)));
  }

  function actionButton(label, onClick, tone) {
    return h('button', { type: 'button', class: 'btn btn-small' + (tone ? ' btn-' + tone : ''), text: label, on: { click: onClick } });
  }

  /**
   * A "More" button whose list is position:fixed, so the table's horizontal scroll area cannot clip it.
   * items: [{ label, run, tone }]
   */
  function menuButton(items) {
    var details = h('details', { class: 'menu' });
    var summary = h('summary', { class: 'btn btn-small', text: 'More' });
    var list = h('div', { class: 'menu-list', role: 'menu' });
    items.forEach(function (it) {
      list.append(h('button', {
        type: 'button', role: 'menuitem', class: 'menu-item' + (it.tone ? ' menu-item-' + it.tone : ''), text: it.label,
        on: { click: function () { details.open = false; it.run(); } }
      }));
    });
    details.append(summary, list);
    details.addEventListener('toggle', function () {
      if (!details.open) return;
      closeMenus(details);
      var r = summary.getBoundingClientRect();
      var height = list.offsetHeight;
      var top = r.bottom + 4;
      if (top + height > window.innerHeight - 8) top = Math.max(8, r.top - 4 - height);
      list.style.top = top + 'px';
      list.style.right = Math.max(8, document.documentElement.clientWidth - r.right) + 'px';
    });
    return details;
  }

  function closeMenus(except) {
    $all('details.menu[open]').forEach(function (d) { if (d !== except) d.open = false; });
  }

  function paymentActions(r) {
    var wrap = h('div', { class: 'actions-inline' });
    var open = ['paid', 'needs_review', 'duplicate', 'ignored'].indexOf(r.status) !== -1;
    var more = [];
    if ((r.status === 'paid' || r.status === 'ignored') && r.course) {
      wrap.append(actionButton('Retry now', function () { payAction(r, 'retry'); }, 'primary'));
    }
    if (r.status === 'needs_review' || (r.status === 'ignored' && !r.course)) {
      wrap.append(actionButton('Give access', function () { payAction(r, 'give_access'); }, 'primary'));
    }
    var manage = r.account_email || r.email
      ? { label: 'Manage student', run: function () { inspectStudent(r.account_email || r.email); } } : null;
    if (manage) {
      // Keep the row compact: Manage is a button only when no primary action is shown.
      if (wrap.children.length) more.push(manage);
      else wrap.append(actionButton('Manage', manage.run));
    }
    if (open) {
      more.push({ label: 'Fix email', run: function () { payAction(r, 'set_email'); } });
    }
    if (r.status === 'enrolled') {
      more.push({ label: 'Send welcome mail again', run: function () { payAction(r, 'resend_mail'); } });
    }
    if (open && r.status !== 'ignored') {
      more.push({ label: 'Ignore', run: function () { payAction(r, 'ignored'); } });
    }
    more.push({ label: 'Note', run: function () { payAction(r, 'note'); } });
    if (r.status !== 'refunded') {
      more.push({ label: 'Mark refunded', tone: 'danger', run: function () { payAction(r, 'refunded'); } });
    }
    wrap.append(menuButton(more));
    return wrap;
  }

  var NOTE_FIELD = { name: 'note', label: 'Note', type: 'textarea', placeholder: 'Why (kept with the payment and in the log)' };

  function payAction(r, action) {
    var who = r.email + ' · ' + money(r.amount) + ' · ' + r.txnid;
    var cfg = { fields: [NOTE_FIELD], run: null };
    var after = 'Saved.';
    if (action === 'retry') {
      cfg.title = 'Retry this payment now';
      cfg.intro = who + '. The Worker tries again within 10 minutes and gives ' + courseLabel(r.course) + ' access.';
      cfg.ok = 'Retry';
      after = 'Queued. The Worker tries again within 10 minutes.';
    } else if (action === 'give_access') {
      cfg.title = 'Give access for this payment';
      cfg.intro = who + (r.note ? '. ' + r.note : '') + '. Check the payment was not refunded first.';
      cfg.fields = [{ name: 'value', label: 'Course', type: 'select', required: true, value: r.course || '',
        options: [{ value: '', label: 'Choose a course' }].concat(COURSES.map(function (c) { return { value: c.id, label: c.label }; })) }, NOTE_FIELD];
      cfg.ok = 'Give access';
      after = 'Queued. The Worker gives access within 10 minutes.';
    } else if (action === 'set_email') {
      cfg.title = 'Correct the email';
      cfg.intro = 'PayU has ' + r.email + '. Access goes to the account with the email you type here (a new account is made if none exists).';
      cfg.fields = [{ name: 'value', label: 'Correct email', type: 'email', required: true, value: r.email }, NOTE_FIELD];
      cfg.validate = function (v) { return EMAIL_RE.test(v.value) ? null : 'Enter a valid email'; };
      cfg.ok = 'Save email';
      after = r.status === 'paid' ? 'Saved. The Worker retries with the new email within 10 minutes.' : 'Email saved.';
    } else if (action === 'refunded') {
      cfg.title = 'Mark as refunded';
      cfg.intro = who + '. Do this after the money is returned on PayU.' + (r.status === 'enrolled' ? ' This also removes the course access this payment gave.' : ' The Worker will not try it again.');
      cfg.ok = 'Mark refunded';
      cfg.danger = true;
    } else if (action === 'ignored') {
      cfg.title = 'Ignore this payment';
      cfg.intro = who + '. Use this for test payments or payments for something else. The Worker will not try it again.';
      cfg.ok = 'Ignore';
    } else if (action === 'resend_mail') {
      cfg.title = 'Send the welcome mail again';
      cfg.intro = 'To ' + r.email + '. If the student never logged in, the mail has a new set-password link. It goes out within 10 minutes.';
      cfg.ok = 'Send again';
      after = 'Queued. The mail goes out within 10 minutes.';
    } else if (action === 'note') {
      cfg.title = 'Note';
      cfg.intro = who;
      cfg.fields = [{ name: 'note', label: 'Note', type: 'textarea', value: r.note || '' }];
    }
    cfg.run = async function (v) {
      await rpc('admin_payment_action', { p_txnid: r.txnid, p_action: action, p_value: v.value || null, p_note: v.note || null });
      refreshAfterChange();
      return after;
    };
    openDialog(cfg);
  }

  function addPaymentDialog(prefill) {
    var p = prefill || {};
    openDialog({
      title: 'Add a payment or give access',
      intro: 'For a payment PayU\'s list did not show (another link, or older than 2 days), or access for someone with no account yet. The Worker gives access within 10 minutes; a new email gets an account and a set-password mail.',
      fields: [
        { name: 'email', label: 'Student email', type: 'email', required: true, value: p.email || '' },
        { name: 'course', label: 'Course', type: 'select', required: true, value: p.course || '',
          options: [{ value: '', label: 'Choose a course' }].concat(COURSES.map(function (c) { return { value: c.id, label: c.label }; })) },
        { name: 'amount', label: 'Amount paid (₹)', type: 'number', inputmode: 'decimal', min: 0, step: '0.01', value: p.amount !== undefined ? p.amount : '', hint: 'Use 0 for free access.' },
        { name: 'txnid', label: 'PayU transaction ID', placeholder: 'Leave empty to make one', hint: 'From the PayU receipt mail ("Transaction ID").' },
        { name: 'name', label: 'Name' },
        { name: 'phone', label: 'Phone', type: 'tel' },
        NOTE_FIELD
      ],
      ok: 'Add',
      validate: function (v) {
        if (!EMAIL_RE.test(v.email)) return 'Enter a valid email';
        if (v.amount !== '' && !(Number(v.amount) >= 0)) return 'Enter an amount of 0 or more';
        return null;
      },
      run: async function (v) {
        var row = await rpc('admin_payment_add', {
          p_email: v.email, p_course: v.course, p_amount: v.amount === '' ? 0 : Number(v.amount),
          p_txnid: v.txnid || null, p_name: v.name || '', p_phone: v.phone || '', p_note: v.note || null
        });
        refreshAfterChange();
        return 'Added (' + row.txnid + '). The Worker gives access within 10 minutes.';
      }
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Students & access (courses, devices, video watch time)
  // ---------------------------------------------------------------------------------------------

  var lastStudentQuery = '';

  async function findStudents(q) {
    var box = $('#stu-results');
    var query = (q === undefined ? $('#stu-search').value : q).trim();
    if (query.length < 3) {
      box.replaceChildren(h('p', { class: 'empty', text: 'Type at least 3 letters of the email.' }));
      return;
    }
    lastStudentQuery = query;
    box.replaceChildren(h('p', { class: 'muted', text: 'Searching…' }));
    try {
      var res = await rpc('admin_find_students', { p_query: query });
      renderStudents(query, res || {});
    } catch (e) {
      box.replaceChildren(h('p', { class: 'empty', text: 'Could not search: ' + e.message }));
    }
  }

  function renderStudents(query, res) {
    var box = $('#stu-results');
    var accounts = res.accounts || [];
    var payments = res.payments || [];
    var regs = res.registrations || [];
    var out = [];

    if (!accounts.length) {
      var noAcc = h('div', { class: 'card card-soft' },
        h('h3', { text: 'No account matches "' + query + '"' }));
      if (EMAIL_RE.test(query)) {
        noAcc.append(
          h('p', { text: 'Give access anyway: the Worker makes the account and mails a set-password link.' }),
          actionButton('Make the account and give access', function () { addPaymentDialog({ email: query.toLowerCase(), amount: 0 }); }, 'primary'));
      }
      out.push(noAcc);
    }

    accounts.forEach(function (a) { out.push(accountCard(a)); });

    if (payments.length) {
      var tbody = h('tbody', {});
      payments.forEach(function (p) { tbody.append(paymentRow(p)); });
      out.push(h('div', { class: 'card' },
        h('h3', { text: 'Payments' }),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ['Paid', 'Student', 'Course', 'Amount', 'Status', 'Tries, error, note', ''].map(function (t) { return h('th', { text: t }); }))),
          tbody))));
    }

    if (regs.length) {
      var rb = h('tbody', {});
      regs.forEach(function (r) { rb.append(registrationRow(r)); });
      out.push(h('div', { class: 'card' },
        h('h3', { text: 'Articleship registrations' }),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ['Date', 'Student', 'Amount', 'Status', 'Transaction', 'Confirmation mail', ''].map(function (t) { return h('th', { text: t }); }))),
          rb))));
    }

    if (accounts.length && !payments.length && !regs.length) {
      out.push(h('p', { class: 'muted', text: 'No payments or registrations with this email.' }));
    }
    box.replaceChildren.apply(box, out);
  }

  // ---------------------------------------------------------------------------------------------
  // Shared student header, and the lookup behind the Devices and Watch time pages
  // ---------------------------------------------------------------------------------------------

  function initials(email) {
    return String(email || '?').trim().charAt(0).toUpperCase() || '?';
  }

  function accountMeta(a) {
    return 'Account since ' + (ist(a.created_at) || '–') + ' · ' +
      (a.last_sign_in_at ? 'last login ' + ist(a.last_sign_in_at) : 'never logged in') +
      (a.email_confirmed_at ? '' : ' · email not confirmed');
  }

  /** The student's name plate, with links to the other tools for the same student. */
  function studentHead(account, kind, opts) {
    var o = opts || {};
    var held = (account.enrollments || []).filter(function (e) { return e.course !== REFUND_MARKER; });
    var info = h('div', { class: 'student-id' },
      h('div', { class: 'student-email', text: account.email }),
      h('div', { class: 'muted small', text: accountMeta(account) }));
    if (o.chips !== false) {
      var chips = h('div', { class: 'chip-row' });
      if (held.length) {
        held.forEach(function (e) { chips.append(h('span', { class: 'badge badge-info', text: courseLabel(e.course) })); });
      } else {
        chips.append(h('span', { class: 'badge badge-muted', text: 'No courses' }));
      }
      info.append(chips);
    }
    var links = h('div', { class: 'actions-inline' });
    if (kind !== 'students') links.append(actionButton('Courses & access', function () { inspectStudent(account.email); }));
    if (kind !== 'devices') links.append(actionButton('Devices', function () { openTool('devices', account.email); }));
    if (kind !== 'watchtime') links.append(actionButton('Watch time', function () { openTool('watchtime', account.email); }));
    if (o.onSwitch) links.append(actionButton('Choose another', o.onSwitch));
    return h('div', { class: 'student-head' },
      h('div', { class: 'avatar', 'aria-hidden': 'true', text: initials(account.email) }),
      info,
      links);
  }

  function stateBox(title, text) {
    return h('div', { class: 'empty-state' },
      h('div', { class: 'empty-title', text: title }),
      text ? h('p', { text: text }) : null);
  }

  var TOOLS = {
    devices: { input: '#dev-search', box: '#dev-results', build: function (a) { return devicesTool(a); }, query: '' },
    watchtime: { input: '#wt-search', box: '#wt-results', build: function (a) { return watchTimeTool(a); }, query: '' }
  };

  async function lookupTool(kind, q) {
    var t = TOOLS[kind];
    var box = $(t.box);
    var query = (q === undefined ? $(t.input).value : q).trim();
    if (query.length < 3) {
      box.replaceChildren(stateBox('Type at least 3 letters of the email.'));
      return;
    }
    t.query = query;
    box.replaceChildren(h('p', { class: 'muted', text: 'Searching…' }));
    try {
      var res = await rpc('admin_find_students', { p_query: query });
      var accounts = (res && res.accounts) || [];
      if (!accounts.length) {
        box.replaceChildren(stateBox('No account matches "' + query + '"', 'Check the spelling, or search with a different part of the email.'));
        return;
      }
      var exact = accounts.filter(function (a) { return a.exact; });
      var pick = accounts.length === 1 ? accounts[0] : (exact.length === 1 ? exact[0] : null);
      if (pick) showToolAccount(kind, pick, accounts.length > 1 ? accounts : null);
      else showPicker(kind, accounts);
    } catch (e) {
      box.replaceChildren(stateBox('Could not search', e.message));
    }
  }

  function showToolAccount(kind, account, siblings) {
    var onSwitch = siblings ? function () { showPicker(kind, siblings); } : null;
    $(TOOLS[kind].box).replaceChildren(
      studentHead(account, kind, { onSwitch: onSwitch }),
      TOOLS[kind].build(account));
  }

  function showPicker(kind, accounts) {
    var list = h('div', { class: 'picker' });
    accounts.forEach(function (a) {
      list.append(h('button', { type: 'button', class: 'picker-item', on: { click: function () { showToolAccount(kind, a, accounts); } } },
        h('span', { class: 'avatar avatar-sm', text: initials(a.email) }),
        h('span', { class: 'picker-main' },
          h('span', { class: 'strong', text: a.email }),
          h('span', { class: 'muted small', text: accountMeta(a) })),
        h('span', { class: 'picker-go', text: 'Select →' })));
    });
    $(TOOLS[kind].box).replaceChildren(h('div', { class: 'card' },
      h('h3', { text: accounts.length + ' accounts match' }),
      h('p', { class: 'muted small', text: 'Pick the student to continue.' }),
      list));
  }

  function openTool(kind, email) {
    if (!email) return;
    $(TOOLS[kind].input).value = email;
    loaded[kind] = true;
    showTab(kind);
    lookupTool(kind, email);
  }

  // ---------------------------------------------------------------------------------------------
  // Registered devices
  // ---------------------------------------------------------------------------------------------

  function devicesTool(account) {
    var badgeEl = h('span', { class: 'badge badge-muted', text: 'Checking…' });
    var slotsEl = h('div', { class: 'slots' });
    var recordSlot = h('div', {});
    var refreshBtn = actionButton('Refresh', loadDevices);
    var resetBtn = h('button', { type: 'button', class: 'btn btn-danger btn-block', text: 'Reset all devices', disabled: true, on: { click: confirmResetDevices } });
    var loadedDevices = null;

    async function loadDevices(skipLog) {
      setBusy(refreshBtn, true);
      slotsEl.replaceChildren(h('p', { class: 'muted small', text: 'Checking devices…' }));
      try {
        var devArgs = { p_email: account.email };
        if (skipLog === true) devArgs.p_log = false; // reload after a reset: the reset is already logged
        var res = await rpc('admin_student_devices', devArgs);
        var devices = (res && res.devices) || [];
        var limit = Number(res && res.limit) || 2;
        loadedDevices = devices;

        var tone = devices.length >= limit ? 'warn' : (devices.length > 0 ? 'ok' : 'muted');
        badgeEl.className = 'badge badge-' + tone;
        badgeEl.textContent = devices.length + ' / ' + limit + (devices.length >= limit ? ' · At limit' : '');
        resetBtn.disabled = devices.length === 0;

        slotsEl.replaceChildren();
        var total = Math.max(limit, devices.length);
        for (var i = 0; i < total; i++) slotsEl.append(deviceSlot(devices[i], i));
      } catch (e) {
        badgeEl.className = 'badge badge-bad';
        badgeEl.textContent = 'Unavailable';
        var msg = isMissingFunctionError(e.message)
          ? 'Run supabase/migrations/202612080001_admin_devices_watchtime_reg_filter.sql in the Supabase SQL editor first.'
          : e.message;
        slotsEl.replaceChildren(h('p', { class: 'error-text', text: msg }));
      } finally {
        setBusy(refreshBtn, false);
      }
    }

    function deviceSlot(d, idx) {
      if (!d) {
        return h('div', { class: 'slot slot-empty' },
          h('div', { class: 'slot-top' }, h('span', { class: 'slot-num', text: 'Slot ' + (idx + 1) }), h('span', { class: 'badge badge-muted', text: 'Free' })),
          h('p', { class: 'muted small', text: 'Nothing registered. The next login fills this slot.' }));
      }
      var meta = [];
      if (d.created_at) meta.push('Added ' + ist(d.created_at));
      if (d.updated_at && d.updated_at !== d.created_at) meta.push('Last seen ' + ist(d.updated_at));
      if (d.id !== undefined && d.id !== null) meta.push('ID ' + d.id);
      return h('div', { class: 'slot' },
        h('div', { class: 'slot-top' },
          h('span', { class: 'slot-num', text: 'Device ' + (idx + 1) }),
          d.fingerprint ? actionButton('Copy', function () { copyText(d.fingerprint, 'Device fingerprint'); }) : null),
        h('div', { class: 'mono device-fp', text: d.fingerprint || JSON.stringify(d) }),
        h('div', { class: 'slot-meta' }, meta.map(function (m) { return h('div', { class: 'muted small', text: m }); })));
    }

    function confirmResetDevices() {
      var countHint = Array.isArray(loadedDevices) ? ' (' + loadedDevices.length + ' currently registered)' : '';
      openDialog({
        title: 'Reset all registered devices',
        intro: 'Removes all registered devices for ' + account.email + countHint + '. Their next login re-registers devices, up to the limit of 2.',
        ok: 'Reset all devices',
        danger: true,
        run: async function () {
          var res = await rpc('admin_reset_devices', { p_email: account.email });
          var removed = (res && res.removed) || [];
          if (removed.length) {
            recordSlot.replaceChildren(buildRecordBox(
              'Removed ' + removed.length + ' device(s) — save this undo record if needed:',
              removed,
              function () { recordSlot.replaceChildren(); }
            ));
          } else {
            recordSlot.replaceChildren();
          }
          await loadDevices(true);
          return removed.length
            ? 'Removed ' + removed.length + ' device(s) for ' + account.email + '.'
            : 'No devices were registered for ' + account.email + '.';
        }
      });
    }

    loadDevices();

    return h('div', { class: 'tool-grid' },
      h('div', { class: 'card' },
        h('div', { class: 'card-title-row' },
          h('div', { class: 'sub-title-row' }, h('h3', { text: 'Registered devices' }), badgeEl),
          refreshBtn),
        slotsEl),
      h('div', { class: 'card tool-aside' },
        h('h3', { text: 'Reset devices' }),
        h('p', { class: 'muted', text: 'Removes every registered device. The student can then log in on up to 2 new devices. Use it when a student is locked out after changing phone or browser.' }),
        resetBtn,
        recordSlot));
  }

  // ---------------------------------------------------------------------------------------------
  // Video watch time
  // ---------------------------------------------------------------------------------------------

  function watchTimeTool(account) {
    var courseSelect = courseOptions(h('select', { id: 'wt-course', 'aria-label': 'Course for watch time' }));
    courseSelect.value = 'industrial-training-mastery';
    var dayInput = h('input', { type: 'number', min: 0, step: 1, placeholder: 'e.g. 4', 'aria-label': 'Day number to reset' });
    var resetDayBtn = h('button', { type: 'button', class: 'btn', text: 'Reset day', on: { click: function () {
      var raw = dayInput.value.trim();
      if (!raw || !/^\d+$/.test(raw)) {
        toast('Enter a valid day number (e.g. 2 or 4).', true);
        dayInput.focus();
        return;
      }
      confirmResetWatchTime(Number(raw));
    } } });
    var resetAllBtn = h('button', { type: 'button', class: 'btn btn-danger-ghost', text: 'Reset all days', on: { click: function () { confirmResetWatchTime(null); } } });
    var summaryEl = h('div', { class: 'mini-stats' });
    var bodyEl = h('div', {});
    var recordSlot = h('div', {});

    courseSelect.addEventListener('change', function () { loadWatchTime(); });

    async function loadWatchTime(skipLog) {
      var course = courseSelect.value || 'industrial-training-mastery';
      bodyEl.replaceChildren(h('p', { class: 'muted small', text: 'Loading watch time…' }));
      summaryEl.replaceChildren();
      try {
        var wtArgs = { p_email: account.email, p_course: course };
        if (skipLog === true) wtArgs.p_log = false; // reload after a reset: the reset is already logged
        var res = await rpc('admin_student_watch_time', wtArgs);
        var rows = (res && res.rows) || [];
        if (!rows.length) {
          bodyEl.replaceChildren(stateBox('No watch time yet', 'There are no watch-time records for ' + courseLabel(course) + '.'));
          return;
        }
        var total = 0;
        var days = {};
        rows.forEach(function (r) {
          var sec = Number(r.watched_seconds) || 0;
          total += sec;
          if (sec > 0 && r.day_number !== null && r.day_number !== undefined) days[r.day_number] = true;
        });
        summaryEl.replaceChildren(
          miniStat('Total watched', formatHours(total)),
          miniStat('Days with watch time', String(Object.keys(days).length)),
          miniStat('Videos tracked', String(rows.length)));

        var tbody = h('tbody', {});
        rows.forEach(function (r) {
          var hasDay = r.day_number !== null && r.day_number !== undefined;
          var sec = Number(r.watched_seconds) || 0;
          tbody.append(h('tr', {},
            h('td', { class: 'nowrap strong', text: hasDay ? ('Day ' + r.day_number) : '–' }),
            h('td', { class: 'nowrap mono small', text: r.video_number !== null && r.video_number !== undefined ? String(r.video_number) : String(r.video_id || '–') }),
            h('td', { text: r.title || ('Video ' + (r.video_id || '')) }),
            h('td', { class: 'nowrap' },
              h('span', { class: sec > 0 ? 'strong' : 'muted', text: formatSeconds(sec) })),
            h('td', { class: 'nowrap muted small', text: ist(r.updated_at) || '–' }),
            h('td', { class: 'cell-actions' },
              hasDay
                ? actionButton('Reset Day ' + r.day_number, function () { confirmResetWatchTime(Number(r.day_number)); }, sec > 0 ? 'danger-ghost' : null)
                : h('span', { class: 'muted small', text: 'No day map' }))));
        });
        bodyEl.replaceChildren(
          h('div', { class: 'table-wrap' },
            h('table', { class: 'table table-compact' },
              h('thead', {}, h('tr', {}, ['Day', 'Video #', 'Title', 'Watched', 'Updated', ''].map(function (t) { return h('th', { text: t }); }))),
              tbody)));
      } catch (e) {
        var msg = isMissingFunctionError(e.message)
          ? 'Run supabase/migrations/202612080001_admin_devices_watchtime_reg_filter.sql in the Supabase SQL editor first.'
          : e.message;
        bodyEl.replaceChildren(h('p', { class: 'error-text', text: msg }));
      }
    }

    function confirmResetWatchTime(dayNum) {
      var course = courseSelect.value || 'industrial-training-mastery';
      var isSingle = dayNum !== null && dayNum !== undefined;
      openDialog({
        title: isSingle ? ('Reset Day ' + dayNum + ' watch time') : ('Reset all days watch time'),
        intro: (isSingle
          ? ('Sets watched_seconds = 0 for Day ' + dayNum + ' of ' + courseLabel(course) + ' for ' + account.email + '.')
          : ('Sets watched_seconds = 0 for ALL watched days of ' + courseLabel(course) + ' for ' + account.email + '.')) +
          ' Make sure the student\'s LMS tabs are closed before resetting so local storage does not overwrite it.',
        ok: isSingle ? ('Reset Day ' + dayNum) : 'Reset all days',
        danger: true,
        run: async function () {
          var res = await rpc('admin_reset_watch_time', {
            p_email: account.email,
            p_course: course,
            p_day: isSingle ? dayNum : null
          });
          var updated = (res && res.rows) || [];
          var stuck = updated.filter(function (r) { return Number(r.watched_seconds) > 0; });
          if (stuck.length) {
            // The database kept the old time for these rows, so do not report a reset that did not happen.
            await loadWatchTime(true);
            throw new Error(stuck.length + ' row(s) did not reset. The database rule on video_watch_time blocked it. Run supabase/migrations/202612080002_admin_reset_watch_time_bypass_rollback_trigger.sql in the Supabase SQL editor.');
          }
          if (updated.length) {
            recordSlot.replaceChildren(buildRecordBox(
              'Watch-time reset (' + updated.length + ' row(s)) — previous values (undo record):',
              updated,
              function () { recordSlot.replaceChildren(); }
            ));
          } else {
            recordSlot.replaceChildren();
          }
          await loadWatchTime(true);
          return updated.length
            ? ('Reset watch time (' + updated.length + ' row(s)) for ' + account.email + '.')
            : ('No matching watch-time rows found for ' + (isSingle ? ('Day ' + dayNum) : courseLabel(course)) + '.');
        }
      });
    }

    loadWatchTime();

    return h('div', { class: 'stack' },
      h('div', { class: 'notice notice-warn', text: 'Ask the student to close every LMS tab before resetting, otherwise the browser can write the old time back.' }),
      h('div', { class: 'card' },
        h('div', { class: 'tool-bar' },
          h('label', { class: 'field' }, h('span', { text: 'Course' }), courseSelect),
          h('div', { class: 'tool-bar-actions' },
            h('label', { class: 'field field-sm' }, h('span', { text: 'Reset one day' }), dayInput),
            resetDayBtn,
            resetAllBtn)),
        summaryEl,
        bodyEl,
        recordSlot));
  }

  function miniStat(label, value) {
    return h('div', { class: 'mini-stat' },
      h('span', { class: 'mini-stat-label', text: label }),
      h('span', { class: 'mini-stat-value', text: value }));
  }

  function formatHours(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    var hrs = Math.floor(s / 3600);
    var mins = Math.floor((s % 3600) / 60);
    if (!hrs && !mins) return s + 's';
    return (hrs ? hrs + 'h ' : '') + mins + 'm';
  }

  function accountCard(a) {
    var all = a.enrollments || [];
    // 'refunded-payu-txn' is how a refund is marked: the row keeps the txnid but gives no access.
    var enrollments = all.filter(function (e) { return e.course !== REFUND_MARKER; });
    var refunds = all.filter(function (e) { return e.course === REFUND_MARKER; });
    var held = enrollments.map(function (e) { return e.course; });
    var list = h('ul', { class: 'course-list' });
    if (!enrollments.length) list.append(h('li', { class: 'muted', text: 'No courses.' }));
    refunds.forEach(function (e) {
      list.append(h('li', { class: 'course-item' },
        h('div', {},
          h('div', { class: 'muted', text: 'Refunded payment ' + (e.batch || '') }),
          h('div', { class: 'muted small', text: 'No access · since ' + (ist(e.created_at) || '–') })),
        badge(STATUS, 'refunded')));
    });
    enrollments.forEach(function (e) {
      list.append(h('li', { class: 'course-item' },
        h('div', {},
          h('div', { class: 'strong', text: courseLabel(e.course) }),
          h('div', { class: 'muted small', text: 'Since ' + (ist(e.created_at) || '–') + ' · ' + howLabel(e.batch, e.payment_status) })),
        actionButton('Remove', function () { revokeDialog(a, e.course); }, 'danger-ghost')));
    });

    var grant = null;
    var missing = COURSES.filter(function (c) { return held.indexOf(c.id) === -1; });
    if (missing.length) {
      var sel = courseOptions(h('select', { 'aria-label': 'Course to give' }), { exclude: held });
      grant = h('div', { class: 'grant-row' }, sel,
        actionButton('Give course', function () { grantDialog(a, sel.value); }, 'primary'));
    }

    return h('div', { class: 'stack' },
      studentHead(a, 'students', { chips: false }),
      h('div', { class: 'card' },
        h('h3', { text: 'Courses' }),
        list,
        grant));
  }

  function grantDialog(account, course) {
    openDialog({
      title: 'Give ' + courseLabel(course),
      intro: account.email + ' gets ' + courseLabel(course) + ' access now. No mail is sent.',
      fields: [NOTE_FIELD],
      ok: 'Give course',
      run: async function (v) {
        await rpc('admin_course_grant', { p_user_id: account.id, p_course: course, p_note: v.note || null });
        refreshAfterChange();
        return courseLabel(course) + ' given to ' + account.email + '.';
      }
    });
  }

  function revokeDialog(account, course) {
    var email = account.email || account.user_id;
    openDialog({
      title: 'Remove ' + courseLabel(course),
      intro: email + ' loses ' + courseLabel(course) + ' access now. A payment waiting for this access is stopped too.',
      fields: [{ name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'For example: refunded on PayU' }],
      ok: 'Remove access',
      danger: true,
      validate: function (v) { return v.reason.length >= 3 ? null : 'Write a reason (at least 3 letters)'; },
      run: async function (v) {
        await rpc('admin_course_revoke', { p_user_id: account.id || account.user_id, p_course: course, p_reason: v.reason });
        refreshAfterChange();
        return courseLabel(course) + ' removed from ' + email + '.';
      }
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Course lists
  // ---------------------------------------------------------------------------------------------

  var crs = { offset: 0, total: 0 };

  async function loadCourse(reset) {
    var tbody = $('#crs-rows');
    if (reset !== false) { crs.offset = 0; crs.total = 0; tbody.replaceChildren(); }
    var more = $('#crs-more');
    setBusy(more, true);
    try {
      var rows = await rpc('admin_course_students', {
        p_course: $('#crs-course').value,
        p_search: $('#crs-search').value.trim() || null,
        p_limit: PAGE,
        p_offset: crs.offset
      }) || [];
      if (rows.length) crs.total = Number(rows[0].total) || rows.length;
      rows.forEach(function (r) { tbody.append(courseRow(r)); });
      crs.offset += rows.length;
      listFooter('crs', crs.offset, crs.total, 'student', 'No students match.');
    } catch (e) {
      listFooter('crs', 0, 0, 'student', 'Could not load the list: ' + e.message);
    } finally {
      setBusy(more, false);
    }
  }

  function courseRow(r) {
    return h('tr', {},
      h('td', { class: 'strong', text: r.email || r.user_id }),
      h('td', { class: 'nowrap', text: ist(r.created_at) || '–' }),
      h('td', { text: howLabel(r.batch, r.payment_status) + (r.payment_amount ? ' · ' + money(r.payment_amount) : '') }),
      h('td', { class: 'nowrap', text: r.last_sign_in_at ? ist(r.last_sign_in_at) : 'Never' }),
      h('td', { class: 'cell-actions' },
        h('div', { class: 'actions-inline' },
          r.email ? actionButton('Manage', function () { inspectStudent(r.email); }) : null,
          actionButton('Remove', function () { revokeDialog({ id: r.user_id, email: r.email }, r.course); }, 'danger-ghost'))));
  }

  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // no formulas when opened in Excel or Sheets
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  async function downloadCourseCsv() {
    var btn = $('#crs-csv');
    setBusy(btn, true);
    try {
      var course = $('#crs-course').value;
      var search = $('#crs-search').value.trim() || null;
      var all = [];
      for (var offset = 0; offset < 100000; offset += 1000) {
        var rows = await rpc('admin_course_students', { p_course: course, p_search: search, p_limit: 1000, p_offset: offset }) || [];
        all = all.concat(rows);
        if (rows.length < 1000) break;
      }
      var lines = [['email', 'course', 'since_ist', 'how', 'payment_status', 'payment_amount', 'last_login_ist'].join(',')];
      all.forEach(function (r) {
        lines.push([r.email, courseLabel(r.course), ist(r.created_at), r.batch || '', r.payment_status || '', r.payment_amount || '', ist(r.last_sign_in_at)].map(csvCell).join(','));
      });
      var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      var a = h('a', { href: URL.createObjectURL(blob), download: course + '-students-' + new Date().toISOString().slice(0, 10) + '.csv' });
      document.body.append(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast('Downloaded ' + all.length + ' students.');
    } catch (e) {
      toast('CSV: ' + e.message, true);
    } finally {
      setBusy(btn, false);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Articleship registrations
  // ---------------------------------------------------------------------------------------------

  var reg = { offset: 0, total: 0 };

  function registrationTimestamp(r) {
    var raw = r && (r.paid_at || r.created_at);
    var ms = raw ? Date.parse(raw) : NaN;
    return isNaN(ms) ? 0 : ms;
  }

  async function loadRegistrations(reset) {
    var tbody = $('#reg-rows');
    if (reset !== false) { reg.offset = 0; reg.total = 0; tbody.replaceChildren(); }
    var more = $('#reg-more');
    setBusy(more, true);
    var status = $('#reg-status').value || null;
    var search = $('#reg-search').value.trim() || null;
    var daysVal = $('#reg-days') ? Number($('#reg-days').value) : 0;
    var days = daysVal > 0 ? daysVal : null;
    try {
      var res = null;
      var clientFiltered = false;
      var filteredAttempt = await db.rpc('admin_program_registrations_filtered', {
        p_status: status,
        p_search: search,
        p_days: days,
        p_limit: PAGE,
        p_offset: reg.offset
      });
      if (filteredAttempt.error) {
        if (!isMissingFunctionError(filteredAttempt.error.message)) {
          throw new Error(filteredAttempt.error.message || 'Request failed');
        }
        // Fallback when the 202612080001 migration is not yet applied in Supabase.
        if (days) $('#setup-banner').hidden = false;
        res = await rpc('admin_program_registrations', {
          p_status: status,
          p_search: search,
          p_limit: days ? 500 : PAGE,
          p_offset: days ? 0 : reg.offset
        }) || {};
        clientFiltered = !!days;
      } else {
        res = filteredAttempt.data || {};
      }
      if (res.available === false) {
        listFooter('reg', 0, 0, 'registration', 'The registrations table does not exist in this database.');
        return;
      }
      var rows = res.rows || [];
      if (clientFiltered) {
        var cutoff = Date.now() - days * 86400000;
        rows = rows.filter(function (r) { return registrationTimestamp(r) >= cutoff; });
        reg.total = rows.length;
      } else {
        reg.total = Number(res.total) || 0;
      }
      rows.forEach(function (r) { tbody.append(registrationRow(r)); });
      reg.offset += rows.length;
      var suffix = days ? ('Last ' + days + ' days') : '';
      listFooter('reg', reg.offset, reg.total, 'registration', 'No registrations match.', suffix);
    } catch (e) {
      listFooter('reg', 0, 0, 'registration', 'Could not load registrations: ' + e.message);
    } finally {
      setBusy(more, false);
    }
  }

  function registrationRow(r) {
    return h('tr', {},
      h('td', { class: 'nowrap', text: ist(r.paid_at || r.created_at) }),
      h('td', { class: 'cell-student' },
        h('div', { class: 'strong', text: r.name || '–' }),
        h('div', { class: 'muted', text: [r.email, r.phone].filter(Boolean).join(' · ') })),
      h('td', { class: 'nowrap', text: money(r.amount) + (r.coupon ? ' · ' + r.coupon : '') }),
      h('td', {}, badge(REG_STATUS, r.status)),
      h('td', { class: 'mono small', text: r.txnid || '' }),
      h('td', { class: 'nowrap', text: r.confirmation_sent_at ? ist(r.confirmation_sent_at) : (r.status === 'paid' || r.status === 'free' ? 'Not sent' : '–') }),
      h('td', { class: 'cell-actions' },
        r.email ? actionButton('Manage', function () { inspectStudent(r.email); }) : null));
  }

  // ---------------------------------------------------------------------------------------------
  // Activity log
  // ---------------------------------------------------------------------------------------------

  var log = { offset: 0, total: 0 };

  async function loadLog(reset) {
    var tbody = $('#log-rows');
    if (reset !== false) { log.offset = 0; log.total = 0; tbody.replaceChildren(); }
    var more = $('#log-more');
    setBusy(more, true);
    try {
      var rows = await rpc('admin_access_log', {
        p_search: $('#log-search').value.trim() || null,
        p_limit: PAGE,
        p_offset: log.offset
      }) || [];
      if (rows.length) log.total = Number(rows[0].total) || rows.length;
      rows.forEach(function (r) {
        tbody.append(h('tr', {},
          h('td', { class: 'nowrap', text: ist(r.at) }),
          h('td', { text: r.actor_email || 'Worker' }),
          h('td', {}, h('span', { class: 'badge badge-' + (LOG_TONE[r.action] || 'info'), text: LOG_ACTIONS[r.action] || r.action })),
          h('td', { text: r.email || '' }),
          h('td', { text: r.course ? courseLabel(r.course) : '' }),
          h('td', { class: 'cell-info' },
            r.txnid ? h('div', { class: 'mono small', text: r.txnid }) : null,
            r.detail ? h('div', { class: 'note-text', text: r.detail }) : null)));
      });
      log.offset += rows.length;
      listFooter('log', log.offset, log.total, 'entry', 'Nothing logged yet.');
    } catch (e) {
      listFooter('log', 0, 0, 'entry', 'Could not load the log: ' + e.message);
    } finally {
      setBusy(more, false);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Tabs and wiring
  // ---------------------------------------------------------------------------------------------

  var LOADERS = {
    payments: function () { return loadPayments(); },
    students: function () { if (lastStudentQuery) return findStudents(lastStudentQuery); },
    courses: function () { return loadCourse(); },
    registrations: function () { return loadRegistrations(); },
    devices: function () { if (TOOLS.devices.query) return lookupTool('devices', TOOLS.devices.query); },
    watchtime: function () { if (TOOLS.watchtime.query) return lookupTool('watchtime', TOOLS.watchtime.query); },
    log: function () { return loadLog(); }
  };

  var TAB_META = {
    payments: { group: 'Money', title: 'Payments', sub: 'Every PayU payment the Worker has seen, and payments added here. A "Paid, no access yet" row is retried every 10 minutes until the student has access.' },
    registrations: { group: 'Money', title: 'Articleship registrations', sub: 'Articleship Program payments (registration only, no LMS access). To give LMS access, use Students & access.' },
    students: { group: 'Students', title: 'Students & access', sub: 'Find a student by email to see their courses, give or remove access, and review their payments and registrations.' },
    devices: { group: 'Students', title: 'Registered devices', sub: 'Check which devices a student is logged in from (limit 2) and reset them when the student is locked out.' },
    watchtime: { group: 'Students', title: 'Video watch time', sub: 'Check watched time per day for a student, and reset one day or the whole course.' },
    courses: { group: 'Students', title: 'Course lists', sub: 'Everyone who has a course now, newest first.' },
    log: { group: 'Audit', title: 'Activity log', sub: 'Every change and every device or watch-time lookup a super admin made here, newest first.' }
  };

  // The summary cards only help on the money and course-list pages.
  var STATS_TABS = ['payments', 'courses'];

  function currentTab() {
    var t = $('[role="tab"][aria-selected="true"]');
    return t ? t.dataset.tab : 'payments';
  }

  function setPayFilter(value) {
    $('#pay-filter').value = value;
    $all('#pay-chips [data-filter]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.filter === value ? 'true' : 'false');
    });
  }

  function showTab(name, focus) {
    $all('[role="tab"]').forEach(function (t) {
      var on = t.dataset.tab === name;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
      // On a phone the tabs scroll sideways; keep the open one in view.
      if (on && t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    $all('[role="tabpanel"]').forEach(function (p) { p.hidden = p.id !== 'panel-' + name; });
    var meta = TAB_META[name];
    if (meta) {
      $('#page-crumb').textContent = meta.group;
      $('#page-title').textContent = meta.title;
      $('#page-sub').textContent = meta.sub;
    }
    $('#stats').hidden = STATS_TABS.indexOf(name) === -1;
    $('#pay-add').hidden = name !== 'payments';
    closeMenus();
    if (!loaded[name]) {
      loaded[name] = true;
      LOADERS[name]();
    }
  }

  /** After any change: numbers, the open tab, and mark the others for a fresh load. */
  function refreshAfterChange() {
    loadSummary();
    var tab = currentTab();
    Object.keys(loaded).forEach(function (k) { if (k !== tab) loaded[k] = false; });
    LOADERS[tab]();
  }

  function bind() {
    courseOptions($('#pay-course'));
    courseOptions($('#crs-course'));

    $all('[role="tab"]').forEach(function (t, i, tabs) {
      t.addEventListener('click', function () { showTab(t.dataset.tab); });
      t.addEventListener('keydown', function (ev) {
        var d = (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') ? 1 : (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') ? -1 : 0;
        if (!d) return;
        ev.preventDefault();
        showTab(tabs[(i + d + tabs.length) % tabs.length].dataset.tab, true);
      });
    });

    $('#pay-form').addEventListener('submit', function (ev) { ev.preventDefault(); loadPayments(); });
    $all('#pay-chips [data-filter]').forEach(function (chip) {
      chip.addEventListener('click', function () { setPayFilter(chip.dataset.filter); loadPayments(); });
    });
    $('#pay-course').addEventListener('change', function () { loadPayments(); });
    $('#pay-more').addEventListener('click', function () { loadPayments(false); });
    $('#pay-add').addEventListener('click', function () { addPaymentDialog(); });

    $('#stu-form').addEventListener('submit', function (ev) { ev.preventDefault(); findStudents(); });
    $('#dev-form').addEventListener('submit', function (ev) { ev.preventDefault(); lookupTool('devices'); });
    $('#wt-form').addEventListener('submit', function (ev) { ev.preventDefault(); lookupTool('watchtime'); });

    $('#crs-form').addEventListener('submit', function (ev) { ev.preventDefault(); loadCourse(); });
    $('#crs-course').addEventListener('change', function () { loadCourse(); });
    $('#crs-more').addEventListener('click', function () { loadCourse(false); });
    $('#crs-csv').addEventListener('click', downloadCourseCsv);

    $('#reg-form').addEventListener('submit', function (ev) { ev.preventDefault(); loadRegistrations(); });
    $('#reg-status').addEventListener('change', function () { loadRegistrations(); });
    if ($('#reg-days')) $('#reg-days').addEventListener('change', function () { loadRegistrations(); });
    $('#reg-more').addEventListener('click', function () { loadRegistrations(false); });

    $('#log-form').addEventListener('submit', function (ev) { ev.preventDefault(); loadLog(); });
    $('#log-search').addEventListener('input', function () {
      $all('#log-chips [data-search]').forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.search === $('#log-search').value.trim() ? 'true' : 'false'); });
    });
    $all('#log-chips [data-search]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        $('#log-search').value = chip.dataset.search;
        $all('#log-chips [data-search]').forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
        loadLog();
      });
    });
    $('#log-more').addEventListener('click', function () { loadLog(false); });

    $('#stat-attention').addEventListener('click', function () {
      setPayFilter('attention');
      $('#pay-course').value = '';
      $('#pay-search').value = '';
      loaded.payments = false;
      showTab('payments');
    });
    $all('[data-course-jump]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $('#crs-course').value = btn.dataset.courseJump;
        $('#crs-search').value = '';
        loaded.courses = false;
        showTab('courses');
      });
    });
    $('#refresh-all').addEventListener('click', function () {
      loaded = {};
      loadSummary();
      showTab(currentTab());
    });

    $('#modal-form').addEventListener('submit', submitDialog);
    $all('[data-close]').forEach(function (el) { el.addEventListener('click', closeDialog); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (!$('#modal').hidden) closeDialog();
        else closeMenus();
      }
    });
    // The "More" lists are position:fixed, so close them rather than let them drift off their button.
    document.addEventListener('click', function (ev) {
      if (!ev.target.closest || !ev.target.closest('details.menu')) closeMenus();
    });
    document.addEventListener('scroll', function () { closeMenus(); }, true);
    window.addEventListener('resize', function () { closeMenus(); });
  }

  function gate(title, text, action) {
    $('#gate-title').textContent = title;
    $('#gate-text').textContent = text;
    var a = $('#gate-action');
    if (action) {
      a.textContent = action.label;
      a.href = action.href;
      a.hidden = false;
    } else {
      a.hidden = true;
    }
  }

  async function start() {
    db = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : window.supabaseClient;
    if (!db) {
      gate('Could not load', 'The login library did not load. Refresh the page.');
      return;
    }
    var sessionRes = await db.auth.getSession();
    var session = sessionRes && sessionRes.data && sessionRes.data.session;
    if (!session) {
      gate('Please log in', 'This page is for MSC super admins.', { label: 'Log in', href: '/login.html?redirect=%2Fadmin-courses.html' });
      return;
    }
    var check = await db.rpc('is_super_admin');
    if (check.error) {
      gate('Could not check your access', 'Try again in a moment.', { label: 'Try again', href: '/admin-courses.html' });
      return;
    }
    if (!check.data) {
      gate('Super admins only', 'Your account (' + (session.user && session.user.email) + ') cannot open this page.', { label: 'Back to home', href: '/' });
      return;
    }
    $('#who').textContent = session.user && session.user.email ? session.user.email : '';
    $('#gate').hidden = true;
    $('#app').hidden = false;
    bind();
    loadSummary();
    showTab('payments');
  }

  window.MSCCourseAdmin = { start: start };
  if (!window.__MSC_COURSE_ADMIN_NO_AUTOSTART) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
})();
