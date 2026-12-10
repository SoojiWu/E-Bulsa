/*!
 * E-Bulsa — Cards Page Controller (pages/cards.html)
 * • Partner E-Wallet Multi-Card Fan-Out Stack: GCash, GoTyme, MariBank, GrabPay
 *   (Hover fan-out, click-to-expand, 5s idle auto-return, arc-shuffle swap, 3D flip & picker FLIP glide)
 * • Separated Native E-Bulsa Virtual & Physical Card Controls
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Money = global.EBulsaMoney;
    const Shell = global.EBulsaShell;
    const Cards = global.EBulsaCards;

    const MASK_SCOPES_KEY = 'ebulsa_masked_scopes';
    const IDLE_COLLAPSE_MS = 5000;
    const PROVIDER_ORDER = ['gcash', 'gotyme', 'maribank', 'grabpay'];

    const PROVIDERS = {
        gcash: {
            key: 'gcash',
            short: 'GCash',
            name: 'GCash Visa',
            network: 'Visa',
            issuer: 'Issued by G-Xchange, Inc. \u00B7 Visa',
            bin: '4000',
            art: '../assets/cards/gcash-card.svg',
            sampleExp: '12/28'
        },
        gotyme: {
            key: 'gotyme',
            short: 'GoTyme',
            name: 'GoTyme Visa Debit',
            network: 'Visa Debit',
            issuer: 'GoTyme Bank Corp. \u00B7 Visa Debit',
            bin: '4376',
            art: '../assets/cards/gotyme-card.svg',
            sampleExp: '05/28'
        },
        maribank: {
            key: 'maribank',
            short: 'MariBank',
            name: 'MariBank MariCard',
            network: 'Mastercard',
            issuer: 'MariBank Philippines \u00B7 Mastercard',
            bin: '5339',
            art: '../assets/cards/maribank-card.svg',
            sampleExp: '08/29'
        },
        grabpay: {
            key: 'grabpay',
            short: 'GrabPay',
            name: 'GrabPay Mastercard',
            network: 'Mastercard',
            issuer: 'GrabPay Philippines \u00B7 Mastercard',
            bin: '5289',
            art: '../assets/cards/grabpay-card.svg',
            sampleExp: '10/29'
        }
    };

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

    let activeView = 'linked'; // 'linked' | 'ebulsa'
    let activeProvider = 'gcash';
    let deckOrder = []; // Ordered top-to-back: [frontKey, back1Key, back2Key, back3Key]
    let isSettingUpNew = false;
    let isEditingLinked = false;
    let isFlipped = false;
    let armedForFlip = false;
    let armResetTimer = 0;
    const activeWaapiAnims = [];
    let partnerStackCtrl = null;

    function updatePartnerTapHint() {
        const hintEl = document.getElementById('partner-tap-hint');
        if (!hintEl) return;
        const count = deckOrder.length;
        const expanded = Boolean(partnerStackCtrl && partnerStackCtrl.isExpanded && partnerStackCtrl.isExpanded());
        hintEl.classList.remove('is-armed');
        if (isFlipped) {
            hintEl.textContent = 'Tap card to flip back';
        } else if (count < 2) {
            hintEl.textContent = 'Tap card to flip';
        } else if (expanded) {
            hintEl.textContent = 'Choose a card';
            hintEl.classList.add('is-armed');
        } else if (armedForFlip) {
            hintEl.textContent = 'Tap again to flip';
            hintEl.classList.add('is-armed');
        } else {
            hintEl.textContent = 'Tap card to select';
        }
    }

    function disarmCardForFlip() {
        if (armResetTimer) {
            clearTimeout(armResetTimer);
            armResetTimer = 0;
        }
        armedForFlip = false;
        updatePartnerTapHint();
    }

    function armCardForFlip() {
        if (armResetTimer) {
            clearTimeout(armResetTimer);
            armResetTimer = 0;
        }
        armedForFlip = true;
        updatePartnerTapHint();
        armResetTimer = setTimeout(() => {
            armResetTimer = 0;
            if (armedForFlip && !isFlipped) {
                armedForFlip = false;
                updatePartnerTapHint();
            }
        }, 6000);
    }

    function setPartnerFrontFlipped(nextFlipped) {
        const frontFlipper = document.querySelector('#partner-stack-mount .partner-stack-card[data-slot="0"] .partner-card-flipper');
        if (!frontFlipper || isFlipped === nextFlipped) {
            updatePartnerTapHint();
            return;
        }
        const fromDeg = isFlipped ? 180 : 0;
        isFlipped = nextFlipped;
        const toDeg = isFlipped ? 180 : 0;
        if (!isFlipped) {
            disarmCardForFlip();
        } else if (armResetTimer) {
            clearTimeout(armResetTimer);
            armResetTimer = 0;
            armedForFlip = false;
        }
        frontFlipper.classList.toggle('is-flipped', isFlipped);
        updatePartnerTapHint();
        runWaapi(
            frontFlipper,
            [
                { transform: `rotateY(${fromDeg}deg)` },
                { transform: `rotateY(${toDeg}deg)` }
            ],
            { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
    }

    function cancelActiveWaapi() {
        while (activeWaapiAnims.length) {
            const anim = activeWaapiAnims.pop();
            try { anim.cancel(); } catch (_) { /* ignore */ }
        }
    }

    function runWaapi(el, keyframes, options) {
        if (!el || typeof el.animate !== 'function') return null;
        try {
            const anim = el.animate(keyframes, options);
            activeWaapiAnims.push(anim);
            return anim;
        } catch (_) {
            return null;
        }
    }

    // GPU-composited FLIP glide via Web Animations API:
    // Glides the chosen card seamlessly from its picker thumbnail onto the front of the Partner Stack
    function animateCardGlideFromRect(firstRect) {
        const stageEl = document.getElementById('partner-card-stage');
        const controlsCol = document.getElementById('partner-controls-column');
        const switcherBar = document.getElementById('partner-switcher-bar');
        const captionWrap = document.getElementById('partner-card-caption');
        if (!stageEl || stageEl.style.display === 'none') return;

        cancelActiveWaapi();

        const frontCardEl = stageEl.querySelector('.partner-stack-card[data-slot="0"]') || stageEl;
        const lastRect = frontCardEl.getBoundingClientRect();
        if (!lastRect.width || !lastRect.height) return;

        let startTransform = 'translate3d(0, 42px, 0) scale(0.86)';
        if (firstRect && firstRect.width > 20 && firstRect.height > 20) {
            const dx = firstRect.left - lastRect.left;
            const dy = firstRect.top - lastRect.top;
            const sx = Math.max(0.25, Math.min(1.15, firstRect.width / lastRect.width));
            const sy = Math.max(0.25, Math.min(1.15, firstRect.height / lastRect.height));
            startTransform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
        }

        const flipper = frontCardEl.querySelector('.partner-card-flipper') || frontCardEl;
        flipper.style.transformOrigin = '0 0';

        const cardAnim = runWaapi(
            flipper,
            [
                { transform: startTransform, opacity: 0.75 },
                { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 }
            ],
            { duration: 600, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
        );

        const cleanupOrigin = () => { flipper.style.transformOrigin = ''; };
        if (cardAnim) {
            cardAnim.onfinish = cleanupOrigin;
            cardAnim.oncancel = cleanupOrigin;
        } else {
            cleanupOrigin();
        }

        if (controlsCol && controlsCol.style.display !== 'none') {
            runWaapi(
                controlsCol,
                [
                    { transform: 'translate3d(32px, 0, 0)', opacity: 0 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 }
                ],
                { duration: 480, delay: 80, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
            );
        }

        if (switcherBar && switcherBar.style.display !== 'none') {
            runWaapi(
                switcherBar,
                [
                    { transform: 'translate3d(0, -10px, 0)', opacity: 0 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 }
                ],
                { duration: 360, delay: 70, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
            );
        }

        if (captionWrap && captionWrap.style.display !== 'none') {
            runWaapi(
                captionWrap,
                [
                    { transform: 'translate3d(0, 10px, 0)', opacity: 0 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 }
                ],
                { duration: 360, delay: 120, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
            );
        }
    }

    function animateCardLinkedSettle() {
        const frontFlipper = document.querySelector('#partner-stack-mount .partner-stack-card[data-slot="0"] .partner-card-flipper');
        const manageEl = document.getElementById('partner-manage-pane');
        if (frontFlipper) {
            runWaapi(
                frontFlipper,
                [
                    { transform: 'scale(0.968)' },
                    { transform: 'scale(1.016)', offset: 0.55 },
                    { transform: 'scale(1)' }
                ],
                { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
        }
        if (manageEl && manageEl.style.display !== 'none') {
            runWaapi(
                manageEl,
                [
                    { transform: 'translate3d(0, 14px, 0)', opacity: 0.2 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 }
                ],
                { duration: 360, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
            );
        }
    }

    function animateEmptyCardGlide() {
        const emptyCardEl = document.getElementById('partner-empty-card');
        if (!emptyCardEl || emptyCardEl.style.display === 'none') return;
        runWaapi(
            emptyCardEl,
            [
                { transform: 'translate3d(0, 22px, 0) scale(0.94)', opacity: 0.2 },
                { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
            ],
            { duration: 440, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
        );
    }

    function getLinkedProviderKeys() {
        const user = Store ? Store.getActiveUser() : null;
        if (!user || !user.linkedCards) return [];
        return PROVIDER_ORDER.filter((k) => Boolean(user.linkedCards[k]));
    }

    function computeDeckOrder(linkedKeys) {
        const activeInDeck = linkedKeys.includes(activeProvider) || isSettingUpNew;
        const desired = [];
        if (activeInDeck && PROVIDERS[activeProvider]) {
            desired.push(activeProvider);
        }
        // Keep previous relative stack order for stability across swaps
        deckOrder.forEach((k) => {
            if (!desired.includes(k) && linkedKeys.includes(k)) desired.push(k);
        });
        linkedKeys.forEach((k) => {
            if (!desired.includes(k)) desired.push(k);
        });
        deckOrder = desired;
        if (deckOrder.length > 0 && deckOrder[0] !== activeProvider) {
            activeProvider = deckOrder[0];
        }
        return deckOrder;
    }

    function openPartnerPickerModal() {
        const modal = document.getElementById('partner-picker-modal');
        if (!modal) return;
        const user = Store ? Store.getActiveUser() : null;
        PROVIDER_ORDER.forEach((key) => {
            const meta = PROVIDERS[key];
            const rec = user && user.linkedCards ? user.linkedCards[key] : null;
            const badge = modal.querySelector(`[data-picker-status="${key}"]`);
            if (badge && meta) {
                badge.textContent = rec ? `\u2022\u2022${rec.last4}` : meta.network;
                badge.classList.toggle('is-linked', Boolean(rec));
            }
        });
        modal.style.pointerEvents = '';
        modal.hidden = false;

        runWaapi(modal, [{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: 'ease-out' });
        const dialog = modal.querySelector('.partner-picker-dialog');
        if (dialog) {
            runWaapi(
                dialog,
                [
                    { transform: 'translate3d(0, 18px, 0) scale(0.95)', opacity: 0 },
                    { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
                ],
                { duration: 270, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
            );
        }
    }

    function closePartnerPickerModal(smoothFade) {
        const modal = document.getElementById('partner-picker-modal');
        if (!modal || modal.hidden) return;
        if (smoothFade && typeof modal.animate === 'function') {
            modal.style.pointerEvents = 'none';
            const fade = modal.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
            fade.onfinish = () => {
                modal.hidden = true;
                modal.style.pointerEvents = '';
                try { fade.cancel(); } catch (_) { /* ignore */ }
            };
        } else {
            modal.hidden = true;
            modal.style.pointerEvents = '';
        }
    }

    function loadMaskMap() {
        try {
            const raw = localStorage.getItem(MASK_SCOPES_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    function saveMaskMap(map) {
        try {
            localStorage.setItem(MASK_SCOPES_KEY, JSON.stringify(map));
        } catch (_) { /* ignore */ }
    }

    function isProviderMasked(providerKey) {
        const map = loadMaskMap();
        return Boolean(map[`partner-${providerKey}`]);
    }

    function setProviderMasked(providerKey, hidden) {
        const map = loadMaskMap();
        map[`partner-${providerKey}`] = Boolean(hidden);
        saveMaskMap(map);
    }

    function randomDigits(len) {
        let out = '';
        for (let i = 0; i < len; i += 1) out += String(Math.floor(Math.random() * 10));
        return out;
    }

    function formatPanSpaced(raw, wideGap) {
        const digits = String(raw || '').replace(/\D/g, '').slice(0, 16);
        const groups = digits.match(/.{1,4}/g) || [];
        return groups.join(wideGap ? ' \u00A0' : ' ');
    }

    function formatPanAsterisk(raw) {
        const digits = String(raw || '').replace(/\D/g, '');
        const last4 = digits.length >= 4 ? digits.slice(-4) : '0000';
        return `**** \u00A0**** \u00A0**** \u00A0${last4}`;
    }

    function formatExpiryInput(val) {
        const digits = String(val || '').replace(/\D/g, '').slice(0, 4);
        if (digits.length <= 2) return digits;
        return `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }

    function getLinkedCardRecord(providerKey) {
        const user = Store ? Store.getActiveUser() : null;
        if (!user || !user.linkedCards) return null;
        return user.linkedCards[providerKey] || null;
    }

    function createPartnerStackCardNode(providerKey) {
        const meta = PROVIDERS[providerKey] || PROVIDERS.gcash;
        const wrap = document.createElement('div');
        wrap.className = 'partner-stack-card';
        wrap.setAttribute('data-provider', providerKey);
        wrap.setAttribute('data-slot', '0');

        wrap.innerHTML =
            `<div class="partner-card-flipper" data-provider="${providerKey}">` +
                /* FRONT: 100% Pure Clean Replica Artwork (No Details on Front!) */
                `<article class="partner-card-face partner-card-face--front" data-provider="${providerKey}" aria-label="${meta.name} Front">` +
                    `<img src="${meta.art}" alt="${meta.name} Card" class="partner-card-art">` +
                    `<div class="card-frozen-veil" aria-hidden="true"><strong>Card frozen</strong><small>Linked charges paused</small></div>` +
                `</article>` +
                /* BACK: All Card Details (PAN + Eyeball, Signature/CVV2, Cardholder, Expiry, Account Ref) */
                `<article class="partner-card-face partner-card-face--back" data-provider="${providerKey}" aria-label="${meta.name} Back">` +
                    `<div class="card-back-magstripe" aria-hidden="true"></div>` +
                    `<div class="card-back-body">` +
                        `<div class="card-back-top"><span class="card-back-issuer">${meta.issuer}</span><span class="card-back-holo" aria-hidden="true"></span></div>` +
                        `<div class="card-back-pan-row">` +
                            `<p class="card-back-pan" data-role="back-pan"></p>` +
                            `<button type="button" class="card-eye-btn" data-partner-eye="${providerKey}" aria-pressed="false" aria-label="Hide ${meta.short} card details" title="Hide ${meta.short} card details">` +
                                `<svg class="eye-icon--open" viewBox="0 0 24 24" fill="none" aria-hidden="true">` +
                                    `<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>` +
                                    `<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2.2"/>` +
                                `</svg>` +
                                `<svg class="eye-icon--closed" viewBox="0 0 24 24" fill="none" aria-hidden="true">` +
                                    `<path d="M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.2A10.7 10.7 0 0 1 12 5c6.2 0 10 7 10 7a17.6 17.6 0 0 1-3.9 4.7M6.3 6.3A17.7 17.7 0 0 0 2 12s3.8 7 10 7c1.6 0 3.1-.4 4.4-1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
                                `</svg>` +
                            `</button>` +
                        `</div>` +
                        `<div class="card-back-sig-row">` +
                            `<div class="card-back-sig-strip" aria-hidden="true"></div>` +
                            `<div class="card-back-cvv-box"><small>CVV2</small><strong data-role="back-cvv"></strong></div>` +
                        `</div>` +
                        `<div class="card-back-meta-row">` +
                            `<div><small>CARDHOLDER</small><strong data-role="back-holder"></strong></div>` +
                            `<div><small>EXP DATE</small><strong data-role="back-expiry"></strong></div>` +
                            `<div><small>ACCOUNT / REF</small><strong data-role="back-ref"></strong></div>` +
                            `<span class="card-back-network">BancNet</span>` +
                        `</div>` +
                    `</div>` +
                    `<div class="card-frozen-veil" aria-hidden="true"><strong>Card frozen</strong><small>Linked charges paused</small></div>` +
                `</article>` +
            `</div>`;
        return wrap;
    }

    function updateSingleStackCardContent(cardNode, providerKey, draftForActive) {
        const meta = PROVIDERS[providerKey] || PROVIDERS.gcash;
        const user = Store ? Store.getActiveUser() : null;
        const record = getLinkedCardRecord(providerKey);
        const hidden = isProviderMasked(providerKey);
        const isFront = providerKey === activeProvider;
        const draft = isFront ? draftForActive : null;

        const frontFace = cardNode.querySelector('.partner-card-face--front');
        const backFace = cardNode.querySelector('.partner-card-face--back');
        const flipper = cardNode.querySelector('.partner-card-flipper');
        const frozenFlag = Boolean(record && record.frozen);
        if (frontFace) frontFace.classList.toggle('is-frozen', frozenFlag);
        if (backFace) backFace.classList.toggle('is-frozen', frozenFlag);
        if (flipper) flipper.classList.toggle('is-flipped', Boolean(isFront && isFlipped));

        const defaultHolder = user && user.cardholderName ? user.cardholderName : 'E-BULSA USER';
        const defaultMob = user && user.mobile ? user.mobile : '0917 000 0000';

        const rawPan = draft
            ? (draft.cardNumber || `${meta.bin} 0000 0000 0000`)
            : (record ? record.fullNumber : `${meta.bin} 0000 0000 0000`);
        const rawHolder = (draft ? draft.cardholderName : (record ? record.cardholderName : defaultHolder)) || defaultHolder;
        const rawExp = (draft ? draft.expiry : (record ? record.expiry : meta.sampleExp)) || meta.sampleExp;
        const rawCvv = (draft ? draft.cvv : (record ? record.cvv : '000')) || '000';
        const rawRef = (draft ? draft.linkedAccount : (record ? record.linkedAccount : defaultMob)) || defaultMob;

        const digitsOnly = String(rawPan).replace(/\D/g, '');
        const displayPan = hidden
            ? formatPanAsterisk(digitsOnly.padEnd(16, '0'))
            : (digitsOnly.length ? formatPanSpaced(digitsOnly.padEnd(16, '0'), true) : `${meta.bin} \u00A00000 \u00A00000 \u00A00000`);

        const backPanEl = cardNode.querySelector('[data-role="back-pan"]');
        const backCvvEl = cardNode.querySelector('[data-role="back-cvv"]');
        const backHolderEl = cardNode.querySelector('[data-role="back-holder"]');
        const backExpEl = cardNode.querySelector('[data-role="back-expiry"]');
        const backRefEl = cardNode.querySelector('[data-role="back-ref"]');
        const eyeBtn = cardNode.querySelector('[data-partner-eye]');

        if (backPanEl) backPanEl.textContent = displayPan;
        if (backCvvEl) backCvvEl.textContent = hidden ? '***' : rawCvv;
        if (backHolderEl) backHolderEl.textContent = String(rawHolder).toUpperCase();
        if (backExpEl) backExpEl.textContent = hidden ? '**/**' : rawExp;
        if (backRefEl) backRefEl.textContent = hidden ? '**** ****' : rawRef;

        if (eyeBtn) {
            eyeBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
            eyeBtn.setAttribute('aria-label', hidden ? `Show ${meta.short} card details` : `Hide ${meta.short} card details`);
            eyeBtn.setAttribute('title', hidden ? `Show ${meta.short} card details` : `Hide ${meta.short} card details`);
        }
    }

    function renderPartnerStackDeck(overrideDraft) {
        const mount = document.getElementById('partner-stack-mount');
        const stageWrap = document.getElementById('partner-card-stage');
        const captionEl = document.getElementById('partner-card-caption-text');
        if (!mount || !stageWrap) return;

        const linkedKeys = getLinkedProviderKeys();
        const order = computeDeckOrder(linkedKeys);
        stageWrap.setAttribute('data-deck-count', String(order.length));

        // Remove stale cards no longer in deck
        Array.from(mount.querySelectorAll('.partner-stack-card')).forEach((el) => {
            const k = el.getAttribute('data-provider');
            if (!order.includes(k)) el.remove();
        });

        // Ensure each card in order exists and update its slot & details
        order.forEach((key, slotIdx) => {
            let cardNode = mount.querySelector(`.partner-stack-card[data-provider="${key}"]`);
            if (!cardNode) {
                cardNode = createPartnerStackCardNode(key);
                mount.appendChild(cardNode);
            }
            cardNode.setAttribute('data-slot', String(slotIdx));
            cardNode.style.zIndex = String(20 - slotIdx);
            updateSingleStackCardContent(cardNode, key, overrideDraft);
        });

        const meta = PROVIDERS[activeProvider] || PROVIDERS.gcash;
        const record = getLinkedCardRecord(activeProvider);
        if (captionEl) {
            const stackNote = order.length > 1 ? ` \u00B7 ${order.length} stacked` : '';
            captionEl.textContent = record
                ? `${meta.name} \u00B7 \u2022\u2022${record.last4}${record.frozen ? ' \u00B7 Frozen' : ''}${stackNote}`
                : `${meta.name}${stackNote}`;
        }

        const revealSwitch = document.getElementById('partner-reveal-switch');
        if (revealSwitch) revealSwitch.checked = !isProviderMasked(activeProvider);
        updatePartnerTapHint();

        if (partnerStackCtrl) {
            partnerStackCtrl.syncDeck();
        }
    }

    /* ==================== MULTI-CARD FAN-OUT & ARC-SHUFFLE ENGINE ==================== */
    function initPartnerStackEngine() {
        const stackWrap = document.getElementById('partner-card-stage');
        const stage = document.getElementById('partner-stack-inner');
        const sizer = stage ? stage.querySelector('.partner-stack-sizer') : null;
        const mount = document.getElementById('partner-stack-mount');
        if (!stackWrap || !stage || !mount) return null;

        let cachedCardHeight = (sizer && sizer.offsetHeight) ? sizer.offsetHeight : 320;
        let cachedCardWidth = (sizer && sizer.offsetWidth) ? sizer.offsetWidth : 508;
        let cachedTopPad = 34;
        let cachedBotPad = 36;
        let cachedStageRect = null;

        function refreshBounds() {
            cachedStageRect = stage.getBoundingClientRect();
            const cs = window.getComputedStyle(stage);
            const pt = parseFloat(cs.paddingTop);
            const pb = parseFloat(cs.paddingBottom);
            if (Number.isFinite(pt)) cachedTopPad = pt;
            if (Number.isFinite(pb)) cachedBotPad = pb;
            if (sizer && sizer.offsetHeight > 40) {
                cachedCardHeight = sizer.offsetHeight;
                cachedCardWidth = sizer.offsetWidth;
            }
        }
        refreshBounds();

        if ('ResizeObserver' in window && sizer) {
            const ro = new ResizeObserver(() => {
                refreshBounds();
                ensureLoop();
            });
            ro.observe(sizer);
        }
        window.addEventListener('resize', refreshBounds, { passive: true });
        window.addEventListener('scroll', () => { cachedStageRect = null; }, { passive: true });

        const cardStates = new Map();
        const env = {
            fan: 0, vFan: 0,
            nx: 0, vNx: 0,
            ny: 0, vNy: 0
        };

        let isExpanded = false;
        let isHovering = false;
        let hoveredProvider = null;
        let rawNX = 0;
        let rawNY = 0;
        let shuffleAnim = null;
        let rafId = 0;
        let lastTime = 0;
        let idleTimer = 0;

        function clearIdleTimer() {
            if (idleTimer) {
                clearTimeout(idleTimer);
                idleTimer = 0;
            }
        }

        function resetIdleTimer() {
            clearIdleTimer();
            if (!isExpanded) return;
            idleTimer = setTimeout(() => {
                idleTimer = 0;
                if (isExpanded && !shuffleAnim) setExpanded(false);
            }, IDLE_COLLAPSE_MS);
        }

        function setExpanded(next) {
            const cards = getOrderedCardEls();
            const allow = next && cards.length >= 2;
            if (isExpanded === allow) {
                updatePartnerTapHint();
                return;
            }
            isExpanded = allow;
            stackWrap.classList.toggle('is-expanded', isExpanded);
            if (isExpanded) {
                disarmCardForFlip();
                resetIdleTimer();
            } else {
                clearIdleTimer();
                cards.forEach((el) => el.classList.remove('is-approached'));
            }
            updatePartnerTapHint();
            ensureLoop();
        }

        function getOrderedCardEls() {
            return deckOrder
                .map((k) => mount.querySelector(`.partner-stack-card[data-provider="${k}"]`))
                .filter(Boolean);
        }

        function ensureState(el) {
            if (!cardStates.has(el)) {
                cardStates.set(el, {
                    x: 0, y: 0, scale: 1, rotZ: 0,
                    vx: 0, vy: 0, vScale: 0, vRotZ: 0
                });
            }
            return cardStates.get(el);
        }

        function renderCardTransform(el, s, isFront) {
            const tiltWeight = (!isExpanded && isFront && !shuffleAnim && !isFlipped) ? (0.45 + 0.55 * env.fan) : 0;
            const rotX = -env.ny * 4.5 * tiltWeight;
            const rotY = env.nx * 5.8 * tiltWeight;
            el.style.transform =
                `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0px) ` +
                `rotateX(${rotX.toFixed(2)}deg) ` +
                `rotateY(${rotY.toFixed(2)}deg) ` +
                `rotateZ(${s.rotZ.toFixed(2)}deg) ` +
                `scale(${s.scale.toFixed(4)})`;
        }

        function computeTargets() {
            const cards = getOrderedCardEls();
            const count = cards.length;
            const maxUp = Math.max(4, cachedTopPad - 3);
            const maxDown = Math.max(4, cachedBotPad - 3);
            const f = sCurve(env.fan);
            const targets = new Map();

            if (count <= 1) {
                if (cards[0]) {
                    targets.set(cards[0], {
                        x: env.nx * 1.6,
                        y: env.ny * 1.2,
                        scale: 1,
                        rotZ: env.nx * 0.2
                    });
                }
                return targets;
            }

            const backCount = count - 1;

            if (!isExpanded) {
                cards.forEach((el) => el.classList.remove('is-approached'));
                const fanFrontY = Math.min(8, maxDown * 0.22);

                // Front card (slot 0)
                targets.set(cards[0], {
                    x: lerp(0, 3, f) + env.nx * 1.8 * f,
                    y: lerp(0, fanFrontY, f) + env.ny * 1.2 * f,
                    scale: lerp(1, 1.004, f),
                    rotZ: lerp(0, 1.4, f) + env.nx * 0.22 * f
                });

                // Rear stacked cards (slot 1..backCount): generous higher peek at rest & tactile fan-out on hover
                for (let i = 1; i <= backCount; i += 1) {
                    const frac = i / backCount;
                    const restMaxSpan = Math.min(44 + (backCount - 1) * 14, maxUp * 0.76);
                    const fanMaxSpan = maxUp;
                    const restY = -(restMaxSpan * frac);
                    const fanY = -(fanMaxSpan * frac);
                    const restScale = 1 - i * 0.026;
                    const fanScale = restScale - 0.008;
                    const fanRot = -(3.4 + (i - 1) * 1.9);
                    const fanX = -3.4 * i;

                    targets.set(cards[i], {
                        x: lerp(0, fanX, f) - env.nx * 1.1 * f,
                        y: lerp(restY, fanY, f) - env.ny * 0.9 * f,
                        scale: lerp(restScale, fanScale, f),
                        rotZ: lerp(0, fanRot, f) - env.nx * 0.24 * f
                    });
                }
            } else {
                // Expanded fan: evenly spread all N cards from -maxUp (deepest rear) to +maxDown (front)
                const totalSpan = maxUp + maxDown;
                for (let i = 0; i < count; i += 1) {
                    const el = cards[i];
                    const prov = el.getAttribute('data-provider');
                    // i = 0 (front) -> +maxDown; i = count - 1 (furthest back) -> -maxUp
                    const u = (count - 1 - i) / Math.max(1, count - 1); // 0 at deepest rear, 1 at front
                    let targetY = -maxUp + u * totalSpan;
                    let targetScale = lerp(0.972, 1, u);
                    const isRearHovered = (i > 0 && isHovering && hoveredProvider === prov);
                    el.classList.toggle('is-approached', isRearHovered);
                    if (isRearHovered) {
                        targetY = Math.max(-maxUp - 3, targetY - 7);
                        targetScale += 0.012;
                    }
                    targets.set(el, {
                        x: 0,
                        y: targetY,
                        scale: targetScale,
                        rotZ: 0
                    });
                }
            }

            return targets;
        }

        function swapToProvider(targetKey) {
            if (!PROVIDERS[targetKey]) return;
            const cards = getOrderedCardEls();
            if (targetKey === activeProvider || cards.length < 2 || shuffleAnim) {
                setExpanded(false);
                return;
            }

            const incomingEl = mount.querySelector(`.partner-stack-card[data-provider="${targetKey}"]`);
            const outgoingEl = mount.querySelector(`.partner-stack-card[data-provider="${activeProvider}"]`);
            if (!incomingEl || !outgoingEl) return;

            // Reset front card flip before shuffling
            if (isFlipped) {
                isFlipped = false;
                mount.querySelectorAll('.partner-card-flipper').forEach((fl) => fl.classList.remove('is-flipped'));
            }

            clearIdleTimer();
            isExpanded = false;
            stackWrap.classList.remove('is-expanded');
            cards.forEach((el) => el.classList.remove('is-approached'));
            armCardForFlip();

            const inState = ensureState(incomingEl);
            const outState = ensureState(outgoingEl);

            shuffleAnim = {
                targetKey,
                incomingEl,
                outgoingEl,
                startTime: performance.now(),
                duration: 500,
                swapped: false,
                startIn: { x: inState.x, y: inState.y, scale: inState.scale, rotZ: inState.rotZ },
                startOut: { x: outState.x, y: outState.y, scale: outState.scale, rotZ: outState.rotZ }
            };
            ensureLoop();
        }

        function tick(now) {
            const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.033) : 0.016;
            lastTime = now;

            const cards = getOrderedCardEls();
            const fanTarget = (!isExpanded && !isFlipped && isHovering && cards.length >= 2) ? 1 : 0;
            const nxTarget = isHovering ? rawNX : 0;
            const nyTarget = isHovering ? rawNY : 0;

            [env.fan, env.vFan] = smoothDamp(env.fan, fanTarget, env.vFan, fanTarget > env.fan ? 0.14 : 0.17, dt);
            [env.nx, env.vNx] = smoothDamp(env.nx, nxTarget, env.vNx, 0.10, dt);
            [env.ny, env.vNy] = smoothDamp(env.ny, nyTarget, env.vNy, 0.10, dt);

            let stillMoving =
                Math.abs(env.fan - fanTarget) > 0.001 ||
                Math.abs(env.nx - nxTarget) > 0.001 ||
                Math.abs(env.ny - nyTarget) > 0.001;

            if (shuffleAnim) {
                stillMoving = true;
                const maxUp = Math.max(12, cachedTopPad - 3);
                const maxDown = Math.max(12, cachedBotPad - 3);
                const u = Math.min(1, Math.max(0, (now - shuffleAnim.startTime) / shuffleAnim.duration));
                const split = 0.46;

                const apexIn = { x: -4, y: -maxUp, scale: 0.994, rotZ: -1.6 };
                const apexOut = { x: 4, y: maxDown, scale: 0.948, rotZ: 1.2 };

                if (!shuffleAnim.swapped && u >= split) {
                    shuffleAnim.swapped = true;
                    activeProvider = shuffleAnim.targetKey;
                    isSettingUpNew = !getLinkedCardRecord(activeProvider);
                    isEditingLinked = false;
                    // Reorder deck with new activeProvider at slot 0
                    deckOrder = [activeProvider, ...deckOrder.filter((k) => k !== activeProvider)];
                    if (Store && Store.getActiveUser()) {
                        Store.updateLinkedCard('activeProvider', activeProvider);
                    }
                    syncPartnerCardsUI(true);
                }

                const backCount = Math.max(1, cards.length - 1);
                const restSlot1Y = -(Math.min(44 + (backCount - 1) * 14, maxUp * 0.76) * (1 / backCount));
                const endIn = { x: 0, y: 0, scale: 1, rotZ: 0 };
                const endOut = { x: 0, y: restSlot1Y, scale: 0.968, rotZ: 0 };

                let poseIn;
                let poseOut;
                if (u < split) {
                    const k = easeInOutSine(u / split);
                    poseIn = {
                        x: lerp(shuffleAnim.startIn.x, apexIn.x, k),
                        y: lerp(shuffleAnim.startIn.y, apexIn.y, k),
                        scale: lerp(shuffleAnim.startIn.scale, apexIn.scale, k),
                        rotZ: lerp(shuffleAnim.startIn.rotZ, apexIn.rotZ, k)
                    };
                    poseOut = {
                        x: lerp(shuffleAnim.startOut.x, apexOut.x, k),
                        y: lerp(shuffleAnim.startOut.y, apexOut.y, k),
                        scale: lerp(shuffleAnim.startOut.scale, apexOut.scale, k),
                        rotZ: lerp(shuffleAnim.startOut.rotZ, apexOut.rotZ, k)
                    };
                } else {
                    const raw = (u - split) / (1 - split);
                    const k = easeInOutCubic(raw);
                    const bloom = Math.sin(raw * Math.PI) * 0.016;
                    poseIn = {
                        x: lerp(apexIn.x, endIn.x, k),
                        y: lerp(apexIn.y, endIn.y, k),
                        scale: lerp(apexIn.scale, endIn.scale, k) + bloom,
                        rotZ: lerp(apexIn.rotZ, endIn.rotZ, k)
                    };
                    poseOut = {
                        x: lerp(apexOut.x, endOut.x, k),
                        y: lerp(apexOut.y, endOut.y, k),
                        scale: lerp(apexOut.scale, endOut.scale, k),
                        rotZ: lerp(apexOut.rotZ, endOut.rotZ, k)
                    };
                }

                const inS = ensureState(shuffleAnim.incomingEl);
                const outS = ensureState(shuffleAnim.outgoingEl);
                Object.assign(inS, poseIn, { vx: 0, vy: 0, vScale: 0, vRotZ: 0 });
                Object.assign(outS, poseOut, { vx: 0, vy: 0, vScale: 0, vRotZ: 0 });
                renderCardTransform(shuffleAnim.incomingEl, inS, true);
                renderCardTransform(shuffleAnim.outgoingEl, outS, false);

                // Smoothly settle any remaining 3rd/4th rear cards into their new slots
                const targets = computeTargets();
                getOrderedCardEls().forEach((el, idx) => {
                    if (el === shuffleAnim.incomingEl || el === shuffleAnim.outgoingEl) return;
                    const t = targets.get(el);
                    const s = ensureState(el);
                    if (!t) return;
                    [s.x, s.vx] = smoothDamp(s.x, t.x, s.vx, 0.15, dt);
                    [s.y, s.vy] = smoothDamp(s.y, t.y, s.vy, 0.15, dt);
                    [s.scale, s.vScale] = smoothDamp(s.scale, t.scale, s.vScale, 0.15, dt);
                    [s.rotZ, s.vRotZ] = smoothDamp(s.rotZ, t.rotZ, s.vRotZ, 0.15, dt);
                    renderCardTransform(el, s, idx === 0);
                });

                if (u >= 1) shuffleAnim = null;
            } else {
                const targets = computeTargets();
                const st = isExpanded ? 0.16 : 0.135;

                cards.forEach((el, idx) => {
                    const t = targets.get(el);
                    const s = ensureState(el);
                    if (!t) return;
                    [s.x, s.vx] = smoothDamp(s.x, t.x, s.vx, st, dt);
                    [s.y, s.vy] = smoothDamp(s.y, t.y, s.vy, st, dt);
                    [s.scale, s.vScale] = smoothDamp(s.scale, t.scale, s.vScale, st, dt);
                    [s.rotZ, s.vRotZ] = smoothDamp(s.rotZ, t.rotZ, s.vRotZ, st, dt);

                    if (
                        Math.abs(s.x - t.x) > 0.04 ||
                        Math.abs(s.y - t.y) > 0.04 ||
                        Math.abs(s.scale - t.scale) > 0.0004 ||
                        Math.abs(s.rotZ - t.rotZ) > 0.02
                    ) {
                        stillMoving = true;
                    }
                    renderCardTransform(el, s, idx === 0);
                });
            }

            if (stillMoving) {
                rafId = requestAnimationFrame(tick);
            } else {
                rafId = 0;
                lastTime = 0;
                if (global.EBulsaLiquidGlass) global.EBulsaLiquidGlass.setMotionActive(false);
            }
        }

        function ensureLoop() {
            if (!rafId) {
                lastTime = 0;
                if (global.EBulsaLiquidGlass) global.EBulsaLiquidGlass.setMotionActive(true);
                rafId = requestAnimationFrame(tick);
            }
        }

        function applyImmediate() {
            refreshBounds();
            const targets = computeTargets();
            getOrderedCardEls().forEach((el, idx) => {
                const t = targets.get(el);
                const s = ensureState(el);
                if (!t) return;
                s.x = t.x; s.y = t.y; s.scale = t.scale; s.rotZ = t.rotZ;
                s.vx = s.vy = s.vScale = s.vRotZ = 0;
                renderCardTransform(el, s, idx === 0);
            });
        }

        stage.addEventListener('pointerenter', () => {
            refreshBounds();
        }, { passive: true });

        stage.addEventListener('pointerdown', (e) => {
            if (e.target.closest('.card-eye-btn')) return;
            refreshBounds();
            if (isExpanded) resetIdleTimer();
        }, { passive: true });

        stage.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'touch') return;
            if (!cachedStageRect) refreshBounds();
            const rect = cachedStageRect;
            if (!rect || !rect.width || !rect.height) return;

            const relX = e.clientX - rect.left;
            const relY = e.clientY - rect.top - cachedTopPad;
            const hitCard = e.target.closest('.partner-stack-card');

            isHovering = true;
            hoveredProvider = hitCard ? hitCard.getAttribute('data-provider') : null;
            rawNX = Math.max(-0.5, Math.min(0.5, relX / Math.max(1, cachedCardWidth) - 0.5));
            rawNY = Math.max(-0.5, Math.min(0.5, relY / Math.max(1, cachedCardHeight) - 0.5));

            if (isExpanded) resetIdleTimer();
            ensureLoop();
        }, { passive: true });

        stage.addEventListener('pointerleave', () => {
            isHovering = false;
            hoveredProvider = null;
            rawNX = 0;
            rawNY = 0;
            getOrderedCardEls().forEach((el) => el.classList.remove('is-approached'));
            ensureLoop();
        }, { passive: true });

        stage.addEventListener('click', (e) => {
            if (e.target.closest('.card-eye-btn')) return;
            if (!document.documentElement.classList.contains('eb-kb-nav') && document.activeElement === stage) {
                stage.blur();
            }
            const cards = getOrderedCardEls();
            if (!cards.length || shuffleAnim) return;

            // If front card is flipped to its back, tapping flips it cleanly back to the front
            if (isFlipped) {
                setPartnerFrontFlipped(false);
                return;
            }

            // Single card: tapping directly flips front <-> back
            if (cards.length < 2) {
                setPartnerFrontFlipped(true);
                return;
            }

            // 2+ cards:
            // 1) Resting stack -> tap opens the fanned-out card selection menu
            // 2) Already chosen card (armed) -> tap again flips it to show details
            if (!isExpanded) {
                if (armedForFlip) {
                    setPartnerFrontFlipped(true);
                } else {
                    setExpanded(true);
                }
                return;
            }

            // Selection menu is open: pick a card (rear swaps forward & arms; front confirms & arms)
            // Forgiving hit detection so slightly off-edge finger taps still select the intended card
            let clickedCard = e.target.closest('.partner-stack-card');
            if (!clickedCard && typeof e.clientY === 'number') {
                // Check cards from front (0) to deepest back (count-1) by visible vertical band
                const clickY = e.clientY;
                let matched = null;
                for (let i = 0; i < cards.length; i += 1) {
                    const r = cards[i].getBoundingClientRect();
                    if (clickY >= r.top - 10 && clickY <= r.bottom + 10) {
                        matched = cards[i];
                        break;
                    }
                }
                clickedCard = matched;
            }
            if (clickedCard) {
                const clickedProv = clickedCard.getAttribute('data-provider');
                if (clickedProv && clickedProv !== activeProvider) {
                    swapToProvider(clickedProv);
                    return;
                }
                setExpanded(false);
                armCardForFlip();
                return;
            }
            setExpanded(false);
        });

        stage.addEventListener('keydown', (e) => {
            if (e.target.closest('.card-eye-btn')) return;
            const cards = getOrderedCardEls();
            if (!cards.length) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (isFlipped) {
                    setPartnerFrontFlipped(false);
                } else if (cards.length < 2) {
                    setPartnerFrontFlipped(true);
                } else if (!isExpanded) {
                    if (armedForFlip) setPartnerFrontFlipped(true);
                    else setExpanded(true);
                } else if (deckOrder[1]) {
                    swapToProvider(deckOrder[1]);
                }
            } else if (e.key === 'Escape') {
                if (isFlipped) setPartnerFrontFlipped(false);
                else if (isExpanded) setExpanded(false);
                else if (armedForFlip) disarmCardForFlip();
            }
        });

        document.addEventListener('pointerdown', (e) => {
            if (!stackWrap.contains(e.target) && !e.target.closest('[data-partner-provider]')) {
                if (isExpanded) setExpanded(false);
                if (armedForFlip && !isFlipped) disarmCardForFlip();
            }
        }, { passive: true });

        return {
            syncDeck() {
                if (!shuffleAnim) {
                    if (deckOrder.length < 2 && isExpanded) {
                        isExpanded = false;
                        stackWrap.classList.remove('is-expanded');
                    }
                    refreshBounds();
                    ensureLoop();
                    updatePartnerTapHint();
                    // Snap any brand-new unpositioned card immediately to its target slot
                    const targets = computeTargets();
                    getOrderedCardEls().forEach((el, idx) => {
                        if (!el.style.transform) {
                            const t = targets.get(el);
                            const s = ensureState(el);
                            if (t) {
                                s.x = t.x; s.y = t.y; s.scale = t.scale; s.rotZ = t.rotZ;
                                renderCardTransform(el, s, idx === 0);
                            }
                        }
                    });
                }
            },
            swapToProvider,
            isExpanded() {
                return isExpanded;
            },
            collapse() {
                setExpanded(false);
                disarmCardForFlip();
            },
            applyImmediate
        };
    }

    function readDraftFromForm() {
        const holderInput = document.getElementById('partner-input-holder');
        const numInput = document.getElementById('partner-input-number');
        const expInput = document.getElementById('partner-input-expiry');
        const cvvInput = document.getElementById('partner-input-cvv');
        const accInput = document.getElementById('partner-input-account');
        return {
            cardholderName: holderInput ? holderInput.value.trim() : '',
            cardNumber: numInput ? numInput.value.trim() : '',
            expiry: expInput ? expInput.value.trim() : '',
            cvv: cvvInput ? cvvInput.value.trim() : '',
            linkedAccount: accInput ? accInput.value.trim() : ''
        };
    }

    function populateSetupForm() {
        const meta = PROVIDERS[activeProvider] || PROVIDERS.gcash;
        const user = Store ? Store.getActiveUser() : null;
        const record = getLinkedCardRecord(activeProvider);

        const holderInput = document.getElementById('partner-input-holder');
        const numInput = document.getElementById('partner-input-number');
        const expInput = document.getElementById('partner-input-expiry');
        const cvvInput = document.getElementById('partner-input-cvv');
        const accInput = document.getElementById('partner-input-account');
        const errEl = document.getElementById('partner-form-error');
        const saveBtn = document.getElementById('partner-save-btn');
        const cancelBtn = document.getElementById('partner-cancel-edit-btn');

        if (errEl) {
            errEl.style.display = 'none';
            errEl.textContent = '';
        }

        if (holderInput) {
            holderInput.value = record
                ? record.cardholderName
                : (user && user.cardholderName ? user.cardholderName : '');
        }
        if (numInput) {
            numInput.placeholder = `${meta.bin} 1234 5678 9010`;
            numInput.value = record ? formatPanSpaced(record.fullNumber, false) : '';
        }
        if (expInput) {
            expInput.placeholder = meta.sampleExp;
            expInput.value = record ? record.expiry : '';
        }
        if (cvvInput) {
            cvvInput.value = record ? record.cvv : '';
        }
        if (accInput) {
            accInput.value = record
                ? (record.linkedAccount || '')
                : (user && user.mobile ? user.mobile : '');
        }
        if (saveBtn) {
            saveBtn.textContent = record ? 'Save changes' : `Link ${meta.short}`;
        }
        if (cancelBtn) {
            cancelBtn.textContent = 'Cancel';
            cancelBtn.style.display = '';
        }
    }

    function renderPartnerSwitcherBar(linkedKeys) {
        const bar = document.getElementById('partner-switcher-bar');
        if (!bar) return;
        const user = Store ? Store.getActiveUser() : null;
        const pills = [];

        linkedKeys.forEach((key) => {
            const meta = PROVIDERS[key];
            const rec = user && user.linkedCards ? user.linkedCards[key] : null;
            if (!meta || !rec) return;
            const isAct = key === activeProvider;
            pills.push(
                `<button type="button" class="card-switcher-pill${isAct ? ' is-active' : ''}" data-partner-provider="${key}" role="tab" aria-selected="${isAct ? 'true' : 'false'}">` +
                    `<span>${meta.short}</span>` +
                    `<span class="card-switcher-last4">\u2022\u2022${rec.last4}</span>` +
                `</button>`
            );
        });

        if (isSettingUpNew && !linkedKeys.includes(activeProvider)) {
            const meta = PROVIDERS[activeProvider] || PROVIDERS.gcash;
            pills.push(
                `<button type="button" class="card-switcher-pill is-active" data-partner-provider="${activeProvider}" role="tab" aria-selected="true">` +
                    `<span>${meta.short}</span>` +
                `</button>`
            );
        }

        if (linkedKeys.length < PROVIDER_ORDER.length) {
            pills.push(
                `<button type="button" class="card-switcher-add-icon" data-open-partner-picker="1" aria-label="Add partner card" title="Add partner card">+</button>`
            );
        }

        bar.innerHTML = pills.join('');
    }

    function syncPartnerCardsUI(fromShuffleMidpoint) {
        const linkedKeys = getLinkedProviderKeys();

        if (!isSettingUpNew && linkedKeys.length > 0 && !linkedKeys.includes(activeProvider)) {
            activeProvider = linkedKeys[0];
        }

        const partnerView = document.getElementById('partner-cards-view');
        const switcherBar = document.getElementById('partner-switcher-bar');
        const controlsCol = document.getElementById('partner-controls-column');
        const emptyCardEl = document.getElementById('partner-empty-card');
        const stageEl = document.getElementById('partner-card-stage');
        const captionWrap = document.getElementById('partner-card-caption');
        const titleEl = document.getElementById('partner-panel-title');
        const subEl = document.getElementById('partner-panel-sub');
        const autofillBtn = document.getElementById('partner-autofill-btn');
        const formEl = document.getElementById('partner-setup-form');
        const manageEl = document.getElementById('partner-manage-pane');

        const isEmptyMode = linkedKeys.length === 0 && !isSettingUpNew;

        if (partnerView) partnerView.classList.toggle('is-empty', isEmptyMode);

        const headerAddBtn = document.getElementById('header-add-partner-btn');
        if (headerAddBtn) {
            const showHeaderAdd = activeView === 'linked' && linkedKeys.length > 0 && linkedKeys.length < PROVIDER_ORDER.length;
            headerAddBtn.style.display = showHeaderAdd ? '' : 'none';
        }

        if (isEmptyMode) {
            deckOrder = [];
            if (controlsCol) controlsCol.style.display = 'none';
            if (emptyCardEl) emptyCardEl.style.display = 'flex';
            if (stageEl) stageEl.style.display = 'none';
            if (captionWrap) captionWrap.style.display = 'none';
            return;
        }

        if (controlsCol) controlsCol.style.display = 'flex';
        if (emptyCardEl) emptyCardEl.style.display = 'none';
        if (stageEl) stageEl.style.display = '';
        if (captionWrap) captionWrap.style.display = 'flex';

        const meta = PROVIDERS[activeProvider] || PROVIDERS.gcash;
        const record = getLinkedCardRecord(activeProvider);
        const showForm = !record || isEditingLinked;

        if (titleEl) {
            titleEl.textContent = record && !isEditingLinked
                ? meta.name
                : (record ? `Edit ${meta.short}` : `Link ${meta.short}`);
        }
        if (subEl) {
            subEl.textContent = record && !isEditingLinked
                ? (record.frozen ? `\u2022\u2022${record.last4} \u00B7 Frozen` : `\u2022\u2022${record.last4}`)
                : meta.network;
        }
        if (autofillBtn) {
            autofillBtn.style.display = showForm ? '' : 'none';
        }

        if (formEl) formEl.style.display = showForm ? 'flex' : 'none';
        if (manageEl) manageEl.style.display = showForm ? 'none' : 'block';

        if (showForm) {
            populateSetupForm();
            renderPartnerStackDeck(record ? null : readDraftFromForm());
        } else {
            const freezeSw = document.getElementById('partner-freeze-switch');
            const onlineSw = document.getElementById('partner-online-switch');
            const limRange = document.getElementById('partner-limit-range');
            const limOut = document.getElementById('partner-limit-output');

            if (freezeSw) freezeSw.checked = Boolean(record.frozen);
            if (onlineSw) onlineSw.checked = record.onlineEnabled !== false;
            if (limRange && Money) {
                const cents = Money.ensureCentavos(record.limitCentavos);
                limRange.value = String(Math.round(Money.fromCentavos(cents)));
                if (limOut) limOut.textContent = `${Money.formatCentavos(cents, 0)} / \u20B1100,000`;
            }
            renderPartnerStackDeck(null);
        }

        if (fromShuffleMidpoint && controlsCol) {
            runWaapi(
                controlsCol,
                [
                    { transform: 'translate3d(14px, 0, 0)', opacity: 0.35 },
                    { transform: 'translate3d(0, 0, 0)', opacity: 1 }
                ],
                { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
            );
        }

        if (Shell && typeof Shell.syncScopedPrivacy === 'function') {
            Shell.syncScopedPrivacy();
        }
    }

    function switchCardsView(nextView) {
        activeView = nextView === 'ebulsa' ? 'ebulsa' : 'linked';
        document.querySelectorAll('[data-cards-view]').forEach((tab) => {
            const match = tab.getAttribute('data-cards-view') === activeView;
            tab.classList.toggle('is-active', match);
            tab.setAttribute('aria-selected', match ? 'true' : 'false');
        });

        const partnerPanel = document.getElementById('partner-cards-view');
        const ebulsaPanel = document.getElementById('ebulsa-cards-view');
        const issueBtn = document.getElementById('issue-virtual-btn');
        const headerAddBtn = document.getElementById('header-add-partner-btn');
        const ebulsaPromo = document.getElementById('ebulsa-cards-promo');

        if (partnerPanel) partnerPanel.style.display = activeView === 'linked' ? '' : 'none';
        if (ebulsaPanel) ebulsaPanel.style.display = activeView === 'ebulsa' ? '' : 'none';
        if (issueBtn) issueBtn.style.display = activeView === 'ebulsa' ? '' : 'none';
        if (ebulsaPromo) ebulsaPromo.style.display = activeView === 'ebulsa' ? '' : 'none';
        if (headerAddBtn) {
            const linkedCount = getLinkedProviderKeys().length;
            headerAddBtn.style.display = (activeView === 'linked' && linkedCount > 0 && linkedCount < PROVIDER_ORDER.length) ? '' : 'none';
        }

        window.dispatchEvent(new Event('resize'));
    }

    /* ==================== NATIVE E-BULSA CARDS SYNC ==================== */
    function syncCardControlsFromStore() {
        if (!Store || !Money) return;
        const user = Store.getActiveUser();
        const vCard = user && user.cards && user.cards.virtual ? user.cards.virtual : {
            frozen: false, dynamicCvv: true, limitCentavos: 0
        };
        const pCard = user && user.cards && user.cards.physical ? user.cards.physical : {
            frozen: false, atmEnabled: true, tapNoPin: false, limitCentavos: 0
        };

        const freezeV = document.getElementById('freeze-card-toggle');
        const freezeP = document.getElementById('freeze-physical-toggle');
        if (freezeV) freezeV.checked = Boolean(vCard.frozen);
        if (freezeP) freezeP.checked = Boolean(pCard.frozen);

        const dynCvvBox = document.querySelector('[data-controls-for="virtual"] .toggle-switch input[type="checkbox"]');
        if (dynCvvBox) dynCvvBox.checked = Boolean(vCard.dynamicCvv);

        const physBoxes = document.querySelectorAll('[data-controls-for="physical"] .toggle-switch input[type="checkbox"]');
        if (physBoxes[0]) physBoxes[0].checked = Boolean(pCard.atmEnabled);
        if (physBoxes[1]) physBoxes[1].checked = Boolean(pCard.tapNoPin);

        const vLimitCents = Money.ensureCentavos(vCard.limitCentavos);
        const vRange = document.querySelector('[data-range-id="virtual-limit"]');
        const vOut = document.querySelector('[data-range-output="virtual-limit"]');
        if (vRange) vRange.value = String(Math.round(Money.fromCentavos(vLimitCents)));
        if (vOut) vOut.textContent = `${Money.formatCentavos(vLimitCents, 0)} / \u20B1100,000`;

        const pLimitCents = Money.ensureCentavos(pCard.limitCentavos);
        const pRange = document.querySelector('[data-range-id="physical-limit"]');
        const pOut = document.querySelector('[data-range-output="physical-limit"]');
        if (pRange) pRange.value = String(Math.round(Money.fromCentavos(pLimitCents)));
        if (pOut) pOut.textContent = `${Money.formatCentavos(pLimitCents, 0)} / \u20B150,000`;
    }

    function initPartnerInteractions() {
        // Header "+ Add card" trigger
        const headerAddBtn = document.getElementById('header-add-partner-btn');
        if (headerAddBtn) {
            headerAddBtn.addEventListener('click', openPartnerPickerModal);
        }

        // Separated View Tabs: Partner Cards vs. E-Bulsa Cards
        document.querySelectorAll('[data-cards-view]').forEach((tab) => {
            tab.addEventListener('click', () => {
                switchCardsView(tab.getAttribute('data-cards-view'));
            });
        });

        // Delegated clicks inside Partner Cards section (switcher pills, + Add Card, and in-card Eyeball buttons)
        const partnerView = document.getElementById('partner-cards-view');
        if (partnerView) {
            partnerView.addEventListener('click', (e) => {
                const eyeBtn = e.target.closest('[data-partner-eye]');
                if (eyeBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    const key = eyeBtn.getAttribute('data-partner-eye') || activeProvider;
                    const nextHidden = !isProviderMasked(key);
                    setProviderMasked(key, nextHidden);
                    const record = getLinkedCardRecord(activeProvider);
                    renderPartnerStackDeck(!record || isEditingLinked ? readDraftFromForm() : null);
                    return;
                }

                const openPickerBtn = e.target.closest('[data-open-partner-picker]');
                if (openPickerBtn) {
                    openPartnerPickerModal();
                    return;
                }

                const provBtn = e.target.closest('[data-partner-provider]');
                if (provBtn) {
                    const key = provBtn.getAttribute('data-partner-provider');
                    if (!PROVIDERS[key] || key === activeProvider) return;
                    // If target card is already in the stack, play the smooth arc-shuffle swap!
                    if (partnerStackCtrl && deckOrder.length >= 2 && deckOrder.includes(key)) {
                        // Drop any unsaved unlinked draft card when switching back to a linked card
                        if (isSettingUpNew && !getLinkedCardRecord(activeProvider)) {
                            isSettingUpNew = false;
                            deckOrder = deckOrder.filter((k) => k === key || Boolean(getLinkedCardRecord(k)));
                        }
                        partnerStackCtrl.swapToProvider(key);
                        return;
                    }
                    activeProvider = key;
                    isSettingUpNew = !getLinkedCardRecord(key);
                    isEditingLinked = false;
                    isFlipped = false;
                    disarmCardForFlip();
                    if (Store && Store.getActiveUser()) {
                        Store.updateLinkedCard('activeProvider', key);
                    }
                    syncPartnerCardsUI();
                }
            });
        }

        // 4-Card Partner Picker Modal interactions (with FLIP shared-element glide onto the front of the stack!)
        const pickerModal = document.getElementById('partner-picker-modal');
        const pickerClose = document.getElementById('partner-picker-close');
        if (pickerClose) pickerClose.addEventListener('click', () => closePartnerPickerModal(true));
        if (pickerModal) {
            pickerModal.addEventListener('click', (e) => {
                if (e.target === pickerModal) {
                    closePartnerPickerModal(true);
                    return;
                }
                const tile = e.target.closest('[data-pick-provider]');
                if (!tile) return;
                const key = tile.getAttribute('data-pick-provider');
                if (!PROVIDERS[key]) return;
                const thumbEl = tile.querySelector('.partner-tile-thumb') || tile;
                const firstRect = thumbEl.getBoundingClientRect();
                closePartnerPickerModal(true);

                // If picking an already-linked card that's sitting in the back of the stack, arc-shuffle it forward!
                const alreadyInBack = getLinkedCardRecord(key) && deckOrder.length >= 2 && deckOrder.includes(key) && key !== activeProvider && !isSettingUpNew;
                if (alreadyInBack && partnerStackCtrl) {
                    partnerStackCtrl.swapToProvider(key);
                    return;
                }

                activeProvider = key;
                isEditingLinked = false;
                isSettingUpNew = !getLinkedCardRecord(key);
                isFlipped = false;
                deckOrder = [key, ...getLinkedProviderKeys().filter((k) => k !== key)];

                if (Store && Store.getActiveUser()) {
                    Store.updateLinkedCard('activeProvider', key);
                }
                if (partnerStackCtrl) partnerStackCtrl.collapse();
                syncPartnerCardsUI();
                if (partnerStackCtrl) partnerStackCtrl.applyImmediate();
                animateCardGlideFromRect(firstRect);
            });
        }
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closePartnerPickerModal(true);
        });

        // Live preview on the back face while typing in setup form (auto-flips to back so you see your details live!)
        const formEl = document.getElementById('partner-setup-form');
        const holderInput = document.getElementById('partner-input-holder');
        const numInput = document.getElementById('partner-input-number');
        const expInput = document.getElementById('partner-input-expiry');
        const cvvInput = document.getElementById('partner-input-cvv');
        const accInput = document.getElementById('partner-input-account');
        const errEl = document.getElementById('partner-form-error');

        [holderInput, numInput, expInput, cvvInput, accInput].forEach((inp) => {
            if (!inp) return;
            inp.addEventListener('focus', () => {
                if (!isFlipped) setPartnerFrontFlipped(true);
            });
        });

        if (numInput) {
            numInput.addEventListener('input', () => {
                numInput.value = formatPanSpaced(numInput.value, false);
                renderPartnerStackDeck(readDraftFromForm());
            });
        }
        if (expInput) {
            expInput.addEventListener('input', () => {
                expInput.value = formatExpiryInput(expInput.value);
                renderPartnerStackDeck(readDraftFromForm());
            });
        }
        if (cvvInput) {
            cvvInput.addEventListener('input', () => {
                cvvInput.value = cvvInput.value.replace(/\D/g, '').slice(0, 3);
                renderPartnerStackDeck(readDraftFromForm());
            });
        }
        [holderInput, accInput].forEach((inp) => {
            if (!inp) return;
            inp.addEventListener('input', () => renderPartnerStackDeck(readDraftFromForm()));
        });

        // Autofill Demo Card Helper (flips to back so you immediately verify filled details!)
        const autofillBtn = document.getElementById('partner-autofill-btn');
        if (autofillBtn) {
            autofillBtn.addEventListener('click', () => {
                const meta = PROVIDERS[activeProvider] || PROVIDERS.gcash;
                const user = Store ? Store.getActiveUser() : null;
                if (holderInput) holderInput.value = (user && user.cardholderName) ? user.cardholderName : 'JUAN DELA CRUZ';
                if (numInput) numInput.value = `${meta.bin} ${randomDigits(4)} ${randomDigits(4)} ${randomDigits(4)}`;
                if (expInput) expInput.value = meta.sampleExp;
                if (cvvInput) cvvInput.value = randomDigits(3);
                if (accInput) accInput.value = (user && user.mobile) ? user.mobile : '0917 842 1903';
                if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
                renderPartnerStackDeck(readDraftFromForm());
                setPartnerFrontFlipped(true);
                if (Shell) Shell.showToast(`Filled sample ${meta.short} card — click Link to save`);
            });
        }

        // Cancel / Back from Setup or Edit
        const cancelEditBtn = document.getElementById('partner-cancel-edit-btn');
        if (cancelEditBtn) {
            cancelEditBtn.addEventListener('click', () => {
                isEditingLinked = false;
                isSettingUpNew = false;
                const linkedKeys = getLinkedProviderKeys();
                deckOrder = deckOrder.filter((k) => linkedKeys.includes(k));
                if (linkedKeys.length > 0 && !linkedKeys.includes(activeProvider)) {
                    activeProvider = deckOrder[0] || linkedKeys[0];
                }
                syncPartnerCardsUI();
                if (linkedKeys.length === 0) animateEmptyCardGlide();
            });
        }

        // Save / Link Card Submit
        if (formEl) {
            formEl.addEventListener('submit', (e) => {
                e.preventDefault();
                if (!Store || !Store.getActiveUser()) {
                    if (Shell) Shell.showToast('Log in to link a partner e-wallet card');
                    return;
                }
                const draft = readDraftFromForm();
                const res = Store.saveLinkedCard(activeProvider, draft);
                if (!res.ok) {
                    if (errEl) {
                        errEl.textContent = res.error;
                        errEl.style.display = 'block';
                    }
                    return;
                }
                if (errEl) {
                    errEl.style.display = 'none';
                    errEl.textContent = '';
                }
                isEditingLinked = false;
                isSettingUpNew = false;
                if (isFlipped) setPartnerFrontFlipped(false);
                const meta = PROVIDERS[activeProvider];
                if (Shell) Shell.showToast(`${meta.name} \u2022\u2022${res.card.last4} added to your card stack`);
                syncPartnerCardsUI();
                animateCardLinkedSettle();
            });
        }

        // Linked Management Controls
        const revealSw = document.getElementById('partner-reveal-switch');
        if (revealSw) {
            revealSw.addEventListener('change', () => {
                setProviderMasked(activeProvider, !revealSw.checked);
                renderPartnerStackDeck(null);
            });
        }

        const freezeSw = document.getElementById('partner-freeze-switch');
        if (freezeSw) {
            freezeSw.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateLinkedCard(activeProvider, { frozen: freezeSw.checked });
                }
                const meta = PROVIDERS[activeProvider];
                if (Shell) Shell.showToast(freezeSw.checked ? `${meta.short} card frozen` : `${meta.short} card unfrozen`);
                syncPartnerCardsUI();
            });
        }

        const onlineSw = document.getElementById('partner-online-switch');
        if (onlineSw) {
            onlineSw.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateLinkedCard(activeProvider, { onlineEnabled: onlineSw.checked });
                }
                if (Shell) Shell.showToast(onlineSw.checked ? 'Online & QR top-ups enabled' : 'Online & QR top-ups paused');
            });
        }

        const limRange = document.getElementById('partner-limit-range');
        const limOut = document.getElementById('partner-limit-output');
        if (limRange && Money) {
            limRange.addEventListener('input', () => {
                const cents = Money.toCentavos(Number(limRange.value) || 0);
                if (limOut) limOut.textContent = `${Money.formatCentavos(cents, 0)} / \u20B1100,000`;
            });
            limRange.addEventListener('change', () => {
                const cents = Money.toCentavos(Number(limRange.value) || 0);
                if (Store && Store.getActiveUser()) {
                    Store.updateLinkedCard(activeProvider, { limitCentavos: cents });
                }
                if (Shell) Shell.showToast(`Monthly link limit: ${Money.formatCentavos(cents, 0)}`);
            });
        }

        // Top up E-Bulsa directly from Linked Partner Card
        const topupBtn = document.getElementById('partner-topup-btn');
        if (topupBtn) {
            topupBtn.addEventListener('click', () => {
                if (!Store || !Money || !Shell) return;
                const user = Store.getActiveUser();
                const record = getLinkedCardRecord(activeProvider);
                if (!user || !record) return;
                if (record.frozen) {
                    Shell.showToast(`Unfreeze your ${record.brandName} before cashing in.`);
                    return;
                }
                if (record.onlineEnabled === false) {
                    Shell.showToast(`Enable Online & QR top-ups for ${record.brandName} first.`);
                    return;
                }

                Shell.openAmountDialog({
                    title: `Cash in from ${record.brandName}`,
                    subtitle: `Card \u2022\u2022${record.last4} \u00B7 Instant free top-up`,
                    amountLabel: 'Amount to add to E-Bulsa (PHP)',
                    confirmLabel: 'Review cash in',
                    returnFocusEl: topupBtn,
                    onConfirm({ amountCentavos }) {
                        if (!amountCentavos || amountCentavos <= 0) {
                            Shell.showToast('Enter an amount greater than \u20B10.00');
                            return false;
                        }
                        if (record.limitCentavos > 0 && amountCentavos > record.limitCentavos) {
                            Shell.showToast(`Exceeds linked card limit (${Money.formatCentavos(record.limitCentavos, 0)})`);
                            return false;
                        }

                        Shell.openReviewDialog({
                            title: 'Review card cash in',
                            subtitle: `${record.brandName} \u00B7 \u2022\u2022${record.last4}`,
                            recipient: 'E-Bulsa Main Pocket',
                            recipientLabel: 'Destination',
                            rail: `${record.brandName} \u00B7\u00B7${record.last4}`,
                            railLabel: 'Source card',
                            amount: Money.formatCentavos(amountCentavos, 2),
                            fee: Money.formatCentavos(0, 2),
                            total: Money.formatCentavos(amountCentavos, 2),
                            requirePin: true,
                            cancelLabel: 'Cancel',
                            confirmLabel: 'Confirm cash in',
                            returnFocusEl: topupBtn,
                            onConfirm() {
                                const res = Store.cashIn({
                                    amountCentavos,
                                    source: `${record.brandName} \u2022\u2022${record.last4}`,
                                    method: `${record.brandName} \u00B7 Linked Card`
                                });
                                if (!res.ok) {
                                    Shell.showToast(res.error);
                                    return false;
                                }
                                Shell.showToast(`Added ${Money.formatCentavos(amountCentavos, 2)} from ${record.brandName}`);
                                return true;
                            }
                        });
                        return 'replace';
                    }
                });
            });
        }

        // Edit Details
        const editBtn = document.getElementById('partner-edit-btn');
        if (editBtn) {
            editBtn.addEventListener('click', () => {
                isEditingLinked = true;
                syncPartnerCardsUI();
            });
        }

        // Unlink Card with Caution Confirmation Popup
        const unlinkBtn = document.getElementById('partner-unlink-btn');
        const unlinkModal = document.getElementById('partner-unlink-modal');
        const unlinkTitleEl = document.getElementById('unlink-caution-title');
        const unlinkDescEl = document.getElementById('unlink-caution-desc');
        const unlinkCancelBtn = document.getElementById('unlink-cancel-btn');
        const unlinkConfirmBtn = document.getElementById('unlink-confirm-btn');
        let pendingUnlinkProvider = null;

        function closeUnlinkModal(smoothFade) {
            if (!unlinkModal || unlinkModal.hidden) return;
            pendingUnlinkProvider = null;
            if (smoothFade && typeof unlinkModal.animate === 'function') {
                unlinkModal.style.pointerEvents = 'none';
                const fade = unlinkModal.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
                fade.onfinish = () => {
                    unlinkModal.hidden = true;
                    unlinkModal.style.pointerEvents = '';
                    try { fade.cancel(); } catch (_) { /* ignore */ }
                };
            } else {
                unlinkModal.hidden = true;
                unlinkModal.style.pointerEvents = '';
            }
        }

        function openUnlinkCautionModal(providerKey) {
            const meta = PROVIDERS[providerKey];
            const rec = getLinkedCardRecord(providerKey);
            if (!unlinkModal || !meta || !rec) return;
            pendingUnlinkProvider = providerKey;
            if (unlinkTitleEl) unlinkTitleEl.textContent = `Unlink ${meta.name} \u2022\u2022${rec.last4}?`;
            if (unlinkDescEl) {
                unlinkDescEl.textContent = `Caution: Unlinking removes your ${meta.name} (\u2022\u2022${rec.last4}) from your card stack and disconnects instant card cash-ins into E-Bulsa. You can re-link it anytime.`;
            }
            unlinkModal.style.pointerEvents = '';
            unlinkModal.hidden = false;
            runWaapi(unlinkModal, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
            const dlg = unlinkModal.querySelector('.unlink-caution-dialog');
            if (dlg) {
                runWaapi(
                    dlg,
                    [
                        { transform: 'translate3d(0, 14px, 0) scale(0.95)', opacity: 0 },
                        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
                    ],
                    { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
                );
            }
            if (unlinkCancelBtn) unlinkCancelBtn.focus();
        }

        if (unlinkBtn) {
            unlinkBtn.addEventListener('click', () => {
                if (!Store || !Store.getActiveUser()) return;
                openUnlinkCautionModal(activeProvider);
            });
        }

        if (unlinkCancelBtn) {
            unlinkCancelBtn.addEventListener('click', () => closeUnlinkModal(true));
        }

        if (unlinkModal) {
            unlinkModal.addEventListener('click', (e) => {
                if (e.target === unlinkModal) closeUnlinkModal(true);
            });
        }

        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && unlinkModal && !unlinkModal.hidden) {
                closeUnlinkModal(true);
            }
        });

        if (unlinkConfirmBtn) {
            unlinkConfirmBtn.addEventListener('click', () => {
                const removedKey = pendingUnlinkProvider || activeProvider;
                const meta = PROVIDERS[removedKey];
                closeUnlinkModal(true);
                if (!Store || !Store.getActiveUser() || !meta) return;
                Store.unlinkCard(removedKey);
                deckOrder = deckOrder.filter((k) => k !== removedKey);
                const remaining = getLinkedProviderKeys();
                if (remaining.length > 0) {
                    activeProvider = deckOrder[0] || remaining[0];
                }
                isEditingLinked = false;
                isSettingUpNew = false;
                if (isFlipped) setPartnerFrontFlipped(false);
                if (Shell) Shell.showToast(`${meta.name} unlinked`);
                syncPartnerCardsUI();
                if (remaining.length === 0) animateEmptyCardGlide();
            });
        }
    }

    function initNativeCardsInteractions() {
        const freezeV = document.getElementById('freeze-card-toggle');
        const freezeP = document.getElementById('freeze-physical-toggle');
        const revealV = document.getElementById('reveal-card-toggle');
        const revealP = document.getElementById('reveal-physical-toggle');

        if (freezeV) {
            freezeV.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('virtual', { frozen: freezeV.checked });
                }
                if (Shell) Shell.showToast(freezeV.checked ? 'Virtual Card frozen' : 'Virtual Card unfrozen');
            });
        }

        if (freezeP) {
            freezeP.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { frozen: freezeP.checked });
                }
                if (Shell) Shell.showToast(freezeP.checked ? 'Physical Card frozen' : 'Physical Card unfrozen');
            });
        }

        if (revealV) {
            revealV.addEventListener('change', () => {
                if (Shell) Shell.showToast(revealV.checked ? 'Virtual Card details revealed' : 'Virtual Card details hidden');
            });
        }

        if (revealP) {
            revealP.addEventListener('change', () => {
                if (Shell) Shell.showToast(revealP.checked ? 'Physical Card details revealed' : 'Physical Card details hidden');
            });
        }

        const dynCvvBox = document.querySelector('[data-controls-for="virtual"] .toggle-switch input[type="checkbox"]');
        if (dynCvvBox) {
            dynCvvBox.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('virtual', { dynamicCvv: dynCvvBox.checked });
                    if (dynCvvBox.checked) Store.rotateVirtualCvv();
                }
                if (Shell) Shell.showToast(dynCvvBox.checked ? 'Dynamic CVV enabled (rotated)' : 'Dynamic CVV paused');
            });
        }

        const physBoxes = document.querySelectorAll('[data-controls-for="physical"] .toggle-switch input[type="checkbox"]');
        if (physBoxes[0]) {
            physBoxes[0].addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { atmEnabled: physBoxes[0].checked });
                }
                if (Shell) Shell.showToast(physBoxes[0].checked ? 'ATM withdrawals enabled' : 'ATM withdrawals disabled');
            });
        }
        if (physBoxes[1]) {
            physBoxes[1].addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { tapNoPin: physBoxes[1].checked });
                }
                if (Shell) Shell.showToast(physBoxes[1].checked ? 'Tap without PIN enabled' : 'Tap without PIN disabled');
            });
        }

        const vRange = document.querySelector('[data-range-id="virtual-limit"]');
        const vOut = document.querySelector('[data-range-output="virtual-limit"]');
        if (vRange && Money) {
            vRange.addEventListener('input', () => {
                const cents = Money.toCentavos(Number(vRange.value) || 0);
                if (vOut) vOut.textContent = `${Money.formatCentavos(cents, 0)} / \u20B1100,000`;
            });
            vRange.addEventListener('change', () => {
                const cents = Money.toCentavos(Number(vRange.value) || 0);
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('virtual', { limitCentavos: cents });
                }
                if (Shell) Shell.showToast(`Virtual monthly limit: ${Money.formatCentavos(cents, 0)}`);
            });
        }

        const pRange = document.querySelector('[data-range-id="physical-limit"]');
        const pOut = document.querySelector('[data-range-output="physical-limit"]');
        if (pRange && Money) {
            pRange.addEventListener('input', () => {
                const cents = Money.toCentavos(Number(pRange.value) || 0);
                if (pOut) pOut.textContent = `${Money.formatCentavos(cents, 0)} / \u20B150,000`;
            });
            pRange.addEventListener('change', () => {
                const cents = Money.toCentavos(Number(pRange.value) || 0);
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { limitCentavos: cents });
                }
                if (Shell) Shell.showToast(`Daily ATM cap: ${Money.formatCentavos(cents, 0)}`);
            });
        }

        const issueBtn = document.getElementById('issue-virtual-btn');
        if (issueBtn) {
            issueBtn.addEventListener('click', () => {
                if (!Store || !Store.getActiveUser()) {
                    if (Shell) Shell.showToast('Log in or create an account to issue a Virtual Card');
                    return;
                }
                const res = Store.issueNewVirtualCard();
                if (res.ok && res.card) {
                    if (Cards) Cards.swapToCard('virtual');
                    if (Shell) Shell.showToast(`Issued new Virtual Card \u2022\u2022${res.card.last4}`);
                }
            });
        }
    }

    function boot() {
        const user = Store ? Store.getActiveUser() : null;
        if (user && user.linkedCards && PROVIDERS[user.linkedCards.activeProvider]) {
            activeProvider = user.linkedCards.activeProvider;
        }
        partnerStackCtrl = initPartnerStackEngine();
        switchCardsView('linked');
        syncPartnerCardsUI();
        if (partnerStackCtrl) partnerStackCtrl.applyImmediate();
        syncCardControlsFromStore();
        initPartnerInteractions();
        initNativeCardsInteractions();
        window.addEventListener('ebulsa:statechange', () => {
            syncPartnerCardsUI();
            syncCardControlsFromStore();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
