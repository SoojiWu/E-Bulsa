/*!
 * E-Bulsa — Send & Pay Page Controller (pages/payments.html)
 * • Strictly uses integer centavos (EBulsaMoney), modular validators (EBulsaValidators),
 *   input sanitization (EBulsaSecurity) & PIN-verified Review modals for transfers, bills & cash-outs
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

        syncGliderFn = syncGlider;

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

        radios.forEach((radio) => radio.addEventListener('change', syncGlider));
        window.addEventListener('hashchange', applyHashTab);
        window.addEventListener('resize', syncGlider, { passive: true });

        applyHashTab();
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(syncGlider);
        }
    }

    function openCustomUrlDialog() {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const prevFocus = document.activeElement;
        const currentUrl = QR ? QR.getWebsiteUrl() : 'https://ebulsa.app/';
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-qr-url-title">
                <div class="section-head">
                    <h2 id="eb-qr-url-title">Published QR URL</h2>
                    <span class="section-sub">Auto-detects live domain</span>
                </div>
                <form class="clean-form ebulsa-url-form">
                    <div class="field">
                        <label for="eb-qr-url-input">Website URL encoded in QR (leave blank for auto-detect)</label>
                        <div class="input-box">
                            <input type="url" id="eb-qr-url-input" placeholder="https://your-site.vercel.app" value="${esc(currentUrl)}">
                        </div>
                    </div>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-url-auto>Auto-detect</button>
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-primary">Update QR</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(backdrop);

        const inp = backdrop.querySelector('#eb-qr-url-input');
        if (inp) window.setTimeout(() => { inp.focus(); inp.select(); }, 30);

        const close = () => {
            document.removeEventListener('keydown', onKeydown, true);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 180);
            if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
                prevFocus.focus();
            }
        };

        function onKeydown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                close();
            }
        }
        document.addEventListener('keydown', onKeydown, true);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) close();
            if (e.target.closest('[data-url-auto]')) {
                if (QR) QR.setCustomPublishedUrl('');
                if (Shell) Shell.showToast(`QR reset to auto-detect (${QR ? QR.getWebsiteUrl() : ''})`);
                close();
            }
        });

        backdrop.querySelector('.ebulsa-url-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const rawVal = inp ? inp.value.trim() : '';
            const safeUrl = rawVal ? (Sec ? Sec.sanitizeUrl(rawVal) : rawVal) : '';
            if (rawVal && !safeUrl) {
                if (Shell) Shell.showToast('Please enter a valid http:// or https:// URL.');
                return;
            }
            if (QR) QR.setCustomPublishedUrl(safeUrl);
            if (Shell) Shell.showToast(`QR updated to ${QR ? QR.getWebsiteUrl() : safeUrl}`);
            close();
        });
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
                const lastCents = Money.ensureCentavos(c.lastSentCentavos);
                return `
                    <li class="contact-row" tabindex="0" role="button" aria-label="Select recipient ${esc(c.name)}" data-contact-handle="${esc(sub)}" data-contact-name="${esc(c.name)}" data-contact-last-cents="${lastCents}">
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

        if (QR) QR.refreshAllQRTargets();
    }

    function initPaymentsInteractions() {
        const recipientInput = document.getElementById('recipient');
        const amountInput = document.getElementById('send-amount');
        const channelSelect = document.getElementById('transfer-channel');
        const noteInput = document.getElementById('transfer-note');
        const railMeta = document.querySelector('[data-rail-meta]');
        const feeStrong = document.querySelector('.form-meta-line strong');
        const sendForm = document.querySelector('.panel-send form');
        const sendSubmitBtn = document.querySelector('.panel-send .btn-primary.btn-full');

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

        // Delegated Click & Keyboard Activation for Recent Contacts
        const contactList = document.querySelector('.panel-send .contact-list');
        function selectContactRow(row) {
            if (!row) return;
            const handle = row.getAttribute('data-contact-handle') || '';
            const name = row.getAttribute('data-contact-name') || '';
            const lastCents = Money.ensureCentavos(row.getAttribute('data-contact-last-cents'));

            if (recipientInput && handle) {
                recipientInput.value = handle;
                const box = recipientInput.closest('.input-box');
                if (box) {
                    box.classList.remove('field-pulse');
                    void box.offsetWidth;
                    box.classList.add('field-pulse');
                }
            }
            if (amountInput && lastCents > 0) {
                amountInput.value = Money.formatInputCentavos(lastCents);
            }
            syncTransferSummary();
            if (Shell && name) Shell.showToast(`Recipient: ${name}`);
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

        // Send Money Execution — Validated in Centavos + Review Modal + 4–6 Digit PIN Confirmation
        function handleSendSubmit(e) {
            if (e) e.preventDefault();
            const user = requireActiveSession();
            if (!user || !Store || !Money || !Validators || !Shell) return;

            const rawRecipient = recipientInput ? recipientInput.value : '';
            const amountCentavos = Money.parseInputToCentavos(amountInput ? amountInput.value : '0');
            const rail = channelSelect ? channelSelect.value : 'express';
            const note = noteInput ? noteInput.value : '';

            const check = Validators.validateTransfer(user, { recipient: rawRecipient, amountCentavos, rail, note });
            if (!check.ok) {
                Shell.showToast(check.error);
                if (!String(rawRecipient).trim() && recipientInput) recipientInput.focus();
                else if (amountCentavos <= 0 && amountInput) amountInput.focus();
                return;
            }

            const d = check.data;
            const matchedContact = (user.contacts || []).find((c) =>
                d.recipient.toLowerCase().includes(c.handle.toLowerCase()) ||
                (c.mobile && d.recipient.replace(/\s/g, '').includes(c.mobile.replace(/\s/g, ''))) ||
                c.name.toLowerCase() === d.recipient.toLowerCase()
            );
            const displayRecipient = matchedContact
                ? `${matchedContact.name} (${matchedContact.handle})`
                : d.recipient;

            Shell.openReviewDialog({
                title: 'Review transfer',
                subtitle: d.railLabel,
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
                onConfirm() {
                    const res = Store.sendMoney({
                        recipient: d.recipient,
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
                    syncTransferSummary();
                    Shell.showToast(`Sent ${Money.formatCentavos(res.tx.amountCentavos, 2)} to ${res.tx.title}`);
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

        // Biller Pay / Buy — Exact Centavos + Review Modal + PIN Confirmation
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

        // Cash In & Bank Withdraw — Withdraw Requires Review + 4–6 Digit PIN Confirmation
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

        // Website QR Action Buttons
        const qrCopyBtn = document.getElementById('qr-copy-link-btn');
        const qrDownloadBtn = document.getElementById('qr-download-png-btn');
        const qrSetUrlBtn = document.getElementById('qr-set-url-btn');

        if (qrCopyBtn && QR) {
            qrCopyBtn.addEventListener('click', () => {
                const url = QR.getWebsiteUrl();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(url).catch(() => {});
                }
                if (Shell) Shell.showToast(`Copied ${url}`);
            });
        }
        if (qrDownloadBtn && QR) {
            qrDownloadBtn.addEventListener('click', () => {
                QR.downloadQRPng();
                if (Shell) Shell.showToast('Downloaded E-Bulsa Website QR (1024px PNG)');
            });
        }
        if (qrSetUrlBtn) {
            qrSetUrlBtn.addEventListener('click', openCustomUrlDialog);
        }
    }

    function boot() {
        initGlidingTabs();
        renderPaymentsState();
        initPaymentsInteractions();
        window.addEventListener('ebulsa:statechange', renderPaymentsState);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
