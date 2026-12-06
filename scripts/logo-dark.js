// The logo in a phone browser's own dark mode (Padam, 29 Nov 2026: "logo isnt visible in dark").
//
// The website has no dark theme of its own. Chrome on Android ("Dark theme for sites") and some other browsers darken
// the page themselves: light backgrounds turn almost black and dark text turns light, but pictures stay as they are.
// So logo.png kept its navy "My Student" on an almost-black header, and only "Club" could be seen.
//
// When the browser is darkening the page, this shows logo-dark.png instead (white text and figure, light-blue "Club";
// the PDF viewer's dark toolbar already uses it). Otherwise nothing changes. That includes a phone or computer set to
// dark mode whose browser leaves the page light: there logo-dark.png would be white on white.
//
// Job lists, job pages, the blog and free resources get this file through app-banner.js, because the older generated
// job pages are never rebuilt and could not take a new <script> tag. Other pages with the logo carry the tag.
(function (global) {
    'use strict';

    var LIGHT_LOGO = /\/assets\/logo\.png(?=$|[?#])/;
    var DARK_LOGO = '/assets/logo-dark.png';

    /** True for a colour the browser resolved to something dark, like "rgb(18, 18, 18)". White, see-through or junk: false. */
    function isDarkColour(css) {
        var m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(String(css || '').trim());
        if (!m || (m[4] !== undefined && Number(m[4]) < 1)) return false;
        var brightness = (Number(m[1]) * 299 + Number(m[2]) * 587 + Number(m[3]) * 114) / 1000; // 0 to 255
        return brightness < 128;
    }

    /**
     * Is the browser darkening this page? Chrome's own check (developer.chrome.com/blog/auto-dark-theme): while it
     * darkens a page, the system colour Canvas on a light colour-scheme element is no longer white. A browser that
     * does not know Canvas gives a see-through colour, which counts as not dark.
     */
    function browserDarkensPage(doc, win) {
        var host = doc.body || doc.documentElement;
        if (!host || !win.getComputedStyle) return false;
        var probe = doc.createElement('div');
        probe.style.cssText = 'display:none;background-color:Canvas;color-scheme:light';
        host.appendChild(probe);
        var colour = win.getComputedStyle(probe).backgroundColor;
        host.removeChild(probe);
        return isDarkColour(colour);
    }

    /** The logo-dark.png address for a logo.png address (same host); null for any other picture. */
    function darkSrc(src) {
        src = String(src || '');
        return LIGHT_LOGO.test(src) ? src.replace(LIGHT_LOGO, DARK_LOGO) : null;
    }

    /** Swaps every logo.png on the page for logo-dark.png; returns how many. */
    function swapLogos(doc) {
        var imgs = doc.getElementsByTagName('img');
        var swapped = 0;
        for (var i = 0; i < imgs.length; i++) {
            var next = darkSrc(imgs[i].getAttribute('src'));
            if (next) {
                imgs[i].setAttribute('src', next);
                swapped++;
            }
        }
        return swapped;
    }

    /** A logo.png that loads later (a blog author photo falling back to it, a logo added by a script) turns dark too. */
    function onLateLoad(event) {
        var img = event && event.target;
        if (!img || img.tagName !== 'IMG') return;
        var next = darkSrc(img.getAttribute('src'));
        if (next) img.setAttribute('src', next);
    }

    function init(win) {
        var doc = win && win.document;
        if (!doc || !browserDarkensPage(doc, win)) return 0;
        // "load" does not bubble, so listen while it travels down (capture).
        if (doc.addEventListener) doc.addEventListener('load', onLateLoad, true);
        return swapLogos(doc);
    }

    global.MSCLogoDark = {
        isDarkColour: isDarkColour,
        browserDarkensPage: browserDarkensPage,
        darkSrc: darkSrc,
        swapLogos: swapLogos,
        onLateLoad: onLateLoad,
        init: init
    };

    // On a page: run once the logos are in the document. (The tests load this file without a document.)
    if (global.document && !global.MSC_LOGO_DARK_MANUAL) {
        if (global.document.readyState === 'loading') {
            global.document.addEventListener('DOMContentLoaded', function () { init(global); });
        } else {
            init(global);
        }
    }
})(window);
