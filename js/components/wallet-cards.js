/*!
 * E-Bulsa — Zero-Reflow 100% GPU-Composited Wallet Card Stack Component
 * • Critically-damped Padé springs using pure GPU transform3d (zero per-frame layout reflows)
 * • Smooth 60fps expand, hover-fan, shuffle swap & 5-second idle auto-return on low-spec hardware
 * • Synchronizes live cardholder name, last-4 digits, 16-digit PAN, CVV, active slot & frozen veil
 */
(function (global) {
    'use strict';

    const ACTIVE_CARD_KEY = 'ebulsa_active_card';
    const IDLE_COLLAPSE_MS = 5000;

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

    function formatMaskedPan(_prefix, last4) {
        return `**** \u00A0**** \u00A0**** \u00A0${last4}`;
    }

    function formatRevealedPan(rawPan) {
        const digits = String(rawPan || '').replace(/\D/g, '');
        if (digits.length !== 16) return String(rawPan || '');
        return `${digits.slice(0, 4)} \u00A0${digits.slice(4, 8)} \u00A0${digits.slice(8, 12)} \u00A0${digits.slice(12, 16)}`;
    }

    /* Pre-decode card background textures once so the first click never stutters */
    function prewarmCardTextures() {
        const inPages = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
        const prefix = inPages ? '../assets/' : 'assets/';
        ['card-surface.png', 'card-cyan.png'].forEach((file) => {
            const img = new Image();
            img.src = prefix + file;
            if (typeof img.decode === 'function') {
                img.decode().catch(() => {});
            }
        });
    }

    const stackControllers = [];

    function togglePhysicalCardFlip(deckCol, forceState) {
        const scope = deckCol || document;
        const flipper = scope.querySelector('[data-physical-flipper]');
        if (!flipper) return;
        const current = flipper.classList.contains('is-flipped');
        const willFlip = typeof forceState === 'boolean' ? forceState : !current;
        if (willFlip === current) return;
        const fromDeg = willFlip ? 0 : 180;
        const toDeg = willFlip ? 180 : 0;
        flipper.classList.toggle('is-flipped', willFlip);
        scope.querySelectorAll('[data-physical-tap-hint]').forEach((hint) => {
            hint.textContent = willFlip ? 'Tap card to flip back' : 'Tap card to flip';
        });
        if (typeof flipper.animate === 'function') {
            try {
                flipper.animate(
                    [{ transform: `rotateY(${fromDeg}deg)` }, { transform: `rotateY(${toDeg}deg)` }],
                    { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                );
            } catch (_) { /* ignore */ }
        }
    }

    function resetPhysicalCardFlip(animate) {
        document.querySelectorAll('.ebulsa-card-flipper.is-flipped').forEach((flipper) => {
            flipper.classList.remove('is-flipped');
            if (animate && typeof flipper.animate === 'function') {
                try {
                    flipper.animate(
                        [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }],
                        { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                    );
                } catch (_) { /* ignore */ }
            }
        });
        document.querySelectorAll('[data-physical-tap-hint], [data-ebulsa-tap-hint]').forEach((hint) => {
            hint.classList.remove('is-armed');
            hint.textContent = hint.hasAttribute('data-ebulsa-tap-hint') ? 'Tap card to select' : 'Tap card to flip';
        });
    }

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

            const maskedEl = cardEl.querySelector('.card-number--masked');
            const revealedEl = cardEl.querySelector('.card-number--revealed');
            const singlePanEl = !maskedEl && !revealedEl ? cardEl.querySelector('.card-number') : null;
            const vMasked = formatMaskedPan('4921', vCard.last4);
            const vRevealed = formatRevealedPan(vCard.fullNumber);
            if (maskedEl) maskedEl.textContent = vMasked;
            if (revealedEl) revealedEl.textContent = vRevealed;
            if (singlePanEl) {
                singlePanEl.setAttribute('data-pan-masked', vMasked);
                singlePanEl.setAttribute('data-pan-revealed', vRevealed);
                singlePanEl.textContent = cardEl.classList.contains('is-card-masked') ? vMasked : vRevealed;
            }

            const metaItems = cardEl.querySelectorAll('.card-meta-item');
            if (metaItems[0]) {
                const span = metaItems[0].querySelector('span');
                if (span) span.textContent = holder;
            }
            if (metaItems[1]) {
                const span = metaItems[1].querySelector('span');
                const expVal = vCard.expiry || '09/29';
                if (span) {
                    span.setAttribute('data-expiry-revealed', expVal);
                    span.textContent = cardEl.classList.contains('is-card-masked') ? '**/**' : expVal;
                }
            }
            const cvvMask = cardEl.querySelector('.card-cvv-value--masked');
            if (cvvMask) cvvMask.textContent = '***';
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

            const maskedEl = cardEl.querySelector('.card-number--masked');
            const revealedEl = cardEl.querySelector('.card-number--revealed');
            const singlePanEl = !maskedEl && !revealedEl ? cardEl.querySelector('.card-number') : null;
            const pMasked = formatMaskedPan('5380', pCard.last4);
            const pRevealed = formatRevealedPan(pCard.fullNumber);
            if (maskedEl) maskedEl.textContent = pMasked;
            if (revealedEl) revealedEl.textContent = pRevealed;
            if (singlePanEl) {
                singlePanEl.setAttribute('data-pan-masked', pMasked);
                singlePanEl.setAttribute('data-pan-revealed', pRevealed);
                singlePanEl.textContent = cardEl.classList.contains('is-card-masked') ? pMasked : pRevealed;
            }

            const metaItems = cardEl.querySelectorAll('.card-meta-item');
            if (metaItems[0]) {
                const span = metaItems[0].querySelector('span');
                if (span) span.textContent = holder;
            }
            if (metaItems[1]) {
                const span = metaItems[1].querySelector('span');
                const expVal = pCard.expiry || '11/29';
                if (span) {
                    span.setAttribute('data-expiry-revealed', expVal);
                    span.textContent = cardEl.classList.contains('is-card-masked') ? '**/**' : expVal;
                }
            }
            const cvvMask = cardEl.querySelector('.card-cvv-value--masked');
            if (cvvMask) cvvMask.textContent = '***';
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
        prewarmCardTextures();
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
            const cardEls = Array.from(stackEl.querySelectorAll('.wallet-stack-card'));

            if (!stage || !cardEls.length) return;
            if (cardEls.length === 1) {
                const onlyEl = cardEls[0];
                const onlyId = onlyEl.getAttribute('data-card-id') || 'physical';
                onlyEl.setAttribute('data-slot', 'front');
                stackEl.setAttribute('data-active-card', onlyId);
                stackEl.classList.add('js-ready');
                syncExternalCardUI(onlyId, onlyEl, false);

                if (onlyId === 'physical' && !stage.dataset.singleFlipBound) {
                    stage.dataset.singleFlipBound = '1';
                    const deckScope = stackEl.closest('.cards-deck-column') || stackEl.closest('.hero-card-wrap') || stackEl;
                    stage.addEventListener('click', (e) => {
                        if (e.target.closest('.card-eye-btn') || e.target.closest('button') || e.target.closest('a')) return;
                        if (!document.documentElement.classList.contains('eb-kb-nav') && document.activeElement === stage) {
                            stage.blur();
                        }
                        togglePhysicalCardFlip(deckScope);
                    });
                    stage.addEventListener('keydown', (e) => {
                        if (e.target.closest('.card-eye-btn')) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            togglePhysicalCardFlip(deckScope);
                        } else if (e.key === 'Escape') {
                            togglePhysicalCardFlip(deckScope, false);
                        }
                    });
                }
                return;
            }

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
            let cachedTopPad = 66;
            let cachedBotPad = 72;
            let cachedStageRect = null;

            function refreshStageRect() {
                cachedStageRect = stage.getBoundingClientRect();
                const cs = window.getComputedStyle(stage);
                const pt = parseFloat(cs.paddingTop);
                const pb = parseFloat(cs.paddingBottom);
                if (Number.isFinite(pt) && pt > 10) cachedTopPad = pt;
                if (Number.isFinite(pb) && pb > 10) cachedBotPad = pb;
            }
            refreshStageRect();

            if ('ResizeObserver' in window && sizer) {
                const ro = new ResizeObserver((entries) => {
                    for (const entry of entries) {
                        if (entry.contentRect.height > 40) {
                            cachedCardHeight = entry.contentRect.height;
                            cachedCardWidth = entry.contentRect.width;
                        }
                    }
                    refreshStageRect();
                    ensureLoop();
                });
                ro.observe(sizer);
            }

            window.addEventListener('scroll', () => { cachedStageRect = null; }, { passive: true });
            window.addEventListener('resize', () => { refreshStageRect(); }, { passive: true });

            const cardStates = new Map();
            cardEls.forEach((el) => {
                const isFront = el.getAttribute('data-slot') === 'front';
                cardStates.set(el, {
                    x: 0,
                    y: isFront ? 0 : -22,
                    scale: isFront ? 1 : 0.955,
                    rotZ: 0,
                    vx: 0, vy: 0, vScale: 0, vRotZ: 0
                });
            });

            const env = {
                fan: 0, vFan: 0,
                rearPeek: 0, vRearPeek: 0,
                nx: 0, vNx: 0,
                ny: 0, vNy: 0
            };

            let isExpanded = false;
            let isHoveringCards = false;
            let hoveredCardEl = null;
            let rawNX = 0;
            let rawNY = 0;
            let shuffleAnim = null;
            let rafId = null;
            let lastTime = 0;
            let idleCollapseTimer = 0;
            let armedForFlip = false;
            let armResetTimer = 0;

            const deckScope = stackEl.closest('.cards-deck-column') || stackEl.closest('.hero-card-wrap') || stackEl;

            function getFrontFlipper() {
                const { frontEl } = getFrontAndBack();
                return frontEl ? frontEl.querySelector('.ebulsa-card-flipper') : null;
            }

            function isFrontFlipped() {
                const fl = getFrontFlipper();
                return Boolean(fl && fl.classList.contains('is-flipped'));
            }

            function updateStackTapHint() {
                const hint = deckScope.querySelector('[data-ebulsa-tap-hint], [data-physical-tap-hint]');
                if (!hint) return;
                hint.classList.remove('is-armed');
                if (isFrontFlipped()) {
                    hint.textContent = 'Tap card to flip back';
                } else if (isExpanded) {
                    hint.textContent = 'Choose a card';
                    hint.classList.add('is-armed');
                } else if (armedForFlip) {
                    hint.textContent = 'Tap again to flip';
                    hint.classList.add('is-armed');
                } else {
                    hint.textContent = 'Tap card to select';
                }
            }

            function disarmFlip() {
                if (armResetTimer) {
                    window.clearTimeout(armResetTimer);
                    armResetTimer = 0;
                }
                armedForFlip = false;
                updateStackTapHint();
            }

            function armFlip() {
                if (armResetTimer) {
                    window.clearTimeout(armResetTimer);
                    armResetTimer = 0;
                }
                armedForFlip = true;
                updateStackTapHint();
                armResetTimer = window.setTimeout(() => {
                    armResetTimer = 0;
                    if (armedForFlip && !isFrontFlipped()) {
                        armedForFlip = false;
                        updateStackTapHint();
                    }
                }, 6000);
            }

            function setFrontCardFlipped(nextFlipped) {
                const fl = getFrontFlipper();
                if (!fl) return;
                const current = fl.classList.contains('is-flipped');
                if (current === nextFlipped) {
                    updateStackTapHint();
                    return;
                }
                const fromDeg = current ? 180 : 0;
                const toDeg = nextFlipped ? 180 : 0;
                fl.classList.toggle('is-flipped', nextFlipped);
                if (!nextFlipped) {
                    disarmFlip();
                } else {
                    if (armResetTimer) {
                        window.clearTimeout(armResetTimer);
                        armResetTimer = 0;
                    }
                    armedForFlip = false;
                }
                updateStackTapHint();
                ensureLoop();
                if (typeof fl.animate === 'function') {
                    try {
                        fl.animate(
                            [{ transform: `rotateY(${fromDeg}deg)` }, { transform: `rotateY(${toDeg}deg)` }],
                            { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                        );
                    } catch (_) { /* ignore */ }
                }
            }

            stackEl.classList.add('js-ready');

            function clearIdleCollapseTimer() {
                if (idleCollapseTimer) {
                    window.clearTimeout(idleCollapseTimer);
                    idleCollapseTimer = 0;
                }
            }

            function resetIdleCollapseTimer() {
                clearIdleCollapseTimer();
                if (!isExpanded) return;
                idleCollapseTimer = window.setTimeout(() => {
                    idleCollapseTimer = 0;
                    if (isExpanded && !shuffleAnim) {
                        setExpanded(false);
                    }
                }, IDLE_COLLAPSE_MS);
            }

            /* 100% GPU compositor-only transform (zero perspective / layout / repaint overhead) */
            function renderCardTransform(el, s) {
                el.style.transform =
                    `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) ` +
                    `rotate(${s.rotZ.toFixed(2)}deg) ` +
                    `scale(${s.scale.toFixed(4)})`;
            }

            function getFrontAndBack() {
                const frontEl = cardEls[0].getAttribute('data-slot') === 'front' ? cardEls[0] : cardEls[1];
                const backEl = frontEl === cardEls[0] ? cardEls[1] : cardEls[0];
                return { frontEl, backEl };
            }

            function getStageBounds() {
                const topPad = cachedTopPad;
                const botPad = cachedBotPad;
                return {
                    topPad,
                    botPad,
                    maxUp: Math.max(14, topPad - 4),
                    maxDown: Math.max(16, botPad - 4)
                };
            }

            function computeTargetsFromEnvelopes() {
                const { maxUp, maxDown } = getStageBounds();
                const { frontEl, backEl } = getFrontAndBack();

                const f = sCurve(env.fan);
                const peek = sCurve(env.rearPeek);

                const targets = new Map();

                if (!isExpanded) {
                    backEl.classList.remove('is-approached');

                    const restBackY = -Math.min(42, maxUp * 0.72);
                    const fanBackY = -Math.min(54, maxUp * 0.90);
                    const fanFrontY = Math.min(8, maxDown * 0.16);

                    targets.set(frontEl, {
                        x: lerp(0, 2, f) + env.nx * 1.8 * f,
                        y: lerp(0, fanFrontY, f) + env.ny * 1.2 * f,
                        scale: lerp(1, 1.003, f),
                        rotZ: lerp(0, 1.2, f) + env.nx * 0.2 * f
                    });

                    targets.set(backEl, {
                        x: lerp(0, -3, f) - env.nx * 1.2 * f,
                        y: lerp(restBackY, fanBackY, f) - env.ny * 1.0 * f,
                        scale: lerp(0.96, 0.946, f),
                        rotZ: lerp(0, -4.2, f) - env.nx * 0.25 * f
                    });
                } else {
                    backEl.classList.toggle('is-approached', peek > 0.5);

                    // Spread cleanly inside reserved topPad/botPad so cards NEVER clip into adjacent containers!
                    const expBackY = -Math.min(54, maxUp - 6);
                    const expBackPeekY = -maxUp;
                    const expFrontY = Math.min(62, maxDown - 6);
                    const expFrontPeekY = maxDown;

                    targets.set(backEl, {
                        x: 0,
                        y: lerp(expBackY, expBackPeekY, peek),
                        scale: lerp(0.985, 0.996, peek),
                        rotZ: 0
                    });

                    targets.set(frontEl, {
                        x: 0,
                        y: lerp(expFrontY, expFrontPeekY, peek),
                        scale: lerp(1, 0.994, peek),
                        rotZ: 0
                    });
                }

                return { targets, frontEl, backEl };
            }

            function applyTransformsImmediate() {
                env.fan = (!isExpanded && isHoveringCards) ? 1 : 0;
                env.vFan = 0;
                env.rearPeek = 0;
                env.vRearPeek = 0;
                env.nx = rawNX; env.vNx = 0;
                env.ny = rawNY; env.vNy = 0;

                const { targets } = computeTargetsFromEnvelopes();

                cardEls.forEach((el) => {
                    const t = targets.get(el);
                    const s = cardStates.get(el);
                    if (!t || !s) return;
                    s.x = t.x; s.y = t.y; s.scale = t.scale; s.rotZ = t.rotZ;
                    s.vx = s.vy = s.vScale = s.vRotZ = 0;
                    renderCardTransform(el, s);
                });
            }

            function evaluateShufflePose(anim, now) {
                const { maxUp, maxDown } = getStageBounds();
                const u = Math.min(1, Math.max(0, (now - anim.startTime) / anim.duration));
                const split = 0.46;

                // Strictly clamped within topPad/botPad so cards never clip topbar or promo banner mid-swap
                const apexIn = { x: -3, y: -maxUp, scale: 0.992, rotZ: -1.4 };
                const apexOut = { x: 3, y: maxDown, scale: 0.948, rotZ: 1.1 };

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

                const restBackY = -Math.min(42, maxUp * 0.72);
                const expBackY = -Math.min(58, maxUp - 4);
                const expFrontY = Math.min(62, maxDown - 4);

                const endIn = anim.expanded
                    ? { x: 0, y: expFrontY, scale: 1, rotZ: 0 }
                    : { x: 0, y: 0, scale: 1, rotZ: 0 };

                const endOut = anim.expanded
                    ? { x: 0, y: expBackY, scale: 0.985, rotZ: 0 }
                    : { x: 0, y: restBackY, scale: 0.96, rotZ: 0 };

                let poseIn;
                let poseOut;

                if (u < split) {
                    const k = easeInOutSine(u / split);
                    poseIn = {
                        x: lerp(anim.startIn.x, apexIn.x, k),
                        y: lerp(anim.startIn.y, apexIn.y, k),
                        scale: lerp(anim.startIn.scale, apexIn.scale, k),
                        rotZ: lerp(anim.startIn.rotZ, apexIn.rotZ, k)
                    };
                    poseOut = {
                        x: lerp(anim.startOut.x, apexOut.x, k),
                        y: lerp(anim.startOut.y, apexOut.y, k),
                        scale: lerp(anim.startOut.scale, apexOut.scale, k),
                        rotZ: lerp(anim.startOut.rotZ, apexOut.rotZ, k)
                    };
                } else {
                    const raw = (u - split) / (1 - split);
                    const k = easeInOutCubic(raw);
                    const focusBloom = Math.sin(raw * Math.PI) * 0.018;
                    poseIn = {
                        x: lerp(apexIn.x, endIn.x, k),
                        y: lerp(apexIn.y, endIn.y, k),
                        scale: lerp(apexIn.scale, endIn.scale, k) + focusBloom,
                        rotZ: lerp(apexIn.rotZ, endIn.rotZ, k)
                    };
                    poseOut = {
                        x: lerp(apexOut.x, endOut.x, k),
                        y: lerp(apexOut.y, endOut.y, k),
                        scale: lerp(apexOut.scale, endOut.scale, k),
                        rotZ: lerp(apexOut.rotZ, endOut.rotZ, k)
                    };
                }

                return { u, poseIn, poseOut };
            }

            function tick(now) {
                const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.033) : 0.016;
                lastTime = now;

                const { backEl } = getFrontAndBack();

                const fanTarget = (!isExpanded && !isFrontFlipped() && isHoveringCards) ? 1 : 0;
                const rearPeekTarget = (isExpanded && isHoveringCards && hoveredCardEl === backEl) ? 1 : 0;
                const nxTarget = isHoveringCards ? rawNX : 0;
                const nyTarget = isHoveringCards ? rawNY : 0;

                [env.fan, env.vFan] = smoothDamp(env.fan, fanTarget, env.vFan, fanTarget ? 0.085 : 0.11, dt);
                [env.rearPeek, env.vRearPeek] = smoothDamp(env.rearPeek, rearPeekTarget, env.vRearPeek, 0.10, dt);
                [env.nx, env.vNx] = smoothDamp(env.nx, nxTarget, env.vNx, 0.12, dt);
                [env.ny, env.vNy] = smoothDamp(env.ny, nyTarget, env.vNy, 0.12, dt);

                const { targets } = computeTargetsFromEnvelopes();
                let settled = true;

                if (
                    Math.abs(fanTarget - env.fan) > 0.003 ||
                    Math.abs(rearPeekTarget - env.rearPeek) > 0.003 ||
                    Math.abs(nxTarget - env.nx) > 0.003 ||
                    Math.abs(nyTarget - env.ny) > 0.003
                ) {
                    settled = false;
                }

                if (shuffleAnim) {
                    settled = false;
                    const { u, poseIn, poseOut } = evaluateShufflePose(shuffleAnim, now);

                    const sIn = cardStates.get(shuffleAnim.incomingEl);
                    const sOut = cardStates.get(shuffleAnim.outgoingEl);

                    if (sIn) {
                        sIn.x = poseIn.x; sIn.y = poseIn.y; sIn.scale = poseIn.scale; sIn.rotZ = poseIn.rotZ;
                        sIn.vx = sIn.vy = sIn.vScale = sIn.vRotZ = 0;
                        renderCardTransform(shuffleAnim.incomingEl, sIn);
                    }
                    if (sOut) {
                        sOut.x = poseOut.x; sOut.y = poseOut.y; sOut.scale = poseOut.scale; sOut.rotZ = poseOut.rotZ;
                        sOut.vx = sOut.vy = sOut.vScale = sOut.vRotZ = 0;
                        renderCardTransform(shuffleAnim.outgoingEl, sOut);
                    }

                    if (u >= 1) {
                        shuffleAnim = null;
                        if (isExpanded) resetIdleCollapseTimer();
                    }
                } else {
                    for (let i = 0; i < cardEls.length; i++) {
                        const el = cardEls[i];
                        const t = targets.get(el);
                        const s = cardStates.get(el);
                        if (!t || !s) continue;

                        const st = el === backEl ? 0.14 : 0.16;

                        [s.x, s.vx] = smoothDamp(s.x, t.x, s.vx, st, dt);
                        [s.y, s.vy] = smoothDamp(s.y, t.y, s.vy, st, dt);
                        [s.scale, s.vScale] = smoothDamp(s.scale, t.scale, s.vScale, st, dt);
                        [s.rotZ, s.vRotZ] = smoothDamp(s.rotZ, t.rotZ, s.vRotZ, st, dt);

                        const delta =
                            Math.abs(t.x - s.x) +
                            Math.abs(t.y - s.y) +
                            Math.abs(t.rotZ - s.rotZ) +
                            Math.abs(t.scale - s.scale) * 100;

                        const speed =
                            Math.abs(s.vx) +
                            Math.abs(s.vy) +
                            Math.abs(s.vRotZ) +
                            Math.abs(s.vScale) * 100;

                        if (delta > 0.06 || speed > 0.08) {
                            settled = false;
                        } else {
                            // Snap cleanly to final rest pose to avoid sub-pixel jitter
                            s.x = t.x; s.y = t.y; s.scale = t.scale; s.rotZ = t.rotZ;
                            s.vx = s.vy = s.vScale = s.vRotZ = 0;
                        }

                        renderCardTransform(el, s);
                    }
                }

                if (!settled) {
                    rafId = window.requestAnimationFrame(tick);
                } else {
                    rafId = null;
                    lastTime = 0;
                    window.__ebulsaCardAnimating = false;
                }
            }

            function ensureLoop() {
                if (rafId === null) {
                    lastTime = 0;
                    window.__ebulsaCardAnimating = true;
                    rafId = window.requestAnimationFrame(tick);
                }
            }

            function setExpanded(nextExpanded) {
                if (isExpanded === nextExpanded) {
                    if (isExpanded) resetIdleCollapseTimer();
                    return;
                }
                isExpanded = nextExpanded;
                stackEl.classList.toggle('is-expanded', isExpanded);

                if (nextExpanded) {
                    resetPhysicalCardFlip(true);
                    disarmFlip();
                    env.fan = 0;
                    env.vFan = 0;
                    resetIdleCollapseTimer();
                } else {
                    clearIdleCollapseTimer();
                    env.rearPeek = 0;
                    env.vRearPeek = 0;
                    cardEls.forEach((c) => c.classList.remove('is-approached'));
                }
                updateStackTapHint();
                ensureLoop();
            }

            function swapToCard(targetCardId, armAfterSwap) {
                if (shuffleAnim) return;
                const { frontEl: currentFront } = getFrontAndBack();
                const incomingEl = cardEls.find((c) => c.getAttribute('data-card-id') === targetCardId);
                if (!currentFront || !incomingEl || currentFront === incomingEl) {
                    if (isExpanded) setExpanded(false);
                    if (armAfterSwap) armFlip();
                    return;
                }
                resetPhysicalCardFlip(false);
                if (isExpanded) {
                    isExpanded = false;
                    stackEl.classList.remove('is-expanded');
                    clearIdleCollapseTimer();
                    cardEls.forEach((c) => c.classList.remove('is-approached'));
                }

                const sIn = cardStates.get(incomingEl);
                const sOut = cardStates.get(currentFront);

                shuffleAnim = {
                    targetId: targetCardId,
                    incomingEl,
                    outgoingEl: currentFront,
                    startTime: performance.now(),
                    duration: 500,
                    expanded: false,
                    swapped: false,
                    startIn: { x: sIn.x, y: sIn.y, scale: sIn.scale, rotZ: sIn.rotZ },
                    startOut: { x: sOut.x, y: sOut.y, scale: sOut.scale, rotZ: sOut.rotZ }
                };

                if (armAfterSwap) armFlip();
                ensureLoop();
            }

            stage.addEventListener('pointerenter', () => {
                refreshStageRect();
            }, { passive: true });

            stage.addEventListener('pointerdown', (e) => {
                if (e.target.closest('.card-eye-btn')) return;
                if (e.pointerType !== 'keyboard') {
                    document.documentElement.classList.remove('eb-kb-nav');
                }
                refreshStageRect();
                if (isExpanded) resetIdleCollapseTimer();
            }, { passive: true });

            stage.addEventListener('pointermove', (e) => {
                if (e.pointerType === 'touch') return;
                if (!cachedStageRect) refreshStageRect();
                const rect = cachedStageRect;
                if (!rect || !rect.width || !rect.height) return;

                const { topPad, maxUp, maxDown } = getStageBounds();
                const relX = e.clientX - rect.left;
                const relY = e.clientY - rect.top - topPad;
                const cardHit = e.target.closest('.wallet-stack-card');
                const expandExtra = isExpanded ? maxDown : 0;

                if (!isHoveringCards) {
                    const inTightBox =
                        relX >= 0 &&
                        relX <= cachedCardWidth &&
                        relY >= -maxUp &&
                        relY <= cachedCardHeight + expandExtra;

                    if (!cardHit && !inTightBox) return;
                    isHoveringCards = true;
                } else {
                    const topAllowance = -(maxUp + 12);
                    const botAllowance = cachedCardHeight + expandExtra + 16;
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
                    const { frontEl, backEl } = getFrontAndBack();
                    const frontState = cardStates.get(frontEl);
                    const seam = frontState ? frontState.y : cachedCardHeight * 0.28;
                    hoveredCardEl = relY < seam ? backEl : frontEl;
                }

                rawNX = Math.max(-0.5, Math.min(0.5, relX / Math.max(1, cachedCardWidth) - 0.5));
                rawNY = Math.max(-0.5, Math.min(0.5, relY / Math.max(1, cachedCardHeight) - 0.5));

                ensureLoop();
            }, { passive: true });

            stage.addEventListener('pointerleave', () => {
                isHoveringCards = false;
                hoveredCardEl = null;
                rawNX = 0;
                rawNY = 0;
                cardEls.forEach((c) => c.classList.remove('is-approached'));
                ensureLoop();
            }, { passive: true });

            stage.addEventListener('click', (e) => {
                if (e.target.closest('.card-eye-btn') || e.target.closest('button') || e.target.closest('a')) return;
                // Prevent pointer/touch tap from leaving a focus ring / blue highlight on the stage
                if (!document.documentElement.classList.contains('eb-kb-nav') && document.activeElement === stage) {
                    stage.blur();
                }

                if (shuffleAnim) return;

                // If front card is flipped to its back, tapping flips it cleanly back to the front
                if (isFrontFlipped()) {
                    setFrontCardFlipped(false);
                    return;
                }

                // 2 cards:
                // 1) Resting stack -> tap opens selection menu
                // 2) Already chosen card (armed) -> tap again flips it
                if (!isExpanded) {
                    if (armedForFlip) {
                        setFrontCardFlipped(true);
                    } else {
                        setExpanded(true);
                    }
                    return;
                }

                // Selection menu open: pick rear card (swap forward + arm) or front card (confirm + arm)
                const rect = cachedStageRect || stage.getBoundingClientRect();
                const { topPad } = getStageBounds();
                const clickRelY = e.clientY - rect.top - topPad;
                const { frontEl, backEl } = getFrontAndBack();
                const frontState = cardStates.get(frontEl);
                const seamThreshold = frontState ? frontState.y : cachedCardHeight * 0.28;

                const clickedBackCard = e.target.closest('[data-slot="back"]') || clickRelY < seamThreshold;
                if (clickedBackCard && backEl) {
                    const nextId = backEl.getAttribute('data-card-id');
                    if (nextId) swapToCard(nextId, true);
                } else {
                    setExpanded(false);
                    armFlip();
                }
            });

            stage.addEventListener('keydown', (e) => {
                if (e.target.closest('.card-eye-btn')) return;
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (isFrontFlipped()) setFrontCardFlipped(false);
                    else if (!isExpanded) {
                        if (armedForFlip) setFrontCardFlipped(true);
                        else setExpanded(true);
                    } else {
                        setExpanded(false);
                        armFlip();
                    }
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    const { backEl } = getFrontAndBack();
                    if (backEl) swapToCard(backEl.getAttribute('data-card-id'), true);
                } else if (e.key === 'Escape') {
                    if (isFrontFlipped()) setFrontCardFlipped(false);
                    else if (isExpanded) setExpanded(false);
                    else if (armedForFlip) disarmFlip();
                }
            });

            document.addEventListener('pointerdown', (e) => {
                if (!stackEl.contains(e.target)) {
                    if (isExpanded) setExpanded(false);
                    if (armedForFlip && !isFrontFlipped()) disarmFlip();
                }
            }, { passive: true });

            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && isExpanded) setExpanded(false);
            });

            applyTransformsImmediate();
            updateStackTapHint();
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
