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
        const kycTierDd = document.getElementById('account-kyc-tier-dd');
        const syncBioDd = document.getElementById('account-sync-bio-dd');
        const bioStatusEl = document.getElementById('bio-device-status');
        const enrollBioBtn = document.getElementById('enroll-bio-btn');
        const testBioBtn = document.getElementById('test-bio-btn');
        const Bio = global.EBulsaBiometrics;

        if (user) {
            const kycBadge = user.kycVerified
                ? `\u2713 KYC Verified${user.kycIdType ? ` (${user.kycIdType})` : ''}`
                : 'Basic Account (KYC Pending)';
            if (nameH2) nameH2.textContent = user.fullName;
            if (subP) subP.textContent = `${user.handle} \u00B7 ${Store.formatPHMobileDisplay(user.mobile)} \u00B7 ${kycBadge}`;
            if (pocketDd) pocketDd.textContent = user.pocketId || 'EB00000000000000000';
            if (kycTierDd) {
                const tier = user.loyaltyTier || 'Starter';
                kycTierDd.textContent = `${kycBadge} \u00B7 E-Pliances ${tier} Tier (${(user.availablePoints || 0).toLocaleString('en-PH')} pts)`;
            }
            if (syncBioDd) {
                const cloudTxt = Store.isCloudSyncActive && Store.isCloudSyncActive() ? 'Firebase Cloud Sync' : 'Local Multi-Tab Sync';
                const bioRec = Bio ? Bio.getEnrolledForUser(user.id) : null;
                const bioTxt = user.biometricEnabled && (user.biometricCredentialId || bioRec)
                    ? `${user.biometricModality || 'Biometrics'} Enrolled`
                    : '6-Digit MPIN Active';
                syncBioDd.textContent = `${cloudTxt} \u00B7 ${bioTxt}`;
            }

            if (bioStatusEl) {
                const enrolledRec = Bio ? Bio.getEnrolledForUser(user.id) : null;
                const isEnrolled = Boolean(user.biometricEnabled && (user.biometricCredentialId || enrolledRec));
                if (isEnrolled) {
                    const credPreview = String(user.biometricCredentialId || enrolledRec?.credentialId || '').slice(0, 14);
                    bioStatusEl.textContent = `\u2713 Active (${user.biometricModality || 'Device Biometrics'}) \u00B7 Cred ID: ${credPreview}\u2026`;
                    if (enrollBioBtn) enrollBioBtn.textContent = 'Re-Enroll Biometrics';
                    if (testBioBtn) testBioBtn.classList.remove('is-hidden');
                } else if (Bio) {
                    Bio.checkSupport().then((s) => {
                        bioStatusEl.textContent = s.supported && s.platformAvailable
                            ? `${s.reason} — Tap Enroll to bind this device.`
                            : s.reason;
                    });
                    if (enrollBioBtn) enrollBioBtn.textContent = 'Enroll Biometrics';
                    if (testBioBtn) testBioBtn.classList.add('is-hidden');
                }
            }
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
        if (secChecks[0]) secChecks[0].checked = Boolean(user ? (user.biometricEnabled || sec.passkeys) : sec.passkeys);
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

        const enrollBioBtn = document.getElementById('enroll-bio-btn');
        const testBioBtn = document.getElementById('test-bio-btn');
        const Bio = global.EBulsaBiometrics;

        async function runAccountBiometricEnroll() {
            const user = Store && Store.getActiveUser();
            if (!user || !Bio) return;
            if (enrollBioBtn) enrollBioBtn.disabled = true;
            try {
                const res = await Bio.registerBiometric({
                    userId: user.id,
                    userName: user.email || user.mobile,
                    displayName: user.fullName || 'E-Bulsa Member',
                    modality: 'Device Biometrics (Fingerprint / Face ID)'
                });
                if (!res.ok) {
                    if (Shell) Shell.showToast(res.error || 'Biometric enrollment was not completed.');
                    return false;
                }
                await Store.saveBiometricEnrollment({
                    credentialId: res.credentialId,
                    modality: res.modality
                });
                if (Shell) Shell.showToast('Device Biometrics enrolled for quick login & transfers!');
                renderAccountPage();
                return true;
            } finally {
                if (enrollBioBtn) enrollBioBtn.disabled = false;
            }
        }

        if (enrollBioBtn) {
            enrollBioBtn.addEventListener('click', () => runAccountBiometricEnroll());
        }

        if (testBioBtn && Bio) {
            testBioBtn.addEventListener('click', async () => {
                const user = Store && Store.getActiveUser();
                if (!user) return;
                testBioBtn.disabled = true;
                try {
                    const ver = await Bio.verifyBiometric({
                        userId: user.id,
                        credentialId: user.biometricCredentialId || ''
                    });
                    if (Shell) {
                        Shell.showToast(ver.ok ? '\u2713 Biometric verification succeeded!' : (ver.error || 'Biometric check canceled.'));
                    }
                } finally {
                    testBioBtn.disabled = false;
                }
            });
        }

        const secChecks = document.querySelectorAll('section[aria-label="Security"] .toggle-switch input[type="checkbox"]');
        const keys = ['passkeys', 'singleDevice', 'velocityShield'];
        const labels = ['Biometric Auth', 'Single-device session', 'Velocity shield'];

        secChecks.forEach((chk, idx) => {
            chk.addEventListener('change', async () => {
                if (idx === 0 && Store && Store.getActiveUser()) {
                    if (chk.checked) {
                        const user = Store.getActiveUser();
                        const hasExisting = Boolean(user.biometricCredentialId || (Bio && Bio.getEnrolledForUser(user.id)));
                        if (!hasExisting && Bio) {
                            const ok = await runAccountBiometricEnroll();
                            if (!ok) {
                                chk.checked = false;
                                return;
                            }
                        } else {
                            Store.updateSecurity({ passkeys: true });
                            if (Shell) Shell.showToast('Biometric authentication enabled');
                        }
                    } else {
                        await Store.disableBiometrics();
                        if (Shell) Shell.showToast('Biometrics disabled — 6-digit MPIN fallback active');
                    }
                    return;
                }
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

        // Permanent Account Termination — Double Confirmation + Transaction PIN
        const terminateBtn = document.getElementById('terminate-account-btn');
        if (terminateBtn && Store && Shell) {
            function openTerminateStep1() {
                const user = Store.getActiveUser();
                if (!user) return;
                const esc = Shell.escapeHTML;
                const existing = document.querySelector('.ebulsa-modal-backdrop');
                if (existing) existing.remove();

                const balLabel = Money ? Money.formatCentavos(user.mainPocketCentavos || 0, 2) : '₱0.00';
                const txCount = Array.isArray(user.transactions) ? user.transactions.length : 0;

                const backdrop = document.createElement('div');
                backdrop.className = 'ebulsa-modal-backdrop';
                backdrop.innerHTML = `
                    <div class="surface-sheet ebulsa-modal-card eb-term-modal" role="alertdialog" aria-modal="true" aria-labelledby="eb-term-s1-title">
                        <div class="eb-term-head">
                            <span class="eb-term-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M12 3 2.8 19a1.5 1.5 0 0 0 1.3 2.25h15.8A1.5 1.5 0 0 0 21.2 19L12 3Z"/>
                                    <line x1="12" y1="9.5" x2="12" y2="14"/>
                                    <circle cx="12" cy="17.3" r="0.8" fill="currentColor" stroke="none"/>
                                </svg>
                            </span>
                            <div class="eb-term-head-copy">
                                <span class="eb-term-step">Step 1 of 2 &middot; Warning</span>
                                <h2 id="eb-term-s1-title">Terminate your account?</h2>
                            </div>
                        </div>

                        <p class="eb-term-desc">You are about to permanently delete <strong>${esc(user.fullName)}</strong> (${esc(user.handle)}). This cannot be undone.</p>

                        <ul class="eb-term-list">
                            <li>Wallet balance (${esc(balLabel)}) and all Save Stashes will be wiped</li>
                            <li>All linked partner cards (GCash, GoTyme, MariBank, GrabPay) will be removed</li>
                            <li>All ${txCount} recorded transaction${txCount === 1 ? '' : 's'}, notifications, and settings will be deleted</li>
                        </ul>

                        <div class="ebulsa-modal-actions">
                            <button type="button" class="btn-secondary" data-term-cancel="1">Cancel</button>
                            <button type="button" class="btn-danger-terminate" data-term-next="1">Continue to final check</button>
                        </div>
                    </div>
                `;
                document.body.appendChild(backdrop);

                const cancelBtn = backdrop.querySelector('[data-term-cancel]');
                if (cancelBtn) cancelBtn.focus();

                function close() {
                    document.removeEventListener('keydown', onEsc, true);
                    backdrop.classList.add('is-closing');
                    window.setTimeout(() => backdrop.remove(), 150);
                    terminateBtn.focus();
                }

                function onEsc(e) {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        close();
                    }
                }
                document.addEventListener('keydown', onEsc, true);

                backdrop.addEventListener('click', (e) => {
                    if (e.target === backdrop || e.target.closest('[data-term-cancel]')) {
                        close();
                        return;
                    }
                    if (e.target.closest('[data-term-next]')) {
                        document.removeEventListener('keydown', onEsc, true);
                        backdrop.remove();
                        openTerminateStep2();
                    }
                });
            }

            function openTerminateStep2() {
                const user = Store.getActiveUser();
                if (!user) return;
                const esc = Shell.escapeHTML;
                const allAccountsCount = Store.loadAccounts ? Store.loadAccounts().length : 1;
                const needsPin = Store.hasTransactionPin();

                const backdrop = document.createElement('div');
                backdrop.className = 'ebulsa-modal-backdrop';
                backdrop.innerHTML = `
                    <div class="surface-sheet ebulsa-modal-card eb-term-modal" role="alertdialog" aria-modal="true" aria-labelledby="eb-term-s2-title">
                        <div class="eb-term-head">
                            <span class="eb-term-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/>
                                    <line x1="10" y1="11" x2="10" y2="17"/>
                                    <line x1="14" y1="11" x2="14" y2="17"/>
                                </svg>
                            </span>
                            <div class="eb-term-head-copy">
                                <span class="eb-term-step">Step 2 of 2 &middot; Final Confirmation</span>
                                <h2 id="eb-term-s2-title">Confirm permanent deletion</h2>
                            </div>
                        </div>

                        <p class="eb-term-desc">Type <strong>DELETE</strong>${needsPin ? ' and enter your Transaction PIN' : ''} to permanently terminate your E-Bulsa account.</p>

                        <form class="clean-form" id="eb-term-final-form" novalidate>
                            <div class="field">
                                <label for="eb-term-phrase">Type DELETE to confirm</label>
                                <div class="input-box">
                                    <input type="text" id="eb-term-phrase" placeholder="DELETE" autocomplete="off" autocapitalize="characters">
                                </div>
                            </div>

                            ${needsPin ? `
                                <div class="field">
                                    <label for="eb-term-pin">Transaction PIN (4&#8211;6 digits)</label>
                                    <div class="input-box">
                                        <input type="password" id="eb-term-pin" inputmode="numeric" maxlength="6" placeholder="Enter your PIN" autocomplete="off">
                                        <button type="button" class="ebulsa-pin-toggle" id="eb-term-pin-eye" aria-label="Show PIN" aria-pressed="false">Show</button>
                                    </div>
                                </div>
                            ` : ''}

                            ${allAccountsCount > 1 ? `
                                <label class="eb-term-check-row">
                                    <input type="checkbox" id="eb-term-all-accounts">
                                    <span>Also permanently terminate all ${allAccountsCount} saved E-Bulsa accounts on this device</span>
                                </label>
                            ` : ''}

                            <p class="ebulsa-modal-err" id="eb-term-err" role="alert"></p>

                            <div class="ebulsa-modal-actions">
                                <button type="button" class="btn-secondary" data-term-back="1">Go back</button>
                                <button type="submit" class="btn-danger-terminate" id="eb-term-confirm-btn">Permanently terminate</button>
                            </div>
                        </form>
                    </div>
                `;
                document.body.appendChild(backdrop);

                const phraseInp = backdrop.querySelector('#eb-term-phrase');
                const pinInp = backdrop.querySelector('#eb-term-pin');
                const eyeBtn = backdrop.querySelector('#eb-term-pin-eye');
                const allBox = backdrop.querySelector('#eb-term-all-accounts');
                const errEl = backdrop.querySelector('#eb-term-err');
                const confirmBtn = backdrop.querySelector('#eb-term-confirm-btn');

                if (phraseInp) window.setTimeout(() => phraseInp.focus(), 30);

                if (pinInp) {
                    pinInp.addEventListener('input', () => {
                        pinInp.value = pinInp.value.replace(/\D/g, '').slice(0, 6);
                    });
                }

                if (eyeBtn && pinInp) {
                    eyeBtn.addEventListener('click', () => {
                        const showing = pinInp.type === 'text';
                        pinInp.type = showing ? 'password' : 'text';
                        eyeBtn.textContent = showing ? 'Show' : 'Hide';
                        eyeBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
                    });
                }

                function showErr(msg) {
                    if (errEl) {
                        errEl.textContent = msg;
                        errEl.classList.add('is-visible');
                    }
                }

                function close() {
                    document.removeEventListener('keydown', onEsc, true);
                    backdrop.classList.add('is-closing');
                    window.setTimeout(() => backdrop.remove(), 150);
                    terminateBtn.focus();
                }

                function onEsc(e) {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        close();
                    }
                }
                document.addEventListener('keydown', onEsc, true);

                backdrop.addEventListener('click', (e) => {
                    if (e.target === backdrop) {
                        close();
                        return;
                    }
                    if (e.target.closest('[data-term-back]')) {
                        document.removeEventListener('keydown', onEsc, true);
                        backdrop.remove();
                        openTerminateStep1();
                    }
                });

                backdrop.querySelector('#eb-term-final-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (errEl) {
                        errEl.textContent = '';
                        errEl.classList.remove('is-visible');
                    }

                    const phrase = (phraseInp ? phraseInp.value.trim().toUpperCase() : '');
                    if (phrase !== 'DELETE') {
                        showErr('Please type DELETE in the confirmation box to proceed.');
                        if (phraseInp) phraseInp.focus();
                        return;
                    }

                    const pinVal = pinInp ? pinInp.value.trim() : '';
                    if (confirmBtn) confirmBtn.disabled = true;
                    try {
                        const res = await Store.terminateAccount(pinVal, {
                            deleteAll: Boolean(allBox && allBox.checked)
                        });
                        if (!res.ok) {
                            showErr(res.error || 'Could not verify Transaction PIN.');
                            if (pinInp) pinInp.focus();
                            return;
                        }
                        document.removeEventListener('keydown', onEsc, true);
                        backdrop.remove();
                        Shell.showToast(res.deletedAll ? 'All E-Bulsa accounts terminated' : 'Account permanently terminated');
                        window.location.replace('auth.html');
                    } finally {
                        if (confirmBtn) confirmBtn.disabled = false;
                    }
                });
            }

            terminateBtn.addEventListener('click', openTerminateStep1);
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
