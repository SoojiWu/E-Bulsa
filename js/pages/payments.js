/*!
 * E-Bulsa — Send & Pay Page Controller (pages/payments.html)
 * • Cross-device Send Money with live Firestore/local recipient verification (masked J*** D***)
 * • Live Camera QR Code Scanner (html5-qrcode) + Dynamic My Receive QR (EBULSA:v1:<uid>:<phone>)
 * • Atomic transfers (Firestore runTransaction + local multi-account sync) with Biometric / MPIN auth
 *   and official Transfer Receipt modal after every transfer
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Money = global.EBulsaMoney;
    const Sec = global.EBulsaSecurity;
    const Validators = global.EBulsaValidators;
    const Shell = global.EBulsaShell;
    const QR = global.EBulsaQR;

    let syncGliderFn = null;
    let verifiedRecipient = null;
    let lastLookedUpQuery = '';
    let lookupTimer = 0;

    function requireActiveSession() {
        const user = Store ? Store.getActiveUser() : null;
        if (!user) {
            if (Shell) Shell.showToast('Log in or create an account to transact');
            window.setTimeout(() => {
                window.location.href = 'auth.html';
            }, 650);
            return null;
        }
        return user;
    }

    function selectPaymentsTab(tabId) {
        const radio = document.getElementById(tabId);
        if (radio) {
            radio.checked = true;
            if (syncGliderFn) window.requestAnimationFrame(syncGliderFn);
        }
    }

    function initGlidingTabs(onAutoScanHash) {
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

        syncGliderFn = syncGlider;

        function applyHashTab() {
            const hash = window.location.hash.replace('#', '').toLowerCase();
            if (hash === 'bills' || hash === 'my-qr') {
                selectPaymentsTab('pay-tab-bills');
                if (hash === 'my-qr') {
                    window.setTimeout(() => {
                        document.getElementById('my-receive-qr-sheet')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 120);
                }
            } else if (hash === 'funding') {
                selectPaymentsTab('pay-tab-fund');
            } else if (hash === 'scan') {
                selectPaymentsTab('pay-tab-send');
                if (typeof onAutoScanHash === 'function') {
                    window.setTimeout(() => onAutoScanHash(), 220);
                }
            }
            syncGlider();
        }

        radios.forEach((radio) => radio.addEventListener('change', syncGlider));
        window.addEventListener('hashchange', applyHashTab);
        window.addEventListener('resize', syncGlider, { passive: true });

        applyHashTab();
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(syncGlider);
        }
    }

    function getCurrentReceiveQrInfo() {
        const user = Store ? Store.getActiveUser() : null;
        const amtInput = document.getElementById('my-qr-amount-input');
        const rawAmt = amtInput ? amtInput.value.trim() : '';
        const amtCents = Money && rawAmt ? Money.parseInputToCentavos(rawAmt) : 0;
        const amtPhp = amtCents > 0 ? Money.fromCentavos(amtCents) : null;
        const uid = user ? (user.cloudUid || user.id) : 'guest';
        const phone = user ? (user.mobile || '09000000000') : '09000000000';
        const payload = QR
            ? QR.buildReceivePayload({ uid, phone, amount: amtPhp })
            : `EBULSA:v1:${uid}:${phone}`;
        const displayName = user ? (user.fullName || 'E-Bulsa Member') : 'E-Bulsa Member';
        const phoneDisplay = user && Sec ? Sec.formatPHMobileDisplay(user.mobile) : '';
        const amountLabel = amtCents > 0 && Money ? Money.formatCentavos(amtCents, 2) : '';
        return { user, payload, displayName, phoneDisplay, amountLabel, amtCents };
    }

    function renderMyReceiveQr() {
        const svgEl = document.getElementById('my-receive-qr-svg');
        const payloadEl = document.getElementById('my-qr-payload-text');
        const ownerMeta = document.getElementById('my-qr-owner-meta');
        if (!svgEl || !QR) return;

        const info = getCurrentReceiveQrInfo();
        QR.renderToSVG(svgEl, info.payload);
        svgEl.setAttribute('aria-label', `My E-Bulsa Receive QR Code for ${info.displayName}`);
        if (payloadEl) payloadEl.textContent = info.payload;
        if (ownerMeta) {
            const parts = [info.displayName];
            if (info.phoneDisplay) parts.push(info.phoneDisplay);
            if (info.amountLabel) parts.push(`Request ${info.amountLabel}`);
            ownerMeta.textContent = parts.join(' \u00B7 ');
        }
    }

    function renderPaymentsState() {
        if (!Store || !Money) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        const contactList = document.querySelector('.panel-send .contact-list');
        if (contactList) {
            const contacts = user && Array.isArray(user.contacts) ? user.contacts : [
                { name: 'Maya Rivera', mobile: '0917 890 4421', handle: '@maya.ebulsa', lastSentCentavos: 0 },
                { name: 'Jordan Lee', mobile: '0918 412 9083', handle: '@jordan.ebulsa', lastSentCentavos: 0 },
                { name: 'Sam Kim', mobile: '0995 304 1172', handle: '@sam.ebulsa', lastSentCentavos: 0 }
            ];

            contactList.innerHTML = contacts.map((c) => {
                const sub = c.mobile ? `${c.mobile} \u00B7 ${c.handle}` : c.handle;
                const lookupKey = c.mobile ? c.mobile.replace(/\s+/g, '') : c.handle;
                const lastCents = Money.ensureCentavos(c.lastSentCentavos);
                return `
                    <li class="contact-row" tabindex="0" role="button" aria-label="Select recipient ${esc(c.name)}" data-contact-lookup="${esc(lookupKey)}" data-contact-name="${esc(c.name)}" data-contact-last-cents="${lastCents}">
                        <div>
                            <strong>${esc(c.name)}</strong>
                            <small>${esc(sub)}</small>
                        </div>
                        <span class="status-text">${Money.formatCentavos(lastCents, 2)}</span>
                    </li>
                `;
            }).join('');
        }

        const reqCode = document.querySelector('.request-link-code');
        if (reqCode) {
            reqCode.textContent = `ebulsa.ph/pay/${user && user.handleSlug ? user.handleSlug : 'user'}`;
        }

        const billers = user && Array.isArray(user.billers) ? user.billers : [
            { id: 'meralco', name: 'Meralco', sub: 'CAN \u2022\u20226041', dueCentavos: 0, paidCount: 0 },
            { id: 'converge', name: 'Converge Fiber', sub: 'Acct \u2022\u20221192', dueCentavos: 0, paidCount: 0 },
            { id: 'globe', name: 'Globe 5G Load', sub: 'Mobile Prepaid', dueCentavos: 0, paidCount: 0 },
            { id: 'maynilad', name: 'Maynilad Water', sub: 'Acct \u2022\u20228320', dueCentavos: 0, paidCount: 0 }
        ];

        const dueCount = billers.filter((b) => Money.ensureCentavos(b.dueCentavos) > 0).length;
        const inlineBadge = document.querySelector('#bills .inline-badge');
        if (inlineBadge) {
            inlineBadge.textContent = String(dueCount);
            inlineBadge.style.display = dueCount > 0 ? 'inline-grid' : 'none';
            if (syncGliderFn) window.requestAnimationFrame(syncGliderFn);
        }

        const billersSub = document.querySelector('.panel-bills .section-sub');
        if (billersSub) {
            billersSub.textContent = `${dueCount} due`;
        }

        const billerList = document.querySelector('.panel-bills .ledger-list');
        if (billerList) {
            billerList.innerHTML = billers.map((b) => {
                const isLoad = b.id === 'globe';
                const btnClass = isLoad ? 'btn-secondary btn-sm' : 'btn-primary btn-sm';
                const btnLabel = isLoad ? 'Buy' : 'Pay';
                const dueCents = Money.ensureCentavos(b.dueCentavos);
                const statusBadge = b.paidCount > 0
                    ? `<span class="status-text status-text--accent">Paid (${b.paidCount})</span>`
                    : '';
                return `
                    <li class="ledger-row">
                        <div class="ledger-main">
                            <strong>${esc(b.name)}</strong>
                            <small>${esc(b.sub)}</small>
                        </div>
                        <div class="ledger-right">
                            ${statusBadge}
                            <span class="amount sensitive-figure">${Money.formatCentavos(dueCents, 2)}</span>
                            <button type="button" class="${btnClass}" data-pay-biller="${esc(b.id)}" data-biller-name="${esc(b.name)}">${btnLabel}</button>
                        </div>
                    </li>
                `;
            }).join('');
        }

        const otcEl = document.querySelector('.retail-ref-code');
        if (otcEl) {
            otcEl.textContent = user && user.otcCode ? user.otcCode : '0000 \u00B7 0000 \u00B7 0000';
        }

        renderMyReceiveQr();
    }

    function initPaymentsInteractions() {
        const recipientInput = document.getElementById('recipient');
        const lookupBtn = document.getElementById('lookup-recipient-btn');
        const lookupCard = document.getElementById('recipient-lookup-card');
        const amountInput = document.getElementById('send-amount');
        const channelSelect = document.getElementById('transfer-channel');
        const noteInput = document.getElementById('transfer-note');
        const railMeta = document.querySelector('[data-rail-meta]');
        const feeStrong = document.querySelector('.form-meta-line strong');
        const sendForm = document.getElementById('send-money-form') || document.querySelector('.panel-send form');
        const sendSubmitBtn = document.querySelector('.panel-send .btn-primary.btn-full');

        const openQrScannerBtn = document.getElementById('open-qr-scanner-btn');
        const openMyQrShortcutBtn = document.getElementById('open-my-qr-shortcut-btn');
        const qrOpenScannerBtn = document.getElementById('qr-open-scanner-btn');
        const qrDownloadBtn = document.getElementById('qr-download-png-btn');
        const qrShareBtn = document.getElementById('qr-share-btn');
        const myQrAmountInput = document.getElementById('my-qr-amount-input');
        const myQrClearAmtBtn = document.getElementById('my-qr-clear-amt-btn');

        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        function renderLookupCard(state, payload) {
            if (!lookupCard) return;
            if (state === 'hidden') {
                lookupCard.className = 'recipient-lookup-card is-hidden';
                lookupCard.innerHTML = '';
                return;
            }
            if (state === 'loading') {
                lookupCard.className = 'recipient-lookup-card is-loading';
                lookupCard.innerHTML = `<span class="lookup-spinner" aria-hidden="true"></span><span>Verifying E-Bulsa account&hellip;</span>`;
                return;
            }
            if (state === 'error') {
                lookupCard.className = 'recipient-lookup-card is-error';
                lookupCard.innerHTML = `<span class="lookup-icon" aria-hidden="true">!</span><span>${esc(payload)}</span>`;
                return;
            }
            if (state === 'verified' && payload) {
                const sourceBadge = payload.source === 'firestore'
                    ? 'Live Cloud Sync'
                    : (payload.source === 'local_account' ? 'Registered E-Bulsa Wallet' : 'E-Bulsa Directory');
                const kycPill = payload.kycVerified
                    ? `<span class="eb-pill-green">&#10003; KYC Verified</span>`
                    : `<span class="eb-pill-cyan">E-Bulsa Member</span>`;
                lookupCard.className = 'recipient-lookup-card is-verified';
                lookupCard.innerHTML = `
                    <div class="lookup-verified-top">
                        <div>
                            <strong class="lookup-masked-name">${esc(payload.maskedName)}</strong>
                            <small>${esc(payload.phoneMasked || payload.handle || '')} ${payload.handle ? `&middot; ${esc(payload.handle)}` : ''}</small>
                        </div>
                        <div class="lookup-badges">
                            ${kycPill}
                            <span class="eb-pill-cyan">${esc(sourceBadge)}</span>
                        </div>
                    </div>
                `;
            }
        }

        async function runRecipientLookup(queryOverride, opts = {}) {
            const raw = String(queryOverride !== undefined ? queryOverride : (recipientInput ? recipientInput.value : '')).trim();
            if (!raw || raw.length < 3) {
                verifiedRecipient = null;
                lastLookedUpQuery = '';
                renderLookupCard('hidden');
                return null;
            }
            lastLookedUpQuery = raw;
            if (!opts.silent) renderLookupCard('loading');
            try {
                const res = await Store.lookupRecipientAsync(raw);
                if (raw !== lastLookedUpQuery && !opts.force) return null;
                if (!res.ok) {
                    verifiedRecipient = null;
                    renderLookupCard('error', res.error || 'Recipient not found in E-Bulsa directory.');
                    return { ok: false, error: res.error };
                }
                verifiedRecipient = res.recipient;
                renderLookupCard('verified', res.recipient);
                return res;
            } catch (err) {
                verifiedRecipient = null;
                renderLookupCard('error', err?.message || 'Unable to verify recipient right now.');
                return { ok: false, error: err?.message };
            }
        }

        if (recipientInput) {
            recipientInput.addEventListener('input', () => {
                verifiedRecipient = null;
                window.clearTimeout(lookupTimer);
                const val = recipientInput.value.trim();
                if (val.length < 4) {
                    renderLookupCard('hidden');
                    return;
                }
                lookupTimer = window.setTimeout(() => runRecipientLookup(val), 360);
            });
            recipientInput.addEventListener('blur', () => {
                const val = recipientInput.value.trim();
                if (val.length >= 4 && !verifiedRecipient) {
                    runRecipientLookup(val);
                }
            });
        }

        if (lookupBtn) {
            lookupBtn.addEventListener('click', () => {
                if (!recipientInput) return;
                if (!recipientInput.value.trim()) {
                    if (Shell) Shell.showToast('Enter a PH mobile number or @handle first');
                    recipientInput.focus();
                    return;
                }
                runRecipientLookup(recipientInput.value.trim(), { force: true });
            });
        }

        function getRailDetails() {
            const rail = channelSelect ? channelSelect.value : 'express';
            const feeCentavos = Validators ? Validators.getRailFeeCentavos(rail) : (rail === 'instapay' ? 1500 : 0);
            const label = Validators ? Validators.getRailLabel(rail) : 'E-Bulsa Express';
            const meta = rail === 'instapay'
                ? 'Instant \u00B7 InstaPay fee'
                : (rail === 'pesonet' ? 'Same-day \u00B7 PESONet fee' : 'Instant \u00B7 Network fee');
            return { rail, feeCentavos, label, meta };
        }

        function syncTransferSummary() {
            if (!amountInput || !sendSubmitBtn || !Money) return;
            const amountCentavos = Money.parseInputToCentavos(amountInput.value);
            const { feeCentavos, meta } = getRailDetails();

            if (railMeta) railMeta.textContent = meta;
            if (feeStrong) feeStrong.textContent = Money.formatCentavos(feeCentavos, 2);
            const totalCentavos = amountCentavos > 0 ? Money.add(amountCentavos, feeCentavos) : 0;
            sendSubmitBtn.textContent = `Review transfer \u00B7 ${Money.formatCentavos(totalCentavos, 2)}`;
        }

        if (amountInput && Money) {
            amountInput.addEventListener('input', syncTransferSummary);
            amountInput.addEventListener('blur', () => {
                const cents = Money.parseInputToCentavos(amountInput.value);
                amountInput.value = cents > 0 ? Money.formatInputCentavos(cents) : '0.00';
                syncTransferSummary();
            });
        }

        if (channelSelect) {
            channelSelect.addEventListener('change', syncTransferSummary);
        }

        syncTransferSummary();

        // Live Camera QR Scanner launcher (usable from Send tab, Receive tab, or #scan hash)
        function launchLiveQrScanner(triggerEl) {
            const user = requireActiveSession();
            if (!user) return;
            const Scanner = global.EBulsaQRScanner;
            if (!Scanner) {
                if (Shell) Shell.showToast('QR Scanner module is loading. Please try again.');
                return;
            }
            Scanner.openScannerModal({
                returnFocusEl: triggerEl,
                async onDecoded(parsed) {
                    selectPaymentsTab('pay-tab-send');
                    const displayQuery = parsed.phone || parsed.handle || parsed.uid || '';
                    if (recipientInput) recipientInput.value = displayQuery;

                    if (parsed.amount && amountInput && Money) {
                        amountInput.value = Money.formatInputCentavos(Money.toCentavos(parsed.amount));
                        syncTransferSummary();
                    }

                    // Verify decoded recipient via UID first, then mobile/handle fallback
                    let res = null;
                    if (parsed.uid) {
                        res = await runRecipientLookup(`uid:${parsed.uid}`, { force: true });
                    }
                    if ((!res || !res.ok) && (parsed.phone || parsed.handle)) {
                        res = await runRecipientLookup(parsed.phone || parsed.handle, { force: true });
                    }

                    if (res && res.ok && res.recipient) {
                        if (recipientInput && res.recipient.phone) {
                            recipientInput.value = Sec ? Sec.formatPHMobileDisplay(res.recipient.phone) : res.recipient.phone;
                        }
                        if (Shell) {
                            const amtTxt = parsed.amount ? ` · ${Money.formatCentavos(Money.toCentavos(parsed.amount), 2)}` : '';
                            Shell.showToast(`QR verified: ${res.recipient.maskedName}${amtTxt}`);
                        }
                        if (parsed.amount && sendSubmitBtn) {
                            sendSubmitBtn.focus();
                        } else if (amountInput) {
                            amountInput.focus();
                            amountInput.select();
                        }
                    } else if (Shell) {
                        Shell.showToast((res && res.error) || 'Scanned QR code could not be matched to an active recipient.');
                    }
                }
            });
        }

        if (openQrScannerBtn) openQrScannerBtn.addEventListener('click', () => launchLiveQrScanner(openQrScannerBtn));
        if (qrOpenScannerBtn) qrOpenScannerBtn.addEventListener('click', () => launchLiveQrScanner(qrOpenScannerBtn));

        if (openMyQrShortcutBtn) {
            openMyQrShortcutBtn.addEventListener('click', () => {
                selectPaymentsTab('pay-tab-bills');
                renderMyReceiveQr();
                window.setTimeout(() => {
                    document.getElementById('my-receive-qr-sheet')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 90);
            });
        }

        // My Receive QR custom amount + Download PNG + Share/Copy
        if (myQrAmountInput) {
            myQrAmountInput.addEventListener('input', renderMyReceiveQr);
            myQrAmountInput.addEventListener('blur', () => {
                const cents = Money ? Money.parseInputToCentavos(myQrAmountInput.value) : 0;
                myQrAmountInput.value = cents > 0 ? Money.formatInputCentavos(cents) : '';
                renderMyReceiveQr();
            });
        }
        if (myQrClearAmtBtn && myQrAmountInput) {
            myQrClearAmtBtn.addEventListener('click', () => {
                myQrAmountInput.value = '';
                renderMyReceiveQr();
                if (Shell) Shell.showToast('QR set to open amount');
            });
        }
        if (qrDownloadBtn && QR) {
            qrDownloadBtn.addEventListener('click', () => {
                const info = getCurrentReceiveQrInfo();
                const slug = (info.user && info.user.handleSlug) || 'member';
                QR.downloadReceiveQrPng({
                    payload: info.payload,
                    displayName: info.displayName,
                    phoneDisplay: info.phoneDisplay,
                    amountLabel: info.amountLabel,
                    filename: `ebulsa-qr-${slug}.png`
                });
                if (Shell) Shell.showToast('Downloaded E-Bulsa Receive QR (PNG)');
            });
        }
        if (qrShareBtn) {
            qrShareBtn.addEventListener('click', async () => {
                const info = getCurrentReceiveQrInfo();
                if (navigator.share) {
                    try {
                        await navigator.share({
                            title: `Pay ${info.displayName} via E-Bulsa`,
                            text: info.amountLabel
                                ? `Pay ${info.amountLabel} to ${info.displayName} on E-Bulsa (${info.payload})`
                                : `Send money to ${info.displayName} on E-Bulsa (${info.payload})`
                        });
                        return;
                    } catch (_) { /* user dismissed share sheet; fall back to copy */ }
                }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(info.payload).catch(() => {});
                }
                if (Shell) Shell.showToast(`Copied QR payload: ${info.payload}`);
            });
        }

        // Delegated Click & Keyboard Activation for Recent Contacts
        const contactList = document.querySelector('.panel-send .contact-list');
        function selectContactRow(row) {
            if (!row) return;
            const lookupKey = row.getAttribute('data-contact-lookup') || '';
            const name = row.getAttribute('data-contact-name') || '';
            const lastCents = Money.ensureCentavos(row.getAttribute('data-contact-last-cents'));

            if (recipientInput && lookupKey) {
                recipientInput.value = lookupKey;
                const box = recipientInput.closest('.input-box');
                if (box) {
                    box.classList.remove('field-pulse');
                    void box.offsetWidth;
                    box.classList.add('field-pulse');
                }
                runRecipientLookup(lookupKey, { force: true });
            }
            if (amountInput && lastCents > 0) {
                amountInput.value = Money.formatInputCentavos(lastCents);
            }
            syncTransferSummary();
            if (Shell && name) Shell.showToast(`Recipient selected: ${name}`);
        }

        if (contactList) {
            contactList.addEventListener('click', (e) => selectContactRow(e.target.closest('.contact-row')));
            contactList.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    const row = e.target.closest('.contact-row');
                    if (row) {
                        e.preventDefault();
                        selectContactRow(row);
                    }
                }
            });
        }

        // Send Money Execution — Live Verification + Biometric/MPIN Review Modal + Atomic Firestore/Local Transfer + Receipt
        async function handleSendSubmit(e) {
            if (e) e.preventDefault();
            const user = requireActiveSession();
            if (!user || !Store || !Money || !Validators || !Shell) return;

            const rawRecipient = recipientInput ? recipientInput.value.trim() : '';
            const amountCentavos = Money.parseInputToCentavos(amountInput ? amountInput.value : '0');
            const rail = channelSelect ? channelSelect.value : 'express';
            const note = noteInput ? noteInput.value : '';

            const check = Validators.validateTransfer(user, { recipient: rawRecipient, amountCentavos, rail, note });
            if (!check.ok) {
                Shell.showToast(check.error);
                if (!rawRecipient && recipientInput) recipientInput.focus();
                else if (amountCentavos <= 0 && amountInput) amountInput.focus();
                return;
            }

            // Ensure live lookup runs before confirming (blocks self-transfers and shows masked J*** D***)
            if (!verifiedRecipient) {
                const lookupRes = await runRecipientLookup(rawRecipient, { force: true });
                if (lookupRes && !lookupRes.ok && lookupRes.error && /self-transfer/i.test(lookupRes.error)) {
                    Shell.showToast(lookupRes.error);
                    return;
                }
            }

            const d = check.data;
            const recObj = verifiedRecipient;
            const displayRecipient = recObj
                ? `${recObj.maskedName}${recObj.phoneMasked ? ` (${recObj.phoneMasked})` : (recObj.handle ? ` (${recObj.handle})` : '')}`
                : d.recipient;

            Shell.openReviewDialog({
                title: 'Confirm Money Transfer',
                subtitle: recObj && recObj.source === 'firestore' ? `${d.railLabel} \u00B7 Live Cloud Transfer` : d.railLabel,
                recipient: displayRecipient,
                rail: d.railLabel,
                railLabel: 'Transfer rail',
                amount: Money.formatCentavos(d.amountCentavos, 2),
                fee: Money.formatCentavos(d.feeCentavos, 2),
                total: Money.formatCentavos(d.totalCentavos, 2),
                note: d.note,
                requirePin: true,
                cancelLabel: 'Edit',
                confirmLabel: `Confirm & Send ${Money.formatCentavos(d.totalCentavos, 2)}`,
                returnFocusEl: sendSubmitBtn,
                async onConfirm() {
                    const res = await Store.sendMoneyAtomic({
                        recipientUid: recObj ? recObj.uid : '',
                        recipient: recObj ? (recObj.phone || recObj.handle || d.recipient) : d.recipient,
                        amountCentavos: d.amountCentavos,
                        rail: d.rail,
                        note: d.note
                    });

                    if (!res.ok) {
                        Shell.showToast(res.error);
                        return false;
                    }

                    if (amountInput) amountInput.value = '0.00';
                    if (noteInput) noteInput.value = '';
                    verifiedRecipient = null;
                    renderLookupCard('hidden');
                    syncTransferSummary();
                    Shell.showToast(`Sent ${Money.formatCentavos(d.amountCentavos, 2)} to ${res.receipt ? res.receipt.recipientMasked : displayRecipient}`);

                    if (res.receipt && typeof Shell.openTransferReceiptDialog === 'function') {
                        window.setTimeout(() => {
                            Shell.openTransferReceiptDialog(res.receipt, sendSubmitBtn);
                        }, 210);
                    }
                    return true;
                }
            });
        }

        if (sendForm) sendForm.addEventListener('submit', handleSendSubmit);

        // Request Link Copy
        const reqCode = document.querySelector('.request-link-code');
        if (reqCode) {
            reqCode.style.cursor = 'pointer';
            reqCode.setAttribute('tabindex', '0');
            reqCode.setAttribute('role', 'button');
            reqCode.setAttribute('aria-label', 'Copy payment request link');
            reqCode.title = 'Copy request link';

            const copyRequestLink = () => {
                const text = reqCode.textContent.trim();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(`https://${text}`).catch(() => {});
                }
                if (Shell) Shell.showToast(`Copied https://${text}`);
            };
            reqCode.addEventListener('click', copyRequestLink);
            reqCode.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    copyRequestLink();
                }
            });
        }

        // Biller Pay / Buy — Exact Centavos + Review Modal + Biometric/MPIN Confirmation
        const billerList = document.querySelector('.panel-bills .ledger-list');
        if (billerList) {
            billerList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-pay-biller]');
                if (!btn) return;
                const user = requireActiveSession();
                if (!user || !Shell || !Money || !Validators) return;

                const billerId = btn.getAttribute('data-pay-biller');
                const billerName = btn.getAttribute('data-biller-name') || 'Biller';
                const verb = btn.textContent.trim();

                function openBillerAmount(defaultVal = '') {
                    const liveUser = Store.getActiveUser() || user;
                    Shell.openAmountDialog({
                        title: `${verb} ${billerName}`,
                        subtitle: `Available: ${Money.formatCentavos(liveUser.mainPocketCentavos, 2)}`,
                        amountLabel: 'Amount to pay (PHP)',
                        defaultValue: defaultVal,
                        confirmLabel: 'Review payment',
                        returnFocusEl: btn,
                        onConfirm({ amountCentavos }) {
                            const current = Store.getActiveUser() || liveUser;
                            const check = Validators.validateBillPayment(current, amountCentavos);
                            if (!check.ok) {
                                Shell.showToast(check.error);
                                return false;
                            }

                            Shell.openReviewDialog({
                                title: 'Review bill payment',
                                subtitle: 'E-Bulsa Card \u00B7 Instant',
                                recipient: billerName,
                                recipientLabel: 'Biller',
                                amount: Money.formatCentavos(check.amountCentavos, 2),
                                fee: Money.formatCentavos(check.feeCentavos, 2),
                                total: Money.formatCentavos(check.totalCentavos, 2),
                                requirePin: true,
                                cancelLabel: 'Back',
                                confirmLabel: `Confirm & ${verb} ${Money.formatCentavos(check.totalCentavos, 2)}`,
                                returnFocusEl: btn,
                                onCancel() {
                                    openBillerAmount(Money.formatInputCentavos(check.amountCentavos));
                                    return 'replace';
                                },
                                onConfirm() {
                                    const res = Store.payBiller({ billerId, amountCentavos: check.amountCentavos });
                                    if (!res.ok) {
                                        Shell.showToast(res.error);
                                        return false;
                                    }
                                    Shell.showToast(`Paid ${Money.formatCentavos(check.amountCentavos, 2)} to ${billerName}`);
                                    return true;
                                }
                            });
                            return 'replace';
                        }
                    });
                }

                openBillerAmount('');
            });
        }

        // Cash In & Bank Withdraw — Withdraw Requires Review + Biometric/MPIN Confirmation
        const fundPanel = document.querySelector('.panel-fund');
        if (fundPanel) {
            const otcCodeEl = document.getElementById('otc-ref-code');
            if (otcCodeEl) {
                otcCodeEl.style.cursor = 'pointer';
                const copyOtc = () => {
                    const code = otcCodeEl.textContent.trim();
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(code).catch(() => {});
                    }
                    if (Shell) Shell.showToast(`Copied OTC code ${code}`);
                };
                otcCodeEl.addEventListener('click', copyOtc);
                otcCodeEl.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        copyOtc();
                    }
                });
            }

            fundPanel.addEventListener('click', (e) => {
                const btn = e.target.closest('button');
                if (!btn) return;
                const user = requireActiveSession();
                if (!user || !Shell || !Money || !Validators) return;

                const isOtc = btn.id === 'otc-cashin-btn';
                const rowTitle = isOtc
                    ? 'Over-the-Counter (7-Eleven / Alfamart)'
                    : (btn.closest('.ledger-row')?.querySelector('strong')?.textContent?.trim() || 'Linked Bank');
                const label = btn.textContent.trim().toLowerCase();
                const isWithdraw = !isOtc && label.includes('withdraw');

                function openFundingAmount(defaultVal = '') {
                    const liveUser = Store.getActiveUser() || user;
                    Shell.openAmountDialog({
                        title: isWithdraw ? `Withdraw to ${rowTitle}` : `Cash in from ${rowTitle}`,
                        subtitle: `Main Pocket: ${Money.formatCentavos(liveUser.mainPocketCentavos, 2)}`,
                        amountLabel: isWithdraw ? 'Withdrawal amount (PHP)' : 'Cash In amount (PHP)',
                        defaultValue: defaultVal,
                        confirmLabel: isWithdraw ? 'Review withdrawal' : 'Cash in',
                        returnFocusEl: btn,
                        onConfirm({ amountCentavos }) {
                            if (!isWithdraw) {
                                const res = Store.cashIn({ bankName: rowTitle, amountCentavos });
                                if (!res.ok) {
                                    Shell.showToast(res.error);
                                    return false;
                                }
                                Shell.showToast(`Cashed in +${Money.formatCentavos(amountCentavos, 2)} via ${rowTitle}`);
                                return true;
                            }

                            const current = Store.getActiveUser() || liveUser;
                            const check = Validators.validateWithdrawal(current, amountCentavos);
                            if (!check.ok) {
                                Shell.showToast(check.error);
                                return false;
                            }

                            Shell.openReviewDialog({
                                title: 'Review withdrawal',
                                subtitle: 'InstaPay \u00B7 Bank cash out',
                                recipient: rowTitle,
                                rail: 'InstaPay \u00B7 Instant',
                                railLabel: 'Channel',
                                amount: Money.formatCentavos(check.amountCentavos, 2),
                                fee: Money.formatCentavos(check.feeCentavos, 2),
                                total: Money.formatCentavos(check.totalCentavos, 2),
                                requirePin: true,
                                cancelLabel: 'Back',
                                confirmLabel: 'Confirm withdrawal',
                                returnFocusEl: btn,
                                onCancel() {
                                    openFundingAmount(Money.formatInputCentavos(check.amountCentavos));
                                    return 'replace';
                                },
                                onConfirm() {
                                    const res = Store.withdrawToBank({ bankName: rowTitle, amountCentavos: check.amountCentavos });
                                    if (!res.ok) {
                                        Shell.showToast(res.error);
                                        return false;
                                    }
                                    Shell.showToast(`Withdrew ${Money.formatCentavos(check.amountCentavos, 2)} to ${rowTitle}`);
                                    return true;
                                }
                            });
                            return 'replace';
                        }
                    });
                }

                openFundingAmount('');
            });
        }

        return { launchLiveQrScanner };
    }

    function boot() {
        renderPaymentsState();
        const api = initPaymentsInteractions();
        initGlidingTabs(() => api && api.launchLiveQrScanner(document.getElementById('open-qr-scanner-btn')));
        window.addEventListener('ebulsa:statechange', renderPaymentsState);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
