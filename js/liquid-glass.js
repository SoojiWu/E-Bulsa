/*!
 * E-Bulsa — Apple Liquid Glass Edge-Only Meniscus Refraction & Fluid Wave Engine
 * • True Rounded-Box SDF Snell's-Law Edge Bevel Map (0 warp in center, strong warp on container rims)
 * • Right-Seam Edge Meniscus on .sidebar; Full Perimeter Rounded-Edge Meniscus on Glass Containers
 * • Explicitly excludes .ebulsa-card / .wallet-stack-card physical & virtual debit cards
 */
(() => {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    let uid = 0;
    let svgHost = null;
    let svgDefs = null;
    const mapCache = new Map();
    const instances = new Map();

    const supportsSvgBackdrop = (() => {
        try {
            const ua = navigator.userAgent || '';
            const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua);
            const isFirefox = /Firefox/.test(ua);
            if (isSafari || isFirefox) return false;
            if (typeof CSS === 'undefined' || !CSS.supports('backdrop-filter', 'url(#lg-test)')) {
                return false;
            }
            const c = document.createElement('canvas');
            c.width = c.height = 4;
            const ctx = c.getContext('2d');
            if (!ctx) return false;
            ctx.getImageData(0, 0, 1, 1);
            return true;
        } catch (_) {
            return false;
        }
    })();

    /* ==================== 1. LIVE 60FPS CARD-PALETTE MOVING WAVE CANVAS ==================== */
    function initMovingCardWaveBackdrop() {
        const stage = document.querySelector('.liquid-bg-stage');
        if (!stage) return;

        const canvas = document.createElement('canvas');
        canvas.className = 'liquid-wave-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        stage.prepend(canvas);

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;

        let width = 0;
        let height = 0;
        let rafId = 0;
        const startTime = performance.now();

        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
            width = Math.max(320, Math.round(window.innerWidth * dpr));
            height = Math.max(320, Math.round(window.innerHeight * dpr));
            canvas.width = width;
            canvas.height = height;
        }

        function drawSilkWave(t, cfg) {
            const steps = 44;
            const stepX = width / steps;
            ctx.beginPath();

            for (let i = 0; i <= steps; i++) {
                const x = i * stepX;
                const nx = i / steps;
                const y =
                    height * cfg.baseY +
                    Math.sin(nx * cfg.freq1 + t * cfg.speed1 + cfg.phase) * (height * cfg.amp1) +
                    Math.cos(nx * cfg.freq2 - t * cfg.speed2 + cfg.phase * 0.7) * (height * cfg.amp2) +
                    Math.sin(nx * 6.2 + t * (cfg.speed1 * 0.65)) * (height * 0.018);

                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }

            if (cfg.fillTop) {
                ctx.lineTo(width, 0);
                ctx.lineTo(0, 0);
            } else {
                ctx.lineTo(width, height);
                ctx.lineTo(0, height);
            }
            ctx.closePath();

            const grad = ctx.createLinearGradient(0, height * cfg.gradY0, width, height * cfg.gradY1);
            grad.addColorStop(0, cfg.c0);
            grad.addColorStop(0.5, cfg.c1);
            grad.addColorStop(1, cfg.c2);
            ctx.fillStyle = grad;
            ctx.fill();

            // Luminous specular ribbon + crisp crest so container edges visibly bend & hook the wave!
            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
                const x = i * stepX;
                const nx = i / steps;
                const y =
                    height * cfg.baseY +
                    Math.sin(nx * cfg.freq1 + t * cfg.speed1 + cfg.phase) * (height * cfg.amp1) +
                    Math.cos(nx * cfg.freq2 - t * cfg.speed2 + cfg.phase * 0.7) * (height * cfg.amp2) +
                    Math.sin(nx * 6.2 + t * (cfg.speed1 * 0.65)) * (height * 0.018);

                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            const strokeGrad = ctx.createLinearGradient(0, 0, width, 0);
            strokeGrad.addColorStop(0, cfg.crest0);
            strokeGrad.addColorStop(0.5, cfg.crest1);
            strokeGrad.addColorStop(1, cfg.crest2);

            ctx.save();
            ctx.strokeStyle = strokeGrad;
            ctx.lineWidth = cfg.crestWidth * 4.2;
            ctx.globalAlpha = 0.24;
            ctx.stroke();
            ctx.restore();

            ctx.strokeStyle = strokeGrad;
            ctx.lineWidth = cfg.crestWidth;
            ctx.stroke();
        }

        function renderFrame(now) {
            const t = (now - startTime) * 0.001;

            // 1. Deep Obsidian-Midnight Sapphire Base
            const baseGrad = ctx.createLinearGradient(0, 0, width, height);
            baseGrad.addColorStop(0, '#010410');
            baseGrad.addColorStop(0.40, '#030B26');
            baseGrad.addColorStop(0.75, '#071B52');
            baseGrad.addColorStop(1, '#020618');
            ctx.fillStyle = baseGrad;
            ctx.fillRect(0, 0, width, height);

            // 2. Orbiting Sapphire & Cyan Corner Blooms
            const cx1 = width * (0.80 + Math.sin(t * 0.34) * 0.08);
            const cy1 = height * (0.22 + Math.cos(t * 0.28) * 0.08);
            const r1 = Math.max(width, height) * 0.48;
            const g1 = ctx.createRadialGradient(cx1, cy1, 0, cx1, cy1, r1);
            g1.addColorStop(0, 'rgba(28, 162, 255, 0.24)');
            g1.addColorStop(0.45, 'rgba(11, 54, 156, 0.14)');
            g1.addColorStop(1, 'rgba(2, 6, 22, 0)');
            ctx.fillStyle = g1;
            ctx.fillRect(0, 0, width, height);

            const cx2 = width * (0.18 + Math.cos(t * 0.29) * 0.08);
            const cy2 = height * (0.76 + Math.sin(t * 0.36) * 0.08);
            const r2 = Math.max(width, height) * 0.46;
            const g2 = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, r2);
            g2.addColorStop(0, 'rgba(16, 98, 236, 0.22)');
            g2.addColorStop(0.50, 'rgba(6, 28, 90, 0.12)');
            g2.addColorStop(1, 'rgba(2, 6, 22, 0)');
            ctx.fillStyle = g2;
            ctx.fillRect(0, 0, width, height);

            // 3. Drifting Diagonal Sapphire Light Bands
            ctx.save();
            ctx.translate(width * 0.5, height * 0.5);
            ctx.rotate(-0.68);
            const diagSpan = Math.hypot(width, height);
            for (let b = 0; b < 3; b++) {
                const drift = Math.sin(t * (0.26 + b * 0.07) + b * 2.1) * (diagSpan * 0.18);
                const bx = (b - 1) * (diagSpan * 0.28) + drift;
                const bw = diagSpan * (0.11 + b * 0.025);
                const beamGrad = ctx.createLinearGradient(bx - bw * 0.5, 0, bx + bw * 0.5, 0);
                beamGrad.addColorStop(0, 'rgba(12, 72, 204, 0)');
                beamGrad.addColorStop(0.5, b === 1 ? 'rgba(48, 188, 255, 0.16)' : 'rgba(16, 88, 232, 0.15)');
                beamGrad.addColorStop(1, 'rgba(12, 72, 204, 0)');
                ctx.fillStyle = beamGrad;
                ctx.fillRect(bx - bw * 0.5, -diagSpan, bw, diagSpan * 2);
            }
            ctx.restore();

            // 4. Moving Silk Waves with Crisp Cyan Refractive Crests
            drawSilkWave(t, {
                baseY: 0.28, amp1: 0.085, amp2: 0.045, freq1: 3.4, freq2: 2.1,
                speed1: 0.58, speed2: 0.42, phase: 0.4, fillTop: true,
                gradY0: 0, gradY1: 0.48,
                c0: 'rgba(8, 42, 128, 0.32)', c1: 'rgba(16, 102, 238, 0.22)', c2: 'rgba(40, 196, 255, 0.14)',
                crest0: 'rgba(64, 196, 255, 0.28)', crest1: 'rgba(148, 240, 255, 0.72)', crest2: 'rgba(48, 184, 255, 0.30)',
                crestWidth: 2.0
            });

            drawSilkWave(t, {
                baseY: 0.54, amp1: 0.095, amp2: 0.052, freq1: 2.9, freq2: 4.1,
                speed1: -0.48, speed2: 0.36, phase: 2.2, fillTop: false,
                gradY0: 0.35, gradY1: 0.95,
                c0: 'rgba(4, 20, 72, 0.48)', c1: 'rgba(12, 72, 196, 0.26)', c2: 'rgba(32, 174, 255, 0.18)',
                crest0: 'rgba(56, 184, 255, 0.28)', crest1: 'rgba(168, 246, 255, 0.78)', crest2: 'rgba(84, 214, 255, 0.34)',
                crestWidth: 2.2
            });

            drawSilkWave(t, {
                baseY: 0.74, amp1: 0.072, amp2: 0.042, freq1: 3.8, freq2: 2.6,
                speed1: 0.64, speed2: 0.50, phase: 4.1, fillTop: false,
                gradY0: 0.58, gradY1: 1.0,
                c0: 'rgba(10, 56, 162, 0.22)', c1: 'rgba(26, 148, 255, 0.18)', c2: 'rgba(2, 9, 32, 0.58)',
                crest0: 'rgba(52, 178, 255, 0.24)', crest1: 'rgba(136, 236, 255, 0.64)', crest2: 'rgba(64, 196, 255, 0.26)',
                crestWidth: 1.8
            });

            // 5. Subtle Drifting Emblem Rings
            ctx.strokeStyle = 'rgba(112, 218, 255, 0.20)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(
                width * (0.78 + Math.cos(t * 0.24) * 0.04),
                height * (0.30 + Math.sin(t * 0.30) * 0.04),
                Math.min(width, height) * 0.24,
                0,
                Math.PI * 2
            );
            ctx.stroke();

            ctx.strokeStyle = 'rgba(72, 184, 255, 0.16)';
            ctx.beginPath();
            ctx.arc(
                width * (0.28 + Math.sin(t * 0.22) * 0.04),
                height * (0.64 + Math.cos(t * 0.27) * 0.04),
                Math.min(width, height) * 0.28,
                0,
                Math.PI * 2
            );
            ctx.stroke();

            rafId = window.requestAnimationFrame(renderFrame);
        }

        resize();
        window.addEventListener('resize', resize, { passive: true });

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (rafId) {
                    window.cancelAnimationFrame(rafId);
                    rafId = 0;
                }
            } else if (!rafId) {
                rafId = window.requestAnimationFrame(renderFrame);
            }
        });

        rafId = window.requestAnimationFrame(renderFrame);
    }

    /* ==================== 2. APPLE EDGE-ONLY SNELL'S LAW MENISCUS ENGINE ==================== */
    function ensureSvgDefs() {
        if (svgDefs && document.body.contains(svgHost)) return svgDefs;
        svgHost = document.createElementNS(SVG_NS, 'svg');
        svgHost.setAttribute('width', '0');
        svgHost.setAttribute('height', '0');
        svgHost.setAttribute('aria-hidden', 'true');
        svgHost.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;pointer-events:none;z-index:-1;';
        svgDefs = document.createElementNS(SVG_NS, 'defs');
        svgHost.appendChild(svgDefs);
        document.body.appendChild(svgHost);
        return svgDefs;
    }

    /**
     * Generates an exact Rounded-Rectangle SDF Snell's-Law Meniscus Displacement Map:
     *  - Center plate (distFromEdge >= bezelPx): EXACT neutral rgb(128, 128, 128) -> 0 warp!
     *  - Outer curved rim (0 <= distFromEdge < bezelPx): smooth convex glass bevel that
     *    pulls & bends background features along the curved edge just like Apple Liquid Glass.
     *  - For mode === 'right-edge' (.sidebar), warps ONLY along the exposed right vertical seam.
     */
    function getEdgeMeniscusMap(w, h, radius, bezelPx, mode) {
        const maxDim = Math.max(w, h, 1);
        const s = Math.min(1, 440 / maxDim);
        const cw = Math.max(24, Math.round(w * s));
        const ch = Math.max(24, Math.round(h * s));
        const cr = Math.max(2, Math.min(radius * s, cw * 0.5, ch * 0.5));
        const cb = Math.max(4, Math.min(bezelPx * s, (mode === 'right-edge' ? cw : Math.min(cw, ch)) * 0.48));
        const key = `${mode}_${cw}x${ch}_r${Math.round(cr)}_b${Math.round(cb)}`;

        const cached = mapCache.get(key);
        if (cached) return cached;

        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = cw;
        rawCanvas.height = ch;
        const rawCtx = rawCanvas.getContext('2d');
        const img = rawCtx.createImageData(cw, ch);
        const data = img.data;

        const hx = cw * 0.5;
        const hy = ch * 0.5;
        const ix0 = hx - cr;
        const iy0 = hy - cr;

        for (let iy = 0; iy < ch; iy++) {
            const py = iy + 0.5;
            const dy = py - hy;
            const ay = Math.abs(dy);
            const qy = ay - iy0;
            const sy = dy < 0 ? -1 : 1;

            for (let ix = 0; ix < cw; ix++) {
                const idx = (iy * cw + ix) * 4;
                const px = ix + 0.5;

                let dist = 0;
                let nx = 0;
                let ny = 0;

                if (mode === 'right-edge') {
                    // Sidebar: only warp along the right vertical glass seam!
                    dist = cw - px;
                    nx = 1;
                    ny = 0;
                } else {
                    const dx = px - hx;
                    const ax = Math.abs(dx);
                    const qx = ax - ix0;
                    const sx = dx < 0 ? -1 : 1;

                    const outX = qx > 0 ? qx : 0;
                    const outY = qy > 0 ? qy : 0;
                    const outLen = Math.hypot(outX, outY);
                    const insideMax = qx > qy ? qx : qy;
                    const sdf = outLen + (insideMax < 0 ? insideMax : 0) - cr;
                    dist = -sdf;

                    if (dist < cb && dist >= -1.5) {
                        if (outLen > 1e-4) {
                            nx = (outX / outLen) * sx;
                            ny = (outY / outLen) * sy;
                        } else {
                            // Smooth corner-to-side normal blend so straight edges have 0 crease
                            const gap = Math.abs(qx - qy);
                            if (gap < 2.5) {
                                const wx = qx >= qy ? 0.5 + (gap / 5) : 0.5 - (gap / 5);
                                const wy = 1 - wx;
                                const inv = 1 / Math.hypot(wx, wy);
                                nx = wx * inv * sx;
                                ny = wy * inv * sy;
                            } else if (qx > qy) {
                                nx = sx;
                                ny = 0;
                            } else {
                                nx = 0;
                                ny = sy;
                            }
                        }
                    }
                }

                if (dist >= cb || dist < -1.5) {
                    // 100% FLAT UNWARPED INTERIOR
                    data[idx] = 128;
                    data[idx + 1] = 128;
                    data[idx + 2] = 128;
                    data[idx + 3] = 255;
                } else {
                    // Apple convex meniscus lens curve: 0 & flat slope at inner seam, steep hook at outer rim
                    const clampedDist = dist < 0 ? 0 : dist;
                    const u = 1 - clampedDist / cb; // 0 inside -> 1 at container edge
                    const lensCurve = Math.pow(u, 2.05) * (0.35 + 0.65 * Math.sin(u * Math.PI * 0.5));

                    // Pull interior pixels outward onto the curved bevel (-normal) like a convex droplet rim
                    const rVal = Math.round(128 - nx * lensCurve * 127);
                    const gVal = Math.round(128 - ny * lensCurve * 127);

                    data[idx] = rVal < 0 ? 0 : (rVal > 255 ? 255 : rVal);
                    data[idx + 1] = gVal < 0 ? 0 : (gVal > 255 ? 255 : gVal);
                    data[idx + 2] = 128;
                    data[idx + 3] = 255;
                }
            }
        }

        rawCtx.putImageData(img, 0, 0);

        // Smooth 2.2px optical feather pass so the inner bevel transition has zero visible ring seam
        const outCanvas = document.createElement('canvas');
        outCanvas.width = cw;
        outCanvas.height = ch;
        const outCtx = outCanvas.getContext('2d');
        outCtx.fillStyle = 'rgb(128,128,128)';
        outCtx.fillRect(0, 0, cw, ch);
        outCtx.filter = 'blur(2.2px)';
        outCtx.drawImage(rawCanvas, 0, 0);
        outCtx.filter = 'none';

        const uri = outCanvas.toDataURL();
        if (mapCache.size > 72) {
            const oldest = mapCache.keys().next().value;
            mapCache.delete(oldest);
        }
        mapCache.set(key, uri);
        return uri;
    }

    function createRefractionFilter(id, scales) {
        const filter = document.createElementNS(SVG_NS, 'filter');
        filter.setAttribute('id', id);
        filter.setAttribute('x', '0%');
        filter.setAttribute('y', '0%');
        filter.setAttribute('width', '100%');
        filter.setAttribute('height', '100%');
        filter.setAttribute('color-interpolation-filters', 'sRGB');

        const feImage = document.createElementNS(SVG_NS, 'feImage');
        feImage.setAttribute('x', '0');
        feImage.setAttribute('y', '0');
        feImage.setAttribute('result', 'map');
        feImage.setAttribute('preserveAspectRatio', 'none');
        filter.appendChild(feImage);

        // 3-channel RGB prism refraction (separates colors ONLY on the warped edge where map != 128)
        const channelMatrices = [
            '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
            '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
            '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
        ];

        for (let i = 0; i < 3; i++) {
            const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
            disp.setAttribute('in', 'SourceGraphic');
            disp.setAttribute('in2', 'map');
            disp.setAttribute('scale', String(scales[i]));
            disp.setAttribute('xChannelSelector', 'R');
            disp.setAttribute('yChannelSelector', 'G');
            disp.setAttribute('result', `d${i}`);
            filter.appendChild(disp);

            const cm = document.createElementNS(SVG_NS, 'feColorMatrix');
            cm.setAttribute('in', `d${i}`);
            cm.setAttribute('type', 'matrix');
            cm.setAttribute('values', channelMatrices[i]);
            cm.setAttribute('result', `c${i}`);
            filter.appendChild(cm);
        }

        const blendRG = document.createElementNS(SVG_NS, 'feBlend');
        blendRG.setAttribute('in', 'c0');
        blendRG.setAttribute('in2', 'c1');
        blendRG.setAttribute('mode', 'screen');
        blendRG.setAttribute('result', 'rg');
        filter.appendChild(blendRG);

        const blendRGB = document.createElementNS(SVG_NS, 'feBlend');
        blendRGB.setAttribute('in', 'rg');
        blendRGB.setAttribute('in2', 'c2');
        blendRGB.setAttribute('mode', 'screen');
        filter.appendChild(blendRGB);

        ensureSvgDefs().appendChild(filter);
        return { filter, feImage };
    }

    function readCornerRadius(el, w, h) {
        const raw = getComputedStyle(el).borderTopLeftRadius || '20px';
        const val = parseFloat(raw) || 0;
        if (raw.trim().endsWith('%')) {
            return (val / 100) * Math.min(w, h);
        }
        return Math.min(val, Math.min(w, h) * 0.5);
    }

    /*
     * Edge-Only Apple Liquid Glass Presets:
     *  - scale   : Peak rim warp strength in px (0 in center, strong lens curve on container edge)
     *  - bezelPx : Physical width of the curved outer rim in CSS px
     *  - blur    : Very light optical polish (1.2px–2.2px) so background stays clear in center & warps crisply at edges
     */
    const PRESETS = {
        pill:  { scale: 58, chroma: 5.0, bezelPx: 16, mode: 'rounded',    blur: 1.2, saturate: 1.70, brightness: 1.04, fallbackBlur: 10 },
        card:  { scale: 84, chroma: 6.5, bezelPx: 28, mode: 'rounded',    blur: 1.5, saturate: 1.78, brightness: 1.04, fallbackBlur: 14 },
        sheet: { scale: 88, chroma: 7.0, bezelPx: 32, mode: 'rounded',    blur: 1.8, saturate: 1.78, brightness: 1.03, fallbackBlur: 16 },
        rail:  { scale: 76, chroma: 6.0, bezelPx: 30, mode: 'right-edge', blur: 2.0, saturate: 1.78, brightness: 1.03, fallbackBlur: 16 }
    };

    // Container-only targets (explicitly excludes .ebulsa-card / .wallet-stack-card debit cards & solid .btn-primary)
    const TARGET_GROUPS = [
        { selector: '.sidebar', preset: 'rail' },
        { selector: '.nav-item.active, .privacy-toggle, .topbar > .topbar-right .icon-btn, .topbar > .topbar-left .icon-btn, .balance-flow-pill, .btn-secondary, .tabs-bar, .card-switcher-bar, .ebulsa-toast', preset: 'pill' },
        { selector: '.sub-card, .promo-banner, .notif-sheet', preset: 'card' },
        { selector: '.surface-sheet, .bottom-sheet', preset: 'sheet' }
    ];

    function isExcludedCard(el) {
        if (!el || !el.classList) return true;
        if (
            el.classList.contains('ebulsa-card') ||
            el.classList.contains('wallet-stack-card') ||
            el.classList.contains('wallet-stack') ||
            (el.closest && el.closest('.ebulsa-card'))
        ) {
            return true;
        }
        return false;
    }

    function attachGlassElement(el, presetName) {
        if (isExcludedCard(el)) return null;
        if (instances.has(el)) return instances.get(el);
        const o = PRESETS[presetName] || PRESETS.card;

        if (!supportsSvgBackdrop) {
            const frosted = `blur(${o.fallbackBlur}px) saturate(${o.saturate}) brightness(${o.brightness})`;
            el.style.webkitBackdropFilter = frosted;
            el.style.backdropFilter = frosted;
            el.classList.add('lg-ready');
            const fallbackHandle = { refresh() {} };
            instances.set(el, fallbackHandle);
            return fallbackHandle;
        }

        const id = `eb-lg-${++uid}`;
        const scales = [o.scale, o.scale + o.chroma, o.scale + o.chroma * 2];
        const parts = createRefractionFilter(id, scales);
        let applied = false;

        function refresh() {
            const w = el.offsetWidth;
            const h = el.offsetHeight;
            if (!w || !h) return;

            const radius = o.mode === 'right-edge' ? 0 : readCornerRadius(el, w, h);
            const uri = getEdgeMeniscusMap(w, h, radius, o.bezelPx, o.mode);
            parts.feImage.setAttribute('href', uri);
            parts.feImage.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', uri);
            parts.feImage.setAttribute('width', String(w));
            parts.feImage.setAttribute('height', String(h));

            if (!applied) {
                // IMPORTANT: In Chromium, style.webkitBackdropFilter aliases style.backdropFilter!
                // Never overwrite style.backdropFilter after setting the SVG url(#id) filter chain.
                const chain = `url(#${id}) blur(${o.blur}px) saturate(${o.saturate}) brightness(${o.brightness})`;
                el.style.backdropFilter = chain;
                el.classList.add('lg-ready');
                applied = true;
            }
        }

        refresh();

        if ('ResizeObserver' in window) {
            let resizeTimer = 0;
            const ro = new ResizeObserver(() => {
                window.clearTimeout(resizeTimer);
                resizeTimer = window.setTimeout(refresh, 80);
            });
            ro.observe(el);
        }

        const handle = { refresh };
        instances.set(el, handle);
        return handle;
    }

    function enableAllGlass() {
        TARGET_GROUPS.forEach(({ selector, preset }) => {
            document.querySelectorAll(selector).forEach((el) => {
                const inst = attachGlassElement(el, preset);
                if (inst) inst.refresh();
            });
        });
    }

    function initSpecularPointerTracking() {
        const SPECULAR_SELECTOR =
            '.sub-card, .promo-banner, .surface-sheet, .bottom-sheet, .btn-secondary, .privacy-toggle, .nav-item, .sidebar-user';

        let activeSurface = null;
        let pointerRaf = 0;
        let lastEvent = null;

        function applyPointerGleam() {
            pointerRaf = 0;
            if (!lastEvent || !activeSurface) return;
            const rect = activeSurface.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const x = lastEvent.clientX - rect.left;
            const y = lastEvent.clientY - rect.top;
            activeSurface.style.setProperty('--lg-x', `${x.toFixed(1)}px`);
            activeSurface.style.setProperty('--lg-y', `${y.toFixed(1)}px`);
        }

        document.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'touch') return;
            const surface = e.target.closest ? e.target.closest(SPECULAR_SELECTOR) : null;

            if (surface !== activeSurface) {
                if (activeSurface) activeSurface.classList.remove('lg-hovered');
                activeSurface = surface;
                if (activeSurface) activeSurface.classList.add('lg-hovered');
            }

            if (activeSurface) {
                lastEvent = e;
                if (!pointerRaf) {
                    pointerRaf = window.requestAnimationFrame(applyPointerGleam);
                }
            }
        }, { passive: true });

        document.addEventListener('pointerleave', () => {
            if (activeSurface) {
                activeSurface.classList.remove('lg-hovered');
                activeSurface = null;
            }
        }, { passive: true });
    }

    function init() {
        initMovingCardWaveBackdrop();
        initSpecularPointerTracking();
        window.requestAnimationFrame(enableAllGlass);

        document.querySelectorAll('input[name="payments-tab"], #notif-toggle, #mobile-nav-toggle').forEach((ctrl) => {
            ctrl.addEventListener('change', () => window.requestAnimationFrame(enableAllGlass));
        });

        document.querySelectorAll('[data-select-card]').forEach((btn) => {
            btn.addEventListener('click', () => window.requestAnimationFrame(enableAllGlass));
        });

        if ('MutationObserver' in window && document.body) {
            const mo = new MutationObserver((mutations) => {
                for (const m of mutations) {
                    for (const node of m.addedNodes) {
                        if (node.nodeType === 1 && node.classList && node.classList.contains('ebulsa-toast')) {
                            window.requestAnimationFrame(() => attachGlassElement(node, 'pill'));
                        }
                    }
                }
            });
            mo.observe(document.body, { childList: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
