/**
 * Controls shared by /offer-groups and /admin-offer-groups: icons, a dropdown, a calendar and dialogs.
 *
 * select() and date() sit on top of the real <select> / <input type="date">, which stays in the form and holds the
 * value. So the form code reads, validates and resets the native field as usual.
 * On phones the dropdown and the calendar open as a bottom sheet (offer-ui.css).
 */
(function (global) {
    'use strict';

    var SVG = 'http://www.w3.org/2000/svg';
    var ICONS = {
        search: 'M21 21l-4.6-4.6M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z',
        down: 'M6 9.5l6 6 6-6', left: 'M14.5 6l-6 6 6 6', right: 'M9.5 6l6 6-6 6',
        calendar: 'M7 3v3M17 3v3M4 9.5h16M5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-12A1.5 1.5 0 0 1 5.5 5z',
        check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14',
        file: 'M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5L13.5 3zM13.5 3v5.5H19M8.5 13h7M8.5 16.5h4.5',
        lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 6 11z',
        alert: 'M12 9v4.5M12 17h.01M10.4 4.2L2.9 17.3A1.8 1.8 0 0 0 4.5 20h15a1.8 1.8 0 0 0 1.6-2.7L13.6 4.2a1.8 1.8 0 0 0-3.2 0z',
        clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
        building: 'M4 21V5a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 15 5v16M15 9h3.5A1.5 1.5 0 0 1 20 10.5V21M2.5 21h19M8 8h3M8 12h3M8 16h3',
        pin: 'M12 21s7-6.1 7-11.5a7 7 0 1 0-14 0C5 14.9 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
        users: 'M15.5 20v-1.5a4 4 0 0 0-4-4h-4a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20.5 20v-1.5a4 4 0 0 0-3-3.9M15.5 4.2a3.5 3.5 0 0 1 0 6.7',
        chat: 'M20.5 11.6a8.4 8.4 0 0 1-12.3 7.5L3.5 20.5l1.4-4.6A8.4 8.4 0 1 1 20.5 11.6z',
        inbox: 'M3.5 13h4.8l1.7 2.8h4l1.7-2.8h4.8M6 5h12l2.5 8v4.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5V13L6 5z',
        list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
        book: 'M12 6.5C10.4 5.2 8 4.5 4 4.5v13.8c4 0 6.4.7 8 2 1.6-1.3 4-2 8-2V4.5c-4 0-6.4.7-8 2zM12 6.5v13.8',
        phone: 'M6.8 3.5h2.7l1.4 4-1.8 1.4a12 12 0 0 0 6 6l1.4-1.8 4 1.4v2.7a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 4.8 5.7a2 2 0 0 1 2-2.2z',
        copy: 'M9 9h9.5A1.5 1.5 0 0 1 20 10.5v8a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 9 18.5V9zM15 9V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H9',
        out: 'M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10',
        hourglass: 'M7 3.5h10M7 20.5h10M8 3.5c0 5 8 5 8 8.5s-8 3.5-8 8.500M16 3.5c0 5-8 5-8 8.5s8 3.5 8 8.5'
    };

    function el(tag, attrs, children) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (attrs[k] === null || attrs[k] === undefined || attrs[k] === false) return;
            if (k === 'text') node.textContent = attrs[k];
            else if (k === 'class') node.className = attrs[k];
            else node.setAttribute(k, attrs[k]);
        });
        (children || []).forEach(function (c) { if (c) node.append(c); });
        return node;
    }

    function icon(name, cls) {
        var svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('class', 'ou-icon' + (cls ? ' ' + cls : ''));
        svg.setAttribute('aria-hidden', 'true');
        var path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', ICONS[name] || '');
        svg.append(path);
        return svg;
    }

    var fire = function (node, type) { node.dispatchEvent(new (node.ownerDocument.defaultView.Event)(type, { bubbles: true })); };
    var finePointer = function () { return !global.matchMedia || global.matchMedia('(hover: hover) and (min-width: 641px)').matches; };

    /** The button that stands in for a native field, plus the panel it opens. */
    function shell(native, kind, o) {
        var labelId = o.labelId || '';
        var value = el('span', { class: 'ou-value', id: native.id + '-value' });
        var button = el('button', { type: 'button', class: 'ou-control', id: native.id + '-button', 'aria-haspopup': kind, 'aria-expanded': 'false', 'aria-labelledby': (labelId + ' ' + value.id).trim() },
            [o.icon ? icon(o.icon) : null, value, icon('down', 'ou-chevron')]);
        var wrap = el('div', { class: 'ou-field' }, [native, button]);
        var panel = null, back = null;
        native.classList.add('ou-native');
        native.setAttribute('tabindex', '-1');
        native.setAttribute('aria-hidden', 'true');
        // Labels, and the form's own "go to the first mistake", focus the native field: pass it on.
        native.addEventListener('focus', function () { button.focus(); });
        native.focus = function () { button.focus(); };

        var self = { wrap: wrap, button: button, value: value, get open() { return !!panel; } };
        var outside = function (e) { if (panel && !wrap.contains(e.target)) self.close(); };
        self.close = function (refocus) {
            if (!panel) return;
            panel.remove(); back.remove();
            panel = back = null;
            button.setAttribute('aria-expanded', 'false');
            document.removeEventListener('pointerdown', outside, true);
            if (refocus) button.focus();
        };
        self.show = function (content) {
            back = el('div', { class: 'ou-back' });
            panel = el('div', { class: 'ou-pop ou-pop-' + kind }, content);
            back.addEventListener('click', function () { self.close(true); });
            wrap.append(back, panel);
            button.setAttribute('aria-expanded', 'true');
            document.addEventListener('pointerdown', outside, true);
            return panel;
        };
        /** Opens upwards when there is no room below, and leftwards when it would leave the screen. Call it once the panel is filled. */
        self.place = function () {
            var box = button.getBoundingClientRect();
            var below = global.innerHeight - box.bottom;
            if (below < panel.offsetHeight + 16 && box.top > below) panel.classList.add('ou-up');
            if (panel.getBoundingClientRect().right > document.documentElement.clientWidth - 8) panel.classList.add('ou-right');
        };
        wrap.addEventListener('focusout', function (e) { if (panel && e.relatedTarget && !wrap.contains(e.relatedTarget)) self.close(); });
        return self;
    }

    /** Dropdown over a <select> (with <optgroup> headings). A search box appears for long lists. */
    function select(native, o) {
        o = o || {};
        var s = shell(native, 'listbox', o);
        var rows = [], active = -1, list, search;

        function refresh() {
            var picked = native.options[native.selectedIndex];
            s.value.textContent = picked ? picked.textContent : '';
            s.wrap.classList.toggle('ou-empty', !picked || !picked.value);
            s.button.disabled = native.disabled;
            if (native.disabled) s.close();
            if (native.hasAttribute('aria-invalid')) s.button.setAttribute('aria-invalid', 'true'); else s.button.removeAttribute('aria-invalid');
        }
        function choose(option) {
            native.value = option.value;
            s.close(true);
            refresh();
            fire(native, 'input');
            fire(native, 'change');
        }
        function highlight(i, scroll) {
            active = i;
            rows.forEach(function (r, n) { r.li.classList.toggle('ou-active', n === i); });
            var target = search || list;
            if (i < 0) { target.removeAttribute('aria-activedescendant'); return; }
            target.setAttribute('aria-activedescendant', rows[i].li.id);
            if (scroll !== false && rows[i].li.scrollIntoView) rows[i].li.scrollIntoView({ block: 'nearest' });
        }
        function fill(q) {
            var heading = null;
            q = (q || '').trim().toLowerCase();
            rows = [];
            list.replaceChildren();
            Array.prototype.forEach.call(native.options, function (option) {
                if (!option.value || option.disabled || (q && option.textContent.toLowerCase().indexOf(q) < 0)) return;
                var group = option.parentNode.nodeName === 'OPTGROUP' ? option.parentNode.label : null;
                if (group && group !== heading) list.append(el('li', { class: 'ou-heading', role: 'presentation', text: group }));
                heading = group;
                var on = option.value === native.value;
                var li = el('li', { class: 'ou-option', role: 'option', id: native.id + '-o' + rows.length, 'aria-selected': String(on) }, [el('span', { text: option.textContent }), on ? icon('check') : null]);
                li.addEventListener('click', function () { choose(option); });
                rows.push({ li: li, option: option, on: on });
                list.append(li);
            });
            if (!rows.length) list.append(el('li', { class: 'ou-none', role: 'presentation', text: 'Nothing matches. Try another word.' }));
            var current = rows.map(function (r) { return r.on; }).indexOf(true);
            highlight(q ? (rows.length ? 0 : -1) : current);
        }
        function open() {
            if (native.disabled || s.open) return;
            var many = native.options.length > (o.searchFrom || 11);
            list = el('ul', { class: 'ou-list', role: 'listbox', id: native.id + '-listbox', tabindex: '-1', 'aria-label': o.title || 'Options' });
            search = many ? el('input', { type: 'text', class: 'ou-search', role: 'combobox', autocomplete: 'off', placeholder: 'Search', 'aria-label': 'Search ' + (o.title || 'options'), 'aria-expanded': 'true', 'aria-controls': list.id }) : null;
            var panel = s.show([el('p', { class: 'ou-sheet-title', text: o.title || '' }), search ? el('div', { class: 'ou-search-box' }, [icon('search'), search]) : null, list]);
            fill('');
            s.place();
            if (search) search.addEventListener('input', function (e) { e.stopPropagation(); fill(search.value); });
            panel.addEventListener('keydown', keys);
            (search && finePointer() ? search : list).focus({ preventScroll: true });
        }
        function keys(e) {
            var step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step && rows.length) { e.preventDefault(); highlight((active + step + rows.length) % rows.length); }
            else if (e.key === 'Home' && !search) { e.preventDefault(); highlight(0); }
            else if (e.key === 'End' && !search) { e.preventDefault(); highlight(rows.length - 1); }
            else if (e.key === 'Enter' || (e.key === ' ' && !search)) { e.preventDefault(); if (active >= 0) choose(rows[active].option); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); s.close(true); }
            else if (e.key === 'Tab') s.close();
            else if (!search && e.key.length === 1) {
                for (var n = 1; n <= rows.length; n++) {
                    var i = (Math.max(active, -1) + n) % rows.length;
                    if (rows[i].option.textContent.toLowerCase().indexOf(e.key.toLowerCase()) === 0) { highlight(i); break; }
                }
            }
        }
        s.button.addEventListener('click', function () { if (s.open) s.close(true); else open(); });
        s.button.addEventListener('keydown', function (e) { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !s.open) { e.preventDefault(); open(); } });
        native.addEventListener('change', refresh);
        if (global.MutationObserver) new global.MutationObserver(refresh).observe(native, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-invalid'] });
        refresh();
        return s.wrap;
    }

    // ---- calendar ----

    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var iso = function (y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); };
    var utc = function (s) { return new Date(s + 'T00:00:00Z'); };
    var isIso = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); };
    var shift = function (s, days) { var d = utc(s); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
    /** "2027-01-15" → "15 January 2027" */
    function longDate(s) { return isIso(s) ? +s.slice(8) + ' ' + MONTHS[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4) : ''; }

    /** Calendar over an <input type="date">; keeps to its min and max. */
    function date(native, o) {
        o = o || {};
        var s = shell(native, 'dialog', { labelId: o.labelId, icon: 'calendar' });
        var panel, cursor, months;
        var today = o.today || iso(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
        var allowed = function (d) { return (!native.min || d >= native.min) && (!native.max || d <= native.max); };

        function refresh() {
            s.value.textContent = longDate(native.value) || 'Choose a date';
            s.wrap.classList.toggle('ou-empty', !native.value);
            if (native.hasAttribute('aria-invalid')) s.button.setAttribute('aria-invalid', 'true'); else s.button.removeAttribute('aria-invalid');
        }
        function choose(d) {
            native.value = d;
            s.close(true);
            refresh();
            fire(native, 'input');
            fire(native, 'change');
        }
        function move(d) {
            if (native.min && d < native.min) d = native.min;
            if (native.max && d > native.max) d = native.max;
            cursor = d;
            draw();
            var on = panel.querySelector('[data-date="' + d + '"]');
            if (on) on.focus({ preventScroll: true });
        }
        /** Same day in another month, or its last day. */
        function monthStep(n) {
            var y = +cursor.slice(0, 4), m = +cursor.slice(5, 7) - 1 + n, day = +cursor.slice(8);
            var first = new Date(Date.UTC(y, m, 1));
            var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
            return iso(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last));
        }
        function nav(name, label, target, inRange) {
            var b = el('button', { type: 'button', class: 'ou-cal-nav', 'aria-label': label }, [icon(name)]);
            b.disabled = !inRange;
            b.addEventListener('click', function () {
                cursor = target;
                if (native.min && cursor < native.min) cursor = native.min;
                if (native.max && cursor > native.max) cursor = native.max;
                draw();
                var again = panel.querySelector('[aria-label="' + label + '"]');
                (again.disabled ? panel.querySelector('.ou-cal-title') : again).focus();
            });
            return b;
        }
        function draw() {
            var y = +cursor.slice(0, 4), m = +cursor.slice(5, 7) - 1;
            var step = months ? 12 : 1;
            var before = months ? iso(y - 1, 11, 31) : shift(iso(y, m, 1), -1);
            var after = months ? iso(y + 1, 0, 1) : monthStep(1).slice(0, 8) + '01';
            var title = el('button', { type: 'button', class: 'ou-cal-title', 'aria-expanded': String(!!months), 'aria-live': 'polite', text: months ? String(y) : MONTHS[m] + ' ' + y }, [icon('down', 'ou-chevron')]);
            title.addEventListener('click', function () { months = !months; draw(); panel.querySelector('.ou-cal-title').focus(); });
            var grid;
            if (months) {
                grid = el('div', { class: 'ou-cal-months' }, MONTHS.map(function (name, i) {
                    var b = el('button', { type: 'button', class: 'ou-cal-month' + (isIso(native.value) && native.value.slice(0, 7) === iso(y, i, 1).slice(0, 7) ? ' ou-on' : ''), text: name.slice(0, 3), 'aria-label': name + ' ' + y });
                    b.disabled = !!((native.max && iso(y, i, 1) > native.max) || (native.min && iso(y, i, 31) < native.min));
                    b.addEventListener('click', function () { months = false; move(iso(y, i, 1)); });
                    return b;
                }));
            } else {
                var blanks = utc(iso(y, m, 1)).getUTCDay();
                var count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
                grid = el('div', { class: 'ou-cal-grid' }, DAYS.map(function (d) { return el('span', { class: 'ou-cal-dow', 'aria-hidden': 'true', text: d.slice(0, 2) }); }));
                for (var i = 0; i < blanks; i++) grid.append(el('span'));
                for (var n = 1; n <= count; n++) (function (d) {
                    var b = el('button', { type: 'button', 'data-date': d, text: String(+d.slice(8)), tabindex: d === cursor ? '0' : '-1',
                        class: 'ou-cal-day' + (d === native.value ? ' ou-on' : '') + (d === today ? ' ou-today' : ''),
                        'aria-label': DAYS[utc(d).getUTCDay()] + ' ' + longDate(d), 'aria-pressed': String(d === native.value), 'aria-current': d === today ? 'date' : null });
                    b.disabled = !allowed(d);
                    b.addEventListener('click', function () { choose(d); });
                    grid.append(b);
                })(iso(y, m, n));
            }
            panel.replaceChildren(el('p', { class: 'ou-sheet-title', text: o.title || 'Choose a date' }), el('div', { class: 'ou-cal-head' }, [
                nav('left', months ? 'Previous year' : 'Previous month', monthStep(-step), !native.min || before >= native.min), title,
                nav('right', months ? 'Next year' : 'Next month', monthStep(step), !native.max || after <= native.max)
            ]), grid);
        }
        function open() {
            if (native.disabled || s.open) return;
            months = false;
            cursor = isIso(native.value) && allowed(native.value) ? native.value : today;
            panel = s.show([]);
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-label', o.title || 'Choose a date');
            move(cursor);
            s.place();
            panel.addEventListener('keydown', function (e) {
                var days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
                var onDay = e.target.getAttribute && e.target.getAttribute('data-date');
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); s.close(true); }
                else if (onDay && days) { e.preventDefault(); move(shift(cursor, days)); }
                else if (onDay && (e.key === 'PageUp' || e.key === 'PageDown')) { e.preventDefault(); move(monthStep(e.key === 'PageUp' ? -1 : 1)); }
            });
        }
        s.button.addEventListener('click', function () { if (s.open) s.close(true); else open(); });
        native.addEventListener('change', refresh);
        if (global.MutationObserver) new global.MutationObserver(refresh).observe(native, { attributes: true, attributeFilter: ['aria-invalid', 'value'] });
        refresh();
        return s.wrap;
    }

    // ---- dialogs ----

    /** Keeps Tab inside `node`. */
    function trap(node) {
        node.addEventListener('keydown', function (e) {
            if (e.key !== 'Tab') return;
            var all = Array.prototype.filter.call(node.querySelectorAll('a[href],button,input,select,textarea'), function (n) { return !n.disabled && n.getAttribute('tabindex') !== '-1'; });
            if (!all.length) return;
            var first = all[0], last = all[all.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        });
    }

    /**
     * o: { title, text, confirm, danger, input: { label, value, choices, multiline } }
     * → what was typed (or true when there is no input), and null when closed.
     */
    function ask(o) {
        return new Promise(function (resolve) {
            var before = document.activeElement;
            var field = o.input ? el(o.input.multiline === false ? 'input' : 'textarea', { id: 'ou-ask', class: 'ou-text', rows: '3', maxlength: '300' }) : null;
            if (field) field.value = o.input.value || '';
            var yes = el('button', { type: 'submit', class: 'ou-btn ' + (o.danger ? 'ou-btn-danger' : 'ou-btn-primary'), text: o.confirm || 'Continue' });
            var no = el('button', { type: 'button', class: 'ou-btn', text: 'Cancel' });
            var form = el('form', { class: 'ou-dialog', novalidate: '' }, [
                el('h2', { id: 'ou-ask-title', text: o.title }),
                o.text ? el('p', { text: o.text }) : null,
                field ? el('label', { class: 'ou-label', for: 'ou-ask', text: o.input.label }) : null,
                field && o.input.choices ? el('div', { class: 'ou-choices' }, o.input.choices.map(function (c) {
                    var b = el('button', { type: 'button', class: 'ou-choice', text: c });
                    b.addEventListener('click', function () { field.value = c; field.focus(); });
                    return b;
                })) : null,
                field, el('div', { class: 'ou-dialog-actions' }, [no, yes])
            ]);
            var modal = el('div', { class: 'ou-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ou-ask-title' }, [form]);
            function done(v) { modal.remove(); if (before && before.focus) before.focus(); resolve(v); }
            no.addEventListener('click', function () { done(null); });
            modal.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
            modal.addEventListener('mousedown', function (e) { if (e.target === modal) done(null); });
            form.addEventListener('submit', function (e) { e.preventDefault(); done(field ? field.value.trim() : true); });
            trap(modal);
            document.body.append(modal);
            // With ready answers to tap, don't bring up the phone keyboard over them.
            (field && !(o.input.choices && !finePointer()) ? field : o.danger ? no : yes).focus();
        });
    }

    var api = { icon: icon, select: select, date: date, ask: ask, trap: trap, longDate: longDate };
    if (typeof module === 'object' && module.exports) module.exports = api;
    global.MSCOfferUI = api;
})(typeof window !== 'undefined' ? window : globalThis);
