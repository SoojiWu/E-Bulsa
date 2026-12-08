/*!
 * E-Bulsa — Connected C² Analytical SmoothDamp Hover-Fan & 3D Wallet Stack Component
 * • Frame-rate invariant Padé critically-damped springs (zero overshoot/jitter)
 * • Synchronizes live cardholder name, last-4 digits, 16-digit PAN, CVV, active slot & frozen veil across pages
 */
(function (global) {
    'use strict';

    const ACTIVE_CARD_KEY = 'ebulsa_active_card';

    const lerp = (a, b, t) => a + (b - a) * t;
    const sCurve = (t) => {
        const c = Math.max(0, Math.min(1, t));
        return c * c * (3 - 2 * c);
    };
    const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
    const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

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

    function formatMaskedPan(prefix, last4) {
        return `${prefix} \u00A0\u2022\u2022\u2022\u2022 \u00A0\u2022\u2022\u2022\u2022 \u00A0${last4}`;
    }

    function formatRevealedPan(rawPan) {
        const digits = String(rawPan || '').replace(/\D/g, '');
        if (digits.length !== 16) return String(rawPan || '');
        return `${digits.slice(0, 4)} \u00A0${digits.slice(4, 8)} \u00A0${digits.slice(8, 12)} \u00A0${digits.slice(12, 16)}`;
    }

    const stackControllers = [];

    function syncExternalCardUI(frontCardId, sourceCardEl, persistToStore) {
        try {
            localStorage.setItem(ACTIVE_CARD_KEY, frontCardId);
        } catch (_) { /* ignore */ }

        if (persistToStore && global.EBulsaStore) {
            const u = global.EBulsaStore.getActiveUser();
            if (u && u.cards && u.cards.activeCard !== frontCardId) {
                global.EBulsaStore.updateCardSettings('activeCard', frontCardId);
            }
        }

        document.querySelectorAll('[data-select-card]').forEach((pill) => {
            const match = pill.getAttribute('data-select-card') === frontCardId;
            pill.classList.toggle('is-active', match);
            pill.setAttribute('aria-selected', match ? 'true' : 'false');
        });

        document.querySelectorAll('[data-controls-for]').forEach((pane) => {
            const match = pane.getAttribute('data-controls-for') === frontCardId;
            pane.classList.toggle('is-active', match);
        });

        const activeTitleEl = document.querySelector('[data-active-card-title]');
        const activeSubEl = document.querySelector('[data-active-card-sub]');
        const activeCaptionEls = document.querySelectorAll('[data-active-card-caption]');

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

    function hydrateCardsFromStore(overrideHolderName) {
        const user = global.EBulsaStore ? global.EBulsaStore.getActiveUser() : null;
        const holder = overrideHolderName
            ? String(overrideHolderName).toUpperCase()
            : (user && user.cardholderName ? user.cardholderName : 'GUEST CARDHOLDER');

        const vCard = user && user.cards && user.cards.virtual ? user.cards.virtual : {
            last4: '0000',
            fullNumber: '4921 0000 0000 0000',
            expiry: '09/29',
            cvv: '000',
            frozen: false
        };
        const pCard = user && user.cards && user.cards.physical ? user.cards.physical : {
            last4: '0000',
            fullNumber: '5380 0000 0000 0000',
            expiry: '11/29',
            cvv: '000',
            frozen: false
        };

        const freezeVirtualToggle = document.getElementById('freeze-card-toggle');
        const freezePhysicalToggle = document.getElementById('freeze-physical-toggle');
        if (freezeVirtualToggle) freezeVirtualToggle.checked = Boolean(vCard.frozen);
        if (freezePhysicalToggle) freezePhysicalToggle.checked = Boolean(pCard.frozen);

        document.querySelectorAll('.ebulsa-card[data-card-id="virtual"]').forEach((cardEl) => {
            const vCaption = `Virtual Debit \u00B7 \u2022\u2022${vCard.last4}`;
            cardEl.setAttribute('data-card-caption', vCaption);
            cardEl.setAttribute('data-card-title', vCaption);

            const maskedEl = cardEl.querySelector('.card-number--masked') || cardEl.querySelector('.card-number:not(.card-number--revealed)');
            const revealedEl = cardEl.querySelector('.card-number--revealed');
            if (maskedEl) maskedEl.textContent = formatMaskedPan('4921', vCard.last4);
            if (revealedEl) revealedEl.textContent = formatRevealedPan(vCard.fullNumber);

            const metaItems = cardEl.querySelectorAll('.card-meta-item');
            if (metaItems[0]) {
                const span = metaItems[0].querySelector('span');
                if (span) span.textContent = holder;
            }
            if (metaItems[1]) {
                const span = metaItems[1].querySelector('span');
                if (span) span.textContent = vCard.expiry || '09/29';
            }
            const cvvRev = cardEl.querySelector('.card-cvv-value--revealed');
            if (cvvRev) cvvRev.textContent = vCard.cvv || '000';

            const veil = cardEl.querySelector('.card-frozen-veil');
            if (veil && !freezeVirtualToggle) {
                veil.style.opacity = vCard.frozen ? '1' : '';
            }
        });

        document.querySelectorAll('.ebulsa-card[data-card-id="physical"]').forEach((cardEl) => {
            const pCaption = `Physical Debit \u00B7 \u2022\u2022${pCard.last4}`;
            cardEl.setAttribute('data-card-caption', pCaption);
            cardEl.setAttribute('data-card-title', pCaption);

            const maskedEl = cardEl.querySelector('.card-number--masked') || cardEl.querySelector('.card-number:not(.card-number--revealed)');
            const revealedEl = cardEl.querySelector('.card-number--revealed');
            if (maskedEl) maskedEl.textContent = formatMaskedPan('5380', pCard.last4);
            if (revealedEl) revealedEl.textContent = formatRevealedPan(pCard.fullNumber);

            const metaItems = cardEl.querySelectorAll('.card-meta-item');
            if (metaItems[0]) {
                const span = metaItems[0].querySelector('span');
                if (span) span.textContent = holder;
            }
            if (metaItems[1]) {
                const span = metaItems[1].querySelector('span');
                if (span) span.textContent = pCard.expiry || '11/29';
            }
            const cvvRev = cardEl.querySelector('.card-cvv-value--revealed');
            if (cvvRev) cvvRev.textContent = pCard.cvv || '000';

            const veil = cardEl.querySelector('.card-frozen-veil');
            if (veil && !freezePhysicalToggle) {
                veil.style.opacity = pCard.frozen ? '1' : '';
            }
        });

        document.querySelectorAll('[data-select-card="physical"]').forEach((pill) => {
            const label = pill.querySelector('span:last-child');
            if (label) label.textContent = `Physical \u2022\u2022${pCard.last4}`;
        });
        document.querySelectorAll('[data-select-card="virtual"]').forEach((pill) => {
            const label = pill.querySelector('span:last-child');
            if (label) label.textContent = `Virtual \u2022\u2022${vCard.last4}`;
        });

        document.querySelectorAll('[data-wallet-stack]').forEach((stackEl) => {
            const frontEl = stackEl.querySelector('.wallet-stack-card[data-slot="front"]');
            if (frontEl) {
                syncExternalCardUI(frontEl.getAttribute('data-card-id') || 'physical', frontEl, false);
            }
        });
    }
    function initWalletStacks() {
        hydrateCardsFromStore();

        const stacks = document.querySelectorAll('[data-wallet-stack]');
        if (!stacks.length) return;

        const user = global.EBulsaStore ? global.EBulsaStore.getActiveUser() : null;
        let savedCardId = (user && user.cards && (user.cards.activeCard === 'virtual' || user.cards.activeCard === 'physical'))
            ? user.cards.activeCard
            : 'physical';

        if (!user) {
            try {
                const stored = localStorage.getItem(ACTIVE_CARD_KEY);
                if (stored === 'virtual' || stored === 'physical') savedCardId = stored;
            } catch (_) { /* default physical */ }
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
            syncExternalCardUI(frontId, initialFrontEl, false);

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
                    rotZ: 0, rotX: 0, rotY: 0,
                    vx: 0, vy: 0, vz: 0, vScale: 0, vRotZ: 0, vRotX: 0, vRotY: 0
                });
            });

            const env = {
                fan: 0, vFan: 0,
                rearPeek: 0, vRearPeek: 0,
                nx: 0, vNx: 0,
                ny: 0, vNy: 0,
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

                const f = sCurve(env.fan);
                const peek = sCurve(env.rearPeek);
                const microX = -env.ny * 2.4;
                const microY = env.nx * 3.4;

                const targets = new Map();
                const stageExpandTarget = isExpanded ? Math.round(halfOffset + 4 * ratio) : 0;

                if (!isExpanded) {
                    backEl.classList.remove('is-approached');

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
                    syncExternalCardUI(frontId, anim.incomingEl, true);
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
                const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.033) : 0.016;
                lastTime = now;

                const frontCheck = cardEls.find((c) => c.getAttribute('data-slot') === 'front');
                const backCheck = cardEls.find((c) => c !== frontCheck);

                const fanTarget = (!isExpanded && isHoveringCards) ? 1 : 0;
                const rearPeekTarget = (isExpanded && isHoveringCards && hoveredCardEl === backCheck) ? 1 : 0;
                const nxTarget = isHoveringCards ? rawNX : 0;
                const nyTarget = isHoveringCards ? rawNY : 0;

                [env.fan, env.vFan] = smoothDamp(env.fan, fanTarget, env.vFan, fanTarget ? 0.085 : 0.12, dt);
                [env.rearPeek, env.vRearPeek] = smoothDamp(env.rearPeek, rearPeekTarget, env.vRearPeek, 0.11, dt);
                [env.nx, env.vNx] = smoothDamp(env.nx, nxTarget, env.vNx, 0.13, dt);
                [env.ny, env.vNy] = smoothDamp(env.ny, nyTarget, env.vNy, 0.13, dt);

                const { targets, stageExpandTarget, backEl } = computeTargetsFromEnvelopes();
                let settled = true;

                [env.expand, env.vExpand] = smoothDamp(env.expand, stageExpandTarget, env.vExpand, 0.24, dt);
                if (
                    Math.abs(stageExpandTarget - env.expand) > 0.05 ||
                    Math.abs(fanTarget - env.fan) > 0.002 ||
                    Math.abs(rearPeekTarget - env.rearPeek) > 0.002 ||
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
                if (!currentFront || !incomingEl || currentFront === incomingEl) return;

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

            stage.addEventListener('pointermove', (e) => {
                if (e.pointerType === 'touch') return;
                const rect = stage.getBoundingClientRect();
                if (!rect.width || !rect.height) return;

                const topPad = window.innerWidth <= 640 ? 34 : 62;
                const relX = e.clientX - rect.left;
                const relY = e.clientY - rect.top - topPad;
                const cardHit = e.target.closest('.wallet-stack-card');

                if (!isHoveringCards) {
                    const inTightBox =
                        relX >= 0 &&
                        relX <= cachedCardWidth &&
                        relY >= -22 &&
                        relY <= cachedCardHeight + (isExpanded ? env.expand : 0);

                    if (!cardHit && !inTightBox) return;
                    isHoveringCards = true;
                } else {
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
                    if (backEl) swapToCard(backEl.getAttribute('data-card-id'));
                } else if (e.key === 'Escape' && isExpanded) {
                    setExpanded(false);
                }
            });

            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && isExpanded) setExpanded(false);
            });

            applyTransformsImmediate();
            stackControllers.push({ swapToCard });
        });

        document.querySelectorAll('[data-select-card]').forEach((pill) => {
            pill.addEventListener('click', () => {
                const targetId = pill.getAttribute('data-select-card');
                if (!targetId) return;
                stackControllers.forEach((ctrl) => ctrl.swapToCard(targetId));
            });
        });

        window.addEventListener('ebulsa:statechange', () => hydrateCardsFromStore());
    }

    global.EBulsaCards = {
        hydrateCardsFromStore,
        swapToCard(cardId) {
            stackControllers.forEach((ctrl) => ctrl.swapToCard(cardId));
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initWalletStacks);
    } else {
        initWalletStacks();
    }
})(window);