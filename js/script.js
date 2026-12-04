/* ==========================================================================
   E-Bulsa — C² Analytical SmoothDamp Hover-Fan & 3D Wallet Stack Engine
   • Frame-rate invariant Padé critically-damped springs (zero overshoot/jitter)
   • Cascaded S-curve hover envelope (zero frame-1 jerk on hover in/out)
   • Card-accurate hit bounds with hysteresis (empty stage padding never misfires)
   • Left-pinned upward right-fan + Zero-overlap 3D click-to-focus shuffle
   ========================================================================== */

(() => {
    'use strict';

    // Keep interactive wallet animations active even when Windows "Animation effects" OS toggle is off
    const isReduced = () => false;

    const STORAGE_KEYS = {
        lightMode: 'ebulsa_light_surface',
        privacy: 'ebulsa_hide_balances',
        activeCard: 'ebulsa_active_card',
        splashSeen: 'ebulsa_splash_seen'
    };

    const formatPHP = (num, decimals = 0) => {
        const safe = Number.isFinite(num) ? num : 0;
        return '\u20B1' + safe.toLocaleString('en-PH', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });
    };

    const lerp = (a, b, t) => a + (b - a) * t;
    const sCurve = (t) => {
        const c = Math.max(0, Math.min(1, t));
        return c * c * (3 - 2 * c);
    };
    const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
    const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    /**
     * Exact analytical critically-damped spring (Padé approximant).
     * Unconditionally stable across 30Hz–240Hz with zero overshoot.
     */
    function smoothDamp(current, target, velocity, smoothTime, dt) {
        const st = Math.max(0.0001, smoothTime);
        const omega = 2 / st;
        const x = omega * dt;
        const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const change = current - target;
        const temp = (velocity + omega * change) * dt;
        const nextVel = (velocity - omega * temp) * exp;
        const nextPos = target + (change + temp) * exp;
        return [nextPos, nextVel];
    }

    /* ==================== 1. SPLASH & PERSISTENT PREFERENCES ==================== */
    function initSplashAndState() {
        const splash = document.querySelector('.ebulsa-splash');
        if (splash) {
            try {
                if (sessionStorage.getItem(STORAGE_KEYS.splashSeen) === '1' || isReduced()) {
                    splash.style.display = 'none';
                } else {
                    sessionStorage.setItem(STORAGE_KEYS.splashSeen, '1');
                    window.setTimeout(() => {
                        splash.style.display = 'none';
                    }, 1080);
                }
            } catch (_) {
                window.setTimeout(() => {
                    splash.style.display = 'none';
                }, 1080);
            }
        }

        const themeToggle = document.getElementById('theme-toggle');
        const privacyToggle = document.getElementById('privacy-balance-toggle');

        try {
            if (themeToggle) {
                themeToggle.checked = localStorage.getItem(STORAGE_KEYS.lightMode) === '1';
                themeToggle.addEventListener('change', () => {
                    try {
                        localStorage.setItem(STORAGE_KEYS.lightMode, themeToggle.checked ? '1' : '0');
                    } catch (_) { /* ignore */ }
                });
            }

            if (privacyToggle) {
                privacyToggle.checked = localStorage.getItem(STORAGE_KEYS.privacy) === '1';
                privacyToggle.addEventListener('change', () => {
                    try {
                        localStorage.setItem(STORAGE_KEYS.privacy, privacyToggle.checked ? '1' : '0');
                    } catch (_) { /* ignore */ }
                });
            }
        } catch (_) {
            /* Storage unavailable */
        }
    }

    /* ==================== 2. FLOATING TOAST FEEDBACK ==================== */
    let toastEl = null;
    let toastTimer = 0;

    function showToast(message) {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 'ebulsa-toast';
            toastEl.setAttribute('role', 'status');
            toastEl.setAttribute('aria-live', 'polite');
            toastEl.innerHTML = '<span class="ebulsa-toast-dot" aria-hidden="true"></span><span class="ebulsa-toast-text"></span>';
            document.body.appendChild(toastEl);
        }

        const textNode = toastEl.querySelector('.ebulsa-toast-text');
        if (textNode) {
            textNode.textContent = message;
        }

        window.clearTimeout(toastTimer);
        toastEl.classList.add('is-visible');
        toastTimer = window.setTimeout(() => {
            toastEl.classList.remove('is-visible');
        }, 2500);
    }

    /* ==================== 3. C² SMOOTH HOVER-FAN & 3D WALLET STACK ==================== */
    function initWalletStacks() {
        const stacks = document.querySelectorAll('[data-wallet-stack]');
        if (!stacks.length) return;

        const switcherPills = document.querySelectorAll('[data-select-card]');
        const controlPanes = document.querySelectorAll('[data-controls-for]');
        const activeTitleEl = document.querySelector('[data-active-card-title]');
        const activeSubEl = document.querySelector('[data-active-card-sub]');
        const activeCaptionEls = document.querySelectorAll('[data-active-card-caption]');

        let savedCardId = 'physical';
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.activeCard);
            if (stored === 'virtual' || stored === 'physical') {
                savedCardId = stored;
            }
        } catch (_) { /* default physical */ }

        const stackControllers = [];

        function syncExternalCardUI(frontCardId, sourceCardEl) {
            try {
                localStorage.setItem(STORAGE_KEYS.activeCard, frontCardId);
            } catch (_) { /* ignore */ }

            switcherPills.forEach((pill) => {
                const match = pill.getAttribute('data-select-card') === frontCardId;
                pill.classList.toggle('is-active', match);
                pill.setAttribute('aria-selected', match ? 'true' : 'false');
            });

            controlPanes.forEach((pane) => {
                const match = pane.getAttribute('data-controls-for') === frontCardId;
                pane.classList.toggle('is-active', match);
            });

            if (sourceCardEl) {
                const title = sourceCardEl.getAttribute('data-card-title');
                const sub = sourceCardEl.getAttribute('data-card-sub');
                const caption = sourceCardEl.getAttribute('data-card-caption');

                if (activeTitleEl && title) activeTitleEl.textContent = title;
                if (activeSubEl && sub) activeSubEl.textContent = sub;
                if (caption && activeCaptionEls.length) {
                    activeCaptionEls.forEach((el) => {
                        el.textContent = caption;
                    });
                }
            }
        }

        stacks.forEach((stackEl) => {
            const stage = stackEl.querySelector('[data-stack-stage]');
            const sizer = stackEl.querySelector('.wallet-stack-sizer');
            const collapseBtn = stackEl.querySelector('[data-stack-collapse]');
            const cardEls = Array.from(stackEl.querySelectorAll('.wallet-stack-card'));

            if (!stage || cardEls.length < 2) return;

            let frontId = savedCardId;
            cardEls.forEach((el) => {
                const id = el.getAttribute('data-card-id');
                el.setAttribute('data-slot', id === frontId ? 'front' : 'back');
            });
            stackEl.setAttribute('data-active-card', frontId);

            const initialFrontEl = cardEls.find((c) => c.getAttribute('data-card-id') === frontId) || cardEls[0];
            syncExternalCardUI(frontId, initialFrontEl);

            // Cache stage & card metrics outside rAF (zero synchronous layout thrash)
            let cachedCardHeight = (sizer && sizer.offsetHeight) ? sizer.offsetHeight : 286;
            let cachedCardWidth = (sizer && sizer.offsetWidth) ? sizer.offsetWidth : 456;
            if ('ResizeObserver' in window && sizer) {
                const ro = new ResizeObserver((entries) => {
                    for (const entry of entries) {
                        if (entry.contentRect.height > 40) {
                            cachedCardHeight = entry.contentRect.height;
                            cachedCardWidth = entry.contentRect.width;
                        }
                    }
                    ensureLoop();
                });
                ro.observe(sizer);
            }

            const cardStates = new Map();
            cardEls.forEach((el) => {
                const isFront = el.getAttribute('data-slot') === 'front';
                cardStates.set(el, {
                    x: 0,
                    y: isFront ? 0 : -22,
                    z: isFront ? 0 : -8,
                    scale: isFront ? 1 : 0.955,
                    rotZ: 0,
                    rotX: 0,
                    rotY: 0,
                    vx: 0,
                    vy: 0,
                    vz: 0,
                    vScale: 0,
                    vRotZ: 0,
                    vRotX: 0,
                    vRotY: 0
                });
            });

            // Pre-filtered continuous envelopes for silky C² ease-in / ease-out
            const env = {
                fan: 0, vFan: 0,
                rearPeek: 0, vRearPeek: 0,
                nx: 0, vNx: 0,
                ny: 0, vNy: 0,
                glare: 0, vGlare: 0,
                expand: 0, vExpand: 0
            };

            let isExpanded = false;
            let isHoveringCards = false;
            let hoveredCardEl = null;
            let rawNX = 0;
            let rawNY = 0;
            let shuffleAnim = null;
            let rafId = null;
            let lastTime = 0;

            stackEl.classList.add('js-ready');

            function renderCardTransform(el, s) {
                el.style.transform =
                    `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, ${s.z.toFixed(2)}px) ` +
                    `rotateZ(${s.rotZ.toFixed(3)}deg) rotateX(${s.rotX.toFixed(3)}deg) rotateY(${s.rotY.toFixed(3)}deg) ` +
                    `scale(${s.scale.toFixed(4)})`;
            }

            function computeTargetsFromEnvelopes() {
                const H = cachedCardHeight;
                const ratio = H / 286;
                const halfOffset = Math.round(H * 0.50);

                const frontEl = cardEls.find((c) => c.getAttribute('data-slot') === 'front') || cardEls[0];
                const backEl = cardEls.find((c) => c !== frontEl) || cardEls[1];

                const f = sCurve(env.fan); // C² S-curve shaped 0..1 fan blend
                const peek = sCurve(env.rearPeek);
                const microX = -env.ny * 2.4;
                const microY = env.nx * 3.4;

                const targets = new Map();
                const stageExpandTarget = isExpanded ? Math.round(halfOffset + 4 * ratio) : 0;

                if (!isExpanded) {
                    backEl.classList.remove('is-approached');

                    // Continuous blend between Resting Stack (f = 0) and Right-Side Revealing Fan (f = 1):
                    // Left side stays proportionally hinged; front tilts subtly (+1.8°) while rear fans
                    // cleanly up behind it on the right (-7.8°, ~72px reveal) without exposing its bottom edge.
                    targets.set(frontEl, {
                        x: lerp(0, 2 * ratio, f) + env.nx * 2.0 * f,
                        y: lerp(0, 6 * ratio, f) + env.ny * 1.6 * f,
                        z: lerp(0, 12, f),
                        scale: lerp(1, 1.004, f),
                        rotZ: lerp(0, 1.8, f) + env.nx * 0.25 * f,
                        rotX: lerp(0, 2.4, f) + microX * f,
                        rotY: microY * f
                    });

                    targets.set(backEl, {
                        x: lerp(0, -4 * ratio, f) - env.nx * 1.5 * f,
                        y: lerp(-22 * ratio, -39 * ratio, f) - env.ny * 1.4 * f,
                        z: lerp(-8, -10, f),
                        scale: lerp(0.955, 0.938, f),
                        rotZ: lerp(0, -7.8, f) - env.nx * 0.35 * f,
                        rotX: lerp(0, 3.6, f) + microX * 0.75 * f,
                        rotY: microY * 0.75 * f
                    });
                } else {
                    // Clean Horizontal Google Wallet Half-Stack (zero diagonal crookedness)
                    backEl.classList.toggle('is-approached', peek > 0.5);

                    targets.set(backEl, {
                        x: 0,
                        y: lerp(-12 * ratio, -28 * ratio, peek),
                        z: lerp(-8, 2, peek),
                        scale: lerp(0.985, 0.996, peek),
                        rotZ: 0,
                        rotX: microX * 0.45 * peek,
                        rotY: microY * 0.45 * peek
                    });

                    targets.set(frontEl, {
                        x: 0,
                        y: lerp(halfOffset, halfOffset + 8 * ratio, peek),
                        z: 4,
                        scale: lerp(1, 0.994, peek),
                        rotZ: 0,
                        rotX: microX * 0.5 * (1 - peek * 0.6),
                        rotY: microY * 0.5 * (1 - peek * 0.6)
                    });
                }

                return { targets, stageExpandTarget, frontEl, backEl };
            }

            function applyTransformsImmediate() {
                env.fan = (!isExpanded && isHoveringCards) ? 1 : 0;
                env.vFan = 0;
                env.rearPeek = 0;
                env.vRearPeek = 0;
                env.nx = rawNX; env.vNx = 0;
                env.ny = rawNY; env.vNy = 0;
                env.glare = isHoveringCards ? 0.8 : 0;
                env.vGlare = 0;

                const { targets, stageExpandTarget } = computeTargetsFromEnvelopes();
                env.expand = stageExpandTarget;
                env.vExpand = 0;
                stage.style.setProperty('--stage-expand', `${env.expand.toFixed(1)}px`);

                cardEls.forEach((el) => {
                    const t = targets.get(el);
                    const s = cardStates.get(el);
                    if (!t || !s) return;
                    s.x = t.x; s.y = t.y; s.z = t.z; s.scale = t.scale;
                    s.rotZ = t.rotZ; s.rotX = t.rotX; s.rotY = t.rotY;
                    s.vx = s.vy = s.vz = s.vScale = s.vRotZ = s.vRotX = s.vRotY = 0;
                    renderCardTransform(el, s);
                });
            }

            function evaluateShufflePose(anim, now) {
                const H = cachedCardHeight;
                const ratio = H / 286;
                const halfOffset = Math.round(H * 0.50);

                const u = Math.min(1, Math.max(0, (now - anim.startTime) / anim.duration));
                const split = 0.46;

                const apexIn = anim.expanded
                    ? { x: -5 * ratio, y: -104 * ratio, z: 22, scale: 0.99, rotZ: -2.2, rotX: 5.5, rotY: -1.5 }
                    : { x: -5 * ratio, y: -152 * ratio, z: 22, scale: 0.99, rotZ: -2.5, rotX: 5.5, rotY: -1.5 };

                const apexOut = anim.expanded
                    ? { x: 5 * ratio, y: halfOffset + 58 * ratio, z: -18, scale: 0.945, rotZ: 1.6, rotX: -3.8, rotY: 1.2 }
                    : { x: 5 * ratio, y: 142 * ratio, z: -18, scale: 0.945, rotZ: 1.6, rotX: -3.8, rotY: 1.2 };

                if (!anim.swapped && u >= split) {
                    anim.swapped = true;
                    frontId = anim.targetId;
                    cardEls.forEach((el) => {
                        const isFront = el.getAttribute('data-card-id') === frontId;
                        el.setAttribute('data-slot', isFront ? 'front' : 'back');
                        el.classList.remove('is-approached');
                    });
                    stackEl.setAttribute('data-active-card', frontId);
                    syncExternalCardUI(frontId, anim.incomingEl);
                }

                const endIn = anim.expanded
                    ? { x: 0, y: halfOffset, z: 4, scale: 1, rotZ: 0, rotX: 0, rotY: 0 }
                    : { x: 0, y: 0, z: 0, scale: 1, rotZ: 0, rotX: 0, rotY: 0 };

                const endOut = anim.expanded
                    ? { x: 0, y: -12 * ratio, z: -8, scale: 0.985, rotZ: 0, rotX: 0, rotY: 0 }
                    : { x: 0, y: -22 * ratio, z: -8, scale: 0.955, rotZ: 0, rotX: 0, rotY: 0 };

                let poseIn;
                let poseOut;

                if (u < split) {
                    const k = easeInOutSine(u / split);
                    poseIn = {
                        x: lerp(anim.startIn.x, apexIn.x, k),
                        y: lerp(anim.startIn.y, apexIn.y, k),
                        z: lerp(anim.startIn.z, apexIn.z, k),
                        scale: lerp(anim.startIn.scale, apexIn.scale, k),
                        rotZ: lerp(anim.startIn.rotZ, apexIn.rotZ, k),
                        rotX: lerp(anim.startIn.rotX, apexIn.rotX, k),
                        rotY: lerp(anim.startIn.rotY, apexIn.rotY, k)
                    };
                    poseOut = {
                        x: lerp(anim.startOut.x, apexOut.x, k),
                        y: lerp(anim.startOut.y, apexOut.y, k),
                        z: lerp(anim.startOut.z, apexOut.z, k),
                        scale: lerp(anim.startOut.scale, apexOut.scale, k),
                        rotZ: lerp(anim.startOut.rotZ, apexOut.rotZ, k),
                        rotX: lerp(anim.startOut.rotX, apexOut.rotX, k),
                        rotY: lerp(anim.startOut.rotY, apexOut.rotY, k)
                    };
                } else {
                    const raw = (u - split) / (1 - split);
                    const k = easeInOutCubic(raw);
                    const focusBloom = Math.sin(raw * Math.PI) * 0.02;
                    poseIn = {
                        x: lerp(apexIn.x, endIn.x, k),
                        y: lerp(apexIn.y, endIn.y, k),
                        z: lerp(apexIn.z, endIn.z, k) + Math.sin(raw * Math.PI) * 14,
                        scale: lerp(apexIn.scale, endIn.scale, k) + focusBloom,
                        rotZ: lerp(apexIn.rotZ, endIn.rotZ, k),
                        rotX: lerp(apexIn.rotX, endIn.rotX, k),
                        rotY: lerp(apexIn.rotY, endIn.rotY, k)
                    };
                    poseOut = {
                        x: lerp(apexOut.x, endOut.x, k),
                        y: lerp(apexOut.y, endOut.y, k),
                        z: lerp(apexOut.z, endOut.z, k),
                        scale: lerp(apexOut.scale, endOut.scale, k),
                        rotZ: lerp(apexOut.rotZ, endOut.rotZ, k),
                        rotX: lerp(apexOut.rotX, endOut.rotX, k),
                        rotY: lerp(apexOut.rotY, endOut.rotY, k)
                    };
                }

                return { u, poseIn, poseOut };
            }

            function tick(now) {
                if (isReduced()) {
                    shuffleAnim = null;
                    applyTransformsImmediate();
                    rafId = null;
                    return;
                }

                const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.033) : 0.016;
                lastTime = now;

                const frontCheck = cardEls.find((c) => c.getAttribute('data-slot') === 'front');
                const backCheck = cardEls.find((c) => c !== frontCheck);

                const fanTarget = (!isExpanded && isHoveringCards) ? 1 : 0;
                const rearPeekTarget = (isExpanded && isHoveringCards && hoveredCardEl === backCheck) ? 1 : 0;
                const glareTarget = isHoveringCards ? 0.78 : 0;
                const nxTarget = isHoveringCards ? rawNX : 0;
                const nyTarget = isHoveringCards ? rawNY : 0;

                // Stage 1: Smooth C¹ envelope pre-filtering (starts at 0 velocity -> feeds Stage 2 for C² zero-jerk motion)
                [env.fan, env.vFan] = smoothDamp(env.fan, fanTarget, env.vFan, fanTarget ? 0.085 : 0.12, dt);
                [env.rearPeek, env.vRearPeek] = smoothDamp(env.rearPeek, rearPeekTarget, env.vRearPeek, 0.11, dt);
                [env.nx, env.vNx] = smoothDamp(env.nx, nxTarget, env.vNx, 0.13, dt);
                [env.ny, env.vNy] = smoothDamp(env.ny, nyTarget, env.vNy, 0.13, dt);
                [env.glare, env.vGlare] = smoothDamp(env.glare, glareTarget, env.vGlare, 0.14, dt);

                const glareX = ((env.nx + 0.5) * 100).toFixed(1) + '%';
                const glareY = ((env.ny + 0.5) * 100).toFixed(1) + '%';
                cardEls.forEach((c) => {
                    c.style.setProperty('--glare-x', glareX);
                    c.style.setProperty('--glare-y', glareY);
                    c.style.setProperty('--glare-opacity', env.glare.toFixed(3));
                });

                const { targets, stageExpandTarget, backEl } = computeTargetsFromEnvelopes();
                let settled = true;

                [env.expand, env.vExpand] = smoothDamp(env.expand, stageExpandTarget, env.vExpand, 0.24, dt);
                if (
                    Math.abs(stageExpandTarget - env.expand) > 0.05 ||
                    Math.abs(fanTarget - env.fan) > 0.002 ||
                    Math.abs(rearPeekTarget - env.rearPeek) > 0.002 ||
                    Math.abs(glareTarget - env.glare) > 0.003 ||
                    Math.abs(nxTarget - env.nx) > 0.002 ||
                    Math.abs(nyTarget - env.ny) > 0.002
                ) {
                    settled = false;
                }
                stage.style.setProperty('--stage-expand', `${env.expand.toFixed(2)}px`);

                if (shuffleAnim) {
                    settled = false;
                    const { u, poseIn, poseOut } = evaluateShufflePose(shuffleAnim, now);

                    const sIn = cardStates.get(shuffleAnim.incomingEl);
                    const sOut = cardStates.get(shuffleAnim.outgoingEl);

                    if (sIn) {
                        Object.assign(sIn, poseIn, { vx: 0, vy: 0, vz: 0, vScale: 0, vRotZ: 0, vRotX: 0, vRotY: 0 });
                        renderCardTransform(shuffleAnim.incomingEl, sIn);
                    }
                    if (sOut) {
                        Object.assign(sOut, poseOut, { vx: 0, vy: 0, vz: 0, vScale: 0, vRotZ: 0, vRotX: 0, vRotY: 0 });
                        renderCardTransform(shuffleAnim.outgoingEl, sOut);
                    }

                    if (u >= 1) {
                        shuffleAnim = null;
                    }
                } else {
                    // Stage 2: Organic staggered card followers (rear card leads subtly at 0.21s, front cushions at 0.25s)
                    cardEls.forEach((el) => {
                        const t = targets.get(el);
                        const s = cardStates.get(el);
                        if (!t || !s) return;

                        const st = el === backEl ? 0.175 : 0.205;

                        [s.x, s.vx] = smoothDamp(s.x, t.x, s.vx, st, dt);
                        [s.y, s.vy] = smoothDamp(s.y, t.y, s.vy, st, dt);
                        [s.z, s.vz] = smoothDamp(s.z, t.z, s.vz, st, dt);
                        [s.scale, s.vScale] = smoothDamp(s.scale, t.scale, s.vScale, st, dt);
                        [s.rotZ, s.vRotZ] = smoothDamp(s.rotZ, t.rotZ, s.vRotZ, st, dt);
                        [s.rotX, s.vRotX] = smoothDamp(s.rotX, t.rotX, s.vRotX, 0.19, dt);
                        [s.rotY, s.vRotY] = smoothDamp(s.rotY, t.rotY, s.vRotY, 0.19, dt);

                        const delta =
                            Math.abs(t.x - s.x) +
                            Math.abs(t.y - s.y) +
                            Math.abs(t.z - s.z) +
                            Math.abs(t.rotZ - s.rotZ) +
                            Math.abs(t.rotX - s.rotX) +
                            Math.abs(t.rotY - s.rotY) +
                            Math.abs(t.scale - s.scale) * 100;

                        const speed =
                            Math.abs(s.vx) +
                            Math.abs(s.vy) +
                            Math.abs(s.vz) +
                            Math.abs(s.vRotZ) +
                            Math.abs(s.vRotX) +
                            Math.abs(s.vScale) * 100;

                        if (delta > 0.025 || speed > 0.025) {
                            settled = false;
                        }

                        renderCardTransform(el, s);
                    });
                }

                if (!settled) {
                    rafId = window.requestAnimationFrame(tick);
                } else {
                    rafId = null;
                    lastTime = 0;
                }
            }

            function ensureLoop() {
                if (rafId === null) {
                    lastTime = 0;
                    rafId = window.requestAnimationFrame(tick);
                }
            }

            function setExpanded(nextExpanded) {
                if (isExpanded === nextExpanded) return;
                isExpanded = nextExpanded;
                stackEl.classList.toggle('is-expanded', isExpanded);

                if (nextExpanded) {
                    env.fan = 0;
                    env.vFan = 0;
                } else {
                    env.rearPeek = 0;
                    env.vRearPeek = 0;
                    cardEls.forEach((c) => c.classList.remove('is-approached'));
                }
                ensureLoop();
            }

            function swapToCard(targetCardId) {
                if (shuffleAnim) return;
                const currentFront = cardEls.find((c) => c.getAttribute('data-slot') === 'front');
                const incomingEl = cardEls.find((c) => c.getAttribute('data-card-id') === targetCardId);
                if (!currentFront || !incomingEl || currentFront === incomingEl) {
                    return;
                }

                if (isReduced()) {
                    frontId = targetCardId;
                    cardEls.forEach((el) => {
                        const isFront = el.getAttribute('data-card-id') === frontId;
                        el.setAttribute('data-slot', isFront ? 'front' : 'back');
                        el.classList.remove('is-approached');
                    });
                    stackEl.setAttribute('data-active-card', frontId);
                    syncExternalCardUI(frontId, incomingEl);
                    applyTransformsImmediate();
                    return;
                }

                const sIn = cardStates.get(incomingEl);
                const sOut = cardStates.get(currentFront);

                shuffleAnim = {
                    targetId: targetCardId,
                    incomingEl,
                    outgoingEl: currentFront,
                    startTime: performance.now(),
                    duration: 640,
                    expanded: isExpanded,
                    swapped: false,
                    startIn: { ...sIn },
                    startOut: { ...sOut }
                };

                ensureLoop();
            }

            // Card-accurate hit detection with hysteresis so empty stage padding doesn't misfire
            stage.addEventListener('pointermove', (e) => {
                if (e.pointerType === 'touch') return;
                const rect = stage.getBoundingClientRect();
                if (!rect.width || !rect.height) return;

                const topPad = window.innerWidth <= 640 ? 34 : 62;
                const relX = e.clientX - rect.left;
                const relY = e.clientY - rect.top - topPad;
                const cardHit = e.target.closest('.wallet-stack-card');

                if (!isHoveringCards) {
                    // Require actual card contact (or tight card box) to initiate hover fan
                    const inTightBox =
                        relX >= 0 &&
                        relX <= cachedCardWidth &&
                        relY >= -22 &&
                        relY <= cachedCardHeight + (isExpanded ? env.expand : 0);

                    if (!cardHit && !inTightBox) return;
                    isHoveringCards = true;
                } else {
                    // Generous hysteresis cushion while fanned prevents edge oscillation
                    const topAllowance = isExpanded ? -34 : -62;
                    const botAllowance = cachedCardHeight + (isExpanded ? env.expand + 18 : 22);
                    if (
                        !cardHit &&
                        (relX < -16 || relX > cachedCardWidth + 16 || relY < topAllowance || relY > botAllowance)
                    ) {
                        isHoveringCards = false;
                        hoveredCardEl = null;
                        rawNX = 0;
                        rawNY = 0;
                        ensureLoop();
                        return;
                    }
                }

                if (cardHit) {
                    hoveredCardEl = cardHit;
                } else {
                    const frontEl = cardEls.find((c) => c.getAttribute('data-slot') === 'front');
                    const frontState = frontEl ? cardStates.get(frontEl) : null;
                    const seam = frontState ? frontState.y : cachedCardHeight * 0.48;
                    hoveredCardEl = cardEls.find((c) => c.getAttribute('data-slot') === (relY < seam ? 'back' : 'front')) || null;
                }

                rawNX = Math.max(-0.5, Math.min(0.5, relX / Math.max(1, cachedCardWidth) - 0.5));
                rawNY = Math.max(-0.5, Math.min(0.5, relY / Math.max(1, cachedCardHeight) - 0.5));

                ensureLoop();
            });

            stage.addEventListener('pointerleave', () => {
                isHoveringCards = false;
                hoveredCardEl = null;
                rawNX = 0;
                rawNY = 0;
                cardEls.forEach((c) => c.classList.remove('is-approached'));
                ensureLoop();
            });

            stage.addEventListener('click', (e) => {
                if (shuffleAnim) return;

                if (!isExpanded) {
                    setExpanded(true);
                    return;
                }

                const rect = stage.getBoundingClientRect();
                const topPad = window.innerWidth <= 640 ? 34 : 62;
                const clickRelY = e.clientY - rect.top - topPad;
                const frontEl = cardEls.find((c) => c.getAttribute('data-slot') === 'front');
                const backEl = cardEls.find((c) => c.getAttribute('data-slot') === 'back');
                const frontState = frontEl ? cardStates.get(frontEl) : null;
                const seamThreshold = frontState ? frontState.y : cachedCardHeight * 0.48;

                const clickedBackCard = e.target.closest('[data-slot="back"]') || clickRelY < seamThreshold;
                if (clickedBackCard && backEl) {
                    const nextId = backEl.getAttribute('data-card-id');
                    if (nextId) swapToCard(nextId);
                } else {
                    setExpanded(false);
                }
            });

            if (collapseBtn) {
                collapseBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    setExpanded(false);
                });
            }

            stage.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setExpanded(!isExpanded);
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    const backEl = cardEls.find((c) => c.getAttribute('data-slot') === 'back');
                    if (backEl) {
                        swapToCard(backEl.getAttribute('data-card-id'));
                    }
                } else if (e.key === 'Escape' && isExpanded) {
                    setExpanded(false);
                }
            });

            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && isExpanded) {
                    setExpanded(false);
                }
            });

            applyTransformsImmediate();

            stackControllers.push({
                swapToCard
            });
        });

        switcherPills.forEach((pill) => {
            pill.addEventListener('click', () => {
                const targetId = pill.getAttribute('data-select-card');
                if (!targetId) return;
                stackControllers.forEach((ctrl) => ctrl.swapToCard(targetId));
            });
        });
    }

    /* ==================== 5. GLIDING PILL TABS & DEEP-LINK HASHES ==================== */
    function initGlidingTabs() {
        const paymentsTabs = document.querySelector('.payments-tabs');
        if (!paymentsTabs) return;

        const tabsBar = paymentsTabs.querySelector('.tabs-bar');
        const radios = Array.from(paymentsTabs.querySelectorAll('input[name="payments-tab"]'));
        if (!tabsBar || !radios.length) return;

        const glider = document.createElement('span');
        glider.className = 'tabs-glider';
        glider.setAttribute('aria-hidden', 'true');
        tabsBar.prepend(glider);
        tabsBar.classList.add('has-glider');

        function syncGlider() {
            const checked = radios.find((r) => r.checked) || radios[0];
            if (!checked) return;
            const activeLabel = tabsBar.querySelector(`label[for="${checked.id}"]`);
            if (!activeLabel) return;

            tabsBar.style.setProperty('--glider-x', `${activeLabel.offsetLeft}px`);
            tabsBar.style.setProperty('--glider-w', `${activeLabel.offsetWidth}px`);
        }

        function applyHashTab() {
            const hash = window.location.hash.replace('#', '').toLowerCase();
            if (hash === 'bills') {
                const billsRadio = document.getElementById('pay-tab-bills');
                if (billsRadio) billsRadio.checked = true;
            } else if (hash === 'funding') {
                const fundRadio = document.getElementById('pay-tab-fund');
                if (fundRadio) fundRadio.checked = true;
            }
            syncGlider();
        }

        radios.forEach((radio) => {
            radio.addEventListener('change', syncGlider);
        });

        window.addEventListener('hashchange', applyHashTab);
        window.addEventListener('resize', syncGlider, { passive: true });

        applyHashTab();
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(syncGlider);
        }
    }

    /* ==================== 6. LIVE PHP FORMS, CONTACTS & RANGE SLIDERS ==================== */
    function initLiveFormsAndSliders() {
        const rangeRows = document.querySelectorAll('.range-row');
        rangeRows.forEach((row) => {
            const input = row.querySelector('input[type="range"]');
            const output = row.querySelector('.range-head strong');
            if (!input || !output) return;

            const explicitSuffix = input.getAttribute('data-range-suffix');
            const initialText = output.textContent || '';
            const inferredSuffix = explicitSuffix !== null
                ? explicitSuffix
                : (initialText.includes('/') ? ' /' + initialText.split('/')[1] : '');

            const updateRange = () => {
                const val = Number(input.value);
                output.textContent = formatPHP(val, 0) + inferredSuffix;
            };

            input.addEventListener('input', updateRange);
        });

        const recipientInput = document.getElementById('recipient');
        const amountInput = document.getElementById('send-amount');
        const channelSelect = document.getElementById('transfer-channel');
        const railMeta = document.querySelector('[data-rail-meta]');
        const feeStrong = document.querySelector('.form-meta-line strong');
        const sendSubmitBtn = document.querySelector('.panel-send .btn-primary.btn-full');

        function parseAmountValue(raw) {
            const cleaned = String(raw || '').replace(/[^0-9.]/g, '');
            const parsed = parseFloat(cleaned);
            return Number.isFinite(parsed) ? parsed : 0;
        }

        function syncTransferSummary() {
            if (!amountInput || !sendSubmitBtn) return;
            const amount = parseAmountValue(amountInput.value);
            let fee = 0;

            if (channelSelect) {
                const rail = channelSelect.value;
                if (rail === 'instapay') {
                    fee = 15;
                    if (railMeta) railMeta.textContent = 'Instant \u00B7 InstaPay fee';
                } else if (rail === 'pesonet') {
                    fee = 0;
                    if (railMeta) railMeta.textContent = 'Same-day \u00B7 PESONet fee';
                } else {
                    fee = 0;
                    if (railMeta) railMeta.textContent = 'Instant \u00B7 Network fee';
                }
            }

            if (feeStrong) {
                feeStrong.textContent = formatPHP(fee, 2);
            }
            sendSubmitBtn.textContent = `Send ${formatPHP(amount + fee, 2)}`;
        }

        if (amountInput) {
            amountInput.addEventListener('input', syncTransferSummary);
            amountInput.addEventListener('blur', () => {
                const val = parseAmountValue(amountInput.value);
                if (val > 0) {
                    amountInput.value = val.toLocaleString('en-PH', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                    });
                }
                syncTransferSummary();
            });
        }

        if (channelSelect) {
            channelSelect.addEventListener('change', syncTransferSummary);
        }

        const contactRows = document.querySelectorAll('.contact-row');
        contactRows.forEach((row) => {
            row.addEventListener('click', () => {
                const handleEl = row.querySelector('small');
                const nameEl = row.querySelector('strong');
                const amtEl = row.querySelector('.status-text');

                if (recipientInput && handleEl) {
                    recipientInput.value = handleEl.textContent.trim();
                    const box = recipientInput.closest('.input-box');
                    if (box) {
                        box.classList.remove('field-pulse');
                        void box.offsetWidth;
                        box.classList.add('field-pulse');
                    }
                }

                if (amountInput && amtEl) {
                    const num = parseAmountValue(amtEl.textContent);
                    if (num > 0) {
                        amountInput.value = num.toLocaleString('en-PH', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                        });
                    }
                }

                syncTransferSummary();
                if (nameEl) {
                    showToast(`Recipient: ${nameEl.textContent.trim()}`);
                }
            });
        });

        if (sendSubmitBtn) {
            sendSubmitBtn.addEventListener('click', () => {
                const who = recipientInput ? recipientInput.value.split('\u00B7').pop().trim() : 'recipient';
                showToast(`${sendSubmitBtn.textContent} queued for ${who}`);
            });
        }
    }

    /* ==================== 7. POPUP DISMISSAL, METERS & BUTTON FEEDBACK ==================== */
    function initShellInteractions() {
        const notifToggle = document.getElementById('notif-toggle');
        const notifWrap = document.querySelector('.notif-wrap');
        const mobileNavToggle = document.getElementById('mobile-nav-toggle');

        document.addEventListener('click', (e) => {
            if (notifToggle && notifToggle.checked && notifWrap && !notifWrap.contains(e.target)) {
                notifToggle.checked = false;
            }
        });

        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (notifToggle && notifToggle.checked) notifToggle.checked = false;
                if (mobileNavToggle && mobileNavToggle.checked) mobileNavToggle.checked = false;
            }
        });

        if (!isReduced()) {
            const revealTargets = document.querySelectorAll(
                '.page-header, .hero-balance-stage, .promo-banner, .secondary-cards-grid .sub-card, .surface-sheet, .bottom-sheet, .page-main > .sub-card'
            );
            revealTargets.forEach((el, idx) => {
                el.style.setProperty('--stagger-delay', `${Math.min(idx * 36, 200)}ms`);
                el.classList.add('js-reveal-item');
            });

            const meters = document.querySelectorAll('.meter-fill');
            meters.forEach((meter) => {
                meter.style.transform = 'scaleX(0)';
            });

            if ('IntersectionObserver' in window && meters.length) {
                const io = new IntersectionObserver((entries) => {
                    entries.forEach((entry) => {
                        if (entry.isIntersecting) {
                            entry.target.style.transform = 'scaleX(1)';
                            io.unobserve(entry.target);
                        }
                    });
                }, { threshold: 0.15 });

                meters.forEach((meter) => io.observe(meter));
            } else {
                meters.forEach((meter) => {
                    meter.style.transform = 'scaleX(1)';
                });
            }
        }

        document.querySelectorAll('button[type="button"]:not([data-select-card]):not([data-stack-collapse])').forEach((btn) => {
            if (btn.classList.contains('btn-full') && btn.closest('.panel-send')) return;
            btn.addEventListener('click', () => {
                const custom = btn.getAttribute('data-toast-msg');
                if (custom) {
                    showToast(custom);
                    return;
                }
                const label = (btn.textContent || '').trim();
                const rowTitle = btn.closest('.ledger-row')?.querySelector('strong')?.textContent?.trim();
                if (rowTitle) {
                    showToast(`${label} — ${rowTitle}`);
                } else if (label) {
                    showToast(`${label} ready`);
                }
            });
        });

        const reqCode = document.querySelector('.request-link-code');
        if (reqCode) {
            reqCode.style.cursor = 'pointer';
            reqCode.title = 'Copy link';
            reqCode.addEventListener('click', () => {
                const text = reqCode.textContent.trim();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(`https://${text}`).catch(() => {});
                }
                showToast(`Copied https://${text}`);
            });
        }
    }

    /* ==================== BOOT ==================== */
    initSplashAndState();
    initWalletStacks();
    initGlidingTabs();
    initLiveFormsAndSliders();
    initShellInteractions();
})();
