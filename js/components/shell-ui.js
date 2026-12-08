/*!
 * E-Bulsa — Shared Application Shell, Auth Session Guard, Alerts, Toast & Glass Dialog Component
 * • Connects sidebar user identity, live notification bell, privacy blur & glass prompts across all HTML pages
 */
(function (global) {
    'use strict';

    const PRIVACY_KEY = 'ebulsa_hide_balances';
    let toastEl = null;
    let toastTimer = 0;

    function isAuthPage() {
        return /\/auth\.html$/i.test(window.location.pathname.replace(/\\/g, '/'));
    }

    function getAuthPageUrl() {
        const inPagesDir = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
        return inPagesDir ? 'auth.html' : 'pages/auth.html';
    }

    function getHomeUrl() {
        const inPagesDir = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
        return inPagesDir ? '../index.html' : 'index.html';
    }

    function getActivityUrl() {
        const inPagesDir = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
        return inPagesDir ? 'activity.html' : 'pages/activity.html';
    }

    /* Enforce Login/Sign Up session on wallet pages (unless ?guest=1 preview flag is passed) */
    function checkAuthGuard() {
        if (isAuthPage()) return true;
        const params = new URLSearchParams(window.location.search);
        if (params.get('guest') === '1') return true;

        const user = global.EBulsaStore ? global.EBulsaStore.getActiveUser() : null;
        if (!user) {
            window.location.replace(getAuthPageUrl());
            return false;
        }
        return true;
    }

    function showToast(message) {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 'ebulsa-toast';
            toastEl.setAttribute('role', 'status');
            toastEl.setAttribute('aria-live', 'polite');
            toastEl.innerHTML = '<span class="ebulsa-toast-dot" aria-hidden="true"></span><span class="ebulsa-toast-text"></span>';
            document.body.appendChild(toastEl);
        }
        const textNode = toastEl.querySelector('.ebulsa-toast-text');
        if (textNode) textNode.textContent = message;

        window.clearTimeout(toastTimer);
        toastEl.classList.add('is-visible');
        toastTimer = window.setTimeout(() => {
            toastEl.classList.remove('is-visible');
        }, 2800);
    }

    function escapeHTML(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function syncSidebarAndNotifications() {
        const user = global.EBulsaStore ? global.EBulsaStore.getActiveUser() : null;

        // 1. Sidebar User Identity
        const initialsEl = document.querySelector('.sidebar-user .user-initials');
        const nameEl = document.querySelector('.sidebar-user .user-copy strong');
        const handleEl = document.querySelector('.sidebar-user .user-copy small');

        if (user) {
            if (initialsEl) initialsEl.textContent = user.initials || 'EB';
            if (nameEl) nameEl.textContent = user.fullName || 'E-Bulsa User';
            if (handleEl) handleEl.textContent = user.handle || '@user.ebulsa';
        } else {
            if (initialsEl) initialsEl.textContent = 'EB';
            if (nameEl) nameEl.textContent = 'Guest Pocket';
            if (handleEl) handleEl.textContent = '@guest.ebulsa';
        }

        // 2. Notification Bell & Popover
        const badgeEl = document.querySelector('.notif-badge');
        const sheetEl = document.querySelector('.notif-sheet');
        const alerts = user && Array.isArray(user.notifications) ? user.notifications : [];
        const unreadCount = alerts.filter((n) => n.unread).length;

        if (badgeEl) {
            badgeEl.textContent = String(unreadCount);
            badgeEl.style.display = unreadCount > 0 ? 'grid' : 'none';
        }

        if (sheetEl) {
            const actUrl = getActivityUrl();
            let itemsHtml = '';
            if (!alerts.length) {
                itemsHtml = `
                    <div class="notif-item">
                        <strong>No alerts yet</strong>
                        <small>Your E-Bulsa activity will appear here.</small>
                    </div>
                `;
            } else {
                itemsHtml = alerts.slice(0, 5).map((n) => `
                    <div class="notif-item">
                        <strong>${escapeHTML(n.title)}</strong>
                        <small>${escapeHTML(n.sub)}</small>
                    </div>
                `).join('');
            }

            sheetEl.innerHTML = `
                <div class="notif-sheet-head">
                    <span>Alerts</span>
                    <a href="${actUrl}" class="text-link">Activity</a>
                </div>
                ${itemsHtml}
            `;
        }
    }

    /* Sleek Liquid-Glass Modal Prompt (uses existing .surface-sheet, .input-box, .btn-primary, .btn-secondary) */
    function openAmountDialog(opts) {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-label="${escapeHTML(opts.title || 'Enter Amount')}">
                <div class="section-head">
                    <h2>${escapeHTML(opts.title || 'Enter amount')}</h2>
                    <span class="section-sub">${escapeHTML(opts.subtitle || '')}</span>
                </div>
                <form class="clean-form ebulsa-modal-form">
                    <div class="field">
                        <label for="eb-modal-amount">${escapeHTML(opts.amountLabel || 'Amount (PHP)')}</label>
                        <div class="input-box">
                            <span class="input-prefix">&#8369;</span>
                            <input type="text" id="eb-modal-amount" inputmode="decimal" placeholder="0.00" value="${escapeHTML(opts.defaultValue || '')}" autocomplete="off">
                            <span class="input-unit">PHP</span>
                        </div>
                    </div>
                    ${opts.showGoal ? `
                    <div class="field">
                        <label for="eb-modal-goal">Target Goal (PHP)</label>
                        <div class="input-box">
                            <span class="input-prefix">&#8369;</span>
                            <input type="text" id="eb-modal-goal" inputmode="decimal" placeholder="0.00" value="${escapeHTML(opts.currentGoal || '')}" autocomplete="off">
                            <span class="input-unit">PHP</span>
                        </div>
                    </div>` : ''}
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-primary">${escapeHTML(opts.confirmLabel || 'Confirm')}</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(backdrop);

        const amountInput = backdrop.querySelector('#eb-modal-amount');
        const goalInput = backdrop.querySelector('#eb-modal-goal');
        if (amountInput) {
            window.setTimeout(() => {
                amountInput.focus();
                amountInput.select();
            }, 30);
        }

        function close() {
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 180);
        }

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) {
                close();
            }
        });

        backdrop.querySelector('.ebulsa-modal-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const rawAmt = String(amountInput ? amountInput.value : '').replace(/[^0-9.]/g, '');
            const amt = parseFloat(rawAmt) || 0;
            const rawGoal = goalInput ? String(goalInput.value).replace(/[^0-9.]/g, '') : undefined;
            const goal = rawGoal !== undefined && rawGoal !== '' ? (parseFloat(rawGoal) || 0) : undefined;

            if (typeof opts.onConfirm === 'function') {
                const ok = opts.onConfirm({ amount: amt, goal });
                if (ok !== false) close();
            } else {
                close();
            }
        });
    }

    function initShellInteractions() {
        const privacyToggle = document.getElementById('privacy-balance-toggle');
        const notifToggle = document.getElementById('notif-toggle');
        const notifWrap = document.querySelector('.notif-wrap');
        const mobileNavToggle = document.getElementById('mobile-nav-toggle');

        if (privacyToggle) {
            try {
                privacyToggle.checked = localStorage.getItem(PRIVACY_KEY) === '1';
                privacyToggle.addEventListener('change', () => {
                    try {
                        localStorage.setItem(PRIVACY_KEY, privacyToggle.checked ? '1' : '0');
                    } catch (_) { /* ignore */ }
                });
            } catch (_) { /* ignore */ }
        }

        if (notifToggle) {
            notifToggle.addEventListener('change', () => {
                if (notifToggle.checked && global.EBulsaStore) {
                    global.EBulsaStore.markNotificationsRead();
                }
            });
        }

        document.addEventListener('click', (e) => {
            if (notifToggle && notifToggle.checked && notifWrap && !notifWrap.contains(e.target)) {
                notifToggle.checked = false;
            }
        });

        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (notifToggle && notifToggle.checked) notifToggle.checked = false;
                if (mobileNavToggle && mobileNavToggle.checked) mobileNavToggle.checked = false;
                const modal = document.querySelector('.ebulsa-modal-backdrop');
                if (modal) modal.remove();
            }
        });

        const revealTargets = document.querySelectorAll(
            '.page-header, .hero-balance-stage, .promo-banner, .secondary-cards-grid .sub-card, .surface-sheet, .bottom-sheet, .page-main > .sub-card'
        );
        revealTargets.forEach((el, idx) => {
            el.style.setProperty('--stagger-delay', `${Math.min(idx * 36, 200)}ms`);
            el.classList.add('js-reveal-item');
        });

        syncSidebarAndNotifications();
        window.addEventListener('ebulsa:statechange', syncSidebarAndNotifications);
    }

    // Check auth immediately so unauthenticated visits route cleanly before flicker
    const allowed = checkAuthGuard();

    global.EBulsaShell = {
        showToast,
        escapeHTML,
        openAmountDialog,
        getAuthPageUrl,
        getHomeUrl,
        syncSidebarAndNotifications
    };

    if (allowed) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initShellInteractions);
        } else {
            initShellInteractions();
        }
    }
})(window);
