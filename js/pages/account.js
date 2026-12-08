/*!
 * E-Bulsa — Account, Security Controls, Disputes & Session Logout Controller (pages/account.html)
 * • Hydrates live registered PH mobile identity, Pocket ID, ₱0/day security cap & Activity disputes
 * • Connects Log Out button to Circle Wipe transition -> pages/auth.html
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Shell = global.EBulsaShell;
    const Splash = global.EBulsaSplash;

    function renderAccountPage() {
        if (!Store) return;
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
            if (dds[2]) dds[2].textContent = 'Desktop Web Session';
        } else {
            if (nameH2) nameH2.textContent = 'Guest Pocket';
            if (subP) subP.textContent = '@guest.ebulsa \u00B7 0900 000 0000 \u00B7 Preview';
            if (pocketDd) pocketDd.textContent = 'EB00000000000000000';
            if (dds[1]) dds[1].textContent = 'Preview \u00B7 \u20B10.00';
            if (dds[2]) dds[2].textContent = 'Desktop Browser';
        }

        // Security Toggles & Daily Cap Slider (starts strictly at ₱0 / day)
        const sec = user && user.security ? user.security : {
            passkeys: true,
            singleDevice: true,
            velocityShield: true,
            dailyCap: 0
        };

        const secChecks = document.querySelectorAll('section[aria-label="Security"] .toggle-switch input[type="checkbox"]');
        if (secChecks[0]) secChecks[0].checked = Boolean(sec.passkeys);
        if (secChecks[1]) secChecks[1].checked = Boolean(sec.singleDevice);
        if (secChecks[2]) secChecks[2].checked = Boolean(sec.velocityShield);

        const capSlider = document.querySelector('section[aria-label="Security"] input[type="range"]');
        const capStrong = document.querySelector('section[aria-label="Security"] .range-head strong');
        const capVal = Number(sec.dailyCap) || 0;
        if (capSlider) capSlider.value = String(capVal);
        if (capStrong) capStrong.textContent = `${Store.formatPHP(capVal, 0)} / day`;

        // Disputes List (starts strictly at 0 open & ₱0.00; reflects reported transactions from activity.html)
        const disputesSec = document.getElementById('disputes');
        if (disputesSec) {
            const disputes = user && Array.isArray(user.disputes) ? user.disputes : [];
            const subEl = disputesSec.querySelector('.section-sub');
            if (subEl) subEl.textContent = `${disputes.length} open`;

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
                    listEl.innerHTML = disputes.map((d) => `
                        <li class="ledger-row">
                            <div class="ledger-main">
                                <strong>${esc(d.title)}</strong>
                                <small>${esc(d.sub)}</small>
                            </div>
                            <div class="ledger-right">
                                <span class="status-text status-text--accent">${esc(d.status)}</span>
                                <span class="amount sensitive-figure">${Store.formatPHP(d.amount, 2)}</span>
                            </div>
                        </li>
                    `).join('');
                }
            }
        }
    }

    function initAccountInteractions() {
        const pocketDd = document.querySelector('.profile-dl .mono-value');
        if (pocketDd) {
            pocketDd.style.cursor = 'pointer';
            pocketDd.title = 'Click to copy Pocket ID';
            pocketDd.addEventListener('click', () => {
                const txt = pocketDd.textContent.trim();
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(txt).catch(() => {});
                }
                if (Shell) Shell.showToast(`Copied Pocket ID ${txt}`);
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
        if (capSlider) {
            capSlider.addEventListener('input', () => {
                const val = Number(capSlider.value) || 0;
                if (capStrong && Store) capStrong.textContent = `${Store.formatPHP(val, 0)} / day`;
            });
            capSlider.addEventListener('change', () => {
                const val = Number(capSlider.value) || 0;
                if (Store && Store.getActiveUser()) {
                    Store.updateSecurity({ dailyCap: val });
                }
                if (Shell && Store) {
                    Shell.showToast(val > 0
                        ? `Daily transfer cap set to ${Store.formatPHP(val, 0)}`
                        : 'Daily transfer cap set to ₱0 (uncapped)');
                }
            });
        }

        const supportBtn = document.getElementById('contact-support-btn') || document.querySelector('.page-header .btn-primary');
        if (supportBtn) {
            supportBtn.addEventListener('click', () => {
                if (Shell) Shell.showToast('E-Bulsa Support Desk: Priority chat ready');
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