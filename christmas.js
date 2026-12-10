// christmas.js — seasonal decorations, self-contained (window.Christmas). Runs 1 Dec – 6 Jan only.
//   All season: fir swags with bows, baubles and twinkling lights along the top, a garland down the left side (both sway gently all the time, more in the wind), and
//   snow in two depths: far flakes fall behind the panels, near ones in front. Some settle on the panel edges and melt away slowly; the bottom bar
//   is the ground and builds up deep drifts, and snow banks up in the lower screen corners like in a window frame
//   (the corner the wind blows towards fills fastest). The weather changes every few minutes (MOODS): calm, light, steady,
//   windy from either side, dense, and now and then a storm.
//   Every CFG.showEveryMs, a show: the lights chase, then sparkle; the snow turns extra heavy and gusty, the garlands
//   sway harder and the baubles swing, and Santa flies back and forth in his reindeer sleigh (six passes) dropping presents onto the snow.
//   URL: ?xmas=on (force on outside the season), ?xmas=off, ?xmas=show (on, and a show a few seconds after load),
//   ?xmas=<mood> (on, holding one weather mood, e.g. ?xmas=storm), ?xmas=fps (on, with a frame-rate readout bottom left).
//   Key: J steps through every effect (each mood, windy ones from both sides, then the show), with a label.
(function() {
    'use strict';

    var CFG = {
        showEveryMs: 5 * 60 * 1000,     // how often the show runs (5 min for now; 45 min is calmer)
        firstShowMs: 60 * 1000,         // first show this long after load
        showMs: 105 * 1000,             // length of one show (fits six Santa passes)
        showFlakes: 520,                // snow during a show (at least; a storm may already bring more)
        maxFlakes: 650,                 // hard ceiling; lowered automatically if the kiosk can't keep up
        garlandFps: 30,                 // swaying garlands redraw at most this often (15 if the kiosk can't keep up)
        backShare: 0.45,                // share of flakes far enough away to fall behind the panels
        maxPile: 8,                     // px of settled snow a panel edge can hold
        meltPerSec: 0.01,               // px per second
        landChance: 0.32,               // chance a near flake settles on a panel edge it crosses
        groundPile: 26,                 // the bottom bar is the ground: deeper drifts...
        groundMelt: 0.006,              // ...that melt slower (a full drift lasts about an hour)...
        groundLand: 0.85,               // ...catch most of what reaches them...
        groundBoost: 2.5,               // ...and build up faster
        cornerW: 280,                   // corner drift on the ground at each side of the screen, like snow in a window frame:
        cornerH: 170,                   // how far in from the edge it reaches, and how high it can bank up against the edge
        cornerBoost: 3,                 // snow blown out low on a side lands in that corner, this much more per flake
        deposit: 4,                     // snow one flake adds (height-px summed over pile columns)
        decoFps: 15,                    // redraw rate of the twinkling lights
        moodMinMs: 2 * 60 * 1000,       // the weather changes every 2–5 minutes
        moodMaxMs: 5 * 60 * 1000,
    };
    // Weather moods: how much snow, how hard the wind blows (direction is picked at random), how gusty
    var MOODS = [
        { name: 'stille', weight: 0.18, flakes: 60,  wind: 3,   gust: 0 },
        { name: 'lett',   weight: 0.24, flakes: 140, wind: 10,  gust: 10 },
        { name: 'jevn',   weight: 0.20, flakes: 260, wind: 22,  gust: 25 },
        { name: 'vind',   weight: 0.16, flakes: 240, wind: 65,  gust: 55 },
        { name: 'tett',   weight: 0.14, flakes: 480, wind: 14,  gust: 18 },
        { name: 'storm',  weight: 0.08, flakes: 620, wind: 115, gust: 85 },
    ];
    var CLEAR_RIGHT = 450;              // widgets column (clock, weather): the show's deep swags stay left of it

    var param = (new URLSearchParams(location.search).get('xmas') || '').toLowerCase();
    function inSeason(d) {
        var m = d.getMonth() + 1, day = d.getDate();
        return m === 12 || (m === 1 && day <= 6);
    }
    function wanted() {
        if (param === 'off') return false;
        if (param === 'on' || param === 'show' || param === 'fps' || MOODS.some(function(m) { return m.name === param; })) return true;
        return inSeason(new Date());
    }

    /* ═══ helpers ═══ */
    function rng(seed) {             // mulberry32: same garland every time it is drawn
        return function() {
            seed |= 0; seed = seed + 0x6D2B79F5 | 0;
            var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }
    var rnd = Math.random;
    function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function dprCap() { return Math.min(window.devicePixelRatio || 1, 2); }
    function sizeCanvas(c, w, h, dpr) {
        c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
        c.style.width = w + 'px'; c.style.height = h + 'px';
        var ctx = c.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return ctx;
    }
    // Polyline with tangent angle and normal at every point, from a function y(x) or x(y)
    function withNormals(pts) {
        for (var i = 0; i < pts.length; i++) {
            var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
            var ang = Math.atan2(b.y - a.y, b.x - a.x);
            pts[i].a = ang; pts[i].nx = -Math.sin(ang); pts[i].ny = Math.cos(ang);
        }
        return pts;
    }
    function swagPts(x0, x1, y, sag, step) {
        var pts = [];
        for (var x = x0; x <= x1 + 0.01; x += step) {
            var t = (x - x0) / (x1 - x0);
            pts.push({ x: x, y: y + sag * 4 * t * (1 - t) });
        }
        return withNormals(pts);
    }
    function strokePts(ctx, pts) {
        ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
        for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
    }
    // Points every `spacing` px of arc length along a polyline
    function alongArc(pts, spacing, start) {
        var out = [], acc = start || spacing / 2;
        for (var i = 1; i < pts.length; i++) {
            var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, seg = Math.sqrt(dx * dx + dy * dy);
            while (acc <= seg) {
                var f = acc / seg;
                out.push({ x: pts[i - 1].x + dx * f, y: pts[i - 1].y + dy * f, a: Math.atan2(dy, dx) });
                acc += spacing;
            }
            acc -= seg;
        }
        return out;
    }

    /* ═══ painting: fir, holly, bows, cones, lights, baubles ═══ */
    var FIR = [
        { cols: ['#08261a', '#0b2f1d', '#0e3722'], n: 3, len: 1.0, lw: 1.7 },
        { cols: ['#134a2a', '#17552f', '#1b6136'], n: 3, len: 0.85, lw: 1.45 },
        { cols: ['#24733f', '#2e844b', '#3a9658'], n: 1, len: 0.62, lw: 1.1 },
    ];
    function fir(ctx, pts, size, r, frost) {
        var k = size / 12;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = '#061d12'; ctx.lineWidth = size * 0.9;
        strokePts(ctx, pts);
        FIR.forEach(function(L) {
            for (var i = 0; i < pts.length; i++) {
                var p = pts[i];
                for (var n = 0; n < L.n; n++) {
                    var side = r() < 0.5 ? -1 : 1;
                    var a = r() < 0.22 ? p.a + side * (0.4 + r() * 0.9)          // a few point forward
                                       : p.a + Math.PI + side * (0.35 + r() * 1.05);  // most sweep back, like a branch
                    var off = (r() - 0.5) * size * 0.55;
                    var sx = p.x + p.nx * off, sy = p.y + p.ny * off;
                    var len = size * (0.55 + r() * 0.6) * L.len;
                    ctx.strokeStyle = pick(r, L.cols); ctx.lineWidth = L.lw * k;
                    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); ctx.stroke();
                }
            }
        });
        if (!frost) return;
        // Snow-dusted tips on the upper side
        for (var j = 0; j < pts.length; j += 2) {
            if (r() > frost) continue;
            var q = pts[j], up = q.ny > 0 ? -1 : 1;     // the normal that points up the screen
            var o = size * (0.15 + r() * 0.35) * up;
            var x = q.x + q.nx * o + (r() - 0.5) * size * 0.6, y = q.y + q.ny * o;
            ctx.strokeStyle = 'rgba(236,244,255,' + (0.55 + r() * 0.35).toFixed(2) + ')';
            ctx.lineWidth = (1 + r() * 1.2) * k;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * size * 0.5, y + (r() - 0.3) * size * 0.15); ctx.stroke();
        }
    }
    function hollyLeaf(ctx, len, wid) {
        var spikes = 3, top = [], i;
        for (i = 0; i <= spikes * 2; i++) {
            var t = i / (spikes * 2), base = wid * Math.sin(Math.PI * t);
            top.push([t * len, -base * (i % 2 ? 1.3 : 0.72)]);
        }
        ctx.beginPath(); ctx.moveTo(0, 0);
        for (i = 0; i < top.length; i++) ctx.lineTo(top[i][0], top[i][1]);
        for (i = top.length - 1; i >= 0; i--) ctx.lineTo(top[i][0], -top[i][1]);
        ctx.closePath();
        var g = ctx.createLinearGradient(0, -wid, 0, wid);
        g.addColorStop(0, '#2b8a47'); g.addColorStop(0.5, '#17602f'); g.addColorStop(1, '#0b3d1c');
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = '#06260f'; ctx.lineWidth = 0.8; ctx.stroke();
        ctx.strokeStyle = 'rgba(150,220,165,0.4)'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(len * 0.05, 0); ctx.lineTo(len * 0.92, 0); ctx.stroke();
    }
    function berry(ctx, x, y, rr) {
        var g = ctx.createRadialGradient(x - rr * 0.35, y - rr * 0.35, rr * 0.1, x, y, rr);
        g.addColorStop(0, '#ff6a72'); g.addColorStop(0.45, '#d1121f'); g.addColorStop(1, '#5e0510');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath(); ctx.arc(x - rr * 0.35, y - rr * 0.38, rr * 0.22, 0, Math.PI * 2); ctx.fill();
    }
    function holly(ctx, x, y, s, rot, r) {
        var angs = [-0.6, 0.6, Math.PI - 0.5];
        if (r() < 0.5) angs.pop();
        angs.forEach(function(a) {
            ctx.save(); ctx.translate(x, y); ctx.rotate(rot + a + (r() - 0.5) * 0.3);
            hollyLeaf(ctx, s * (0.95 + r() * 0.25), s * 0.3);
            ctx.restore();
        });
        var br = s * 0.17;
        berry(ctx, x - br * 0.9, y + br * 0.2, br);
        berry(ctx, x + br * 0.9, y + br * 0.35, br);
        berry(ctx, x, y - br * 0.75, br);
    }
    function bow(ctx, x, y, s) {
        function red(y0, y1) {
            var g = ctx.createLinearGradient(0, y0, 0, y1);
            g.addColorStop(0, '#ff4d57'); g.addColorStop(0.45, '#c8101c'); g.addColorStop(1, '#6e0610');
            return g;
        }
        ctx.save(); ctx.translate(x, y);
        // tails
        ctx.fillStyle = red(0, s * 1.4);
        [-1, 1].forEach(function(d) {
            ctx.beginPath();
            ctx.moveTo(d * s * 0.08, 0);
            ctx.quadraticCurveTo(d * s * 0.35, s * 0.6, d * s * 0.42, s * 1.35);
            ctx.lineTo(d * s * 0.28, s * 1.18); ctx.lineTo(d * s * 0.15, s * 1.38);
            ctx.quadraticCurveTo(d * s * 0.12, s * 0.6, -d * s * 0.06, 0);
            ctx.closePath(); ctx.fill();
        });
        // loops
        [-1, 1].forEach(function(d) {
            ctx.save(); ctx.translate(d * s * 0.42, -s * 0.05); ctx.rotate(d * -0.28);
            ctx.fillStyle = red(-s * 0.35, s * 0.35);
            ctx.beginPath(); ctx.ellipse(0, 0, s * 0.48, s * 0.3, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(60,0,6,0.55)';
            ctx.beginPath(); ctx.ellipse(-d * s * 0.05, s * 0.02, s * 0.25, s * 0.12, 0, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        });
        // knot
        ctx.fillStyle = red(-s * 0.2, s * 0.2);
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.17, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath(); ctx.ellipse(-s * 0.05, -s * 0.07, s * 0.06, s * 0.05, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
    function cone(ctx, x, y, s, rot) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
        var g = ctx.createLinearGradient(-s * 0.3, 0, s * 0.3, 0);
        g.addColorStop(0, '#3a2112'); g.addColorStop(0.5, '#7a4a26'); g.addColorStop(1, '#3a2112');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(0, s * 0.5, s * 0.3, s * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(30,14,6,0.8)'; ctx.lineWidth = 0.9;
        for (var i = 1; i < 6; i++) {
            var yy = s * (0.05 + i * 0.17);
            ctx.beginPath(); ctx.arc(0, yy - s * 0.12, s * 0.27, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(240,246,255,0.8)';      // a little snow on top
        ctx.beginPath(); ctx.ellipse(0, s * 0.02, s * 0.2, s * 0.07, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    var BULB_COLORS = [
        { c: '#ff2d2d', dim: '#4a0d0d', glow: '255,60,50' },
        { c: '#ffc83a', dim: '#4d3a0e', glow: '255,200,70' },
        { c: '#33e070', dim: '#0e4420', glow: '60,230,110' },
        { c: '#3d9bff', dim: '#102c52', glow: '70,150,255' },
        { c: '#ff8a2a', dim: '#4d2a0d', glow: '255,140,50' },
        { c: '#fff1c8', dim: '#4e4a3d', glow: '255,236,190' },
    ];
    var glowSprites = BULB_COLORS.map(function(b) {
        var c = document.createElement('canvas'); c.width = c.height = 64;
        var x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(' + b.glow + ',0.85)'); g.addColorStop(0.25, 'rgba(' + b.glow + ',0.35)'); g.addColorStop(1, 'rgba(' + b.glow + ',0)');
        x.fillStyle = g; x.fillRect(0, 0, 64, 64);
        return c;
    });
    function makeBulbs(wirePts, spacing, size, r, start) {
        return alongArc(wirePts, spacing, start).map(function(p, i) {
            return { x: p.x, y: p.y, rot: (r() - 0.5) * 0.6, size: size * (0.9 + r() * 0.2), col: i % BULB_COLORS.length,
                     ph: r() * Math.PI * 2, sp: 0.6 + r() * 1.6, i: i };
        });
    }
    function bulbBrightness(b, t, mode) {
        if (mode === 'chase') {
            var c = Math.cos(b.i * 0.75 - t * 5.5);
            return 0.25 + 0.75 * Math.pow(Math.max(0, c), 3);
        }
        if (mode === 'sparkle') return 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * b.sp * 4 + b.ph), 2);
        return 0.72 + 0.28 * Math.sin(t * b.sp + b.ph);     // calm twinkle
    }
    function drawBulb(ctx, b, bright) {
        var s = b.size, cos = Math.cos(b.rot), sin = Math.sin(b.rot);
        var gx = b.x - sin * s * 1.1, gy = b.y + cos * s * 1.1, gs = s * 6;
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = bright * 0.9;
        ctx.drawImage(glowSprites[b.col], gx - gs / 2, gy - gs / 2, gs, gs);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        ctx.fillStyle = '#16231a'; ctx.fillRect(-s * 0.3, -s * 0.15, s * 0.6, s * 0.5);
        ctx.beginPath();
        ctx.moveTo(0, s * 0.3);
        ctx.bezierCurveTo(s * 0.72, s * 0.5, s * 0.55, s * 1.55, 0, s * 1.9);
        ctx.bezierCurveTo(-s * 0.55, s * 1.55, -s * 0.72, s * 0.5, 0, s * 0.3);
        ctx.fillStyle = BULB_COLORS[b.col].dim; ctx.fill();
        ctx.globalAlpha = bright; ctx.fillStyle = BULB_COLORS[b.col].c; ctx.fill();
        ctx.globalAlpha = bright * 0.85; ctx.fillStyle = '#fffbe8';
        ctx.beginPath(); ctx.ellipse(-s * 0.08, s * 0.95, s * 0.14, s * 0.34, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore(); ctx.globalAlpha = 1;
    }
    var BAUBLE_COLS = [['#ff5a5a', '#b00d1d', '#4a0309'], ['#ffe08a', '#c99712', '#5a3e04'], ['#e8eef6', '#9aa6b4', '#3a4350'],
                       ['#6fe39a', '#16834a', '#05351c'], ['#8ab4ff', '#2452c9', '#0a1f5a']];
    function drawBauble(ctx, bb, t) {
        var ang = Math.sin(t * bb.sp + bb.ph) * bb.swing * (1 + 2.5 * curLvl);   // they swing hard in the show's gusts
        var ex = bb.x + Math.sin(ang) * bb.len, ey = bb.y + Math.cos(ang) * bb.len, rr = bb.r;
        ctx.strokeStyle = 'rgba(230,200,120,0.85)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(bb.x, bb.y); ctx.lineTo(ex, ey); ctx.stroke();
        var cx = ex + Math.sin(ang) * rr, cy = ey + Math.cos(ang) * rr;
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(-ang);
        ctx.fillStyle = '#c9a54a'; ctx.fillRect(-rr * 0.22, -1, rr * 0.44, rr * 0.28);
        ctx.restore();
        var c = BAUBLE_COLS[bb.col];
        var g = ctx.createRadialGradient(cx - rr * 0.4, cy - rr * 0.45, rr * 0.08, cx, cy, rr);
        g.addColorStop(0, c[0]); g.addColorStop(0.55, c[1]); g.addColorStop(1, c[2]);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.beginPath(); ctx.ellipse(cx - rr * 0.38, cy - rr * 0.42, rr * 0.2, rr * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = rr * 0.12;   // a glinting band
        ctx.beginPath(); ctx.ellipse(cx, cy, rr * 0.92, rr * 0.3, 0, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    }

    /* ═══ decorations: a canvas with a cached painted layer plus live lights/baubles ═══ */
    function Deco(cls, place, build, seed) {
        this.el = document.createElement('canvas');
        this.el.className = 'xmas-layer ' + cls;
        document.body.appendChild(this.el);
        this.cache = document.createElement('canvas');
        this.place = place; this.build = build; this.seed = seed;
        this.mode = 'calm';
        this.layout();
    }
    Deco.prototype.layout = function() {
        var box = this.place(window.innerWidth, window.innerHeight);
        this.w = box.w; this.h = box.h; this.dpr = dprCap();
        this.ctx = sizeCanvas(this.el, this.w, this.h, this.dpr);
        var cctx = sizeCanvas(this.cache, this.w, this.h, this.dpr);
        var parts = this.build(cctx, rng(this.seed), this.w, this.h);
        this.bulbs = parts.bulbs || []; this.baubles = parts.baubles || []; this.len = parts.len || this.h; this.swags = parts.swags;
        this.render(performance.now() / 1000);          // resizing clears the canvas: never leave it blank until the next tick
    };
    Deco.prototype.render = function(t) {
        var ctx = this.ctx, self = this, bend = this.bend, d = this.dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.el.width, this.el.height);
        var sag = this.sag, STRIP = 4, ch = this.cache.height, cw = this.cache.width;
        if (bend) {
            // A flexible garland: drawn in thin horizontal strips, each shifted sideways by the bend at its height
            for (var y = 0; y < this.h; y += STRIP) {
                var sh = Math.min(STRIP, this.h - y);
                ctx.drawImage(this.cache, 0, y * d, cw, sh * d, bend(y + sh / 2, t) * d, y * d, cw, sh * d);
            }
        } else if (sag) {
            // Swags: the band along the screen top (fringe, bows) stays put in one piece; below it, thin vertical strips
            // are each shifted down by the sag at their x (near the bows, where both meet, the sag is ~0: no seam)
            var still = Math.min(this.w, sag.still), band = sag.band, bh = band * d;
            ctx.drawImage(this.cache, 0, 0, cw, bh, 0, 0, cw, bh);
            for (var x = 0; x < still; x += STRIP) {
                var sw = Math.min(STRIP, still - x);
                ctx.drawImage(this.cache, x * d, bh, sw * d, ch - bh, x * d, bh + sag.dy(x + sw / 2, t) * d, sw * d, ch - bh);
            }
            if (still < this.w) ctx.drawImage(this.cache, still * d, bh, cw - still * d, ch - bh, still * d, bh, cw - still * d, ch - bh);
        } else ctx.drawImage(this.cache, 0, 0);
        ctx.setTransform(d, 0, 0, d, 0, 0);
        function at(px, py, draw) {
            var ox = bend ? bend(py, t) : 0, oy = sag && px < sag.still ? sag.dy(px, t) : 0;
            if (!ox && !oy) { draw(); return; }
            ctx.save(); ctx.translate(ox, oy); draw(); ctx.restore();
        }
        this.baubles.forEach(function(bb) { at(bb.x, bb.y, function() { drawBauble(ctx, bb, t); }); });
        this.bulbs.forEach(function(b) { at(b.x, b.y, function() { drawBulb(ctx, b, bulbBrightness(b, t, self.mode)); }); });
    };
    Deco.prototype.remove = function() { this.el.remove(); };

    // Always on: swags with bows, holly, cones, lights and swinging baubles over the news column; over the widgets
    // column (clock, weather) only a slim fringe, so the time stays readable
    var SWAG_H = 120;
    function buildSwags(ctx, r, fullW) {
        var w = Math.max(400, fullW - CLEAR_RIGHT);
        var n = Math.max(3, Math.round(w / 340)), step = w / n, wire = [], baubles = [], i;
        var fringe = withNormals(Array.apply(null, Array(Math.ceil(fullW / 3) + 1)).map(function(_, k) {
            return { x: k * 3, y: 6 + Math.sin(k * 0.07) * 2 };
        }));
        var swags = [];
        for (i = 0; i < n; i++) swags.push(swagPts(i * step, (i + 1) * step, 8, 56, 3));
        swags.forEach(function(s) { fir(ctx, s, 16, r, 0.35); });
        fir(ctx, fringe, 12, r, 0.45);
        for (i = 0; i < n; i++) wire = wire.concat(swagPts(i * step, (i + 1) * step, 13, 62, 3));
        ctx.strokeStyle = '#0c1a10'; ctx.lineWidth = 1.2; strokePts(ctx, wire);
        for (i = 0; i < n; i++) {
            var mid = (i + 0.5) * step;
            cone(ctx, mid - 21, 57, 11, 0.4); cone(ctx, mid + 18, 59, 10, -0.35);
            holly(ctx, mid, 64, 16, Math.PI / 2, r);
        }
        for (i = 0; i <= n; i++) {
            var x = i * step;
            holly(ctx, x, 12, 18, Math.PI / 2, r);
            bow(ctx, x, 10, 21);
            if (i > 0 && i < n) baubles.push({ x: x, y: 25, len: 12 + r() * 18, r: 10 + r() * 3, col: i % BAUBLE_COLS.length,   // short: stay above the headline
                                               ph: r() * 6, sp: 1.1 + r() * 0.6, swing: 0.12 + r() * 0.08 });
        }
        var fringeWire = fringe.filter(function(p) { return p.x > w; }).map(function(p) { return { x: p.x, y: p.y + 5 }; });
        return { bulbs: makeBulbs(wire, 38, 4.6, r).concat(makeBulbs(fringeWire, 34, 3.6, r)), baubles: baubles, swags: { n: n, step: step, w: w } };
    }
    // Show: a garland hanging down each side, lights wound around it
    // Always on: a garland hanging down the left side, lights wound around it
    function buildSide(ctx, r, w, h) {
        var len = h * 0.72, pts = [], wire = [], y;
        for (y = -10; y <= len; y += 3) pts.push({ x: 30 + Math.sin(y / 70) * 7, y: y });
        for (y = -10; y <= len; y += 3) wire.push({ x: 30 + Math.sin(y / 70) * 7 + Math.sin(y / 34) * 14, y: y });
        withNormals(pts);
        fir(ctx, pts, 22, r, 0.3);
        ctx.strokeStyle = '#0c1a10'; ctx.lineWidth = 1.2; strokePts(ctx, wire);
        for (y = 150; y < len - 40; y += 230) holly(ctx, 30, y, 18, 0, r);
        cone(ctx, 26, len - 4, 16, 0.2);
        bow(ctx, 30, len - 14, 22);
        return { bulbs: makeBulbs(wire, 40, 5, r, 30), len: len };
    }

    /* ═══ snow ═══ */
    function flakeSprite(stops) {
        var c = document.createElement('canvas'); c.width = c.height = 48;
        var x = c.getContext('2d'), g = x.createRadialGradient(24, 24, 0, 24, 24, 24);
        stops.forEach(function(s) { g.addColorStop(s[0], 'rgba(255,255,255,' + s[1] + ')'); });
        x.fillStyle = g; x.fillRect(0, 0, 48, 48);
        return c;
    }
    var SPRITES = {
        crisp: flakeSprite([[0, 1], [0.35, 0.95], [0.55, 0.45], [1, 0]]),
        soft:  flakeSprite([[0, 0.9], [0.3, 0.55], [1, 0]]),
        bokeh: flakeSprite([[0, 0.5], [0.6, 0.42], [0.8, 0.2], [1, 0]]),
    };
    var flakes = [], front, back, fctx, bctx, W = 0, H = 0;
    function newFlake(atTop) {
        var bokeh = rnd() < 0.02;
        var z = bokeh ? 1 : (rnd() < CFG.backShare ? rnd() * 0.45 : 0.45 + Math.pow(rnd(), 1.4) * 0.55);
        var f = {
            z: z, bokeh: bokeh,
            r: bokeh ? 6 + rnd() * 7 : 0.9 + z * z * 3.6 + rnd() * 0.5,
            alpha: bokeh ? 0.16 + rnd() * 0.12 : 0.38 + 0.6 * z,
            vy: (bokeh ? 95 : 16 + 66 * z) * (0.8 + rnd() * 0.4),
            amp: 5 + 24 * z, freq: 0.5 + rnd() * 1.3, ph: rnd() * Math.PI * 2,
            x: -0.1 * W + rnd() * 1.2 * W, y: 0,
        };
        f.y = atTop ? -f.r * 3 - rnd() * 60 : rnd() * H;
        // In a strong wind most snow leaves sideways, so new snow must also blow in from the upwind edge
        if (atTop && rnd() < clamp(Math.abs(curWind) / 160, 0, 0.6)) {
            f.x = curWind > 0 ? -10 - rnd() * 40 : W + 10 + rnd() * 40;
            f.y = rnd() * H * 0.85;
        }
        f.spr = bokeh ? SPRITES.bokeh : z < 0.35 ? SPRITES.soft : SPRITES.crisp;
        f.size = f.r * (bokeh ? 2.2 : 2.6);
        return f;
    }

    // The weather: a mood every few minutes, eased in over ~15 s so it never snaps
    var wx = { flakes: 140, wind: 0, gust: 10 }, wxTarget = { flakes: 140, wind: 0, gust: 10 }, moodTimer = null, curWind = 0;
    function moodName(m, dir) { return m.name + (m.wind > 40 ? (dir > 0 ? ' fra venstre' : ' fra høyre') : ''); }
    // Set a mood and keep it until the next automatic change, 2–5 minutes later
    function setMood(m, dir) {
        wxTarget = { flakes: m.flakes, wind: m.wind * dir, gust: m.gust };
        console.log('[Jul] vær: ' + moodName(m, dir));
        clearTimeout(moodTimer);
        moodTimer = setTimeout(nextMood, CFG.moodMinMs + rnd() * (CFG.moodMaxMs - CFG.moodMinMs));
    }
    function nextMood() {
        var total = MOODS.reduce(function(a, m) { return a + m.weight; }, 0), p = rnd() * total, m = MOODS[0];
        for (var i = 0; i < MOODS.length; i++) { p -= MOODS[i].weight; if (p <= 0) { m = MOODS[i]; break; } }
        setMood(m, rnd() < 0.5 ? -1 : 1);
    }
    // The J key steps through every effect: each mood (windy ones from both sides), then the show
    var EFFECTS = [];
    MOODS.forEach(function(m) { EFFECTS.push({ mood: m, dir: 1 }); if (m.wind > 40) EFFECTS.push({ mood: m, dir: -1 }); });
    EFFECTS.push({ show: true });
    var effectIdx = -1, labelEl = null, labelTimer = null;
    function nextEffect() {
        if (!running) return;
        effectIdx = (effectIdx + 1) % EFFECTS.length;
        var e = EFFECTS[effectIdx];
        if (e.show) { endShow(); show(); showLabel('Show'); }
        else { setMood(e.mood, e.dir); showLabel('Vær: ' + moodName(e.mood, e.dir)); }
    }
    function showLabel(text) {
        if (!labelEl) { labelEl = document.createElement('div'); labelEl.className = 'xmas-label'; document.body.appendChild(labelEl); }
        labelEl.textContent = text;
        labelEl.classList.add('on');
        clearTimeout(labelTimer);
        labelTimer = setTimeout(function() { labelEl.classList.remove('on'); }, 2500);
    }
    function easeWeather(dt) {
        var k = 1 - Math.exp(-dt / 15);
        wx.flakes += (wxTarget.flakes - wx.flakes) * k;
        wx.wind += (wxTarget.wind - wx.wind) * k;
        wx.gust += (wxTarget.gust - wx.gust) * k;
    }
    function windAt(t, lvl) {
        var dir = wx.wind >= 0 ? 1 : -1;
        var w = wx.wind + 6 * Math.sin(t * 0.031) + 4 * Math.sin(t * 0.077 + 1.3) + 2 * Math.sin(t * 0.21 + 0.4);
        w += dir * wx.gust * Math.pow(Math.max(0, Math.sin(t * 0.29) * Math.sin(t * 0.11 + 2)), 2) * 2;   // gusts come and go
        if (lvl > 0) w += dir * lvl * (35 + 75 * Math.pow(Math.max(0, Math.sin(t * 0.33)), 2));          // extra gusts during the show
        return w;
    }

    // Settled snow: a height profile in 3px columns along the top edge of each panel. The bottom bar is the ground.
    var CW = 3, SURF_SEL = '.hero-story, .widget-card, .ticker-bar, .source-status', GROUND_SEL = '.ticker-bar, .source-status', surfaces = [];
    function refreshSurfaces() {
        var next = [];
        document.querySelectorAll(SURF_SEL).forEach(function(el) {
            var rc = el.getBoundingClientRect();
            if (rc.width < 40 || rc.height < 10 || rc.top < 40) return;   // edges along the top of the screen stay bare
            var n = Math.max(2, Math.floor(rc.width / CW));
            var old = surfaces.filter(function(s) { return s.el === el; })[0];
            if (old && old.n === n) {                    // same width: the snow moves with the panel (cards shift as data loads)
                old.top = rc.top; old.x0 = rc.left; old.x1 = rc.left + n * CW;
                next.push(old); return;
            }
            var ground = el.matches(GROUND_SEL), capMax = ground ? CFG.groundPile : CFG.maxPile, edge = ground ? 40 : 14;
            // A ground panel that reaches the side of the screen has a corner there: snow can bank up high and steep
            // against the screen edge, like in a window frame. That end is not rounded off.
            var outer = !ground ? 0 : rc.left < 40 ? -1 : rc.right > W - 40 ? 1 : 0;
            // Uneven limits, so a full drift gets lumps, ledges and dips instead of settling into a clean curve
            var nCap = valueNoise(n, 12), nSlope = valueNoise(n, 7);
            var caps = new Float32Array(n), slopes = new Float32Array(n);
            for (var i = 0; i < n; i++) {
                var dl = i * CW, dr = (n - 1 - i) * CW;
                var dOut = outer < 0 ? dl : outer > 0 ? dr : Infinity, dIn = outer < 0 ? dr : outer > 0 ? dl : Math.min(dl, dr);
                var cu = dOut < CFG.cornerW ? Math.pow(1 - dOut / CFG.cornerW, 1.5) : 0;
                caps[i] = (capMax * Math.pow(clamp(dIn / edge, 0, 1), 0.7) + (CFG.cornerH - capMax) * cu) * (0.8 + 0.4 * nCap[i]);
                slopes[i] = (ground ? 0.55 + 2.2 * cu : 0.9) * (0.65 + 0.7 * nSlope[i]);   // px per column a step may rise before snow slumps
            }
            var h = new Float32Array(n);
            if (old) {                                   // width changed: keep the snow, lined up with the outer (or left) edge
                for (var j = 0; j < n; j++) {
                    var k = outer > 0 ? old.n - n + j : j;
                    if (k >= 0 && k < old.n) h[j] = Math.min(caps[j], old.h[k]);
                }
            }
            var glints = [];
            for (var gi = 2; gi < n - 2; gi++) if (rnd() < 0.05) glints.push(gi);
            next.push({ el: el, top: rc.top, x0: rc.left, x1: rc.left + n * CW, n: n, h: h, cap: caps, slopes: slopes, glints: glints,
                        max: 0, ground: ground, outer: outer, land: ground ? CFG.groundLand : CFG.landChance,
                        melt: ground ? CFG.groundMelt : CFG.meltPerSec });
        });
        surfaces = next;
    }
    // Smooth random values in 0..1, with a new random point every `step` columns
    function valueNoise(n, step) {
        var pts = [], out = new Float32Array(n), i;
        for (i = 0; i <= Math.ceil(n / step) + 1; i++) pts.push(rnd());
        for (i = 0; i < n; i++) {
            var p = i / step, k = Math.floor(p), f = (1 - Math.cos((p - k) * Math.PI)) / 2;
            out[i] = pts[k] * (1 - f) + pts[k + 1] * f;
        }
        return out;
    }
    function pileAt(s, x) { var i = Math.floor((x - s.x0) / CW); return i >= 0 && i < s.n ? s.h[i] : 0; }
    function deposit(s, x, amount) {
        var c = Math.floor((x - s.x0) / CW);
        for (var k = -3; k <= 3; k++) {
            var i = c + k;
            if (i < 0 || i >= s.n) continue;
            s.h[i] = Math.min(s.cap[i], s.h[i] + amount * Math.exp(-k * k / 4.5) / 3.76);
        }
    }
    // Snow blown out of the screen low down on one side drifts into the corner on that side, on top of the ground
    function feedCorner(side, r) {
        var s = surfaces.filter(function(q) { return q.outer === side; })[0];
        if (!s) return;
        var d = rnd() * rnd() * CFG.cornerW * 0.45;    // mostly right against the edge, some a little further in
        deposit(s, side < 0 ? s.x0 + d : s.x1 - d, CFG.deposit * r * CFG.cornerBoost * (0.5 + rnd()));
    }
    function settle(dt) {
        surfaces.forEach(function(s) {
            var h = s.h, sl = s.slopes, mx = 0;
            for (var i = 0; i < s.n - 1; i++) {          // snow slumps off any step steeper than the local slope
                var lim = (sl[i] + sl[i + 1]) / 2, d = h[i] - h[i + 1];
                if (d > lim) { var m = (d - lim) * 0.3; h[i] -= m; h[i + 1] += m; }
                else if (d < -lim) { var m2 = (-d - lim) * 0.3; h[i] += m2; h[i + 1] -= m2; }
            }
            for (var j = 0; j < s.n; j++) {
                var melt = (s.melt + (s.ground ? h[j] * 0.0004 : 0)) * dt;   // tall drifts lose a little more
                h[j] = Math.max(0, Math.min(s.cap[j], h[j] - melt));
                if (h[j] > mx) mx = h[j];
            }
            s.max = mx;
        });
    }

    function drawPiles(ctx, t) {
        surfaces.forEach(function(s) {
            if (s.max < 0.3) return;
            var i, x, y;
            // frost on the glass above a corner drift
            if (s.outer) {
                var eh = s.outer < 0 ? s.h[0] : s.h[s.n - 1];
                if (eh > 8) {
                    var ex = s.outer < 0 ? 0 : W, fr = eh * 1.8;
                    var fg = ctx.createRadialGradient(ex, s.top, 0, ex, s.top, fr);
                    fg.addColorStop(0, 'rgba(225,238,255,' + Math.min(0.18, eh / 900).toFixed(3) + ')'); fg.addColorStop(1, 'rgba(225,238,255,0)');
                    ctx.fillStyle = fg; ctx.fillRect(s.outer < 0 ? 0 : W - fr, s.top - fr, fr, fr);
                }
            }
            var g = ctx.createLinearGradient(0, s.top - s.max, 0, s.top + 1);
            g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#e9f1fa'); g.addColorStop(1, '#a9bdd4');
            ctx.fillStyle = g; ctx.globalAlpha = 0.96;
            ctx.beginPath(); ctx.moveTo(s.x0, s.top + 1);
            for (i = 0; i < s.n; i++) ctx.lineTo(s.x0 + i * CW + CW / 2, s.top + 0.5 - s.h[i]);
            ctx.lineTo(s.x1, s.top + 1); ctx.closePath(); ctx.fill();
            // Light from the upper left: faces turned to it brighten, faces turned away fall into blue shadow
            // (slope averaged over a few columns so it shades in soft bands, and strongest near the surface)
            for (i = 3; i < s.n - 3; i++) {
                var hh = s.h[i];
                if (hh < 1.5) continue;
                var sh = clamp((s.h[i + 3] - s.h[i - 3]) / (6 * CW) * 1.4, -1, 1);
                if (sh > 0.06) { ctx.fillStyle = '#ffffff'; sh *= 0.4; }
                else if (sh < -0.06) { ctx.fillStyle = '#6a88ad'; sh = -sh * 0.38; }
                else continue;
                var y0 = s.top + 0.5 - hh;
                ctx.globalAlpha = sh;       ctx.fillRect(s.x0 + i * CW, y0, CW, hh * 0.35);
                ctx.globalAlpha = sh * 0.5; ctx.fillRect(s.x0 + i * CW, y0 + hh * 0.35, CW, hh * 0.4);
            }
            // Wind-packed layers: faint lines that follow the contour inside deeper snow
            ctx.strokeStyle = '#7f9dbf'; ctx.lineWidth = 1;
            [0.3, 0.58, 0.82].forEach(function(f, li) {
                ctx.globalAlpha = 0.3 - li * 0.06;
                ctx.beginPath();
                var pen = false;
                for (var j = 0; j < s.n; j++) {
                    var hj = s.h[j];
                    if (hj < 7) { pen = false; continue; }
                    var yy = s.top + 0.5 - hj * (1 - f) + Math.sin(j * 0.19 + li * 2.1) * Math.min(1.5, hj / 30);
                    var xx = s.x0 + j * CW + CW / 2;
                    if (pen) ctx.lineTo(xx, yy); else { ctx.moveTo(xx, yy); pen = true; }
                }
                ctx.stroke();
            });
            // A bright crest where the light catches the top of the snow
            ctx.globalAlpha = 0.75; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
            ctx.beginPath();
            for (i = 0; i < s.n; i++) {
                x = s.x0 + i * CW + CW / 2; y = s.top + 0.5 - s.h[i];
                if (s.h[i] < 0.6) { ctx.moveTo(x, y); continue; }
                ctx.lineTo(x, y);
            }
            ctx.stroke();
            // Glints: ice crystals on the crest that catch the light now and then
            ctx.fillStyle = '#ffffff';
            s.glints.forEach(function(gi) {
                if (gi >= s.n || s.h[gi] < 3) return;
                var tw = 0.5 + 0.5 * Math.sin(t * 1.9 + gi * 1.7);
                if (tw < 0.82) return;
                ctx.globalAlpha = (tw - 0.82) / 0.18;
                var gx = s.x0 + gi * CW + CW / 2, gy = s.top + 2 - s.h[gi];
                ctx.fillRect(gx - 0.5, gy - 2.5, 1, 5); ctx.fillRect(gx - 2.5, gy - 0.5, 5, 1);
            });
        });
        ctx.globalAlpha = 1;
    }

    /* ═══ the show ═══ */
    var running = false, showing = false, showStart = 0, showTimer = null, endTimer = null, everyTimer = null;
    var top = null, left = null, decos = [], sparkleTimer = null, santaTimers = [], curLvl = 0;
    // The garlands always sway a little; more in a strong wind, and clearly more in the show's gusts.
    // The side garland bends like a hanging rope, not a stiff stick: the top stays put, and the sway grows towards the
    // bottom and lags behind there, so a wave runs down it. Its strength eases in and out instead of jumping.
    var sideAmp = 6, swayT = 0;
    function sideBend(y, t) {
        var s = clamp(y / left.len, 0, 1);
        return sideAmp * (Math.pow(s, 1.6) * Math.sin(t * 1.05 - s * 2.4) + 0.18 * s * s * Math.sin(t * 2.3 - s * 3.5 + 1));
    }
    function sway(t, lvl) {
        var wa = clamp(Math.abs(curWind) / 90, 0, 1.2);
        var want = 6 + 7 * wa + 14 * lvl;                    // px of sway at the bottom end
        var dt = clamp(t - (swayT || t), 0, 0.1); swayT = t;
        sideAmp += (want - sideAmp) * Math.min(1, dt * 0.5);
        topAmp += (2 + 3 * wa + 6 * lvl - topAmp) * Math.min(1, dt * 0.5);
        left.bend = sideBend;
        top.sag = topSag;
        // Redraw at garFps (30, or 15 on a struggling kiosk): the motion is slow, a few px a second, so that is smooth enough
        if (t * 1000 - lastGarland < 1000 / garFps - 4) return;
        lastGarland = t * 1000; garFrames++;
        left.render(t);
        top.render(t);
    }
    var garFps = CFG.garlandFps, lastGarland = 0, garFrames = 0;
    // Each top swag hangs between two bows that stay put, and bobs on its own: its middle dips and lifts (first mode),
    // and its low point drifts a little to either side (second mode). Every swag has its own pace and phase.
    var topAmp = 2;
    var topSag = {
        get still() { return top.swags ? top.swags.w : 0; },   // the slim fringe over the widgets column stays still
        band: 26,                                              // and so does the fringe along the screen top
        dy: function(x, t) {
            var s = top.swags, i = Math.min(s.n - 1, Math.floor(x / s.step)), u = x / s.step - i;
            var f = 0.8 + 0.45 * ((i * 0.618) % 1), ph = i * 2.1;
            return topAmp * (Math.sin(Math.PI * u) * Math.sin(t * f + ph) + 0.35 * Math.sin(2 * Math.PI * u) * Math.sin(t * f * 1.6 + ph * 1.3));
        },
    };

    /* ═══ Santa: sleigh and reindeer flying across the screen, dropping presents (the show) ═══ */
    var santas = [], gifts = [], trail = [];
    var GIFT_COLS = [['#d1121f', '#ffd166'], ['#1f8a4c', '#ffffff'], ['#2452c9', '#ffd166'], ['#e0a81e', '#c8102e'], ['#7b3fb5', '#ffffff']];
    // [height as a share of the screen, size, ms to cross]: alternating left→right and right→left
    var SANTA_PASSES = [[0.3, 1.1, 13000], [0.18, 0.7, 16000], [0.4, 0.95, 14000], [0.14, 0.6, 16000], [0.26, 1.05, 13000], [0.34, 0.8, 15000]];
    function launchSanta(dir, yFrac, k, durMs) {
        if (!running) return;
        santas.push({ dir: dir, yFrac: yFrac, k: k, dur: durMs, t0: performance.now(), nextDrop: 0, x: 0, y: 0 });
    }
    function drawReindeer(ctx, x, y, ph, dark) {
        var body = dark ? '#6f4523' : '#8a5a2e', leg = dark ? '#4a2c14' : '#5e3a1a';
        ctx.save(); ctx.translate(x, y + Math.sin(ph * 2) * 2);
        function limb(lx, ly, a, bend) {             // a: swing from straight down, + is forward
            var kx = lx + Math.sin(a) * 13, ky = ly + Math.cos(a) * 13;
            var fx = kx + Math.sin(a + bend) * 12, fy = ky + Math.cos(a + bend) * 12;
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
            ctx.fillStyle = '#2a1a0c'; ctx.fillRect(fx - 2, fy - 1, 4, 3);
        }
        ctx.strokeStyle = leg; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        limb(15, 4, 0.9 + 0.55 * Math.sin(ph), -1.1);           // front legs reach forward
        limb(11, 5, 0.9 + 0.55 * Math.sin(ph + 0.6), -1.1);
        limb(-15, 4, -0.9 + 0.55 * Math.sin(ph + Math.PI), 0.9);   // hind legs kick back
        limb(-19, 5, -0.9 + 0.55 * Math.sin(ph + Math.PI + 0.6), 0.9);
        ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.ellipse(-25, -5, 4, 3, -0.4, 0, Math.PI * 2); ctx.fill();   // tail
        ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 0, 24, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c79a6a'; ctx.beginPath(); ctx.ellipse(2, 5, 17, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = body; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.moveTo(15, -3); ctx.lineTo(26, -19); ctx.stroke();                         // neck
        ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(30, -22, 9, 6, 0.3, 0, Math.PI * 2); ctx.fill();   // head
        ctx.fillStyle = '#6e4423'; ctx.beginPath(); ctx.ellipse(37, -18.5, 5, 4, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1a1009'; ctx.beginPath(); ctx.arc(41, -18, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(30, -24, 1.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(23, -26, 4.5, 2, -0.7, 0, Math.PI * 2); ctx.fill();   // ear
        ctx.strokeStyle = '#e3c79a'; ctx.lineWidth = 2;                                                  // antlers
        [[0, 0], [-3, 1]].forEach(function(o) {
            ctx.beginPath();
            ctx.moveTo(27 + o[0], -27 + o[1]); ctx.quadraticCurveTo(24 + o[0], -36, 19 + o[0], -42 + o[1]);
            ctx.moveTo(25 + o[0], -33 + o[1]); ctx.lineTo(31 + o[0], -38 + o[1]);
            ctx.moveTo(22 + o[0], -38 + o[1]); ctx.lineTo(15 + o[0], -42 + o[1]);
            ctx.stroke();
        });
        ctx.strokeStyle = '#c8102e'; ctx.lineWidth = 4;                                                  // harness with a bell
        ctx.beginPath(); ctx.moveTo(9, -9); ctx.lineTo(11, 9); ctx.stroke();
        ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(11, 9, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
    function drawSleigh(ctx, t) {
        // runners
        ctx.strokeStyle = '#e8b84a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-62, 2); ctx.lineTo(52, 2); ctx.quadraticCurveTo(74, 2, 74, -10);
        ctx.arc(69, -10, 5, 0, Math.PI * 1.2, true); ctx.stroke();
        [-42, -4, 32].forEach(function(x) { ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x + 3, -11); ctx.stroke(); });
        // the sack of presents, behind Santa
        ctx.fillStyle = '#7a4f2a'; ctx.beginPath(); ctx.ellipse(-50, -50, 21, 19, -0.2, 0, Math.PI * 2); ctx.fill();
        [[-66, -76, 15, 13, 0], [-50, -80, 13, 15, 3], [-38, -72, 12, 11, 1]].forEach(function(b) {
            var c = GIFT_COLS[b[4]];
            ctx.fillStyle = c[0]; ctx.fillRect(b[0], b[1], b[2], b[3]);
            ctx.fillStyle = c[1]; ctx.fillRect(b[0] + b[2] / 2 - 1.5, b[1], 3, b[3]); ctx.fillRect(b[0], b[1] + b[3] / 2 - 1.5, b[2], 3);
        });
        ctx.fillStyle = '#7a4f2a'; ctx.beginPath(); ctx.ellipse(-50, -62, 15, 7, -0.2, 0, Math.PI * 2); ctx.fill();
        // sleigh body
        var g = ctx.createLinearGradient(0, -50, 0, -8);
        g.addColorStop(0, '#ec3a43'); g.addColorStop(1, '#8e0f18');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-66, -12);
        ctx.quadraticCurveTo(-76, -30, -70, -48);
        ctx.quadraticCurveTo(-56, -40, -34, -36);
        ctx.lineTo(36, -30);
        ctx.quadraticCurveTo(64, -30, 62, -50);
        ctx.quadraticCurveTo(72, -46, 68, -26);
        ctx.quadraticCurveTo(62, -10, 44, -10);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(-70, -48); ctx.quadraticCurveTo(-56, -40, -34, -36); ctx.lineTo(36, -30); ctx.quadraticCurveTo(64, -30, 62, -50); ctx.stroke();
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(-10, -22, 7, 0.3, Math.PI * 1.7); ctx.stroke();
        ctx.beginPath(); ctx.arc(14, -21, 5, Math.PI * 1.2, Math.PI * 2.8); ctx.stroke();
        // Santa
        ctx.fillStyle = '#d1121f'; ctx.beginPath(); ctx.ellipse(-14, -50, 16, 18, 0, 0, Math.PI * 2); ctx.fill();   // coat
        ctx.fillStyle = '#111'; ctx.fillRect(-29, -48, 30, 4);                                                    // belt
        ctx.fillStyle = '#ffd166'; ctx.fillRect(-17, -49.5, 6, 7);
        ctx.fillStyle = '#f4f1ea'; ctx.fillRect(-30, -37, 32, 5);                                                 // fur trim
        ctx.strokeStyle = '#d1121f'; ctx.lineWidth = 7; ctx.lineCap = 'round';                                   // arm holding the reins
        ctx.beginPath(); ctx.moveTo(-6, -58); ctx.lineTo(18, -48); ctx.stroke();
        ctx.fillStyle = '#1c1c1c'; ctx.beginPath(); ctx.arc(21, -47, 4.5, 0, Math.PI * 2); ctx.fill();          // mitten
        ctx.fillStyle = '#f2c9a0'; ctx.beginPath(); ctx.arc(-10, -78, 8, 0, Math.PI * 2); ctx.fill();          // face
        ctx.fillStyle = '#f7f7f7';                                                                               // beard
        [[-10, -69, 9], [-3, -72, 6], [-17, -72, 6], [-10, -64, 6]].forEach(function(b) { ctx.beginPath(); ctx.arc(b[0], b[1], b[2], 0, Math.PI * 2); ctx.fill(); });
        ctx.fillStyle = '#e88a8a'; ctx.beginPath(); ctx.arc(-4, -77, 2.2, 0, Math.PI * 2); ctx.fill();          // nose
        ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(-6, -81, 1.2, 0, Math.PI * 2); ctx.fill();            // eye
        var fl = Math.sin(t * 6) * 3;                                                                            // hat, its tip flapping
        ctx.fillStyle = '#d1121f';
        ctx.beginPath(); ctx.moveTo(-19, -83); ctx.quadraticCurveTo(-12, -98, -30, -96 + fl); ctx.lineTo(-1, -85); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#f4f1ea';
        ctx.beginPath(); ctx.ellipse(-10, -84, 10.5, 3.5, -0.1, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(-31, -95 + fl, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    function drawSanta(ctx, s, t) {
        var ph = t * 9;
        ctx.save();
        ctx.translate(s.x, s.y); ctx.scale(s.dir * s.k, s.k);
        ctx.rotate(Math.sin(t * 1.4) * 0.03 - 0.04);                  // nose up a touch, rocking
        var deer = [128, 222, 316];
        // reins from Santa's mitten to each reindeer
        ctx.strokeStyle = 'rgba(255,209,102,0.85)'; ctx.lineWidth = 1.2;
        deer.forEach(function(dx) { ctx.beginPath(); ctx.moveTo(21, -47); ctx.quadraticCurveTo((21 + dx) / 2, -30, dx + 9, -36); ctx.stroke(); });
        deer.forEach(function(dx, i) { drawReindeer(ctx, dx + 4, -34 + 5, ph + i * 0.9, true); });   // the far one of each pair
        deer.forEach(function(dx, i) { drawReindeer(ctx, dx, -34, ph + i * 0.9 + 0.4, false); });
        drawSleigh(ctx, t);
        ctx.restore();
    }
    function drawGift(ctx, g) {
        ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.rot); ctx.globalAlpha = g.alpha;
        var s = g.size, c = GIFT_COLS[g.col];
        ctx.fillStyle = c[0]; ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(s / 6, -s / 2, s / 3, s);                 // shaded side
        ctx.fillStyle = c[1]; ctx.fillRect(-1.5, -s / 2, 3, s); ctx.fillRect(-s / 2, -1.5, s, 3);   // ribbon
        ctx.beginPath(); ctx.ellipse(-3, -s / 2 - 2, 3.5, 2.2, -0.5, 0, Math.PI * 2); ctx.ellipse(3, -s / 2 - 2, 3.5, 2.2, 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
    function groundUnder(x) { return surfaces.filter(function(s) { return s.ground && x >= s.x0 && x <= s.x1; })[0]; }
    function updateSanta(ctx, dt, t, now, wind) {
        for (var i = santas.length - 1; i >= 0; i--) {
            var s = santas[i], u = (now - s.t0) / s.dur;
            if (u > 1) { santas.splice(i, 1); continue; }
            var span = 520 * s.k;
            s.x = s.dir > 0 ? -span + (W + span + 120) * u : W + span - (W + span + 120) * u;
            s.y = s.yFrac * H + Math.sin(u * Math.PI * 3) * 28 * s.k - u * 30 * s.k;
            // sparkle trail from the runners
            for (var p = 0; p < 2; p++) trail.push({ x: s.x - s.dir * (60 + Math.random() * 20) * s.k, y: s.y + (Math.random() * 6 - 2) * s.k,
                                                     vx: -s.dir * 20 * Math.random(), vy: 10 + Math.random() * 25, age: 0, life: 0.8 + Math.random() * 0.8 });
            // presents, dropped over the screen (not off its edges)
            if (now > s.nextDrop && s.x > W * 0.06 && s.x < W * 0.94) {
                s.nextDrop = now + 700 + Math.random() * 900;
                gifts.push({ x: s.x - s.dir * 40 * s.k, y: s.y - 40 * s.k, vx: s.dir * (W / (s.dur / 1000)) * 0.45, vy: -30,
                             rot: 0, spin: (Math.random() - 0.5) * 5, size: (15 + Math.random() * 8) * s.k, col: Math.floor(Math.random() * GIFT_COLS.length),
                             landed: 0, alpha: 1 });
            }
            drawSanta(ctx, s, t);
        }
        // trail
        for (var j = trail.length - 1; j >= 0; j--) {
            var q = trail[j];
            q.age += dt;
            if (q.age > q.life) { trail.splice(j, 1); continue; }
            q.x += q.vx * dt; q.y += q.vy * dt;
            ctx.globalAlpha = 1 - q.age / q.life; ctx.fillStyle = j % 3 ? '#ffd166' : '#ffffff';
            ctx.fillRect(q.x - 0.6, q.y - 2, 1.2, 4); ctx.fillRect(q.x - 2, q.y - 0.6, 4, 1.2);
        }
        if (trail.length > 400) trail.splice(0, trail.length - 400);
        ctx.globalAlpha = 1;
        // presents fall, tumble, land on the snow along the bottom and fade after a while
        for (var k = gifts.length - 1; k >= 0; k--) {
            var g = gifts[k];
            if (!g.landed) {
                g.vy += 420 * dt; g.vx += (wind * 0.4 - g.vx) * 0.4 * dt;
                g.x += g.vx * dt; g.y += g.vy * dt; g.rot += g.spin * dt;
                var gs = groundUnder(g.x);
                if (gs) {
                    var floor = gs.top - pileAt(gs, g.x) - g.size / 2 + 2;
                    if (g.y >= floor) { g.y = floor; g.landed = now; g.rot = Math.round(g.rot / (Math.PI / 2)) * (Math.PI / 2) + (Math.random() - 0.5) * 0.3; }
                } else if (g.y > H + 40) { gifts.splice(k, 1); continue; }
            } else {
                var age = (now - g.landed) / 1000;
                if (age > 12) { gifts.splice(k, 1); continue; }
                g.alpha = age > 9 ? 1 - (age - 9) / 3 : 1;
            }
            drawGift(ctx, g);
        }
    }
    function showLevel(now) {
        if (!showing) return 0;
        var e = (now - showStart) / 1000, len = CFG.showMs / 1000;
        return clamp(Math.min(e / 6, (len - e) / 8), 0, 1);
    }
    function show() {
        if (!running || showing) return;
        showing = true; showStart = performance.now();
        decos.forEach(function(d) { d.mode = 'chase'; });
        clearTimeout(sparkleTimer);
        sparkleTimer = setTimeout(function() { decos.forEach(function(d) { d.mode = 'sparkle'; }); }, CFG.showMs * 0.55);
        clearTimeout(endTimer);
        endTimer = setTimeout(endShow, CFG.showMs);
        // Santa flies back and forth across the screen, each pass at its own height and distance (smaller = further away, slower)
        var at = 3000;
        SANTA_PASSES.forEach(function(p, i) {
            var dir = i % 2 ? -1 : 1;
            santaTimers.push(setTimeout(function() { if (showing) launchSanta(dir, p[0], p[1], p[2]); }, at));
            at += p[2] + 1500;                         // the next pass starts shortly after this one has left the screen
        });
        console.log('[Jul] show');
    }
    function endShow() {
        decos.forEach(function(d) { d.mode = 'calm'; });
        santaTimers.forEach(clearTimeout); santaTimers = [];
        showing = false;
    }

    /* ═══ frame loop ═══ */
    var raf = null, last = 0, lastRaw = 0, lastDeco = 0, odd = false, slowSince = 0, fastSince = 0, MAX_FLAKES = CFG.maxFlakes;
    var garSlowSince = 0, garFastSince = 0;

    // ?xmas=fps: a small readout, bottom left, updated every second, to see how the kiosk copes
    var meter = null, mStart = 0, mFrames = 0, mLate = 0, mWorst = 0, mGar = 0;
    function meterTick(now, raw, target) {
        if (!mStart) { mStart = now; mGar = garFrames; }
        mFrames++; if (raw > 26) mLate++; if (raw > mWorst) mWorst = raw;
        if (now - mStart < 1000) return;
        var sec = (now - mStart) / 1000;
        meter.textContent = Math.round(mFrames / sec) + ' fps  ·  late ' + Math.round(100 * mLate / mFrames) + '%  ·  worst ' + Math.round(mWorst) + ' ms' +
            '\nsnow ' + flakes.length + ' / ' + target + ' (max ' + CFG.maxFlakes + ')  ·  garlands ' + Math.round((garFrames - mGar) / sec) + ' fps (cap ' + garFps + ')' +
            '\nshow ' + curLvl.toFixed(2) + '  ·  santas ' + santas.length + '  gifts ' + gifts.length + '  ·  ' + window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1).toFixed(2);
        mStart = now; mFrames = mLate = 0; mWorst = 0; mGar = garFrames;
    }
    function frame() {
        raf = requestAnimationFrame(frame);
        var now = performance.now();                   // same clock as showStart (rAF stamps can lag behind it)
        var raw = now - (lastRaw || now); lastRaw = now;
        if (document.hidden) { last = now; return; }
        var lvl = curLvl = showLevel(now);
        var dtw = Math.min(0.06, (now - (last || now)) / 1000);
        easeWeather(dtw);
        var target = Math.min(CFG.maxFlakes, Math.round(wx.flakes + Math.max(0, CFG.showFlakes - wx.flakes) * lvl));
        if (meter) meterTick(now, raw, target);
        odd = !odd;
        if (target < 150 && odd) return;               // light snow: 30 fps is plenty
        var dt = dtw;
        last = now;
        var t = now / 1000;

        // Keep the frame rate up on the kiosk's Celeron: if frames keep arriving late with lots of snow, allow less
        if (raw > 26 && flakes.length > 150) {
            fastSince = 0;
            if (!slowSince) slowSince = now;
            else if (now - slowSince > 3000) { CFG.maxFlakes = Math.max(150, Math.round(flakes.length * 0.8)); slowSince = 0; console.log('[Jul] slow frames, max snow → ' + CFG.maxFlakes); }
        } else {
            slowSince = 0;
            // ...and win it back once frames are on time again, so one slow moment doesn't cost the snow for good
            if (raw < 20 && CFG.maxFlakes < MAX_FLAKES && flakes.length >= CFG.maxFlakes - 5) {
                if (!fastSince) fastSince = now;
                else if (now - fastSince > 30000) { CFG.maxFlakes = Math.min(MAX_FLAKES, Math.round(CFG.maxFlakes * 1.1)); fastSince = 0; }
            } else if (raw >= 20) fastSince = 0;
        }
        // The garlands have their own guard (it also applies when there is little snow to cut): 15 fps while frames run late
        if (raw > 26) {
            garFastSince = 0;
            if (!garSlowSince) garSlowSince = now;
            else if (garFps > 15 && now - garSlowSince > 3000) { garFps = 15; console.log('[Jul] slow frames, garlands → 15 fps'); }
        } else {
            garSlowSince = 0;
            if (raw < 20 && garFps < CFG.garlandFps) {
                if (!garFastSince) garFastSince = now;
                else if (now - garFastSince > 30000) { garFps = CFG.garlandFps; garFastSince = 0; console.log('[Jul] garlands → ' + garFps + ' fps'); }
            } else if (raw >= 20) garFastSince = 0;
        }

        for (var add = 0; flakes.length < target && add < 12; add++) flakes.push(newFlake(true));
        var wind = curWind = windAt(t, lvl);

        fctx.clearRect(0, 0, W, H); bctx.clearRect(0, 0, W, H);
        for (var i = flakes.length - 1; i >= 0; i--) {
            var f = flakes[i], py = f.y, px = f.x;
            f.x += (wind * (0.3 + 0.9 * f.z) + Math.cos(t * f.freq + f.ph) * f.amp * f.freq * 0.6) * dt;
            f.y += f.vy * dt * (1 + lvl * 0.35);
            var gone = f.y > H + 20 || f.x < -0.15 * W || f.x > 1.15 * W;
            // Blown out low on one side: it banks up in that corner, so the wind decides which corner fills
            if (!f.bokeh && f.z > 0.35 && f.y > H * 0.45 && ((px >= 0 && f.x < 0) || (px <= W && f.x > W))) {
                feedCorner(f.x < 0 ? -1 : 1, f.r); gone = true;
            }
            if (!gone && !f.bokeh && f.z > 0.35) {
                for (var k = 0; k < surfaces.length; k++) {
                    var s = surfaces[k];
                    if (!s.ground && f.z <= 0.55) continue;     // only near flakes settle on panels; the ground takes more
                    if (f.x < s.x0 + 2 || f.x > s.x1 - 2) continue;
                    var line = s.top - pileAt(s, f.x);
                    if (py < line && f.y >= line && rnd() < s.land) {
                        deposit(s, f.x, CFG.deposit * f.r * 0.6 * (s.ground ? CFG.groundBoost : 1));
                        gone = true; break;
                    }
                }
            }
            if (gone) {
                if (flakes.length > target) { flakes.splice(i, 1); continue; }
                flakes[i] = f = newFlake(true);
            }
            var ctx = f.z < 0.45 ? bctx : fctx;
            ctx.globalAlpha = f.alpha;
            ctx.drawImage(f.spr, f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
        }
        fctx.globalAlpha = 1; bctx.globalAlpha = 1;
        settle(dt);
        drawPiles(fctx, t);
        if (santas.length || gifts.length || trail.length) updateSanta(fctx, dt, t, now, wind);

        if (now - lastDeco > 1000 / CFG.decoFps) {
            lastDeco = now;
            decos.forEach(function(d) { if (d !== left && d !== top) d.render(t); });   // the garlands render in sway()
        }
        sway(t, lvl);
    }

    /* ═══ start / stop ═══ */
    var STYLE =
        '.xmas-layer { position: fixed; pointer-events: none; }' +
        '.xmas-snow { inset: 0; width: 100%; height: 100%; }' +
        '.xmas-snow.front { z-index: 8600; }' +
        '.xmas-snow.back { z-index: -1; }' +             /* behind the panels: body must not paint its own background */
        'body.xmas { background: transparent; }' +
        '.xmas-top { top: 0; left: 0; z-index: 8400; }' +
        '.xmas-side { top: 0; left: 0; z-index: 8500; }' +
        '.xmas-label { position: fixed; left: 50%; top: 120px; z-index: 8700; transform: translateX(-50%); pointer-events: none;' +
        ' padding: 8px 18px; border-radius: 20px; background: rgba(8,12,20,0.78); color: #f0f4fa; font: 600 1rem var(--font-display, sans-serif);' +
        ' letter-spacing: 1px; opacity: 0; transition: opacity 0.4s; }' +
        '.xmas-label.on { opacity: 1; }' +
        '.xmas-meter { position: fixed; left: 90px; bottom: 90px; z-index: 8700; pointer-events: none; white-space: pre; padding: 6px 10px;' +
        ' border-radius: 6px; background: rgba(0,0,0,0.75); color: #9fe8a8; font: 12px/1.5 ui-monospace, Consolas, monospace; }';
    var styleEl = null, surfTimer = null;
    function resize() {
        W = window.innerWidth; H = window.innerHeight;
        fctx = sizeCanvas(front, W, H, 1); bctx = sizeCanvas(back, W, H, 1);
        decos.forEach(function(d) { d.layout(); });
        refreshSurfaces();
    }
    function start() {
        if (running) return;
        running = true;
        styleEl = document.createElement('style'); styleEl.textContent = STYLE; document.head.appendChild(styleEl);
        document.body.classList.add('xmas');
        back = document.createElement('canvas'); back.className = 'xmas-layer xmas-snow back';
        front = document.createElement('canvas'); front.className = 'xmas-layer xmas-snow front';
        document.body.insertBefore(back, document.body.firstChild);
        document.body.appendChild(front);
        W = window.innerWidth; H = window.innerHeight;
        fctx = sizeCanvas(front, W, H, 1); bctx = sizeCanvas(back, W, H, 1);
        top = new Deco('xmas-top', function(w) { return { w: w, h: SWAG_H }; }, buildSwags, 7);
        left = new Deco('xmas-side', function(w, h) { return { w: 110, h: h }; }, buildSide, 11);
        decos = [top, left];
        var forced = MOODS.filter(function(m) { return m.name === param; })[0];   // ?xmas=storm etc. holds one mood
        if (forced) { wxTarget = { flakes: forced.flakes, wind: forced.wind, gust: forced.gust }; console.log('[Jul] vær (fast): ' + forced.name); }
        else nextMood();
        wx = { flakes: wxTarget.flakes, wind: wxTarget.wind, gust: wxTarget.gust };
        for (var i = 0; i < wx.flakes; i++) flakes.push(newFlake(false));
        refreshSurfaces();
        surfTimer = setInterval(refreshSurfaces, 2000);
        window.addEventListener('resize', resize);
        raf = requestAnimationFrame(frame);
        showTimer = setTimeout(function() { show(); everyTimer = setInterval(show, CFG.showEveryMs); }, param === 'show' ? 4000 : CFG.firstShowMs);
        if (param === 'fps') { meter = document.createElement('div'); meter.className = 'xmas-meter'; meter.textContent = '…'; document.body.appendChild(meter); }
        console.log('[Jul] on');
    }
    function stop() {
        if (!running) return;
        running = false; showing = false;
        cancelAnimationFrame(raf); clearInterval(surfTimer); clearTimeout(showTimer); clearInterval(everyTimer); clearTimeout(endTimer); clearTimeout(moodTimer);
        window.removeEventListener('resize', resize);
        decos.forEach(function(d) { d.remove(); });
        decos = []; top = left = null;
        clearTimeout(sparkleTimer); clearTimeout(labelTimer);
        santaTimers.forEach(clearTimeout); santaTimers = []; santas = []; gifts = []; trail = []; curLvl = 0;
        if (labelEl) { labelEl.remove(); labelEl = null; }
        if (meter) { meter.remove(); meter = null; }
        front.remove(); back.remove(); styleEl.remove();
        document.body.classList.remove('xmas');
        flakes = []; surfaces = [];
        console.log('[Jul] off');
    }
    function check() { if (wanted()) start(); else stop(); }

    if (window.InfoKeys) InfoKeys.add(['j', 'J'], 'J', 'Jul: neste effekt (vær og vind, så Show)');
    document.addEventListener('keydown', function(e) {
        if (e.key === 'j' || e.key === 'J') nextEffect();
    });
    window.addEventListener('load', check);
    setInterval(check, 60 * 60 * 1000);                  // switches itself on 1 Dec and off after 6 Jan

    window.Christmas = { show: show, start: start, stop: stop, CFG: CFG };
})();
