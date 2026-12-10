/*!
 * E-Bulsa — Activity, Immutable Audit Receipt Drawer, Spend Analytics, Save Stashes & AutoPay (pages/activity.html)
 * • Strictly computes all ledger & breakdown figures in integer centavos (EBulsaMoney)
 * • Displays immutable ledger audit metadata (Entry Type, Reverses Ref, Balance After) & supports non-destructive Reversals
 * • Requires PIN-verified Review dialog before Stash transfers/withdrawals
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Money = global.EBulsaMoney;
    const Validators = global.EBulsaValidators;
    const Shell = global.EBulsaShell;
    let selectedTxId = '';
    let activeTxFilter = 'all'; // 'all' | 'in' | 'out' | 'reversal'
    let activeCategoryFilter = ''; // '' | 'Dining' | 'Utilities' | 'Travel' | 'Transfers'
    let activeChartMode = 'donut'; // 'donut' | 'cashflow'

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
        if (!tx || !Money) return;
        const sign = tx.direction === 'in' ? '+' : '-';
        const content = [
            '============================================',
            '       E-BULSA OFFICIAL DIGITAL RECEIPT     ',
            '============================================',
            `Entry     : #${tx.seq || 1} (${tx.entryType || 'LEDGER'})`,
            `Status    : ${tx.statusLabel}`,
            `Merchant  : ${tx.title}`,
            `Amount    : ${sign}${Money.formatCentavos(tx.amountCentavos, 2)}`,
            tx.feeCentavos > 0 ? `Fee       : ${Money.formatCentavos(tx.feeCentavos, 2)}` : '',
            `Date      : ${tx.dateFull}`,
            `Reference : ${tx.reference}`,
            tx.reversesRef ? `Reverses  : ${tx.reversesRef}` : '',
            `Method    : ${tx.method}`,
            `Category  : ${tx.category}`,
            tx.balanceAfterCentavos !== null && tx.balanceAfterCentavos !== undefined
                ? `Bal After : ${Money.formatCentavos(tx.balanceAfterCentavos, 2)}`
                : '',
            tx.note ? `Note      : ${tx.note}` : '',
            '============================================',
            'Immutable Ledger Record — E-Bulsa PH'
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
        if (!Store || !Money) return;
        const user = Store.getActiveUser();
        const txs = user && Array.isArray(user.transactions) ? user.transactions : [];

        const rows = [
            ['Seq', 'EntryType', 'Date', 'Reference', 'ReversesRef', 'Title', 'Method', 'Category', 'Direction', 'Amount_PHP', 'Fee_PHP', 'Status']
        ];
        txs.forEach((t) => {
            rows.push([
                t.seq || '',
                t.entryType || 'LEDGER',
                t.dateFull,
                t.reference,
                t.reversesRef || '',
                t.title,
                t.method,
                t.category,
                t.direction,
                (Money.ensureCentavos(t.amountCentavos) / 100).toFixed(2),
                (Money.ensureCentavos(t.feeCentavos) / 100).toFixed(2),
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
        if (Shell) Shell.showToast(`Exported ${txs.length} immutable ledger record(s) to CSV`);
    }

    function renderReceiptDrawer(user, tx) {
        const receiptSheet = document.querySelector('aside[aria-label="Receipt"]');
        if (!receiptSheet || !Store || !Money) return;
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
        const sign = isCredit ? '+' : '-';
        const totalClass = isCredit ? 'amount--credit sensitive-figure' : 'amount--debit sensitive-figure';
        const audit = Store.getTransactionAuditMeta(user, tx);
        const canReverse = !isCredit && tx.category !== 'Savings' && !audit.reversed;

        let statusBadge = tx.statusLabel || 'Completed';
        if (audit.reversed) statusBadge = `Completed \u00B7 Reversed (${audit.reversalRef})`;
        else if (audit.disputed) statusBadge = `Completed \u00B7 Case ${audit.disputeCase}`;

        const actions = [
            `<button type="button" class="btn-secondary btn-sm" data-receipt-pdf="${esc(tx.id)}">Receipt</button>`
        ];
        if (audit.disputed && !audit.reversed) {
            actions.push(`<a href="account.html#disputes" class="btn-secondary btn-sm">Case ${esc(audit.disputeCase)}</a>`);
        } else if (canReverse) {
            actions.push(`<button type="button" class="btn-secondary btn-sm" data-reverse-tx="${esc(tx.id)}">Reverse</button>`);
            actions.push(`<button type="button" class="text-link" data-report-tx="${esc(tx.id)}">Report</button>`);
        }

        const extraMeta = [];
        if (tx.feeCentavos > 0) {
            extraMeta.push(`<div><dt>Fee</dt><dd class="sensitive-figure">${Money.formatCentavos(tx.feeCentavos, 2)}</dd></div>`);
        }
        if (tx.reversesRef) {
            extraMeta.push(`<div><dt>Reverses</dt><dd>${esc(tx.reversesRef)}</dd></div>`);
        }
        if (tx.balanceAfterCentavos !== null && tx.balanceAfterCentavos !== undefined) {
            extraMeta.push(`<div><dt>Balance after</dt><dd class="sensitive-figure">${Money.formatCentavos(tx.balanceAfterCentavos, 2)}</dd></div>`);
        }

        receiptSheet.innerHTML = `
            <div class="sheet-handle" aria-hidden="true"></div>
            <article class="receipt-pane" style="display:flex;">
                <div class="receipt-total-block">
                    <small>${esc(statusBadge)}</small>
                    <strong class="${totalClass}">${sign}${Money.formatCentavos(tx.amountCentavos, 2)}</strong>
                    <small>${esc(tx.title)}</small>
                </div>
                <dl class="receipt-meta">
                    <div><dt>Ledger entry</dt><dd>#${esc(tx.seq || 1)} &middot; ${esc(tx.entryType || 'LEDGER')}</dd></div>
                    <div><dt>Date</dt><dd>${esc(tx.dateFull)}</dd></div>
                    <div><dt>Reference</dt><dd>${esc(tx.reference)}</dd></div>
                    <div><dt>Method</dt><dd>${esc(tx.method)}</dd></div>
                    <div><dt>Category</dt><dd>${esc(tx.category)}</dd></div>
                    ${extraMeta.join('')}
                </dl>
                <div class="receipt-actions">
                    ${actions.join('')}
                </div>
            </article>
        `;
        if (Shell && typeof Shell.syncScopedPrivacy === 'function') {
            Shell.syncScopedPrivacy();
        }
    }

    function renderActivityPage() {
        if (!Store || !Money) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');
        const { spendTitle, shortMonth } = currentMonthHeading();

        const txSub = document.querySelector('.activity-layout .section-sub');
        if (txSub) txSub.textContent = shortMonth;

        const allTxs = user && Array.isArray(user.transactions) ? user.transactions : [];
        const txs = allTxs.filter((tx) => {
            if (activeTxFilter === 'in' && tx.direction !== 'in') return false;
            if (activeTxFilter === 'out' && tx.direction !== 'out') return false;
            if (activeTxFilter === 'reversal' && tx.entryType !== 'REVERSAL') return false;
            if (activeCategoryFilter) {
                if (activeCategoryFilter === 'Transfers') {
                    return tx.category === 'Transfers' || tx.category === 'Subscriptions';
                }
                return tx.category === activeCategoryFilter;
            }
            return true;
        });

        // Sync filter pill UI
        document.querySelectorAll('[data-tx-filter]').forEach((pill) => {
            const match = pill.getAttribute('data-tx-filter') === activeTxFilter && !activeCategoryFilter;
            pill.classList.toggle('is-active', match);
        });

        const filterBar = document.querySelector('.tx-filter-bar');
        if (filterBar) {
            const existingCatChip = filterBar.querySelector('[data-clear-cat-filter]');
            if (activeCategoryFilter) {
                if (existingCatChip) {
                    existingCatChip.textContent = `${activeCategoryFilter} \u00D7`;
                } else {
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'tx-filter-pill tx-filter-pill--gold is-active';
                    chip.setAttribute('data-clear-cat-filter', '1');
                    chip.setAttribute('aria-label', `Clear ${activeCategoryFilter} filter`);
                    chip.textContent = `${activeCategoryFilter} \u00D7`;
                    filterBar.appendChild(chip);
                }
            } else if (existingCatChip) {
                existingCatChip.remove();
            }
        }

        if (txs.length && !txs.some((t) => t.id === selectedTxId)) {
            selectedTxId = txs[0].id;
        } else if (!txs.length) {
            selectedTxId = '';
        }

        // 1. Immutable Ledger List & Receipt Drawer
        const txListEl = document.querySelector('.activity-layout .ledger-list');
        if (txListEl) {
            if (!txs.length) {
                const emptyMsg = allTxs.length
                    ? 'No transactions match the current filter'
                    : 'No transactions yet';
                const emptySub = allTxs.length
                    ? 'Select All or click another chart category to view records'
                    : 'Cash in, send money, or pay bills to build your ledger';
                txListEl.innerHTML = `
                    <div class="ledger-row">
                        <div class="ledger-main">
                            <strong>${esc(emptyMsg)}</strong>
                            <small>${esc(emptySub)}</small>
                        </div>
                        <div class="ledger-right">
                            <span class="amount sensitive-figure">&#8369;0.00</span>
                        </div>
                    </div>
                `;
                renderReceiptDrawer(user, null);
            } else {
                txListEl.innerHTML = txs.map((tx) => {
                    const active = tx.id === selectedTxId;
                    const isCredit = tx.direction === 'in';
                    const sign = isCredit ? '+' : '-';
                    const amtClass = isCredit ? 'amount amount--credit sensitive-figure' : 'amount amount--debit sensitive-figure';
                    const audit = Store.getTransactionAuditMeta(user, tx);
                    let badge = '';
                    if (tx.entryType === 'REVERSAL') badge = '<span class="status-text status-text--accent">Reversal</span>';
                    else if (audit.reversed) badge = '<span class="status-text">Reversed</span>';
                    else if (audit.disputed) badge = '<span class="status-text status-text--accent">Disputed</span>';

                    const activeStyle = active
                        ? ' style="background-color:rgba(33,177,255,0.13);border-color:rgba(33,177,255,0.50);box-shadow:inset 3px 0 0 var(--bright-cyan);"'
                        : '';
                    return `
                        <div class="ledger-row tx-selectable" tabindex="0" role="button" aria-pressed="${active ? 'true' : 'false'}" data-select-tx="${esc(tx.id)}"${activeStyle}>
                            <div class="ledger-main">
                                <strong>${esc(tx.title)}</strong>
                                <small>${esc(tx.subtitle)}</small>
                            </div>
                            <div class="ledger-right">
                                ${badge}
                                <span class="${amtClass}">${sign}${Money.formatCentavos(tx.amountCentavos, 2)}</span>
                            </div>
                        </div>
                    `;
                }).join('');

                const currentTx = txs.find((t) => t.id === selectedTxId) || txs[0];
                renderReceiptDrawer(user, currentTx);
            }
        }

        // Helper: compute clean human-friendly Y-axis ceiling in centavos
        function computeAxisCeilingCentavos(maxCents) {
            const php = maxCents / 100;
            if (php <= 0) return 100000; // ₱1,000 baseline scale when empty
            if (php < 15) return 2000; // ₱20 minimum scale so mid-tick (₱10) never rounds to ₱0
            const padded = php * 1.22;
            const exp = Math.floor(Math.log10(padded));
            const mag = Math.pow(10, exp);
            const norm = padded / mag;
            let step;
            if (norm <= 1.2) step = 1.2;
            else if (norm <= 1.5) step = 1.5;
            else if (norm <= 2) step = 2;
            else if (norm <= 2.5) step = 2.5;
            else if (norm <= 3) step = 3;
            else if (norm <= 4) step = 4;
            else if (norm <= 5) step = 5;
            else if (norm <= 6) step = 6;
            else if (norm <= 8) step = 8;
            else step = 10;
            return Math.round(step * mag * 100);
        }

        function formatCompactAxisPhp(cents) {
            const php = Math.abs(cents) / 100;
            if (php === 0) return '\u20B10';
            if (php >= 1000000) return `\u20B1${(php / 1000000).toFixed(php % 1000000 === 0 ? 0 : 1)}M`;
            if (php >= 1000) {
                const k = php / 1000;
                const str = Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, '');
                return `\u20B1${str}k`;
            }
            return `\u20B1${Math.round(php).toLocaleString('en-PH')}`;
        }

        function roundedTopBarPath(x, y, width, height, radius) {
            const r = Math.min(radius, width / 2, height);
            const right = x + width;
            const bottom = y + height;
            return `M ${x} ${bottom} L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} L ${right - r} ${y} Q ${right} ${y} ${right} ${y + r} L ${right} ${bottom} Z`;
        }

        // 2. Interactive Monthly Spend & Cash-Flow Analytics Chart (Exact Integer Centavos)
        const spendSheet = document.getElementById('spend-analytics-card') || document.querySelector('#stash .surface-sheet');
        if (spendSheet) {
            const eyebrowEl = spendSheet.querySelector('#spend-card-eyebrow');
            const totalStrong = spendSheet.querySelector('#spend-total-figure');
            const metaPillEl = spendSheet.querySelector('#spend-meta-pill');

            const outgoing = allTxs.filter((t) => t.direction === 'out' && t.category !== 'Savings');
            const incoming = allTxs.filter((t) => t.direction === 'in');
            const totalSpendCents = Money.sumCentavos(outgoing, (t) => t.amountCentavos);
            const totalInCents = user ? Money.ensureCentavos(user.totalInCentavos) : 0;
            const totalOutCents = user ? Money.ensureCentavos(user.totalOutCentavos) : 0;
            const totalSaveCents = user ? Money.ensureCentavos(user.savePocketCentavos) : 0;
            const netCents = Money.sub(totalInCents, totalOutCents);

            if (eyebrowEl) {
                eyebrowEl.textContent = activeChartMode === 'cashflow' ? 'Cash flow overview' : spendTitle;
            }

            if (totalStrong) {
                if (activeChartMode === 'cashflow') {
                    const netSign = netCents > 0 ? '+' : (netCents < 0 ? '\u2212' : '');
                    totalStrong.textContent = `${netSign}${Money.formatCentavos(Math.abs(netCents), 2)}`;
                    totalStrong.style.color = netCents > 0
                        ? 'var(--money-in)'
                        : (netCents < 0 ? 'var(--money-out)' : 'var(--ink)');
                } else {
                    totalStrong.textContent = Money.formatCentavos(totalSpendCents, 2);
                    totalStrong.style.color = 'var(--ink)';
                }
            }

            if (metaPillEl) {
                if (activeChartMode === 'cashflow') {
                    metaPillEl.className = 'spend-meta-pill';
                    metaPillEl.removeAttribute('data-clear-cat-filter');
                    metaPillEl.removeAttribute('role');
                    metaPillEl.removeAttribute('tabindex');
                    if (totalSaveCents > 0 && totalInCents > 0) {
                        const saveRate = Math.min(100, Math.round((totalSaveCents / totalInCents) * 100));
                        metaPillEl.textContent = `Saved ${saveRate}% of inflow`;
                    } else if (netCents > 0) {
                        metaPillEl.textContent = 'Net surplus';
                    } else if (netCents < 0) {
                        metaPillEl.textContent = 'Net outflow';
                    } else {
                        metaPillEl.textContent = 'Balanced flow';
                    }
                } else if (activeCategoryFilter) {
                    metaPillEl.className = 'spend-meta-pill spend-meta-pill--gold';
                    metaPillEl.setAttribute('data-clear-cat-filter', '1');
                    metaPillEl.setAttribute('role', 'button');
                    metaPillEl.setAttribute('tabindex', '0');
                    metaPillEl.textContent = `${activeCategoryFilter} \u00D7`;
                } else {
                    metaPillEl.className = 'spend-meta-pill';
                    metaPillEl.removeAttribute('data-clear-cat-filter');
                    metaPillEl.removeAttribute('role');
                    metaPillEl.removeAttribute('tabindex');
                    metaPillEl.textContent = outgoing.length
                        ? `${outgoing.length} ${outgoing.length === 1 ? 'outgoing' : 'outgoing'}`
                        : 'No spend yet';
                }
            }

            spendSheet.querySelectorAll('[data-chart-mode]').forEach((btn) => {
                const isAct = btn.getAttribute('data-chart-mode') === activeChartMode;
                btn.classList.toggle('is-active', isAct);
                btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
            });

            const mountEl = spendSheet.querySelector('#spend-chart-mount');
            if (mountEl) {
                if (activeChartMode === 'cashflow') {
                    const ceilingCents = computeAxisCeilingCentavos(Math.max(totalInCents, totalOutCents, totalSaveCents));
                    const midCents = Math.round(ceilingCents / 2);
                    const topY = 28;
                    const baseY = 144;
                    const plotH = baseY - topY; // 116px plot area
                    const barW = 44;

                    const columns = [
                        {
                            key: 'in',
                            label: 'Earned',
                            cents: totalInCents,
                            formatted: totalInCents > 0 ? `+${Money.formatCentavos(totalInCents, 0)}` : '\u20B10',
                            gradId: 'cf-grad-in',
                            topStroke: '#86EFAC',
                            textColor: totalInCents > 0 ? '#4ADE80' : '#8FB6EA',
                            centerX: 124,
                            filter: 'in',
                            isActive: activeTxFilter === 'in'
                        },
                        {
                            key: 'out',
                            label: 'Spent',
                            cents: totalOutCents,
                            formatted: totalOutCents > 0 ? `\u2212${Money.formatCentavos(totalOutCents, 0)}` : '\u20B10',
                            gradId: 'cf-grad-out',
                            topStroke: '#FECACA',
                            textColor: totalOutCents > 0 ? '#F87171' : '#8FB6EA',
                            centerX: 244,
                            filter: 'out',
                            isActive: activeTxFilter === 'out'
                        },
                        {
                            key: 'save',
                            label: 'Saved',
                            cents: totalSaveCents,
                            formatted: Money.formatCentavos(totalSaveCents, 0),
                            gradId: 'cf-grad-save',
                            topStroke: '#FEF08A',
                            textColor: totalSaveCents > 0 ? '#FFC857' : '#8FB6EA',
                            centerX: 364,
                            filter: 'all',
                            isActive: false
                        }
                    ];

                    const barsSvg = columns.map((col) => {
                        const x = col.centerX - barW / 2;
                        const hasVal = col.cents > 0;
                        const h = hasVal ? Math.max(10, Math.round((col.cents / ceilingCents) * plotH)) : 0;
                        const y = baseY - h;
                        const labelY = hasVal ? Math.max(16, y - 9) : baseY - 12;

                        const barGraphic = hasVal
                            ? `<path class="cashflow-bar-shape" d="${roundedTopBarPath(x, y, barW, h, 8)}" fill="url(#${col.gradId})"/>
                               <line x1="${x + 7}" y1="${y + 0.75}" x2="${x + barW - 7}" y2="${y + 0.75}" stroke="${col.topStroke}" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>`
                            : `<rect class="cashflow-bar-shape" x="${x}" y="${baseY - 3}" width="${barW}" height="3" rx="1.5" fill="url(#${col.gradId})" opacity="0.58"/>`;

                        return `
                            <g class="cashflow-col-group${col.isActive ? ' is-active' : ''}" data-bar-filter="${col.filter}" tabindex="0" role="button" aria-label="Filter by ${col.label}: ${Money.formatCentavos(col.cents, 2)}">
                                <rect class="cashflow-col-rail" x="${x}" y="${topY}" width="${barW}" height="${plotH}" rx="8" fill="rgba(7,27,82,0.34)"/>
                                ${barGraphic}
                                <text class="svg-sensitive-val" x="${col.centerX}" y="${labelY}" text-anchor="middle" fill="${col.textColor}" font-size="11.5" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">${col.formatted}</text>
                                <text class="svg-sensitive-mask" x="${col.centerX}" y="${labelY}" text-anchor="middle" fill="${col.textColor}" font-size="11.5" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">****</text>
                                <text x="${col.centerX}" y="168" text-anchor="middle" fill="${col.isActive ? '#FFFFFF' : '#CAE4FF'}" font-size="11.5" font-weight="700" font-family="Plus Jakarta Sans, sans-serif">${col.label}</text>
                            </g>
                        `;
                    }).join('');

                    const netSign = netCents > 0 ? '+' : (netCents < 0 ? '\u2212' : '');
                    const netColor = netCents > 0 ? 'var(--money-in)' : (netCents < 0 ? 'var(--money-out)' : 'var(--ink)');

                    mountEl.innerHTML = `
                        <div class="spend-cashflow-stage">
                            <div class="cashflow-chart-frame">
                                <svg class="cashflow-bars-svg" viewBox="0 0 432 180" role="img" aria-label="Cash flow comparison chart: Money Earned, Money Spent, and Saved">
                                    <defs>
                                        <linearGradient id="cf-grad-in" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stop-color="#6EE7B7"/>
                                            <stop offset="48%" stop-color="#4ADE80"/>
                                            <stop offset="100%" stop-color="rgba(34,197,94,0.22)"/>
                                        </linearGradient>
                                        <linearGradient id="cf-grad-out" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stop-color="#FCA5A5"/>
                                            <stop offset="48%" stop-color="#F87171"/>
                                            <stop offset="100%" stop-color="rgba(239,68,68,0.22)"/>
                                        </linearGradient>
                                        <linearGradient id="cf-grad-save" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stop-color="#FDE68A"/>
                                            <stop offset="50%" stop-color="#FFC857"/>
                                            <stop offset="100%" stop-color="rgba(255,200,87,0.22)"/>
                                        </linearGradient>
                                    </defs>

                                    <text class="svg-sensitive-val" x="48" y="${topY + 4}" text-anchor="end" fill="#7FA6DB" font-size="10.5" font-weight="600" font-family="Plus Jakarta Sans, sans-serif">${formatCompactAxisPhp(ceilingCents)}</text>
                                    <text class="svg-sensitive-val" x="48" y="${topY + plotH / 2 + 4}" text-anchor="end" fill="#7FA6DB" font-size="10.5" font-weight="600" font-family="Plus Jakarta Sans, sans-serif">${formatCompactAxisPhp(midCents)}</text>
                                    <text x="48" y="${baseY + 4}" text-anchor="end" fill="#7FA6DB" font-size="10.5" font-weight="600" font-family="Plus Jakarta Sans, sans-serif">\u20B10</text>

                                    <line x1="58" y1="${topY}" x2="424" y2="${topY}" stroke="rgba(164,232,255,0.09)" stroke-dasharray="3 4" stroke-width="1"/>
                                    <line x1="58" y1="${topY + plotH / 2}" x2="424" y2="${topY + plotH / 2}" stroke="rgba(164,232,255,0.09)" stroke-dasharray="3 4" stroke-width="1"/>
                                    <line x1="58" y1="${baseY}" x2="424" y2="${baseY}" stroke="rgba(164,232,255,0.22)" stroke-width="1"/>

                                    ${barsSvg}
                                </svg>
                            </div>
                            <div class="cashflow-kpi-grid">
                                <button type="button" class="cashflow-kpi-card cashflow-kpi-card--interactive${activeTxFilter === 'in' ? ' is-active' : ''}" data-bar-filter="in">
                                    <span class="cashflow-kpi-label"><span class="cat-dot" style="background:#4ADE80;box-shadow:0 0 6px rgba(74,222,128,0.55);"></span>Earned</span>
                                    <strong class="sensitive-figure" style="color:var(--money-in);">+${Money.formatCentavos(totalInCents, 2)}</strong>
                                    <span class="cashflow-kpi-sub">${incoming.length} ${incoming.length === 1 ? 'credit' : 'credits'}</span>
                                </button>
                                <button type="button" class="cashflow-kpi-card cashflow-kpi-card--interactive${activeTxFilter === 'out' ? ' is-active' : ''}" data-bar-filter="out">
                                    <span class="cashflow-kpi-label"><span class="cat-dot" style="background:#F87171;box-shadow:0 0 6px rgba(248,113,113,0.55);"></span>Spent</span>
                                    <strong class="sensitive-figure" style="color:var(--money-out);">${totalOutCents > 0 ? '\u2212' : ''}${Money.formatCentavos(totalOutCents, 2)}</strong>
                                    <span class="cashflow-kpi-sub">${outgoing.length} ${outgoing.length === 1 ? 'debit' : 'debits'}</span>
                                </button>
                                <button type="button" class="cashflow-kpi-card cashflow-kpi-card--interactive${activeTxFilter === 'all' ? ' is-active' : ''}" data-bar-filter="all">
                                    <span class="cashflow-kpi-label"><span class="cat-dot" style="background:#FFC857;box-shadow:0 0 6px rgba(255,200,87,0.55);"></span>Net flow</span>
                                    <strong class="sensitive-figure" style="color:${netColor};">${netSign}${Money.formatCentavos(Math.abs(netCents), 2)}</strong>
                                    <span class="cashflow-kpi-sub">${totalSaveCents > 0 ? `Saved ${Money.formatCentavos(totalSaveCents, 0)}` : 'In minus out'}</span>
                                </button>
                            </div>
                        </div>
                    `;
                } else {
                    const categories = [
                        { key: 'Dining', label: 'Dining', color: '#28D4FF', gradId: 'donut-grad-dining', gradFrom: '#7CF4FF', gradTo: '#28D4FF', meterClass: 'meter-fill meter-fill--cyan' },
                        { key: 'Utilities', label: 'Utilities', color: '#0D62F2', gradId: 'donut-grad-utilities', gradFrom: '#28D4FF', gradTo: '#0D62F2', meterClass: 'meter-fill' },
                        { key: 'Travel', label: 'Travel', color: '#FFC857', gradId: 'donut-grad-travel', gradFrom: '#FFE299', gradTo: '#FFC857', meterClass: 'meter-fill meter-fill--yellow' },
                        { key: 'Transfers', label: 'Transfers & Load', color: '#F87171', gradId: 'donut-grad-transfers', gradFrom: '#FCA5A5', gradTo: '#F87171', meterClass: 'meter-fill meter-fill--red' }
                    ];

                    const radius = 76;
                    const circumference = 2 * Math.PI * radius;

                    const catStats = categories.map((cat) => {
                        const catCents = Money.sumCentavos(
                            outgoing.filter((t) => cat.key === 'Transfers'
                                ? (t.category === 'Transfers' || t.category === 'Subscriptions')
                                : t.category === cat.key),
                            (t) => t.amountCentavos
                        );
                        const pct = totalSpendCents > 0 ? Math.round((catCents / totalSpendCents) * 100) : 0;
                        const fraction = totalSpendCents > 0 ? (catCents / totalSpendCents) : 0;
                        return { ...cat, catCents, pct, fraction };
                    });

                    const activeCount = catStats.filter((c) => c.catCents > 0).length;
                    const sliceGap = activeCount > 1 ? 4 : 0;
                    let offsetAccum = 0;

                    const slicesHtml = catStats.map((c) => {
                        const rawDash = c.fraction * circumference;
                        if (rawDash <= 0.1) return '';
                        const visibleDash = Math.max(2, rawDash - sliceGap);
                        const dashOffset = -(offsetAccum + sliceGap / 2);
                        offsetAccum += rawDash;

                        const isSel = activeCategoryFilter === c.key;
                        const isDim = Boolean(activeCategoryFilter && !isSel);
                        const capCls = activeCount > 1 ? ' spend-donut-slice--butt' : '';
                        const cls = `spend-donut-slice${capCls}${isSel ? ' is-selected' : ''}${isDim ? ' is-dimmed' : ''}`;
                        return `<circle class="${cls}" cx="100" cy="100" r="${radius}" stroke="url(#${c.gradId})" stroke-dasharray="${visibleDash.toFixed(2)} ${(circumference - visibleDash).toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" data-chart-cat="${esc(c.key)}" tabindex="0" role="button" aria-label="Filter by ${esc(c.label)}: ${Money.formatCentavos(c.catCents, 2)} (${c.pct}%)"/>`;
                    }).join('');

                    const defsHtml = categories.map((c) => `
                        <linearGradient id="${c.gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stop-color="${c.gradFrom}"/>
                            <stop offset="100%" stop-color="${c.gradTo}"/>
                        </linearGradient>
                    `).join('');

                    const focused = catStats.find((c) => c.key === activeCategoryFilter);
                    const centerLabel = focused ? focused.label : 'Total spent';
                    const centerAmt = focused ? Money.formatCentavos(focused.catCents, 0) : Money.formatCentavos(totalSpendCents, 0);
                    const centerBadge = focused
                        ? `${focused.pct}% share`
                        : (totalSpendCents > 0 ? `${activeCount} ${activeCount === 1 ? 'category' : 'categories'}` : '0% spent');

                    const listHtml = catStats.map((c) => {
                        const isSel = activeCategoryFilter === c.key;
                        const isZero = c.catCents === 0;
                        return `
                            <div class="breakdown-item${isSel ? ' is-selected' : ''}${isZero ? ' is-zero' : ''}" data-chart-cat="${esc(c.key)}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}">
                                <div class="breakdown-head">
                                    <span class="breakdown-label"><span class="cat-dot" style="background:${c.color};box-shadow:0 0 7px ${c.color}66;"></span>${esc(c.label)}</span>
                                    <span class="breakdown-metrics">
                                        <strong class="sensitive-figure">${Money.formatCentavos(c.catCents, 0)}</strong>
                                        <span class="breakdown-pct">${c.pct}%</span>
                                    </span>
                                </div>
                                <div class="meter-track"><span class="${c.meterClass}" style="width: ${c.pct}%;"></span></div>
                            </div>
                        `;
                    }).join('');

                    const hintHtml = activeCategoryFilter
                        ? `<p class="spend-filter-hint"><span>Filtered by ${esc(activeCategoryFilter)}</span><button type="button" class="spend-meta-pill spend-meta-pill--gold" data-clear-cat-filter="1">Clear filter</button></p>`
                        : (totalSpendCents > 0 ? `<p class="spend-filter-hint"><span>Select any slice or category to filter transactions</span></p>` : '');

                    mountEl.innerHTML = `
                        <div class="spend-visual-stage">
                            <div class="spend-donut-col">
                                <div class="spend-donut-wrap">
                                    <svg class="spend-donut-svg" viewBox="0 0 200 200" role="img" aria-label="Spending breakdown donut chart">
                                        <defs>${defsHtml}</defs>
                                        <circle class="spend-donut-halo" cx="100" cy="100" r="87"/>
                                        <circle class="spend-donut-ring" cx="100" cy="100" r="${radius}"/>
                                        <circle class="spend-donut-halo" cx="100" cy="100" r="65"/>
                                        ${slicesHtml}
                                    </svg>
                                    <div class="spend-donut-center">
                                        <small>${esc(centerLabel)}</small>
                                        <strong class="sensitive-figure">${centerAmt}</strong>
                                        <span class="spend-donut-badge">${esc(centerBadge)}</span>
                                    </div>
                                </div>
                            </div>
                            <div class="spend-breakdown-col">
                                <div class="breakdown-list">${listHtml}</div>
                                ${hintHtml}
                            </div>
                        </div>
                    `;
                }
            }
        }

        // 3. E-Bulsa Save Stashes (Exact Centavos)
        const stashListEl = document.querySelector('#stash .stash-list');
        if (stashListEl) {
            const stashes = user && Array.isArray(user.stashes) ? user.stashes : [
                { id: 'siargao', name: 'Siargao Trip', savedCentavos: 0, goalCentavos: 0, accent: 'yellow' },
                { id: 'emergency', name: 'Emergency Fund', savedCentavos: 0, goalCentavos: 0, accent: 'cyan' },
                { id: 'workstation', name: 'Workstation', savedCentavos: 0, goalCentavos: 0, accent: 'magenta' }
            ];

            stashListEl.innerHTML = stashes.map((s) => {
                const savedCents = Money.ensureCentavos(s.savedCentavos);
                const goalCents = Money.ensureCentavos(s.goalCentavos);
                const pct = goalCents > 0 ? Math.min(100, Math.round((savedCents / goalCents) * 100)) : 0;
                const fillClass = s.accent === 'yellow'
                    ? 'meter-fill meter-fill--yellow'
                    : (s.accent === 'cyan' ? 'meter-fill meter-fill--cyan' : 'meter-fill');
                return `
                    <div class="stash-item">
                        <div class="stash-head">
                            <strong>${esc(s.name)}</strong>
                            <span class="sensitive-figure">${Money.formatCentavos(savedCents, 0)} / ${Money.formatCentavos(goalCents, 0)}</span>
                        </div>
                        <div class="meter-track"><span class="${fillClass}" style="width: ${pct}%;"></span></div>
                        <div class="qr-actions-row" style="margin-top:4px;">
                            <button type="button" class="btn-secondary btn-sm" data-stash-action="save" data-stash-id="${esc(s.id)}">Save</button>
                            ${savedCents > 0 ? `<button type="button" class="btn-secondary btn-sm" data-stash-action="withdraw" data-stash-id="${esc(s.id)}">Withdraw</button>` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        }

        // 4. Scheduled AutoPay
        const autopaySection = document.querySelector('section[aria-label="AutoPay"]');
        if (autopaySection) {
            const billers = (user && Array.isArray(user.billers) ? user.billers : [
                { id: 'meralco', name: 'Meralco', sub: 'CAN \u2022\u20226041', dueCentavos: 0, autopay: false },
                { id: 'converge', name: 'Converge Fiber', sub: 'Acct \u2022\u20221192', dueCentavos: 0, autopay: false }
            ]).slice(0, 2);

            const activeCount = billers.filter((b) => b.autopay).length;
            const subEl = autopaySection.querySelector('.section-sub');
            if (subEl) subEl.textContent = `${activeCount} active`;

            const listEl = autopaySection.querySelector('.ledger-list');
            if (listEl) {
                listEl.innerHTML = billers.map((b) => `
                    <li class="ledger-row">
                        <div class="ledger-main">
                            <label for="autopay-${esc(b.id)}" class="control-title">${esc(b.name)}</label>
                            <small>${esc(b.sub)} &middot; Main Pocket</small>
                        </div>
                        <div class="ledger-right">
                            <span class="amount sensitive-figure">${Money.formatCentavos(b.dueCentavos, 2)}</span>
                            <label class="toggle-switch" aria-label="Toggle AutoPay for ${esc(b.name)}">
                                <input type="checkbox" id="autopay-${esc(b.id)}" aria-label="AutoPay for ${esc(b.name)}" data-autopay-id="${esc(b.id)}"${b.autopay ? ' checked' : ''}>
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

        // Transaction filter pills (All / Earned / Spent / Reversals + clear category)
        const filterBar = document.querySelector('.tx-filter-bar');
        if (filterBar) {
            filterBar.addEventListener('click', (e) => {
                const clearBtn = e.target.closest('[data-clear-cat-filter]');
                if (clearBtn) {
                    activeCategoryFilter = '';
                    renderActivityPage();
                    return;
                }
                const pill = e.target.closest('[data-tx-filter]');
                if (!pill) return;
                activeTxFilter = pill.getAttribute('data-tx-filter') || 'all';
                activeCategoryFilter = '';
                renderActivityPage();
            });
        }

        // Interactive Chart mode switcher + clickable donut slices / category rows / cashflow bars
        const spendCard = document.getElementById('spend-analytics-card');
        if (spendCard) {
            spendCard.addEventListener('click', (e) => {
                const clearBtn = e.target.closest('[data-clear-cat-filter]');
                if (clearBtn) {
                    activeCategoryFilter = '';
                    activeTxFilter = 'all';
                    renderActivityPage();
                    return;
                }
                const modeBtn = e.target.closest('[data-chart-mode]');
                if (modeBtn) {
                    activeChartMode = modeBtn.getAttribute('data-chart-mode') || 'donut';
                    renderActivityPage();
                    return;
                }
                const barGroup = e.target.closest('[data-bar-filter]');
                if (barGroup) {
                    const nextFilter = barGroup.getAttribute('data-bar-filter') || 'all';
                    activeTxFilter = (nextFilter !== 'all' && activeTxFilter === nextFilter) ? 'all' : nextFilter;
                    activeCategoryFilter = '';
                    renderActivityPage();
                    if (Shell) {
                        const label = activeTxFilter === 'in' ? 'Earned' : (activeTxFilter === 'out' ? 'Spent' : 'All');
                        Shell.showToast(`Filtered ledger: ${label}`);
                    }
                    return;
                }
                const catEl = e.target.closest('[data-chart-cat]');
                if (catEl) {
                    const key = catEl.getAttribute('data-chart-cat') || '';
                    activeCategoryFilter = activeCategoryFilter === key ? '' : key;
                    if (activeCategoryFilter) activeTxFilter = 'out';
                    else activeTxFilter = 'all';
                    renderActivityPage();
                }
            });
            spendCard.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    const clearBtn = e.target.closest('[data-clear-cat-filter]');
                    if (clearBtn) {
                        e.preventDefault();
                        activeCategoryFilter = '';
                        activeTxFilter = 'all';
                        renderActivityPage();
                        return;
                    }
                    const barGroup = e.target.closest('[data-bar-filter]');
                    if (barGroup) {
                        e.preventDefault();
                        const nextFilter = barGroup.getAttribute('data-bar-filter') || 'all';
                        activeTxFilter = (nextFilter !== 'all' && activeTxFilter === nextFilter) ? 'all' : nextFilter;
                        activeCategoryFilter = '';
                        renderActivityPage();
                        return;
                    }
                    const catEl = e.target.closest('[data-chart-cat]');
                    if (catEl) {
                        e.preventDefault();
                        const key = catEl.getAttribute('data-chart-cat') || '';
                        activeCategoryFilter = activeCategoryFilter === key ? '' : key;
                        activeTxFilter = activeCategoryFilter ? 'out' : 'all';
                        renderActivityPage();
                    }
                }
            });
        }

        const txListEl = document.querySelector('.activity-layout .ledger-list');
        if (txListEl) {
            txListEl.addEventListener('click', (e) => {
                const row = e.target.closest('[data-select-tx]');
                if (!row) return;
                selectedTxId = row.getAttribute('data-select-tx') || '';
                renderActivityPage();
            });
            txListEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    const row = e.target.closest('[data-select-tx]');
                    if (!row) return;
                    e.preventDefault();
                    selectedTxId = row.getAttribute('data-select-tx') || '';
                    renderActivityPage();
                }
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

                const revBtn = e.target.closest('[data-reverse-tx]');
                if (revBtn && Store && Money && Shell) {
                    const user = Store.getActiveUser();
                    const txId = revBtn.getAttribute('data-reverse-tx');
                    const tx = user && user.transactions ? user.transactions.find((t) => t.id === txId) : null;
                    if (!tx) return;

                    Shell.openReviewDialog({
                        title: 'Issue ledger reversal',
                        subtitle: `Audit entry for ${tx.reference}`,
                        recipient: 'Main Pocket (Reversal Credit)',
                        recipientLabel: 'Credit destination',
                        rail: `Reverses ${tx.reference} (original kept in ledger)`,
                        railLabel: 'Audit trail',
                        amount: Money.formatCentavos(tx.amountCentavos, 2),
                        fee: Money.formatCentavos(0, 2),
                        total: Money.formatCentavos(tx.amountCentavos, 2),
                        disclaimer: 'Original transaction remains immutable in your ledger; this appends a separate REVERSAL credit entry.',
                        requirePin: true,
                        cancelLabel: 'Cancel',
                        confirmLabel: 'Confirm reversal',
                        returnFocusEl: revBtn,
                        onConfirm() {
                            const res = Store.reverseTransaction(txId, `User-requested reversal of ${tx.reference}`);
                            if (!res.ok) {
                                Shell.showToast(res.error);
                                return false;
                            }
                            selectedTxId = res.tx.id;
                            Shell.showToast(`Reversal ${res.tx.reference} posted (+${Money.formatCentavos(res.tx.amountCentavos, 2)})`);
                            return true;
                        }
                    });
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
                if (!btn || !Store || !Money || !Validators || !Shell) return;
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
                function openStashAmount(defaultVal = '') {
                    const liveUser = Store.getActiveUser() || user;
                    const liveStash = (liveUser.stashes || []).find((s) => s.id === stashId) || stash;
                    Shell.openAmountDialog({
                        title: isWithdraw ? `Withdraw from ${liveStash.name}` : `Save to ${liveStash.name}`,
                        subtitle: isWithdraw
                            ? `Stash balance: ${Money.formatCentavos(liveStash.savedCentavos, 2)}`
                            : `Main Pocket: ${Money.formatCentavos(liveUser.mainPocketCentavos, 2)}`,
                        amountLabel: isWithdraw ? 'Amount to move to Main Pocket' : 'Amount to save (5.5% p.a.)',
                        defaultValue: defaultVal,
                        showGoal: !isWithdraw,
                        currentGoal: liveStash.goalCentavos > 0 ? Money.formatInputCentavos(liveStash.goalCentavos) : '',
                        confirmLabel: isWithdraw ? 'Review withdrawal' : 'Review transfer',
                        returnFocusEl: btn,
                        onConfirm({ amountCentavos, goalCentavos }) {
                            const current = Store.getActiveUser() || liveUser;
                            const check = Validators.validateStashTransfer(current, {
                                stashId,
                                amountCentavos,
                                direction: isWithdraw ? 'toMain' : 'toStash',
                                goalCentavos
                            });
                            if (!check.ok) {
                                Shell.showToast(check.error);
                                return false;
                            }
                            if (check.goalOnly) {
                                const goalRes = Store.transferStash({
                                    stashId,
                                    amountCentavos: 0,
                                    direction: 'toStash',
                                    goalCentavos: check.goalCentavos
                                });
                                if (!goalRes.ok) {
                                    Shell.showToast(goalRes.error);
                                    return false;
                                }
                                Shell.showToast(`Updated ${liveStash.name} goal`);
                                return true;
                            }

                            Shell.openReviewDialog({
                                title: isWithdraw ? 'Review stash withdrawal' : 'Review savings transfer',
                                subtitle: 'E-Bulsa Save \u00B7 5.5% p.a.',
                                recipient: isWithdraw ? 'Main Pocket' : liveStash.name,
                                recipientLabel: 'Destination',
                                rail: isWithdraw ? `From ${liveStash.name}` : 'From Main Pocket',
                                railLabel: 'Source',
                                amount: Money.formatCentavos(check.amountCentavos, 2),
                                fee: Money.formatCentavos(0, 2),
                                total: Money.formatCentavos(check.totalCentavos, 2),
                                requirePin: true,
                                cancelLabel: 'Back',
                                confirmLabel: isWithdraw ? 'Confirm withdrawal' : 'Confirm transfer',
                                returnFocusEl: btn,
                                onCancel() {
                                    openStashAmount(Money.formatInputCentavos(check.amountCentavos));
                                    return 'replace';
                                },
                                onConfirm() {
                                    const res = Store.transferStash({
                                        stashId,
                                        amountCentavos: check.amountCentavos,
                                        direction: isWithdraw ? 'toMain' : 'toStash',
                                        goalCentavos: check.goalCentavos
                                    });
                                    if (!res.ok) {
                                        Shell.showToast(res.error);
                                        return false;
                                    }
                                    Shell.showToast(isWithdraw
                                        ? `Moved ${Money.formatCentavos(check.amountCentavos, 2)} to Main Pocket`
                                        : `Saved ${Money.formatCentavos(check.amountCentavos, 2)} to ${liveStash.name}`);
                                    return true;
                                }
                            });
                            return 'replace';
                        }
                    });
                }

                openStashAmount('');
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
