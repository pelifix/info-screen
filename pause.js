// pause.js — for testing at a keyboard. Loaded before app.js, so every timer on the page goes through it.
//   P pauses the whole page: timers (rotations, source refreshes, retries), animation frames (snow, belt, Santa),
//   CSS animations (ticker, drifts, progress bars), video and new fetches. P again resumes where everything stopped,
//   timers with the time they had left. Fetches already on the way when you pause still finish.
//   Any key shows an overlay with the keys; scripts add theirs with InfoKeys.add(key, label, text).
(function() {
    'use strict';

    var nST = window.setTimeout.bind(window), nCT = window.clearTimeout.bind(window);
    var nRAF = window.requestAnimationFrame.bind(window), nCAF = window.cancelAnimationFrame.bind(window);
    var nSI = window.setInterval.bind(window), nFetch = window.fetch.bind(window), nNow = performance.now.bind(performance);

    var paused = false, pausedAt = 0, pausedTotal = 0;
    var timers = new Map(), rafs = new Map(), nextId = 1, waiters = [];

    // Page time stands still while paused, so code that measures elapsed time (the show, Santa, the snow) just carries on
    performance.now = function() { return (paused ? pausedAt : nNow()) - pausedTotal; };

    /* ═══ timers: setTimeout and setInterval on top of native timeouts, so they can be held and resumed ═══ */
    function arm(tm) {
        tm.due = nNow() + tm.left;
        tm.h = nST(function() { fire(tm); }, tm.left);
    }
    function fire(tm) {
        tm.h = null;
        if (tm.every !== null) { tm.left = tm.every; arm(tm); }   // schedule the next tick first, in case fn throws
        else timers.delete(tm.id);
        tm.fn.apply(window, tm.args);
    }
    function add(fn, ms, args, repeat) {
        if (typeof fn !== 'function') return repeat ? nSI(fn, ms) : nST(fn, ms);   // code strings: not ours to pause
        ms = Math.max(0, +ms || 0);
        var tm = { id: nextId++, fn: fn, args: args, left: ms, every: repeat ? Math.max(4, ms) : null, h: null };
        if (repeat) tm.left = tm.every;
        timers.set(tm.id, tm);
        if (!paused) arm(tm);                          // made while paused: starts counting at resume
        return tm.id;
    }
    function clear(id) {
        var tm = timers.get(id);
        if (!tm) return;
        if (tm.h !== null) nCT(tm.h);
        timers.delete(id);
    }
    window.setTimeout = function(fn, ms) { return add(fn, ms, Array.prototype.slice.call(arguments, 2), false); };
    window.setInterval = function(fn, ms) { return add(fn, ms, Array.prototype.slice.call(arguments, 2), true); };
    window.clearTimeout = window.clearInterval = clear;

    /* ═══ animation frames: held while paused ═══ */
    window.requestAnimationFrame = function(cb) {
        var r = { id: nextId++, cb: cb, h: null };
        rafs.set(r.id, r);
        if (!paused) armRaf(r);
        return r.id;
    };
    function armRaf(r) {
        r.h = nRAF(function(ts) {
            r.h = null;
            if (paused) return;                        // paused after it was asked for: resume asks again
            rafs.delete(r.id);
            r.cb(ts - pausedTotal);
        });
    }
    window.cancelAnimationFrame = function(id) {
        var r = rafs.get(id);
        if (!r) return;
        if (r.h !== null) nCAF(r.h);
        rafs.delete(id);
    };

    /* ═══ fetch: new requests wait for resume ═══ */
    window.fetch = function() {
        var args = arguments;
        if (!paused) return nFetch.apply(window, args);
        return new Promise(function(res) { waiters.push(res); }).then(function() { return nFetch.apply(window, args); });
    };

    /* ═══ pause / resume ═══ */
    var heldMedia = [];
    function setPaused(on) {
        if (on === paused) return;
        if (on) {
            pausedAt = nNow(); paused = true;
            timers.forEach(function(tm) {
                if (tm.h === null) return;
                nCT(tm.h); tm.h = null;
                tm.left = Math.max(0, tm.due - pausedAt);
            });
            document.querySelectorAll('video, audio').forEach(function(m) { if (!m.paused) { m.pause(); heldMedia.push(m); } });
            document.body.classList.add('is-paused');
        } else {
            pausedTotal += nNow() - pausedAt; paused = false;
            timers.forEach(function(tm) { if (tm.h === null) arm(tm); });
            rafs.forEach(function(r) { if (r.h === null) armRaf(r); });
            heldMedia.forEach(function(m) { m.play().catch(function() {}); }); heldMedia = [];
            var w = waiters; waiters = []; w.forEach(function(res) { res(); });
            document.body.classList.remove('is-paused');
        }
        console.log(on ? '[Pause] paused' : '[Pause] resumed');
        render(on ? 'p' : null);
    }

    /* ═══ the keys overlay ═══ */
    var keys = [];
    var InfoKeys = window.InfoKeys = {
        add: function(match, label, text) { keys.push({ match: [].concat(match), label: label, text: text }); },
        paused: function() { return paused; },
        pause: setPaused,
    };
    InfoKeys.add(['p', 'P'], 'P', 'Pause / fortsett (alt stopper, også henting av kilder)');

    var STYLE =
        'body.is-paused *, body.is-paused *::before, body.is-paused *::after { animation-play-state: paused !important; }' +
        '.keys-help { position: fixed; left: 50%; top: 50%; z-index: 9500; transform: translate(-50%, -50%); pointer-events: none;' +
        ' min-width: 420px; padding: 18px 24px 16px; border-radius: 14px; background: rgba(8,12,20,0.9); color: #e8edf4;' +
        ' box-shadow: 0 12px 40px rgba(0,0,0,0.5); border: 1px solid rgba(255,255,255,0.08);' +
        ' font: 400 0.95rem/1.4 var(--font-body, sans-serif); opacity: 0; transition: opacity 0.25s; }' +
        '.keys-help.on { opacity: 1; }' +
        '.keys-help h3 { margin: 0 0 10px; font: 700 0.8rem var(--font-display, sans-serif); letter-spacing: 2px; text-transform: uppercase; color: #f0b429; }' +
        '.keys-help .row { display: flex; align-items: center; gap: 14px; padding: 5px 8px; margin: 0 -8px; border-radius: 6px; }' +
        '.keys-help .row.hit { background: rgba(240,180,41,0.16); }' +
        '.keys-help kbd { display: inline-block; min-width: 34px; padding: 3px 8px; border-radius: 6px; text-align: center;' +
        ' background: #1d2635; border: 1px solid #344157; border-bottom-width: 3px; font: 700 0.85rem var(--font-display, sans-serif); color: #fff; }' +
        '.keys-help .note { margin-top: 10px; font-size: 0.8rem; color: #8b97a8; }' +
        '.pause-badge { position: fixed; left: 50%; top: 14px; z-index: 9500; transform: translateX(-50%); pointer-events: none;' +
        ' padding: 6px 16px; border-radius: 20px; background: rgba(200,30,40,0.92); color: #fff;' +
        ' font: 700 0.85rem var(--font-display, sans-serif); letter-spacing: 2px; display: none; }' +
        'body.is-paused .pause-badge { display: block; }';

    var box = null, hideT = null;
    function render(hitKey) {
        if (!box) return;
        var html = '<h3>Taster</h3>';
        keys.slice(1).concat(keys[0]).forEach(function(k) {      // P (added first, here) goes last
            var hit = hitKey !== null && k.match.indexOf(hitKey) >= 0;
            html += '<div class="row' + (hit ? ' hit' : '') + '"><kbd>' + k.label + '</kbd><span>' + k.text + '</span></div>';
        });
        html += '<div class="note">' + (paused ? '⏸ Pauset: trykk P for å fortsette' : 'Trykk en hvilken som helst tast for å vise denne') + '</div>';
        box.innerHTML = html;
        box.classList.add('on');
        nCT(hideT);
        hideT = nST(function() { box.classList.remove('on'); }, 4000);   // native: the overlay must fade even while paused
    }

    function init() {
        var st = document.createElement('style'); st.textContent = STYLE; document.head.appendChild(st);
        box = document.createElement('div'); box.className = 'keys-help'; document.body.appendChild(box);
        var badge = document.createElement('div'); badge.className = 'pause-badge'; badge.textContent = '⏸ PAUSE'; document.body.appendChild(badge);
    }
    if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);

    document.addEventListener('keydown', function(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;              // leave browser shortcuts (reload, devtools) alone
        if (e.key === 'p' || e.key === 'P') { setPaused(!paused); return; }
        render(e.key);
    });
})();
