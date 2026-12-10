/*!
 * E-Bulsa — Overview Page & Quick Access Controller (index.html)
 * • Renders exact integer-centavo balances, Net Flow, Cash Flow panel, Pockets & Immutable Recent Ledger
 * • Powers live Quick Access modals (Send, Pay, Cash in, Withdraw) directly from Overview with PIN confirmation
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Money = global.EBulsaMoney;
    const Validators = global.EBulsaValidators;
    const Shell = global.EBulsaShell;

    const LINKED_BANKS = [
        'BPI Savings \u2022\u20229184',
        'BDO Unibank \u2022\u20224012',
        'UnionBank Debit \u2022\u20227721'
    ];

    function renderOverview() {
        if (!Store || !Money) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        const mainCents = user ? Money.ensureCentavos(user.mainPocketCentavos) : 0;
        const saveCents = user ? Money.ensureCentavos(user.savePocketCentavos) : 0;
        const billsCents = user ? Money.ensureCentavos(user.upcomingBillsCentavos) : 0;
        const inCents = user ? Money.ensureCentavos(user.totalInCentavos) : 0;
        const outCents = user ? Money.ensureCentavos(user.totalOutCentavos) : 0;
        const totalCents = Money.add(mainCents, saveCents);
        const netCents = Money.sub(inCents, outCents);

        const totalEl = document.querySelector('.balance-amount-display');
        if (totalEl) totalEl.textContent = Money.formatCentavos(totalCents, 2);

        const flowPill = document.querySelector('.balance-flow-pill');
        if (flowPill) {
            const netSign = netCents > 0 ? '+' : (netCents < 0 ? '-' : '');
            const netClass = netCents > 0 ? 'net-positive' : (netCents < 0 ? 'net-negative' : '');
            flowPill.innerHTML =
                `<span>Net flow</span>` +
                `<span>&middot;</span>` +
                `<strong class="sensitive-figure ${netClass}">${netSign}${Money.formatCentavos(Math.abs(netCents), 2)}</strong>`;
        }

        const flowInEl = document.querySelector('[data-flow-in]');
        const flowOutEl = document.querySelector('[data-flow-out]');
        const flowBarEl = document.querySelector('[data-flow-bar]');
        const statusPillEl = document.querySelector('[data-balance-status]');
        if (flowInEl) flowInEl.textContent = `+${Money.formatCentavos(inCents, 2)}`;
        if (flowOutEl) flowOutEl.textContent = `-${Money.formatCentavos(outCents, 2)}`;
        if (flowBarEl) {
            const totalVolume = Money.add(inCents, outCents);
            const inPct = totalVolume > 0 ? Math.round((inCents / totalVolume) * 100) : 50;
            flowBarEl.style.width = `${Math.max(8, Math.min(92, inPct))}%`;
        }
        if (statusPillEl) {
            const txCount = user && Array.isArray(user.transactions) ? user.transactions.length : 0;
            statusPillEl.textContent = txCount > 0
                ? `${txCount} ${txCount === 1 ? 'activity' : 'activities'} \u00B7 PHP`
                : 'Active \u00B7 PHP';
        }

        const pocketCards = document.querySelectorAll('.secondary-cards-grid .pocket-stat-card');
        if (pocketCards[0]) {
            const strong = pocketCards[0].querySelector('strong');
            const foot = pocketCards[0].querySelector('.pocket-stat-foot');
            if (strong) strong.textContent = Money.formatCentavos(mainCents, 2);
            if (foot) foot.textContent = 'Available';
        }
        if (pocketCards[1]) {
            const activeStashes = user && Array.isArray(user.stashes)
                ? user.stashes.filter((s) => Money.ensureCentavos(s.savedCentavos) > 0).length
                : 0;
            const strong = pocketCards[1].querySelector('strong');
            const foot = pocketCards[1].querySelector('.pocket-stat-foot');
            if (strong) strong.textContent = Money.formatCentavos(saveCents, 2);
            if (foot) foot.textContent = `5.5% p.a. \u00B7 ${activeStashes} ${activeStashes === 1 ? 'stash' : 'stashes'}`;
        }
        if (pocketCards[2]) {
            const dueCount = user && Array.isArray(user.billers)
                ? user.billers.filter((b) => Money.ensureCentavos(b.dueCentavos) > 0).length
                : 0;
            const strong = pocketCards[2].querySelector('strong');
            const foot = pocketCards[2].querySelector('.pocket-stat-foot');
            if (strong) strong.textContent = Money.formatCentavos(billsCents, 2);
            if (foot) foot.textContent = `${dueCount} due this week`;
        }

        const ledgerList = document.querySelector('section[aria-label="Recent Activity"] .ledger-list');
        if (ledgerList) {
            const txs = user && Array.isArray(user.transactions) ? user.transactions.slice(0, 4) : [];
            if (!txs.length) {
                ledgerList.innerHTML = `
                    <li class="ledger-row">
                        <div class="ledger-main">
                            <strong>No transactions yet</strong>
                            <small>Use Cash in above to fund your &#8369;0.00 pocket</small>
                        </div>
                        <div class="ledger-right">
                            <span class="amount sensitive-figure">&#8369;0.00</span>
                        </div>
                    </li>
                `;
            } else {
                ledgerList.innerHTML = txs.map((tx) => {
                    const isCredit = tx.direction === 'in';
                    const sign = isCredit ? '+' : '-';
                    const amtClass = isCredit ? 'amount amount--credit sensitive-figure' : 'amount amount--debit sensitive-figure';
                    const audit = Store.getTransactionAuditMeta(user, tx);
                    let statusHtml = '';
                    if (tx.entryType === 'REVERSAL') {
                        statusHtml = '<span class="status-text status-text--accent">Reversal</span>';
                    } else if (audit.reversed) {
                        statusHtml = '<span class="status-text">Reversed</span>';
                    } else if (audit.disputed) {
                        statusHtml = '<span class="status-text status-text--accent">Under review</span>';
                    }
                    return `
                        <li class="ledger-row">
                            <div class="ledger-main">
                                <strong>${esc(tx.title)}</strong>
                                <small>${esc(tx.subtitle)}</small>
                            </div>
                            <div class="ledger-right">
                                ${statusHtml}
                                <span class="${amtClass}">${sign}${Money.formatCentavos(tx.amountCentavos, 2)}</span>
                            </div>
                        </li>
                    `;
                }).join('');
            }
        }
    }

    /* ==================== QUICK ACCESS MODALS (SEND / PAY / CASH IN / WITHDRAW) ==================== */
    function mountQuickModal(html, triggerEl, onMounted) {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = html;
        document.body.appendChild(backdrop);

        let closed = false;
        function close(restoreFocus = true) {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown, true);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 160);
            if (restoreFocus && triggerEl && typeof triggerEl.focus === 'function' && document.contains(triggerEl)) {
                triggerEl.focus();
            }
        }

        function replace() {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown, true);
            backdrop.remove();
        }

        function onKeydown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close(true);
            }
        }
        document.addEventListener('keydown', onKeydown, true);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) {
                close(true);
            }
        });

        onMounted({ backdrop, close, replace });
    }

    function openQuickSendModal(triggerEl, prefill = {}) {
        const user = Store && Store.getActiveUser();
        if (!user || !Money || !Validators || !Shell) return;
        const esc = Shell.escapeHTML;
        const contacts = Array.isArray(user.contacts) ? user.contacts.slice(0, 3) : [];
        const chipsHtml = contacts.map((c) => `
            <button type="button" class="qa-chip" data-qa-contact="${esc(c.handle || c.mobile || c.name)}">${esc(c.name)}</button>
        `).join('');

        mountQuickModal(`
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="qa-send-title">
                <div class="section-head">
                    <h2 id="qa-send-title">Quick Send</h2>
                    <span class="section-sub">Avail: ${Money.formatCentavos(user.mainPocketCentavos, 2)}</span>
                </div>
                <form class="clean-form" id="qa-send-form">
                    ${chipsHtml ? `<div class="qa-chip-row" aria-label="Recent contacts">${chipsHtml}</div>` : ''}
                    <div class="field">
                        <label for="qa-recipient">Recipient</label>
                        <div class="input-box">
                            <input type="text" id="qa-recipient" placeholder="Mobile or @username" value="${esc(prefill.recipient || '')}" autocomplete="off">
                        </div>
                    </div>
                    <div class="field-row">
                        <div class="field">
                            <label for="qa-send-amount">Amount</label>
                            <div class="input-box">
                                <span class="input-prefix">&#8369;</span>
                                <input type="text" id="qa-send-amount" inputmode="decimal" placeholder="0.00" value="${esc(prefill.amount || '')}" autocomplete="off">
                                <span class="input-unit">PHP</span>
                            </div>
                        </div>
                        <div class="field">
                            <label for="qa-send-rail">Rail</label>
                            <div class="input-box">
                                <select id="qa-send-rail" aria-label="Transfer rail">
                                    <option value="express"${(prefill.rail || 'express') === 'express' ? ' selected' : ''}>E-Bulsa Express (&#8369;0)</option>
                                    <option value="instapay"${prefill.rail === 'instapay' ? ' selected' : ''}>InstaPay (&#8369;15)</option>
                                    <option value="pesonet"${prefill.rail === 'pesonet' ? ' selected' : ''}>PESONet (&#8369;0)</option>
                                </select>
                            </div>
                        </div>
                    </div>
                    <div class="field">
                        <label for="qa-send-note">Note</label>
                        <div class="input-box">
                            <input type="text" id="qa-send-note" placeholder="Optional" value="${esc(prefill.note || '')}" autocomplete="off">
                        </div>
                    </div>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-primary">Review transfer</button>
                    </div>
                </form>
            </div>
        `, triggerEl, ({ backdrop, replace }) => {
            const recInput = backdrop.querySelector('#qa-recipient');
            const amtInput = backdrop.querySelector('#qa-send-amount');
            const railSelect = backdrop.querySelector('#qa-send-rail');
            const noteInput = backdrop.querySelector('#qa-send-note');
            if (recInput) window.setTimeout(() => recInput.focus(), 30);

            backdrop.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-qa-contact]');
                if (chip && recInput) {
                    recInput.value = chip.getAttribute('data-qa-contact') || '';
                    if (amtInput) amtInput.focus();
                }
            });

            backdrop.querySelector('#qa-send-form').addEventListener('submit', (e) => {
                e.preventDefault();
                const liveUser = Store.getActiveUser() || user;
                const amountCentavos = Money.parseInputToCentavos(amtInput ? amtInput.value : '');
                const check = Validators.validateTransfer(liveUser, {
                    recipient: recInput ? recInput.value : '',
                    amountCentavos,
                    rail: railSelect ? railSelect.value : 'express',
                    note: noteInput ? noteInput.value : ''
                });
                if (!check.ok) {
                    Shell.showToast(check.error);
                    return;
                }
                const d = check.data;
                replace();
                Shell.openReviewDialog({
                    title: 'Review transfer',
                    subtitle: d.railLabel,
                    recipient: d.recipient,
                    rail: d.railLabel,
                    railLabel: 'Transfer rail',
                    amount: Money.formatCentavos(d.amountCentavos, 2),
                    fee: Money.formatCentavos(d.feeCentavos, 2),
                    total: Money.formatCentavos(d.totalCentavos, 2),
                    note: d.note,
                    requirePin: true,
                    cancelLabel: 'Back',
                    confirmLabel: `Confirm & Send ${Money.formatCentavos(d.totalCentavos, 2)}`,
                    returnFocusEl: triggerEl,
                    onCancel() {
                        openQuickSendModal(triggerEl, {
                            recipient: d.recipient,
                            amount: Money.formatInputCentavos(d.amountCentavos),
                            rail: d.rail,
                            note: d.note
                        });
                        return 'replace';
                    },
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
                        Shell.showToast(`Sent ${Money.formatCentavos(res.tx.amountCentavos, 2)} to ${res.tx.title}`);
                        return true;
                    }
                });
            });
        });
    }

    function openQuickPayModal(triggerEl, prefill = {}) {
        const user = Store && Store.getActiveUser();
        if (!user || !Money || !Validators || !Shell) return;
        const esc = Shell.escapeHTML;
        const billers = Array.isArray(user.billers) && user.billers.length ? user.billers : [
            { id: 'meralco', name: 'Meralco' },
            { id: 'converge', name: 'Converge Fiber' },
            { id: 'globe', name: 'Globe 5G Load' },
            { id: 'maynilad', name: 'Maynilad Water' }
        ];
        const optionsHtml = billers.map((b) => `
            <option value="${esc(b.id)}"${(prefill.billerId || billers[0].id) === b.id ? ' selected' : ''}>${esc(b.name)}</option>
        `).join('');

        mountQuickModal(`
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="qa-pay-title">
                <div class="section-head">
                    <h2 id="qa-pay-title">Quick Pay Bill</h2>
                    <span class="section-sub">Avail: ${Money.formatCentavos(user.mainPocketCentavos, 2)}</span>
                </div>
                <form class="clean-form" id="qa-pay-form">
                    <div class="field">
                        <label for="qa-biller">Biller</label>
                        <div class="input-box">
                            <select id="qa-biller" aria-label="Select biller">${optionsHtml}</select>
                        </div>
                    </div>
                    <div class="field">
                        <label for="qa-pay-amount">Amount (PHP)</label>
                        <div class="input-box">
                            <span class="input-prefix">&#8369;</span>
                            <input type="text" id="qa-pay-amount" inputmode="decimal" placeholder="0.00" value="${esc(prefill.amount || '')}" autocomplete="off">
                            <span class="input-unit">PHP</span>
                        </div>
                    </div>
                    <div class="qa-chip-row" aria-label="Quick amounts">
                        <button type="button" class="qa-chip" data-qa-amt="99.00">&#8369;99</button>
                        <button type="button" class="qa-chip" data-qa-amt="500.00">&#8369;500</button>
                        <button type="button" class="qa-chip" data-qa-amt="1,500.00">&#8369;1,500</button>
                    </div>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-primary">Review payment</button>
                    </div>
                </form>
            </div>
        `, triggerEl, ({ backdrop, replace }) => {
            const billerSelect = backdrop.querySelector('#qa-biller');
            const amtInput = backdrop.querySelector('#qa-pay-amount');
            if (amtInput) window.setTimeout(() => amtInput.focus(), 30);

            backdrop.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-qa-amt]');
                if (chip && amtInput) amtInput.value = chip.getAttribute('data-qa-amt') || '';
            });

            backdrop.querySelector('#qa-pay-form').addEventListener('submit', (e) => {
                e.preventDefault();
                const liveUser = Store.getActiveUser() || user;
                const billerId = billerSelect ? billerSelect.value : billers[0].id;
                const biller = billers.find((b) => b.id === billerId) || billers[0];
                const amountCentavos = Money.parseInputToCentavos(amtInput ? amtInput.value : '');
                const check = Validators.validateBillPayment(liveUser, amountCentavos);
                if (!check.ok) {
                    Shell.showToast(check.error);
                    return;
                }
                replace();
                Shell.openReviewDialog({
                    title: 'Review bill payment',
                    subtitle: 'E-Bulsa Card \u00B7 Instant',
                    recipient: biller.name,
                    recipientLabel: 'Biller',
                    amount: Money.formatCentavos(check.amountCentavos, 2),
                    fee: Money.formatCentavos(0, 2),
                    total: Money.formatCentavos(check.totalCentavos, 2),
                    requirePin: true,
                    cancelLabel: 'Back',
                    confirmLabel: `Confirm & Pay ${Money.formatCentavos(check.totalCentavos, 2)}`,
                    returnFocusEl: triggerEl,
                    onCancel() {
                        openQuickPayModal(triggerEl, {
                            billerId,
                            amount: Money.formatInputCentavos(check.amountCentavos)
                        });
                        return 'replace';
                    },
                    onConfirm() {
                        const res = Store.payBiller({ billerId, amountCentavos: check.amountCentavos });
                        if (!res.ok) {
                            Shell.showToast(res.error);
                            return false;
                        }
                        Shell.showToast(`Paid ${Money.formatCentavos(check.amountCentavos, 2)} to ${biller.name}`);
                        return true;
                    }
                });
            });
        });
    }

    function openQuickFundingModal(mode, triggerEl, prefill = {}) {
        const user = Store && Store.getActiveUser();
        if (!user || !Money || !Validators || !Shell) return;
        const isWithdraw = mode === 'withdraw';
        const esc = Shell.escapeHTML;
        const banks = isWithdraw ? LINKED_BANKS.slice(0, 2) : LINKED_BANKS;
        const optionsHtml = banks.map((bank) => `
            <option value="${esc(bank)}"${(prefill.bankName || banks[0]) === bank ? ' selected' : ''}>${esc(bank)}</option>
        `).join('');

        mountQuickModal(`
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="qa-fund-title">
                <div class="section-head">
                    <h2 id="qa-fund-title">${isWithdraw ? 'Quick Withdraw' : 'Quick Cash In'}</h2>
                    <span class="section-sub">Main: ${Money.formatCentavos(user.mainPocketCentavos, 2)}</span>
                </div>
                <form class="clean-form" id="qa-fund-form">
                    <div class="field">
                        <label for="qa-bank">${isWithdraw ? 'Destination bank' : 'Source bank'}</label>
                        <div class="input-box">
                            <select id="qa-bank" aria-label="Select linked bank">${optionsHtml}</select>
                        </div>
                    </div>
                    <div class="field">
                        <label for="qa-fund-amount">${isWithdraw ? 'Withdrawal amount (PHP)' : 'Cash In amount (PHP)'}</label>
                        <div class="input-box">
                            <span class="input-prefix">&#8369;</span>
                            <input type="text" id="qa-fund-amount" inputmode="decimal" placeholder="0.00" value="${esc(prefill.amount || '')}" autocomplete="off">
                            <span class="input-unit">PHP</span>
                        </div>
                    </div>
                    <div class="qa-chip-row" aria-label="Quick amounts">
                        <button type="button" class="qa-chip" data-qa-amt="500.00">&#8369;500</button>
                        <button type="button" class="qa-chip" data-qa-amt="1,000.00">&#8369;1,000</button>
                        <button type="button" class="qa-chip" data-qa-amt="5,000.00">&#8369;5,000</button>
                    </div>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-primary">${isWithdraw ? 'Review withdrawal' : 'Cash in now'}</button>
                    </div>
                </form>
            </div>
        `, triggerEl, ({ backdrop, close, replace }) => {
            const bankSelect = backdrop.querySelector('#qa-bank');
            const amtInput = backdrop.querySelector('#qa-fund-amount');
            if (amtInput) window.setTimeout(() => amtInput.focus(), 30);

            backdrop.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-qa-amt]');
                if (chip && amtInput) amtInput.value = chip.getAttribute('data-qa-amt') || '';
            });

            backdrop.querySelector('#qa-fund-form').addEventListener('submit', (e) => {
                e.preventDefault();
                const liveUser = Store.getActiveUser() || user;
                const bankName = bankSelect ? bankSelect.value : banks[0];
                const amountCentavos = Money.parseInputToCentavos(amtInput ? amtInput.value : '');

                if (!isWithdraw) {
                    const res = Store.cashIn({ bankName, amountCentavos });
                    if (!res.ok) {
                        Shell.showToast(res.error);
                        return;
                    }
                    Shell.showToast(`Cashed in +${Money.formatCentavos(amountCentavos, 2)} via ${bankName}`);
                    close(true);
                    return;
                }

                const check = Validators.validateWithdrawal(liveUser, amountCentavos);
                if (!check.ok) {
                    Shell.showToast(check.error);
                    return;
                }
                replace();
                Shell.openReviewDialog({
                    title: 'Review withdrawal',
                    subtitle: 'InstaPay \u00B7 Bank cash out',
                    recipient: bankName,
                    rail: 'InstaPay \u00B7 Instant',
                    railLabel: 'Channel',
                    amount: Money.formatCentavos(check.amountCentavos, 2),
                    fee: Money.formatCentavos(0, 2),
                    total: Money.formatCentavos(check.totalCentavos, 2),
                    requirePin: true,
                    cancelLabel: 'Back',
                    confirmLabel: 'Confirm withdrawal',
                    returnFocusEl: triggerEl,
                    onCancel() {
                        openQuickFundingModal('withdraw', triggerEl, {
                            bankName,
                            amount: Money.formatInputCentavos(check.amountCentavos)
                        });
                        return 'replace';
                    },
                    onConfirm() {
                        const res = Store.withdrawToBank({ bankName, amountCentavos: check.amountCentavos });
                        if (!res.ok) {
                            Shell.showToast(res.error);
                            return false;
                        }
                        Shell.showToast(`Withdrew ${Money.formatCentavos(check.amountCentavos, 2)} to ${bankName}`);
                        return true;
                    }
                });
            });
        });
    }

    function initQuickAccess() {
        document.querySelectorAll('[data-quick-action]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const action = btn.getAttribute('data-quick-action');
                if (action === 'send') openQuickSendModal(btn);
                else if (action === 'pay') openQuickPayModal(btn);
                else if (action === 'cashin') openQuickFundingModal('cashin', btn);
                else if (action === 'withdraw') openQuickFundingModal('withdraw', btn);
            });
        });
    }

    function boot() {
        renderOverview();
        initQuickAccess();
        window.addEventListener('ebulsa:statechange', renderOverview);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
