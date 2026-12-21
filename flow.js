/* ---------------------------------------------------------------
   Hero simulation: cold water flowing past a heated cylinder.
   Potential flow around a cylinder plus a street of shed
   Lamb-Oseen vortices. Dye particles are released upstream; any
   particle that passes close to the hot cylinder heats up, then
   slowly cools as it travels downstream. Colour = temperature.
   --------------------------------------------------------------- */
(function () {
    var canvas = document.getElementById('flow');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var hero = canvas.parentElement;
    var toggle = document.querySelector('.flow-toggle');
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var BG = [11, 31, 58];            // deep water, matches --deep in CSS
    // cold → hot colour ramp (also used in the legend in CSS)
    var STOPS = [
        [0.00, [63, 125, 255]],
        [0.30, [46, 200, 214]],
        [0.55, [247, 201, 72]],
        [0.78, [255, 122, 61]],
        [1.00, [255, 61, 127]]
    ];
    var LUT = [];
    (function () {
        for (var i = 0; i <= 100; i++) {
            var t = i / 100, k = 0;
            while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
            var a = STOPS[k], b = STOPS[k + 1];
            var f = (t - a[0]) / (b[0] - a[0]);
            var al = (0.38 + 0.62 * Math.min(1, t * 2.2)).toFixed(2);
            LUT.push('rgba(' +
                Math.round(a[1][0] + (b[1][0] - a[1][0]) * f) + ',' +
                Math.round(a[1][1] + (b[1][1] - a[1][1]) * f) + ',' +
                Math.round(a[1][2] + (b[1][2] - a[1][2]) * f) + ',' + al + ')');
        }
    })();

    var W, H, dpr, cx, cy, R, U, seeds, vort, shedTimer, shedSign, emitTimer;
    var MAX = 6000;
    var px = new Float32Array(MAX), py = new Float32Array(MAX), pt = new Float32Array(MAX);
    var alive = new Uint8Array(MAX), n = 0;
    var running = true, visible = true;
    var DT = 1 / 60;

    function setup() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = hero.clientWidth;
        H = hero.clientHeight;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        var narrow = W < 760;
        cx = narrow ? W * 0.30 : W * 0.60;
        cy = narrow ? H * 0.70 : H * 0.52;
        R = Math.max(16, Math.min(W, H) * (narrow ? 0.07 : 0.06));
        U = Math.max(70, W / 8);

        // seed rake at the left edge, denser near the cylinder's centreline
        seeds = [];
        var count = narrow ? 30 : 40;
        for (var i = 0; i < count; i++) {
            var s = (i + 0.5) / count * 2 - 1;
            var y = cy + Math.sign(s) * Math.pow(Math.abs(s), 2.1) * H * 0.7;
            if (y > -10 && y < H + 10) seeds.push(y);
        }
        vort = [];
        shedTimer = 0;
        shedSign = 1;
        emitTimer = 0;
        alive.fill(0);
        n = 0;
        ctx.fillStyle = 'rgb(' + BG.join(',') + ')';
        ctx.fillRect(0, 0, W, H);
        // let the wake develop before anyone sees it
        for (var k = 0; k < 420; k++) step(k > 300);
        drawCylinder();
    }

    function vel(x, y, out) {
        var dx = x - cx, dy = y - cy;
        var r2 = dx * dx + dy * dy;
        if (r2 < R * R) { out[0] = 0; out[1] = 0; return; }
        var R2 = R * R, r4 = r2 * r2;
        var u = U * (1 - R2 * (dx * dx - dy * dy) / r4);
        var v = -U * 2 * R2 * dx * dy / r4;
        for (var i = 0; i < vort.length; i++) {
            var w = vort[i];
            var rx = x - w.x, ry = y - w.y;
            var rr = rx * rx + ry * ry + 1e-3;
            var f = w.g / (2 * Math.PI * rr) * (1 - Math.exp(-rr / (w.rc * w.rc)));
            u += -f * ry;
            v += f * rx;
        }
        out[0] = u; out[1] = v;
    }

    var k1 = [0, 0], k2 = [0, 0];

    function step(draw) {
        // shed a vortex every half period (Strouhal ≈ 0.2)
        var period = (2 * R) / (0.2 * U);
        shedTimer += DT;
        if (shedTimer > period / 2) {
            shedTimer -= period / 2;
            vort.push({
                x: cx + 1.45 * R,
                y: cy + shedSign * 0.5 * R,
                g: -shedSign * 4.2 * U * R,
                rc: 0.5 * R,
                side: shedSign
            });
            shedSign = -shedSign;
        }
        for (var i = vort.length - 1; i >= 0; i--) {
            var w = vort[i];
            w.x += 0.82 * U * DT;
            w.y += w.side * 0.012 * U * DT;
            w.rc += 0.03 * R * DT * 4;
            w.g *= 0.9985;
            if (w.x > W + 4 * R) vort.splice(i, 1);
        }

        // release dye
        emitTimer += DT;
        if (emitTimer > 0.09) {
            emitTimer = 0;
            for (var s = 0; s < seeds.length; s++) {
                var slot = -1;
                for (var t = 0; t < MAX; t++) { var j = (n + t) % MAX; if (!alive[j]) { slot = j; break; } }
                if (slot < 0) break;
                n = slot + 1;
                px[slot] = -2; py[slot] = seeds[s] + (Math.random() - 0.5) * 2; pt[slot] = 0; alive[slot] = 1;
            }
        }

        if (draw) {
            // fading trails
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = 'rgba(' + BG.join(',') + ',0.075)';
            ctx.fillRect(0, 0, W, H);
            ctx.lineWidth = 1.7;
            ctx.lineCap = 'round';
        }

        var heatR2 = (1.5 * R) * (1.5 * R);
        var lastColor = -1;
        for (var p = 0; p < MAX; p++) {
            if (!alive[p]) continue;
            var x = px[p], y = py[p];
            vel(x, y, k1);
            vel(x + k1[0] * DT * 0.5, y + k1[1] * DT * 0.5, k2);
            var nx = x + k2[0] * DT, ny = y + k2[1] * DT;
            var dx = nx - cx, dy = ny - cy, d2 = dx * dx + dy * dy;
            if (d2 < R * R * 0.98 || nx > W + 10 || ny < -40 || ny > H + 40) { alive[p] = 0; continue; }
            // heating near the wall, slow cooling elsewhere
            var T = pt[p];
            if (d2 < heatR2) T += (1 - T) * 9 * DT;
            else T -= T * 0.12 * DT;
            pt[p] = T;
            if (draw) {
                var c = Math.min(100, Math.max(0, Math.round(T * 100)));
                if (c !== lastColor) {
                    if (lastColor !== -1) ctx.stroke();
                    ctx.strokeStyle = LUT[c];
                    ctx.beginPath();
                    lastColor = c;
                }
                ctx.moveTo(x, y);
                ctx.lineTo(nx, ny);
            }
            px[p] = nx; py[p] = ny;
        }
        if (draw && lastColor !== -1) ctx.stroke();
    }

    function drawCylinder() {
        ctx.globalCompositeOperation = 'source-over';
        var g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.5);
        g.addColorStop(0, 'rgba(255,140,60,0.28)');
        g.addColorStop(1, 'rgba(255,140,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy, R * 1.5, 0, Math.PI * 2); ctx.fill();
        var b = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
        b.addColorStop(0, '#ffd27a');
        b.addColorStop(0.6, '#ff7a3d');
        b.addColorStop(1, '#e0344f');
        ctx.fillStyle = b;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }

    function frame() {
        if (running && visible) {
            step(true);
            drawCylinder();
        }
        requestAnimationFrame(frame);
    }

    function setRunning(on) {
        running = on;
        if (toggle) {
            toggle.setAttribute('aria-pressed', on ? 'false' : 'true');
            toggle.textContent = on ? 'Pause the flow' : 'Play the flow';
        }
    }

    if (toggle) toggle.addEventListener('click', function () { setRunning(!running); });

    if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(hero);
    }

    var rt;
    window.addEventListener('resize', function () {
        clearTimeout(rt);
        rt = setTimeout(function () {
            if (Math.abs(hero.clientWidth - W) > 40 || Math.abs(hero.clientHeight - H) > 120) setup();
        }, 200);
    });

    // exposed for testing: step the clock without the browser's frame timer
    window.__flowStep = function (k) { for (var i = 0; i < k; i++) { step(true); } drawCylinder(); };

    setup();
    setRunning(!reduce);
    requestAnimationFrame(frame);
})();
