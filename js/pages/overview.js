/*!
 * E-Bulsa — Overview Page, E-Pliances Rewards & Quick Access Controller (index.html)
 * • Renders exact integer-centavo balances, Net Flow, Cash Flow panel, Pockets & Immutable Recent Ledger
 * • Renders live synced E-Pliances Rewards (Starter/Plus/Volt, available/pending points) + 1:1 Cash Converter
 * • Powers live Quick Access modals (Send with lookup + atomic P2P + receipt, Live Scan QR, Pay, Cash in, Withdraw)
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Money = global.EBulsaMoney;
    const Sec = global.EBulsaSecurity;
    const Validators = global.EBulsaValidators;
    const Shell = global.EBulsaShell;

    const LINKED_BANKS = [
        'BPI Savings \u2022\u20229184',
        'BDO Unibank \u2022\u20224012',
        'UnionBank Debit \u2022\u20227721'
    ];

    function renderEPliancesRewards(user) {
        const tierBadge = document.getElementById('rewards-tier-badge');
        const rateCopy = document.getElementById('rewards-tier-rate');
        const ordersPill = document.getElementById('rewards-orders-pill');
        const availPtsEl = document.getElementById('rewards-avail-pts');
        const availCashEl = document.getElementById('rewards-avail-cash');
        const pendingPtsEl = document.getElementById('rewards-pending-pts');
        const spendEl = document.getElementById('rewards-annual-spend');
        const nextTierEl = document.getElementById('rewards-next-tier-copy');
        const barEl = document.getElementById('rewards-progress-bar');
        const convertBtn = document.getElementById('convert-points-btn');
        const minNoteEl = document.getElementById('rewards-min-note');
        const syncLbl = document.getElementById('epliances-sync-label');

        if (!tierBadge) return;

        const annualSpend = user ? Math.max(0, Number(user.annualSpend) || 0) : 0;
        const tier = (user && user.loyaltyTier) || (Store && Store.computeLoyaltyTier ? Store.computeLoyaltyTier(annualSpend) : 'Starter');
        const availPts = user ? Math.max(0, Math.floor(Number(user.availablePoints) || 0)) : 0;
        const pendingPts = user ? Math.max(0, Math.floor(Number(user.pendingPoints) || 0)) : 0;
        const orderCount = user && Array.isArray(user.orders) ? user.orders.length : 0;
        const cloudLive = Store && typeof Store.isCloudSyncActive === 'function' && Store.isCloudSyncActive();

        const tierRateText = tier === 'Volt'
            ? 'Earn 1 pt per \u20B1100 on E-Pliances (Max Rate)'
            : (tier === 'Plus'
                ? 'Earn 1 pt per \u20B1150 on E-Pliances'
                : 'Earn 1 pt per \u20B1200 on E-Pliances');

        tierBadge.textContent = `${tier} Tier`;
        if (rateCopy) rateCopy.textContent = tierRateText;
        if (ordersPill) ordersPill.textContent = `${orderCount} E-Pliances ${orderCount === 1 ? 'order' : 'orders'}`;
        if (syncLbl) {
            syncLbl.textContent = cloudLive
                ? '1 pt = \u20B11.00 \u00B7 Live Firebase Cloud Sync'
                : '1 pt = \u20B11.00 \u00B7 Synced with E-Pliances Schema';
        }

        if (availPtsEl) availPtsEl.textContent = `${availPts.toLocaleString('en-PH')} pts`;
        if (availCashEl && Money) availCashEl.textContent = `= ${Money.formatCentavos(Money.toCentavos(availPts), 2)} cash value`;
        if (pendingPtsEl) pendingPtsEl.textContent = `${pendingPts.toLocaleString('en-PH')} pts`;
        if (spendEl && Money) spendEl.textContent = Money.formatCentavos(Money.toCentavos(annualSpend), 2);

        let pct = 4;
        let nextMsg = '';
        if (annualSpend >= 75000) {
            pct = 100;
            nextMsg = 'Top Volt Tier unlocked (1 pt / \u20B1100)';
        } else if (annualSpend >= 25000) {
            pct = Math.max(12, Math.min(99, Math.round(((annualSpend - 25000) / 50000) * 100)));
            const rem = Math.max(0, 75000 - annualSpend);
            nextMsg = `\u20B1${rem.toLocaleString('en-PH')} more to Volt Tier`;
        } else {
            pct = Math.max(4, Math.min(99, Math.round((annualSpend / 25000) * 100)));
            const rem = Math.max(0, 25000 - annualSpend);
            nextMsg = `\u20B1${rem.toLocaleString('en-PH')} more to Plus Tier`;
        }

        if (nextTierEl) nextTierEl.textContent = nextMsg;
        if (barEl) barEl.style.width = `${pct}%`;

        if (convertBtn) {
            convertBtn.disabled = availPts < 100;
            convertBtn.textContent = availPts >= 100
                ? `Convert Points to E-Bulsa Cash (1:1)`
                : `Need ${100 - availPts} more pts to convert`;
        }
        if (minNoteEl) {
            minNoteEl.textContent = availPts >= 100
                ? `Up to \u20B1${availPts.toLocaleString('en-PH')}.00 ready for instant Main Pocket credit`
                : 'Minimum 100 pts (\u20B1100.00) \u00B7 Earn points on E-Pliances purchases \u2265 \u20B11,000';
        }
    }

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
            const kycTag = user && user.kycVerified ? '\u2713 KYC Verified' : 'Basic Wallet';
            const syncTag = Store.isCloudSyncActive && Store.isCloudSyncActive() ? 'Cloud Sync' : 'PHP';
            statusPillEl.textContent = `${kycTag} \u00B7 ${syncTag}`;
        }

        renderEPliancesRewards(user);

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
            const txs = user && Array.isArray(user.transactions) ? user.transactions.slice(0, 5) : [];
            if (!txs.length) {
                ledgerList.innerHTML = `
                    <li class="ledger-row">
                        <div class="ledger-main">
                            <strong>No transactions yet</strong>
                            <small>Use Cash in above to fund your pocket or convert E-Pliances points</small>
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

    /* ==================== QUICK ACCESS MODALS ==================== */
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

    /* Convert E-Pliances Points to E-Bulsa Cash (1:1, Min 100 pts, Atomic Transaction) */
    function openConvertPointsModal(triggerEl) {
        const user = Store && Store.getActiveUser();
        if (!user || !Money || !Shell) return;
        const avail = Math.max(0, Math.floor(Number(user.availablePoints) || 0));
        if (avail < 100) {
            Shell.showToast('You need at least 100 available E-Pliances points to convert.');
            return;
        }

        mountQuickModal(`
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-pts-title">
                <div class="section-head">
                    <div>
                        <h2 id="eb-pts-title">Convert Points to E-Bulsa Cash</h2>
                        <span class="section-sub">1 Point = &#8369;1.00 &middot; Available: ${avail.toLocaleString('en-PH')} pts</span>
                    </div>
                    <span class="eb-pill-yellow">1:1 Rate</span>
                </div>
                <form class="clean-form" id="eb-convert-pts-form" novalidate>
                    <div class="field">
                        <label for="eb-convert-pts-input">Points to convert (min. 100, max. ${avail.toLocaleString('en-PH')})</label>
                        <div class="input-box">
                            <input type="number" id="eb-convert-pts-input" min="100" max="${avail}" step="1" value="${avail}" inputmode="numeric">
                            <span class="input-unit">PTS</span>
                        </div>
                    </div>
                    <div class="qa-chip-row" aria-label="Quick point amounts">
                        ${avail >= 100 ? `<button type="button" class="qa-chip" data-pts-val="100">100 pts (&#8369;100)</button>` : ''}
                        ${avail >= 250 ? `<button type="button" class="qa-chip" data-pts-val="250">250 pts (&#8369;250)</button>` : ''}
                        ${avail >= 500 ? `<button type="button" class="qa-chip" data-pts-val="500">500 pts (&#8369;500)</button>` : ''}
                        <button type="button" class="qa-chip" data-pts-val="${avail}">Max (${avail.toLocaleString('en-PH')} pts)</button>
                    </div>
                    <div class="form-meta-line">
                        <span>Instant Main Pocket Credit</span>
                        <strong id="eb-pts-cash-preview">${Money.formatCentavos(Money.toCentavos(avail), 2)}</strong>
                    </div>
                    <div class="ebulsa-pin-error" id="eb-pts-err" role="alert"></div>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-ebulsa-yellow" id="eb-pts-submit-btn">Convert &amp; Credit Wallet</button>
                    </div>
                </form>
            </div>
        `, triggerEl, ({ backdrop, close }) => {
            const inp = backdrop.querySelector('#eb-convert-pts-input');
            const preview = backdrop.querySelector('#eb-pts-cash-preview');
            const errEl = backdrop.querySelector('#eb-pts-err');
            const submitBtn = backdrop.querySelector('#eb-pts-submit-btn');

            function syncPreview() {
                const v = Math.max(0, Math.floor(Number(inp ? inp.value : 0) || 0));
                if (preview) preview.textContent = Money.formatCentavos(Money.toCentavos(v), 2);
                if (errEl) { errEl.textContent = ''; errEl.classList.remove('is-visible'); }
            }

            if (inp) {
                inp.addEventListener('input', syncPreview);
                window.setTimeout(() => { inp.focus(); inp.select(); }, 30);
            }

            backdrop.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-pts-val]');
                if (chip && inp) {
                    inp.value = chip.getAttribute('data-pts-val') || '100';
                    syncPreview();
                }
            });

            backdrop.querySelector('#eb-convert-pts-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const pts = Math.floor(Number(inp ? inp.value : 0) || 0);
                if (pts < 100 || pts > avail) {
                    if (errEl) {
                        errEl.textContent = pts < 100
                            ? 'Minimum conversion is 100 points (\u20B1100.00).'
                            : `You only have ${avail.toLocaleString('en-PH')} available points.`;
                        errEl.classList.add('is-visible');
                    }
                    return;
                }
                if (submitBtn) submitBtn.disabled = true;
                try {
                    const res = await Store.convertPointsToCashAtomic(pts);
                    if (!res.ok) {
                        if (errEl) {
                            errEl.textContent = res.error || 'Conversion failed.';
                            errEl.classList.add('is-visible');
                        }
                        return;
                    }
                    Shell.showToast(`Converted ${pts.toLocaleString('en-PH')} pts \u2192 +${Money.formatCentavos(res.addedCentavos, 2)} E-Bulsa Cash!`);
                    close(true);
                } finally {
                    if (submitBtn) submitBtn.disabled = false;
                }
            });
        });
    }

    function openQuickSendModal(triggerEl, prefill = {}) {
        const user = Store && Store.getActiveUser();
        if (!user || !Money || !Validators || !Shell) return;
        const esc = Shell.escapeHTML;
        const contacts = Array.isArray(user.contacts) ? user.contacts.slice(0, 3) : [];
        const chipsHtml = contacts.map((c) => `
            <button type="button" class="qa-chip" data-qa-contact="${esc(c.mobile ? c.mobile.replace(/\s+/g, '') : (c.handle || c.name))}">${esc(c.name)}</button>
        `).join('');

        let resolvedRec = prefill.verifiedRecipient || null;

        mountQuickModal(`
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="qa-send-title">
                <div class="section-head">
                    <div>
                        <h2 id="qa-send-title">Quick Send</h2>
                        <span class="section-sub">Avail: ${Money.formatCentavos(user.mainPocketCentavos, 2)}</span>
                    </div>
                    <button type="button" class="btn-ebulsa-cyan btn-sm" id="qa-scan-qr-inline-btn">Scan QR</button>
                </div>
                <form class="clean-form" id="qa-send-form">
                    ${chipsHtml ? `<div class="qa-chip-row" aria-label="Recent contacts">${chipsHtml}</div>` : ''}
                    <div class="field">
                        <label for="qa-recipient">Recipient Mobile or @Handle</label>
                        <div class="input-box">
                            <input type="text" id="qa-recipient" placeholder="0917 890 4421 or @username" value="${esc(prefill.recipient || '')}" autocomplete="off">
                        </div>
                        <div class="qa-recipient-status" id="qa-recipient-status" aria-live="polite"></div>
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
            const recStatus = backdrop.querySelector('#qa-recipient-status');
            const amtInput = backdrop.querySelector('#qa-send-amount');
            const railSelect = backdrop.querySelector('#qa-send-rail');
            const noteInput = backdrop.querySelector('#qa-send-note');
            const inlineScanBtn = backdrop.querySelector('#qa-scan-qr-inline-btn');
            let timer = 0;

            function showRecBadge(rec, errMsg) {
                if (!recStatus) return;
                if (rec) {
                    recStatus.className = 'qa-recipient-status is-verified';
                    recStatus.textContent = `\u2713 Verified: ${rec.maskedName}${rec.phoneMasked ? ` (${rec.phoneMasked})` : ''}`;
                } else if (errMsg) {
                    recStatus.className = 'qa-recipient-status is-error';
                    recStatus.textContent = errMsg;
                } else {
                    recStatus.className = 'qa-recipient-status';
                    recStatus.textContent = '';
                }
            }

            if (resolvedRec) showRecBadge(resolvedRec, '');

            async function verifyRec(q) {
                const clean = String(q || '').trim();
                if (clean.length < 4) {
                    resolvedRec = null;
                    showRecBadge(null, '');
                    return null;
                }
                const res = await Store.lookupRecipientAsync(clean);
                if (res.ok) {
                    resolvedRec = res.recipient;
                    showRecBadge(res.recipient, '');
                } else {
                    resolvedRec = null;
                    showRecBadge(null, res.error || '');
                }
                return res;
            }

            if (recInput) {
                recInput.addEventListener('input', () => {
                    resolvedRec = null;
                    window.clearTimeout(timer);
                    timer = window.setTimeout(() => verifyRec(recInput.value), 360);
                });
                window.setTimeout(() => (prefill.recipient && amtInput ? amtInput.focus() : recInput.focus()), 30);
            }

            if (inlineScanBtn) {
                inlineScanBtn.addEventListener('click', () => {
                    replace();
                    launchOverviewQrScanner(triggerEl);
                });
            }

            backdrop.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-qa-contact]');
                if (chip && recInput) {
                    recInput.value = chip.getAttribute('data-qa-contact') || '';
                    verifyRec(recInput.value);
                    if (amtInput) amtInput.focus();
                }
            });

            backdrop.querySelector('#qa-send-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const liveUser = Store.getActiveUser() || user;
                const rawRec = recInput ? recInput.value.trim() : '';
                const amountCentavos = Money.parseInputToCentavos(amtInput ? amtInput.value : '');
                const check = Validators.validateTransfer(liveUser, {
                    recipient: rawRec,
                    amountCentavos,
                    rail: railSelect ? railSelect.value : 'express',
                    note: noteInput ? noteInput.value : ''
                });
                if (!check.ok) {
                    Shell.showToast(check.error);
                    return;
                }
                if (!resolvedRec) {
                    const look = await verifyRec(rawRec);
                    if (look && !look.ok && look.error && /self-transfer/i.test(look.error)) {
                        Shell.showToast(look.error);
                        return;
                    }
                }
                const d = check.data;
                const recObj = resolvedRec;
                const displayRec = recObj
                    ? `${recObj.maskedName}${recObj.phoneMasked ? ` (${recObj.phoneMasked})` : ''}`
                    : d.recipient;

                replace();
                Shell.openReviewDialog({
                    title: 'Confirm Money Transfer',
                    subtitle: recObj && recObj.source === 'firestore' ? `${d.railLabel} \u00B7 Live Cloud` : d.railLabel,
                    recipient: displayRec,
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
                            note: d.note,
                            verifiedRecipient: recObj
                        });
                        return 'replace';
                    },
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
                        Shell.showToast(`Sent ${Money.formatCentavos(d.amountCentavos, 2)} to ${res.receipt ? res.receipt.recipientMasked : displayRec}`);
                        if (res.receipt && typeof Shell.openTransferReceiptDialog === 'function') {
                            window.setTimeout(() => Shell.openTransferReceiptDialog(res.receipt, triggerEl), 210);
                        }
                        return true;
                    }
                });
            });
        });
    }

    function launchOverviewQrScanner(triggerEl) {
        const user = Store && Store.getActiveUser();
        if (!user) {
            if (Shell) Shell.showToast('Log in to scan E-Bulsa QR codes');
            return;
        }
        const Scanner = global.EBulsaQRScanner;
        if (!Scanner) {
            window.location.href = 'pages/payments.html#scan';
            return;
        }
        Scanner.openScannerModal({
            returnFocusEl: triggerEl,
            async onDecoded(parsed) {
                let res = null;
                if (parsed.uid) res = await Store.lookupRecipientAsync(`uid:${parsed.uid}`);
                if ((!res || !res.ok) && (parsed.phone || parsed.handle)) {
                    res = await Store.lookupRecipientAsync(parsed.phone || parsed.handle);
                }
                const rec = res && res.ok ? res.recipient : null;
                if (res && !res.ok && res.error && /self-transfer/i.test(res.error)) {
                    if (Shell) Shell.showToast(res.error);
                    return;
                }
                const recText = rec
                    ? (Sec ? Sec.formatPHMobileDisplay(rec.phone) : rec.phone)
                    : (parsed.phone || parsed.handle || parsed.uid || '');
                const amtText = parsed.amount && Money
                    ? Money.formatInputCentavos(Money.toCentavos(parsed.amount))
                    : '';
                openQuickSendModal(triggerEl, {
                    recipient: recText,
                    amount: amtText,
                    verifiedRecipient: rec
                });
            }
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
                else if (action === 'scan-qr') launchOverviewQrScanner(btn);
                else if (action === 'pay') openQuickPayModal(btn);
                else if (action === 'cashin') openQuickFundingModal('cashin', btn);
                else if (action === 'withdraw') openQuickFundingModal('withdraw', btn);
            });
        });

        const convertBtn = document.getElementById('convert-points-btn');
        if (convertBtn) {
            convertBtn.addEventListener('click', () => openConvertPointsModal(convertBtn));
        }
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
