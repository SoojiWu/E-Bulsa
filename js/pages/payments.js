/*!
 * E-Bulsa — Send & Pay Page Controller (pages/payments.html)
 * • Gliding pill tabs + #bills / #funding deep-linking
 * • Connected Send Money, Saved Billers, Cash In / Withdraw & Scannable Published Website QR
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Shell = global.EBulsaShell;
    const QR = global.EBulsaQR;

    let syncGliderFn = null;

    function parseAmountValue(raw) {
        const cleaned = String(raw || '').replace(/[^0-9.]/g, '');
        const parsed = parseFloat(cleaned);
        return Number.isFinite(parsed) ? parsed : 0;
    }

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

        const currentUrl = QR ? QR.getWebsiteUrl() : 'https://ebulsa.app/';
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-label="Published Website URL">
                <div class="section-head">
                    <h2>Published QR URL</h2>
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
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 180);
        };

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
            const val = inp ? inp.value.trim() : '';
            if (QR) QR.setCustomPublishedUrl(val);
            if (Shell) Shell.showToast(`QR updated to ${QR ? QR.getWebsiteUrl() : val}`);
            close();
        });
    }
    function renderPaymentsState() {
        if (!Store) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        // 1. Recent Contacts & Request Link
        const contactList = document.querySelector('.panel-send .contact-list');
        if (contactList) {
            const contacts = user && Array.isArray(user.contacts) ? user.contacts : [
                { name: 'Maya Rivera', mobile: '0917 890 4421', handle: '@maya.ebulsa', lastSent: 0 },
                { name: 'Jordan Lee', mobile: '0918 412 9083', handle: '@jordan.ebulsa', lastSent: 0 },
                { name: 'Sam Kim', mobile: '0995 304 1172', handle: '@sam.ebulsa', lastSent: 0 }
            ];

            contactList.innerHTML = contacts.map((c) => {
                const sub = c.mobile ? `${c.mobile} \u00B7 ${c.handle}` : c.handle;
                return `
                    <li class="contact-row" data-contact-handle="${esc(sub)}" data-contact-name="${esc(c.name)}" data-contact-last="${Number(c.lastSent) || 0}">
                        <div>
                            <strong>${esc(c.name)}</strong>
                            <small>${esc(sub)}</small>
                        </div>
                        <span class="status-text">${Store.formatPHP(Number(c.lastSent) || 0, 2)}</span>
                    </li>
                `;
            }).join('');
        }

        const reqCode = document.querySelector('.request-link-code');
        if (reqCode) {
            reqCode.textContent = `ebulsa.ph/pay/${user && user.handleSlug ? user.handleSlug : 'guest'}`;
        }

        // 2. Saved Billers & Inline Badge
        const billers = user && Array.isArray(user.billers) ? user.billers : [
            { id: 'meralco', name: 'Meralco', sub: 'CAN \u2022\u20226041', due: 0, paidCount: 0 },
            { id: 'converge', name: 'Converge Fiber', sub: 'Acct \u2022\u20221192', due: 0, paidCount: 0 },
            { id: 'globe', name: 'Globe 5G Load', sub: 'Mobile Prepaid', due: 0, paidCount: 0 },
            { id: 'maynilad', name: 'Maynilad Water', sub: 'Acct \u2022\u20228320', due: 0, paidCount: 0 }
        ];

        const dueCount = billers.filter((b) => (Number(b.due) || 0) > 0).length;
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
                const dueAmt = Number(b.due) || 0;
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
                            <span class="amount sensitive-figure">${Store.formatPHP(dueAmt, 2)}</span>
                            <button type="button" class="${btnClass}" data-pay-biller="${esc(b.id)}" data-biller-name="${esc(b.name)}">${btnLabel}</button>
                        </div>
                    </li>
                `;
            }).join('');
        }

        // 3. OTC Barcode Reference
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

        function syncTransferSummary() {
            if (!amountInput || !sendSubmitBtn || !Store) return;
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

            if (feeStrong) feeStrong.textContent = Store.formatPHP(fee, 2);
            const total = amount > 0 ? amount + fee : 0;
            sendSubmitBtn.textContent = `Send ${Store.formatPHP(total, 2)}`;
        }

        if (amountInput) {
            amountInput.addEventListener('input', syncTransferSummary);
            amountInput.addEventListener('blur', () => {
                const val = parseAmountValue(amountInput.value);
                amountInput.value = val > 0
                    ? val.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    : '0.00';
                syncTransferSummary();
            });
        }

        if (channelSelect) {
            channelSelect.addEventListener('change', syncTransferSummary);
        }

        syncTransferSummary();

        // Delegated Click for Recent Contacts
        const contactList = document.querySelector('.panel-send .contact-list');
        if (contactList) {
            contactList.addEventListener('click', (e) => {
                const row = e.target.closest('.contact-row');
                if (!row) return;
                const handle = row.getAttribute('data-contact-handle') || '';
                const name = row.getAttribute('data-contact-name') || '';
                const last = Number(row.getAttribute('data-contact-last')) || 0;

                if (recipientInput && handle) {
                    recipientInput.value = handle;
                    const box = recipientInput.closest('.input-box');
                    if (box) {
                        box.classList.remove('field-pulse');
                        void box.offsetWidth;
                        box.classList.add('field-pulse');
                    }
                }
                if (amountInput && last > 0) {
                    amountInput.value = last.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                }
                syncTransferSummary();
                if (Shell && name) Shell.showToast(`Recipient: ${name}`);
            });
        }

        // Send Money Execution
        function handleSendSubmit(e) {
            if (e) e.preventDefault();
            if (!requireActiveSession()) return;

            const amt = parseAmountValue(amountInput ? amountInput.value : '0');
            const res = Store.sendMoney({
                recipient: recipientInput ? recipientInput.value : '',
                amount: amt,
                rail: channelSelect ? channelSelect.value : 'express',
                note: noteInput ? noteInput.value : ''
            });

            if (!res.ok) {
                if (Shell) Shell.showToast(res.error);
                return;
            }

            if (amountInput) amountInput.value = '0.00';
            if (noteInput) noteInput.value = '';
            syncTransferSummary();
            if (Shell) Shell.showToast(`Sent ${Store.formatPHP(res.tx.amount, 2)} to ${res.tx.title}`);
        }

        if (sendForm) sendForm.addEventListener('submit', handleSendSubmit);
        if (sendSubmitBtn) sendSubmitBtn.addEventListener('click', handleSendSubmit);

        // Request Link Copy
        const reqCode = document.querySelector('.request-link-code');
        if (reqCode) {
            reqCode.style.cursor = 'pointer';
            reqCode.title = 'Copy request link';
            reqCode.addEventListener('click', () => {
                const text = reqCode.textContent.trim();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(`https://${text}`).catch(() => {});
                }
                if (Shell) Shell.showToast(`Copied https://${text}`);
            });
        }

        // Biller Pay / Buy Execution
        const billerList = document.querySelector('.panel-bills .ledger-list');
        if (billerList) {
            billerList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-pay-biller]');
                if (!btn) return;
                const user = requireActiveSession();
                if (!user || !Shell) return;

                const billerId = btn.getAttribute('data-pay-biller');
                const billerName = btn.getAttribute('data-biller-name') || 'Biller';
                Shell.openAmountDialog({
                    title: `${btn.textContent.trim()} ${billerName}`,
                    subtitle: `Available: ${Store.formatPHP(user.mainPocket, 2)}`,
                    amountLabel: 'Amount to pay (PHP)',
                    defaultValue: '',
                    confirmLabel: `${btn.textContent.trim()} now`,
                    onConfirm({ amount }) {
                        const res = Store.payBiller({ billerId, amount });
                        if (!res.ok) {
                            Shell.showToast(res.error);
                            return false;
                        }
                        Shell.showToast(`Paid ${Store.formatPHP(amount, 2)} to ${billerName}`);
                        return true;
                    }
                });
            });
        }

        // Cash In & Withdraw Execution
        const fundPanel = document.querySelector('.panel-fund');
        if (fundPanel) {
            fundPanel.addEventListener('click', (e) => {
                const btn = e.target.closest('button');
                if (!btn) return;
                const user = requireActiveSession();
                if (!user || !Shell) return;

                const rowTitle = btn.closest('.ledger-row')?.querySelector('strong')?.textContent?.trim() || 'Linked Bank';
                const label = btn.textContent.trim().toLowerCase();
                const isWithdraw = label.includes('withdraw');

                Shell.openAmountDialog({
                    title: isWithdraw ? `Withdraw to ${rowTitle}` : `Cash in from ${rowTitle}`,
                    subtitle: `Main Pocket: ${Store.formatPHP(user.mainPocket, 2)}`,
                    amountLabel: isWithdraw ? 'Withdrawal amount (PHP)' : 'Cash In amount (PHP)',
                    defaultValue: '',
                    confirmLabel: isWithdraw ? 'Withdraw' : 'Cash in',
                    onConfirm({ amount }) {
                        const res = isWithdraw
                            ? Store.withdrawToBank({ bankName: rowTitle, amount })
                            : Store.cashIn({ bankName: rowTitle, amount });
                        if (!res.ok) {
                            Shell.showToast(res.error);
                            return false;
                        }
                        Shell.showToast(isWithdraw
                            ? `Withdrew ${Store.formatPHP(amount, 2)} to ${rowTitle}`
                            : `Cashed in +${Store.formatPHP(amount, 2)} via ${rowTitle}`);
                        return true;
                    }
                });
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