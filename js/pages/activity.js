/*!
 * E-Bulsa — Activity, Receipt Drawer, Spend Analytics, Save Stashes & AutoPay Controller (pages/activity.html)
 * • Starts cleanly at ₱0.00 / 0% across ledger, spend meters, stashes & AutoPay
 * • Connects Receipt Disputes -> account.html#disputes and Save Stashes -> index.html E-Bulsa Save pocket
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Shell = global.EBulsaShell;
    let selectedTxId = '';

    function currentMonthHeading() {
        const now = new Date();
        const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const shortM = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return {
            spendTitle: `${months[now.getMonth()]} spend`,
            shortMonth: `${shortM[now.getMonth()]} ${now.getFullYear()}`
        };
    }

    function downloadReceiptFile(tx) {
        if (!tx || !Store) return;
        const sign = tx.direction === 'in' ? '+' : '-';
        const content = [
            '============================================',
            '       E-BULSA OFFICIAL DIGITAL RECEIPT     ',
            '============================================',
            `Status    : ${tx.statusLabel}`,
            `Merchant  : ${tx.title}`,
            `Amount    : ${sign}${Store.formatPHP(tx.amount, 2)}`,
            `Date      : ${tx.dateFull}`,
            `Reference : ${tx.reference}`,
            `Method    : ${tx.method}`,
            `Category  : ${tx.category}`,
            tx.note ? `Note      : ${tx.note}` : '',
            '============================================',
            'E-Bulsa Philippine Digital Pocket'
        ].filter(Boolean).join('\r\n');

        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${tx.reference || 'ebulsa-receipt'}.txt`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (Shell) Shell.showToast(`Downloaded receipt ${tx.reference}`);
    }

    function exportActivityCsv() {
        if (!Store) return;
        const user = Store.getActiveUser();
        const txs = user && Array.isArray(user.transactions) ? user.transactions : [];

        const rows = [
            ['Date', 'Reference', 'Title', 'Method', 'Category', 'Direction', 'Amount_PHP', 'Status']
        ];
        txs.forEach((t) => {
            rows.push([
                t.dateFull,
                t.reference,
                t.title,
                t.method,
                t.category,
                t.direction,
                (Number(t.amount) || 0).toFixed(2),
                t.statusLabel
            ]);
        });

        const csv = rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ebulsa-activity.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (Shell) Shell.showToast(`Exported ${txs.length} transaction(s) to CSV`);
    }

    function renderReceiptDrawer(tx) {
        const receiptSheet = document.querySelector('aside[aria-label="Receipt"]');
        if (!receiptSheet || !Store) return;
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        if (!tx) {
            receiptSheet.innerHTML = `
                <div class="sheet-handle" aria-hidden="true"></div>
                <article class="receipt-pane" style="display:flex;">
                    <div class="receipt-total-block">
                        <small>No activity yet</small>
                        <strong class="sensitive-figure">&#8369;0.00</strong>
                        <small>Your E-Bulsa pocket starts at zero</small>
                    </div>
                    <dl class="receipt-meta">
                        <div><dt>Date</dt><dd>&mdash;</dd></div>
                        <div><dt>Reference</dt><dd>&mdash;</dd></div>
                        <div><dt>Method</dt><dd>&mdash;</dd></div>
                        <div><dt>Category</dt><dd>&mdash;</dd></div>
                    </dl>
                    <div class="receipt-actions">
                        <a href="payments.html#funding" class="btn-secondary btn-sm">Cash in</a>
                    </div>
                </article>
            `;
            return;
        }

        const isCredit = tx.direction === 'in';
        const sign = isCredit ? '+' : '';
        const actionHtml = tx.disputed
            ? `<a href="account.html#disputes" class="btn-secondary btn-sm">View case ${esc(tx.disputeCase || '')}</a>`
            : `<button type="button" class="btn-secondary btn-sm" data-receipt-pdf="${esc(tx.id)}">Receipt</button>` +
              (!isCredit ? `<button type="button" class="text-link" style="background:none;border:none;padding:0;" data-report-tx="${esc(tx.id)}">Report</button>` : '');

        receiptSheet.innerHTML = `
            <div class="sheet-handle" aria-hidden="true"></div>
            <article class="receipt-pane" style="display:flex;">
                <div class="receipt-total-block">
                    <small>${esc(tx.statusLabel || 'Completed')}</small>
                    <strong class="sensitive-figure">${sign}${Store.formatPHP(tx.amount, 2)}</strong>
                    <small>${esc(tx.title)}</small>
                </div>
                <dl class="receipt-meta">
                    <div><dt>Date</dt><dd>${esc(tx.dateFull)}</dd></div>
                    <div><dt>Reference</dt><dd>${esc(tx.reference)}</dd></div>
                    <div><dt>Method</dt><dd>${esc(tx.method)}</dd></div>
                    <div><dt>Category</dt><dd>${esc(tx.category)}</dd></div>
                </dl>
                <div class="receipt-actions">
                    ${actionHtml}
                </div>
            </article>
        `;
    }
    function renderActivityPage() {
        if (!Store) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');
        const { spendTitle, shortMonth } = currentMonthHeading();

        const txSub = document.querySelector('.activity-layout .section-sub');
        if (txSub) txSub.textContent = shortMonth;

        const txs = user && Array.isArray(user.transactions) ? user.transactions : [];
        if (txs.length && !txs.some((t) => t.id === selectedTxId)) {
            selectedTxId = txs[0].id;
        } else if (!txs.length) {
            selectedTxId = '';
        }

        // 1. Transactions List & Receipt Drawer
        const txListEl = document.querySelector('.activity-layout .ledger-list');
        if (txListEl) {
            if (!txs.length) {
                txListEl.innerHTML = `
                    <div class="ledger-row">
                        <div class="ledger-main">
                            <strong>No transactions yet</strong>
                            <small>Cash in, send money, or pay bills to build your ledger</small>
                        </div>
                        <div class="ledger-right">
                            <span class="amount sensitive-figure">&#8369;0.00</span>
                        </div>
                    </div>
                `;
                renderReceiptDrawer(null);
            } else {
                txListEl.innerHTML = txs.map((tx) => {
                    const active = tx.id === selectedTxId;
                    const isCredit = tx.direction === 'in';
                    const sign = isCredit ? '+' : '-';
                    const amtClass = isCredit ? 'amount amount--credit sensitive-figure' : 'amount sensitive-figure';
                    const activeStyle = active
                        ? ' style="background-color:rgba(33,177,255,0.13);border-color:rgba(33,177,255,0.50);box-shadow:inset 3px 0 0 var(--bright-cyan);"'
                        : '';
                    return `
                        <div class="ledger-row tx-selectable" data-select-tx="${esc(tx.id)}"${activeStyle}>
                            <div class="ledger-main">
                                <strong>${esc(tx.title)}</strong>
                                <small>${esc(tx.subtitle)}</small>
                            </div>
                            <div class="ledger-right">
                                <span class="${amtClass}">${sign}${Store.formatPHP(tx.amount, 2)}</span>
                            </div>
                        </div>
                    `;
                }).join('');

                const currentTx = txs.find((t) => t.id === selectedTxId) || txs[0];
                renderReceiptDrawer(currentTx);
            }
        }

        // 2. Monthly Spend Breakdown (Starts strictly at ₱0.00 / 0%)
        const spendSheet = document.querySelector('#stash .surface-sheet');
        if (spendSheet) {
            const h2 = spendSheet.querySelector('.section-head h2');
            const totalStrong = spendSheet.querySelector('.section-head strong');
            if (h2) h2.textContent = spendTitle;

            const outgoing = txs.filter((t) => t.direction === 'out' && t.category !== 'Savings');
            const totalSpend = outgoing.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
            if (totalStrong) totalStrong.textContent = Store.formatPHP(totalSpend, 2);

            const categories = [
                { key: 'Dining', label: 'Dining', meterClass: 'meter-fill' },
                { key: 'Utilities', label: 'Utilities', meterClass: 'meter-fill meter-fill--cyan' },
                { key: 'Travel', label: 'Travel', meterClass: 'meter-fill meter-fill--yellow' },
                { key: 'Transfers', label: 'Transfers & Load', meterClass: 'meter-fill meter-fill--cyan' }
            ];

            const breakdownEl = spendSheet.querySelector('.breakdown-list');
            if (breakdownEl) {
                breakdownEl.innerHTML = categories.map((cat) => {
                    const catSum = outgoing
                        .filter((t) => cat.key === 'Transfers'
                            ? (t.category === 'Transfers' || t.category === 'Subscriptions')
                            : t.category === cat.key)
                        .reduce((s, t) => s + (Number(t.amount) || 0), 0);
                    const pct = totalSpend > 0 ? Math.round((catSum / totalSpend) * 100) : 0;
                    return `
                        <div class="breakdown-item">
                            <div class="breakdown-head">
                                <span>${esc(cat.label)}</span>
                                <strong class="sensitive-figure">${Store.formatPHP(catSum, 0)} &middot; ${pct}%</strong>
                            </div>
                            <div class="meter-track"><span class="${cat.meterClass}" style="width: ${pct}%;"></span></div>
                        </div>
                    `;
                }).join('');
            }
        }

        // 3. E-Bulsa Save Stashes (Starts strictly at ₱0 / ₱0 with interactive Save & Withdraw)
        const stashListEl = document.querySelector('#stash .stash-list');
        if (stashListEl) {
            const stashes = user && Array.isArray(user.stashes) ? user.stashes : [
                { id: 'siargao', name: 'Siargao Trip', saved: 0, goal: 0, accent: 'yellow' },
                { id: 'emergency', name: 'Emergency Fund', saved: 0, goal: 0, accent: 'cyan' },
                { id: 'workstation', name: 'Workstation', saved: 0, goal: 0, accent: 'magenta' }
            ];

            stashListEl.innerHTML = stashes.map((s) => {
                const saved = Number(s.saved) || 0;
                const goal = Number(s.goal) || 0;
                const pct = goal > 0 ? Math.min(100, Math.round((saved / goal) * 100)) : 0;
                const fillClass = s.accent === 'yellow'
                    ? 'meter-fill meter-fill--yellow'
                    : (s.accent === 'cyan' ? 'meter-fill meter-fill--cyan' : 'meter-fill');
                return `
                    <div class="stash-item">
                        <div class="stash-head">
                            <strong>${esc(s.name)}</strong>
                            <span class="sensitive-figure">${Store.formatPHP(saved, 0)} / ${Store.formatPHP(goal, 0)}</span>
                        </div>
                        <div class="meter-track"><span class="${fillClass}" style="width: ${pct}%;"></span></div>
                        <div class="qr-actions-row" style="margin-top:4px;">
                            <button type="button" class="btn-secondary btn-sm" data-stash-action="save" data-stash-id="${esc(s.id)}">Save</button>
                            ${saved > 0 ? `<button type="button" class="btn-secondary btn-sm" data-stash-action="withdraw" data-stash-id="${esc(s.id)}">Withdraw</button>` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        }

        // 4. Scheduled AutoPay (Starts strictly at 0 active & ₱0.00)
        const autopaySection = document.querySelector('section[aria-label="AutoPay"]');
        if (autopaySection) {
            const billers = (user && Array.isArray(user.billers) ? user.billers : [
                { id: 'meralco', name: 'Meralco', sub: 'CAN \u2022\u20226041', due: 0, autopay: false },
                { id: 'converge', name: 'Converge Fiber', sub: 'Acct \u2022\u20221192', due: 0, autopay: false }
            ]).slice(0, 2);

            const activeCount = billers.filter((b) => b.autopay).length;
            const subEl = autopaySection.querySelector('.section-sub');
            if (subEl) subEl.textContent = `${activeCount} active`;

            const listEl = autopaySection.querySelector('.ledger-list');
            if (listEl) {
                listEl.innerHTML = billers.map((b) => `
                    <li class="ledger-row">
                        <div class="ledger-main">
                            <strong>${esc(b.name)}</strong>
                            <small>${esc(b.sub)} &middot; Main Pocket</small>
                        </div>
                        <div class="ledger-right">
                            <span class="amount sensitive-figure">${Store.formatPHP(Number(b.due) || 0, 2)}</span>
                            <label class="toggle-switch">
                                <input type="checkbox" data-autopay-id="${esc(b.id)}"${b.autopay ? ' checked' : ''}>
                                <span class="toggle-knob"></span>
                            </label>
                        </div>
                    </li>
                `).join('');
            }
        }
    }

    function initActivityInteractions() {
        const exportBtn = document.querySelector('.page-header .btn-primary');
        if (exportBtn) {
            exportBtn.addEventListener('click', exportActivityCsv);
        }

        const txListEl = document.querySelector('.activity-layout .ledger-list');
        if (txListEl) {
            txListEl.addEventListener('click', (e) => {
                const row = e.target.closest('[data-select-tx]');
                if (!row) return;
                selectedTxId = row.getAttribute('data-select-tx') || '';
                renderActivityPage();
            });
        }

        const receiptSheet = document.querySelector('aside[aria-label="Receipt"]');
        if (receiptSheet) {
            receiptSheet.addEventListener('click', (e) => {
                const pdfBtn = e.target.closest('[data-receipt-pdf]');
                if (pdfBtn && Store) {
                    const user = Store.getActiveUser();
                    const tx = user && user.transactions ? user.transactions.find((t) => t.id === pdfBtn.getAttribute('data-receipt-pdf')) : null;
                    if (tx) downloadReceiptFile(tx);
                    return;
                }

                const repBtn = e.target.closest('[data-report-tx]');
                if (repBtn && Store) {
                    const txId = repBtn.getAttribute('data-report-tx');
                    const res = Store.reportDispute(txId);
                    if (!res.ok) {
                        if (Shell) Shell.showToast(res.error);
                        return;
                    }
                    if (Shell) Shell.showToast(`Dispute ${res.caseCode} filed — view on Account`);
                }
            });
        }

        const stashListEl = document.querySelector('#stash .stash-list');
        if (stashListEl) {
            stashListEl.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-stash-action]');
                if (!btn || !Store || !Shell) return;
                const user = Store.getActiveUser();
                if (!user) {
                    Shell.showToast('Log in or create an account to use E-Bulsa Save');
                    return;
                }

                const stashId = btn.getAttribute('data-stash-id');
                const action = btn.getAttribute('data-stash-action');
                const stash = (user.stashes || []).find((s) => s.id === stashId);
                if (!stash) return;

                const isWithdraw = action === 'withdraw';
                Shell.openAmountDialog({
                    title: isWithdraw ? `Withdraw from ${stash.name}` : `Save to ${stash.name}`,
                    subtitle: isWithdraw
                        ? `Stash balance: ${Store.formatPHP(stash.saved, 2)}`
                        : `Main Pocket: ${Store.formatPHP(user.mainPocket, 2)}`,
                    amountLabel: isWithdraw ? 'Amount to move to Main Pocket' : 'Amount to save (5.5% p.a.)',
                    showGoal: !isWithdraw,
                    currentGoal: stash.goal > 0 ? String(stash.goal) : '',
                    confirmLabel: isWithdraw ? 'Move to Main' : 'Save now',
                    onConfirm({ amount, goal }) {
                        const res = Store.transferStash({
                            stashId,
                            amount,
                            direction: isWithdraw ? 'toMain' : 'toStash',
                            goal
                        });
                        if (!res.ok) {
                            Shell.showToast(res.error);
                            return false;
                        }
                        Shell.showToast(isWithdraw
                            ? `Moved ${Store.formatPHP(amount, 2)} to Main Pocket`
                            : `Saved ${Store.formatPHP(amount, 2)} to ${stash.name}`);
                        return true;
                    }
                });
            });
        }

        const autopaySection = document.querySelector('section[aria-label="AutoPay"]');
        if (autopaySection) {
            autopaySection.addEventListener('change', (e) => {
                const chk = e.target.closest('[data-autopay-id]');
                if (!chk || !Store) return;
                if (!Store.getActiveUser()) {
                    chk.checked = false;
                    if (Shell) Shell.showToast('Log in to configure AutoPay');
                    return;
                }
                const billerId = chk.getAttribute('data-autopay-id');
                Store.toggleAutopay(billerId, chk.checked);
                if (Shell) Shell.showToast(chk.checked ? 'AutoPay enabled' : 'AutoPay paused');
            });
        }
    }

    function boot() {
        renderActivityPage();
        initActivityInteractions();
        window.addEventListener('ebulsa:statechange', renderActivityPage);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);