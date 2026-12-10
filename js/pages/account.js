/*!
 * E-Bulsa — Account, Security Controls, Transaction PIN & Audit Disputes Controller (pages/account.html)
 * • Strictly reads integer-centavo daily caps & dispute totals
 * • Supports setting/changing salted PBKDF2 4–6 digit Transaction PIN & issuing non-destructive reversals on disputes
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Money = global.EBulsaMoney;
    const Shell = global.EBulsaShell;
    const Splash = global.EBulsaSplash;

    function renderAccountPage() {
        if (!Store || !Money) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        const nameH2 = document.querySelector('.account-identity h2');
        const subP = document.querySelector('.account-identity p');
        const pocketDd = document.querySelector('.profile-dl .mono-value');
        const dds = document.querySelectorAll('.profile-dl dd');

        if (user) {
            if (nameH2) nameH2.textContent = user.fullName;
            if (subP) subP.textContent = `${user.handle} \u00B7 ${Store.formatPHMobileDisplay(user.mobile)} \u00B7 Verified`;
            if (pocketDd) pocketDd.textContent = user.pocketId || 'EB00000000000000000';
            if (dds[1]) dds[1].textContent = 'Verified \u00B7 \u20B10.00 maintenance';
            if (dds[2]) dds[2].textContent = 'Web Session (Salted PBKDF2)';
        }

        // Transaction PIN Status
        const pinStatus = document.getElementById('tx-pin-status');
        const managePinBtn = document.getElementById('manage-pin-btn');
        const hasPin = Store.hasTransactionPin();
        if (pinStatus) {
            pinStatus.textContent = hasPin
                ? 'Active (4\u20136 digit hashed PIN required on transfers & cash-outs)'
                : 'Not set yet \u2014 configure a 4\u20136 digit PIN for transfers & cash-outs';
        }
        if (managePinBtn) {
            managePinBtn.textContent = hasPin ? 'Change PIN' : 'Set PIN';
        }

        // Security Toggles & Daily Cap Slider (Integer Centavos)
        const sec = user && user.security ? user.security : {
            passkeys: true,
            singleDevice: true,
            velocityShield: true,
            dailyCapCentavos: 0
        };

        const secChecks = document.querySelectorAll('section[aria-label="Security"] .toggle-switch input[type="checkbox"]');
        if (secChecks[0]) secChecks[0].checked = Boolean(sec.passkeys);
        if (secChecks[1]) secChecks[1].checked = Boolean(sec.singleDevice);
        if (secChecks[2]) secChecks[2].checked = Boolean(sec.velocityShield);

        const capSlider = document.querySelector('section[aria-label="Security"] input[type="range"]');
        const capStrong = document.querySelector('section[aria-label="Security"] .range-head strong');
        const capCents = Money.ensureCentavos(sec.dailyCapCentavos);
        if (capSlider) capSlider.value = String(Math.round(Money.fromCentavos(capCents)));
        if (capStrong) capStrong.textContent = `${Money.formatCentavos(capCents, 0)} / day`;

        // Disputes List (with non-destructive Ledger Reversal option on open disputes)
        const disputesSec = document.getElementById('disputes');
        if (disputesSec) {
            const disputes = user && Array.isArray(user.disputes) ? user.disputes : [];
            const openCount = disputes.filter((d) => !String(d.status || '').startsWith('Reversed')).length;
            const subEl = disputesSec.querySelector('.section-sub');
            if (subEl) subEl.textContent = `${openCount} open`;

            const listEl = disputesSec.querySelector('.ledger-list');
            if (listEl) {
                if (!disputes.length) {
                    listEl.innerHTML = `
                        <li class="ledger-row">
                            <div class="ledger-main">
                                <strong>No open disputes</strong>
                                <small>Reported transactions from Activity appear here</small>
                            </div>
                            <div class="ledger-right">
                                <span class="status-text">All clear</span>
                                <span class="amount sensitive-figure">&#8369;0.00</span>
                            </div>
                        </li>
                    `;
                } else {
                    listEl.innerHTML = disputes.map((d) => {
                        const isResolved = String(d.status || '').startsWith('Reversed');
                        const revBtn = (!isResolved && d.txId)
                            ? `<button type="button" class="btn-secondary btn-sm" data-dispute-reverse="${esc(d.txId)}" data-dispute-ref="${esc(d.txReference || '')}">Reverse</button>`
                            : '';
                        return `
                            <li class="ledger-row">
                                <div class="ledger-main">
                                    <strong>${esc(d.title)}</strong>
                                    <small>${esc(d.sub)}</small>
                                </div>
                                <div class="ledger-right">
                                    <span class="status-text status-text--accent">${esc(d.status)}</span>
                                    <span class="amount sensitive-figure">${Money.formatCentavos(d.amountCentavos, 2)}</span>
                                    ${revBtn}
                                </div>
                            </li>
                        `;
                    }).join('');
                }
            }
        }
    }

    function initAccountInteractions() {
        const pocketDd = document.querySelector('.profile-dl .mono-value');
        if (pocketDd) {
            pocketDd.style.cursor = 'pointer';
            pocketDd.setAttribute('tabindex', '0');
            pocketDd.setAttribute('role', 'button');
            pocketDd.setAttribute('aria-label', 'Copy Pocket ID');
            pocketDd.title = 'Click to copy Pocket ID';
            const copyPocketId = () => {
                const txt = pocketDd.textContent.trim();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(txt).catch(() => {});
                }
                if (Shell) Shell.showToast(`Copied Pocket ID ${txt}`);
            };
            pocketDd.addEventListener('click', copyPocketId);
            pocketDd.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    copyPocketId();
                }
            });
        }

        const managePinBtn = document.getElementById('manage-pin-btn');
        if (managePinBtn && Shell) {
            managePinBtn.addEventListener('click', () => {
                Shell.openPinSetupDialog(managePinBtn);
            });
        }

        const secChecks = document.querySelectorAll('section[aria-label="Security"] .toggle-switch input[type="checkbox"]');
        const keys = ['passkeys', 'singleDevice', 'velocityShield'];
        const labels = ['Passkeys & Face ID', 'Single-device session', 'Velocity shield'];

        secChecks.forEach((chk, idx) => {
            chk.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateSecurity({ [keys[idx]]: chk.checked });
                }
                if (Shell) Shell.showToast(`${labels[idx]} ${chk.checked ? 'enabled' : 'disabled'}`);
            });
        });

        const capSlider = document.querySelector('section[aria-label="Security"] input[type="range"]');
        const capStrong = document.querySelector('section[aria-label="Security"] .range-head strong');
        if (capSlider && Money) {
            capSlider.addEventListener('input', () => {
                const cents = Money.toCentavos(Number(capSlider.value) || 0);
                if (capStrong) capStrong.textContent = `${Money.formatCentavos(cents, 0)} / day`;
            });
            capSlider.addEventListener('change', () => {
                const cents = Money.toCentavos(Number(capSlider.value) || 0);
                if (Store && Store.getActiveUser()) {
                    Store.updateSecurity({ dailyCapCentavos: cents });
                }
                if (Shell) {
                    Shell.showToast(cents > 0
                        ? `Daily transfer cap set to ${Money.formatCentavos(cents, 0)}`
                        : 'Daily transfer cap set to \u20B10 (uncapped)');
                }
            });
        }

        const disputesSec = document.getElementById('disputes');
        if (disputesSec && Store && Money && Shell) {
            disputesSec.addEventListener('click', (e) => {
                const revBtn = e.target.closest('[data-dispute-reverse]');
                if (!revBtn) return;
                const txId = revBtn.getAttribute('data-dispute-reverse');
                const user = Store.getActiveUser();
                const tx = user && user.transactions ? user.transactions.find((t) => t.id === txId) : null;
                if (!tx) return;

                Shell.openReviewDialog({
                    title: 'Confirm dispute reversal',
                    subtitle: `Ref ${tx.reference}`,
                    recipient: 'Main Pocket (Reversal Credit)',
                    recipientLabel: 'Credit destination',
                    rail: `Appends immutable REVERSAL entry for ${tx.reference}`,
                    railLabel: 'Audit trail',
                    amount: Money.formatCentavos(tx.amountCentavos, 2),
                    fee: Money.formatCentavos(0, 2),
                    total: Money.formatCentavos(tx.amountCentavos, 2),
                    requirePin: true,
                    cancelLabel: 'Cancel',
                    confirmLabel: 'Confirm reversal',
                    returnFocusEl: revBtn,
                    onConfirm() {
                        const res = Store.reverseTransaction(txId, `Dispute reversal for ${tx.reference}`);
                        if (!res.ok) {
                            Shell.showToast(res.error);
                            return false;
                        }
                        Shell.showToast(`Reversal ${res.tx.reference} posted (+${Money.formatCentavos(res.tx.amountCentavos, 2)})`);
                        return true;
                    }
                });
            });
        }

        const editProfileBtn = document.getElementById('edit-profile-btn');
        if (editProfileBtn && Store && Shell) {
            editProfileBtn.addEventListener('click', () => {
                const user = Store.getActiveUser();
                if (!user) return;
                const esc = Shell.escapeHTML;
                const existing = document.querySelector('.ebulsa-modal-backdrop');
                if (existing) existing.remove();

                const backdrop = document.createElement('div');
                backdrop.className = 'ebulsa-modal-backdrop';
                backdrop.innerHTML = `
                    <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-edit-profile-title">
                        <div class="section-head">
                            <h2 id="eb-edit-profile-title">Edit profile</h2>
                            <span class="section-sub">Syncs across cards &amp; sidebar</span>
                        </div>
                        <form class="clean-form" id="eb-edit-profile-form">
                            <div class="field">
                                <label for="eb-profile-name">Full name</label>
                                <div class="input-box">
                                    <input type="text" id="eb-profile-name" value="${esc(user.fullName)}" autocomplete="name">
                                </div>
                            </div>
                            <div class="field">
                                <label for="eb-profile-mobile">Mobile number</label>
                                <div class="input-box">
                                    <input type="tel" id="eb-profile-mobile" value="${esc(Store.formatPHMobileDisplay(user.mobile))}" placeholder="0917 123 4567" autocomplete="tel">
                                </div>
                            </div>
                            <div class="ebulsa-modal-actions">
                                <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                                <button type="submit" class="btn-primary">Save changes</button>
                            </div>
                        </form>
                    </div>
                `;
                document.body.appendChild(backdrop);

                const nameInp = backdrop.querySelector('#eb-profile-name');
                const mobInp = backdrop.querySelector('#eb-profile-mobile');
                if (nameInp) window.setTimeout(() => nameInp.focus(), 30);

                const close = () => {
                    document.removeEventListener('keydown', onEsc, true);
                    backdrop.classList.add('is-closing');
                    window.setTimeout(() => backdrop.remove(), 160);
                    editProfileBtn.focus();
                };
                function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
                document.addEventListener('keydown', onEsc, true);

                backdrop.addEventListener('click', (e) => {
                    if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) close();
                });
                backdrop.querySelector('#eb-edit-profile-form').addEventListener('submit', (e) => {
                    e.preventDefault();
                    const res = Store.updateProfile({
                        fullName: nameInp ? nameInp.value : '',
                        mobile: mobInp ? mobInp.value : ''
                    });
                    if (!res.ok) {
                        Shell.showToast(res.error);
                        return;
                    }
                    Shell.showToast('Profile updated');
                    close();
                });
            });
        }

        const supportBtn = document.getElementById('contact-support-btn') || document.querySelector('.page-header .btn-primary');
        if (supportBtn && Store && Shell) {
            supportBtn.addEventListener('click', () => {
                const existing = document.querySelector('.ebulsa-modal-backdrop');
                if (existing) existing.remove();

                const backdrop = document.createElement('div');
                backdrop.className = 'ebulsa-modal-backdrop';
                backdrop.innerHTML = `
                    <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-support-title">
                        <div class="section-head">
                            <h2 id="eb-support-title">Contact E-Bulsa Support</h2>
                            <span class="section-sub">24/7 Priority Desk</span>
                        </div>
                        <form class="clean-form" id="eb-support-form">
                            <div class="field">
                                <label for="eb-support-topic">Topic</label>
                                <div class="input-box">
                                    <select id="eb-support-topic" aria-label="Support topic">
                                        <option value="Transfer or Cash-In Issue">Transfer or Cash-In Issue</option>
                                        <option value="Card or Freeze Assistance">Card or Freeze Assistance</option>
                                        <option value="Dispute or Reversal Follow-Up">Dispute or Reversal Follow-Up</option>
                                        <option value="Account & Transaction PIN">Account &amp; Transaction PIN</option>
                                    </select>
                                </div>
                            </div>
                            <div class="field">
                                <label for="eb-support-message">How can we help?</label>
                                <div class="input-box" style="height:auto;padding:10px 13px;">
                                    <textarea id="eb-support-message" rows="3" placeholder="Describe your concern or reference number..." style="width:100%;background:transparent;border:none;resize:vertical;color:var(--ink);font:inherit;"></textarea>
                                </div>
                            </div>
                            <div class="ebulsa-modal-actions">
                                <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                                <button type="submit" class="btn-primary">Submit ticket</button>
                            </div>
                        </form>
                    </div>
                `;
                document.body.appendChild(backdrop);

                const msgInp = backdrop.querySelector('#eb-support-message');
                const topicSel = backdrop.querySelector('#eb-support-topic');
                if (msgInp) window.setTimeout(() => msgInp.focus(), 30);

                const close = () => {
                    document.removeEventListener('keydown', onEsc, true);
                    backdrop.classList.add('is-closing');
                    window.setTimeout(() => backdrop.remove(), 160);
                    supportBtn.focus();
                };
                function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
                document.addEventListener('keydown', onEsc, true);

                backdrop.addEventListener('click', (e) => {
                    if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) close();
                });
                backdrop.querySelector('#eb-support-form').addEventListener('submit', (e) => {
                    e.preventDefault();
                    const res = Store.submitSupportTicket({
                        topic: topicSel ? topicSel.value : 'General Inquiry',
                        message: msgInp ? msgInp.value : ''
                    });
                    if (!res.ok) {
                        Shell.showToast(res.error);
                        return;
                    }
                    Shell.showToast(`Support ticket ${res.ticketCode} submitted`);
                    close();
                });
            });
        }

        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => {
                if (Store) Store.logout();
                if (Shell) Shell.showToast('Logged out of E-Bulsa');
                if (Splash && Splash.navigateWithCircle) {
                    Splash.navigateWithCircle('auth.html', logoutBtn);
                } else {
                    window.location.href = 'auth.html';
                }
            });
        }
    }

    function boot() {
        renderAccountPage();
        initAccountInteractions();
        window.addEventListener('ebulsa:statechange', renderAccountPage);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
