/*!
 * E-Bulsa — Shared Application Shell, Strict Auth Route Guard, Alerts, Toast & PIN-Verified Dialogs
 * • Enforces authentication on all protected wallet pages
 * • Provides accessible Amount, Review + 4–6 Digit Transaction PIN, and PIN Setup modals
 */
(function (global) {
    'use strict';

    const PRIVACY_KEY = 'ebulsa_hide_balances';
    let toastEl = null;
    let toastTimer = 0;

    function isAuthPage() {
        return /\/auth(\.html)?$/i.test(window.location.pathname.replace(/\\/g, '/'));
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

    /* Strictly enforce authenticated session on all protected wallet routes */
    function checkAuthGuard() {
        if (isAuthPage()) return true;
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
        if (textNode) textNode.textContent = String(message ?? '');

        window.clearTimeout(toastTimer);
        toastEl.classList.add('is-visible');
        toastTimer = window.setTimeout(() => {
            toastEl.classList.remove('is-visible');
        }, 2800);
    }

    function escapeHTML(str) {
        if (global.EBulsaSecurity && typeof global.EBulsaSecurity.escapeHTML === 'function') {
            return global.EBulsaSecurity.escapeHTML(str);
        }
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getFocusableElements(container) {
        if (!container) return [];
        return Array.from(
            container.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
        ).filter((el) => el.offsetParent !== null);
    }

    function attachModalAccessibility(backdrop, cardEl, onRequestClose, prevFocus) {
        function handleKeydown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onRequestClose();
                return;
            }
            if (e.key === 'Tab') {
                const focusables = getFocusableElements(cardEl);
                if (!focusables.length) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey) {
                    if (document.activeElement === first || !cardEl.contains(document.activeElement)) {
                        e.preventDefault();
                        last.focus();
                    }
                } else if (document.activeElement === last || !cardEl.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                }
            }
        }

        document.addEventListener('keydown', handleKeydown, true);

        return function cleanup(restoreFocus = true) {
            document.removeEventListener('keydown', handleKeydown, true);
            if (restoreFocus && prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
                prevFocus.focus();
            }
        };
    }

    const MASK_SCOPES_KEY = 'ebulsa_masked_scopes';

    function loadMaskedScopes() {
        try {
            const raw = localStorage.getItem(MASK_SCOPES_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    function saveMaskedScopes(map) {
        try {
            localStorage.setItem(MASK_SCOPES_KEY, JSON.stringify(map));
        } catch (_) { /* ignore */ }
    }

    function createEyeButton(btnClass, labelBase) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = btnClass;
        btn.setAttribute('aria-pressed', 'false');
        btn.setAttribute('aria-label', `Hide ${labelBase}`);
        btn.setAttribute('title', `Hide ${labelBase}`);
        btn.innerHTML =
            '<svg class="eye-icon--open" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
                '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round"/>' +
                '<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.85"/>' +
            '</svg>' +
            '<svg class="eye-icon--closed" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
                '<path d="M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.2A10.7 10.7 0 0 1 12 5c6.2 0 10 7 10 7a17.6 17.6 0 0 1-3.9 4.7M6.3 6.3A17.7 17.7 0 0 0 2 12s3.8 7 10 7c1.6 0 3.1-.4 4.4-1" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>';
        return btn;
    }

    function applyCardMaskState(cardEl, btn, hidden, syncCheckbox) {
        const cardId = cardEl.getAttribute('data-card-id') || 'card';
        cardEl.classList.toggle('is-card-masked', hidden);
        btn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
        btn.setAttribute('aria-label', hidden ? `Show ${cardId} card details` : `Hide ${cardId} card details`);
        btn.setAttribute('title', hidden ? `Show ${cardId} card details` : `Hide ${cardId} card details`);

        const singlePan = cardEl.querySelector('.card-number:not(.card-number--masked):not(.card-number--revealed)');
        if (singlePan) {
            const masked = singlePan.getAttribute('data-pan-masked');
            const revealed = singlePan.getAttribute('data-pan-revealed');
            if (hidden && masked) singlePan.textContent = masked;
            else if (!hidden && revealed) singlePan.textContent = revealed;
        }

        const metaItems = cardEl.querySelectorAll('.card-meta-item');
        if (metaItems[1]) {
            const expSpan = metaItems[1].querySelector('span');
            if (expSpan) {
                const expRev = expSpan.getAttribute('data-expiry-revealed') || expSpan.textContent;
                if (!expSpan.getAttribute('data-expiry-revealed') && expRev && !expRev.includes('*')) {
                    expSpan.setAttribute('data-expiry-revealed', expRev);
                }
                expSpan.textContent = hidden ? '**/**' : (expSpan.getAttribute('data-expiry-revealed') || expRev);
            }
        }

        if (syncCheckbox) {
            const chk = document.getElementById(cardId === 'virtual' ? 'reveal-card-toggle' : 'reveal-physical-toggle');
            if (chk) chk.checked = !hidden;
        }
    }

    function initScopedPrivacyToggles() {
        const scopes = loadMaskedScopes();

        // 1. In-card eyeball button for every Virtual & Physical E-Bulsa bank card
        document.querySelectorAll('.ebulsa-card').forEach((cardEl) => {
            if (cardEl.querySelector('.card-eye-btn')) return;
            const cardId = cardEl.getAttribute('data-card-id') || 'card';
            const scopeKey = `card-${cardId}`;
            const panEls = Array.from(cardEl.querySelectorAll('.card-number'));
            if (!panEls.length) return;
            const panParent = panEls[0].parentElement;
            if (!panParent) return;

            const row = document.createElement('div');
            row.className = 'card-number-row';
            const panWrap = document.createElement('div');
            panWrap.className = 'card-number-wrap';
            panParent.insertBefore(row, panEls[0]);
            panEls.forEach((p) => panWrap.appendChild(p));
            row.appendChild(panWrap);

            const eyeBtn = createEyeButton('card-eye-btn', `${cardId} card details`);
            row.appendChild(eyeBtn);

            const initialHidden = Boolean(scopes[scopeKey]);
            applyCardMaskState(cardEl, eyeBtn, initialHidden, true);

            const stopEvt = (e) => { e.stopPropagation(); };
            eyeBtn.addEventListener('pointerdown', stopEvt);
            eyeBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const nextHidden = !cardEl.classList.contains('is-card-masked');
                applyCardMaskState(cardEl, eyeBtn, nextHidden, true);
                const latest = loadMaskedScopes();
                latest[scopeKey] = nextHidden;
                saveMaskedScopes(latest);
            });

            // Keep Cards page "Card details" switch in sync with in-card eyeball
            const chk = document.getElementById(cardId === 'virtual' ? 'reveal-card-toggle' : 'reveal-physical-toggle');
            if (chk && !chk.dataset.eyeSynced) {
                chk.dataset.eyeSynced = '1';
                chk.addEventListener('change', () => {
                    const nextHidden = !chk.checked;
                    applyCardMaskState(cardEl, eyeBtn, nextHidden, false);
                    const latest = loadMaskedScopes();
                    latest[scopeKey] = nextHidden;
                    saveMaskedScopes(latest);
                });
            }
        });

        // 2. Balance card eyeball button right beside the balance figure
        const balanceCard = document.querySelector('.hero-balance-header');
        if (balanceCard && !balanceCard.querySelector('.eye-toggle-btn')) {
            const scopeKey = 'balance-hero';
            const amtEl = balanceCard.querySelector('.balance-amount-display');
            if (amtEl && amtEl.parentElement) {
                const row = document.createElement('div');
                row.className = 'balance-amount-row';
                amtEl.parentElement.insertBefore(row, amtEl);
                row.appendChild(amtEl);

                const eyeBtn = createEyeButton('eye-toggle-btn', 'wallet balance');
                row.appendChild(eyeBtn);

                const apply = (hidden) => {
                    balanceCard.classList.toggle('is-masked', hidden);
                    eyeBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
                    eyeBtn.setAttribute('aria-label', hidden ? 'Show wallet balance' : 'Hide wallet balance');
                    eyeBtn.setAttribute('title', hidden ? 'Show wallet balance' : 'Hide wallet balance');
                };

                apply(Boolean(scopes[scopeKey]));
                eyeBtn.addEventListener('click', () => {
                    const nextHidden = !balanceCard.classList.contains('is-masked');
                    apply(nextHidden);
                    const latest = loadMaskedScopes();
                    latest[scopeKey] = nextHidden;
                    saveMaskedScopes(latest);
                });
            }
        }

        // 3. Per-card eyeball button inside every other card/section that holds monetary figures
        const pageKey = (window.location.pathname.split('/').pop() || 'index.html').replace(/\.html$/i, '');
        const candidateContainers = document.querySelectorAll(
            '.surface-sheet, .sub-card, aside[aria-label="Receipt"], section[aria-label="AutoPay"], .card-controls-pane'
        );

        let autoIdx = 0;
        candidateContainers.forEach((container) => {
            if (container.classList.contains('hero-balance-header')) return;
            if (container.querySelector('.eye-toggle-btn')) return;
            if (!container.querySelector('.sensitive-figure')) return;

            autoIdx += 1;
            const scopeKey = container.getAttribute('data-mask-scope') || `${pageKey}-card-${autoIdx}`;
            const headingEl = container.querySelector('.section-head h2, .spend-card-eyebrow, .card-panel-head h2');
            const labelBase = headingEl ? headingEl.textContent.trim().toLowerCase() : 'amounts';
            const eyeBtn = createEyeButton('eye-toggle-btn', labelBase);

            // Place cleanly on the right side inside the card header
            const spendControls = container.querySelector(':scope > .spend-chart-controls');
            const sectionHead = container.querySelector(':scope > .section-head');
            const receiptPane = container.matches('aside[aria-label="Receipt"]') ? container : null;

            if (spendControls) {
                const modePills = spendControls.querySelector('.spend-mode-pills');
                const wrap = document.createElement('div');
                wrap.className = 'section-head-actions';
                if (modePills) {
                    spendControls.insertBefore(wrap, modePills);
                    wrap.appendChild(modePills);
                } else {
                    spendControls.appendChild(wrap);
                }
                wrap.appendChild(eyeBtn);
            } else if (sectionHead) {
                const children = Array.from(sectionHead.children);
                if (children.length > 1) {
                    const rightChild = children[children.length - 1];
                    const wrap = document.createElement('div');
                    wrap.className = 'section-head-actions';
                    sectionHead.insertBefore(wrap, rightChild);
                    wrap.appendChild(rightChild);
                    wrap.appendChild(eyeBtn);
                } else {
                    sectionHead.appendChild(eyeBtn);
                }
            } else if (receiptPane) {
                eyeBtn.style.position = 'absolute';
                eyeBtn.style.top = '18px';
                eyeBtn.style.right = '18px';
                eyeBtn.style.zIndex = '4';
                receiptPane.style.position = 'relative';
                receiptPane.appendChild(eyeBtn);
            } else {
                const rangeHead = container.querySelector('.range-head');
                if (rangeHead) {
                    const wrap = document.createElement('div');
                    wrap.className = 'section-head-actions';
                    const rightStrong = rangeHead.querySelector('strong');
                    if (rightStrong) {
                        rangeHead.insertBefore(wrap, rightStrong);
                        wrap.appendChild(rightStrong);
                        wrap.appendChild(eyeBtn);
                    } else {
                        rangeHead.appendChild(eyeBtn);
                    }
                } else {
                    container.appendChild(eyeBtn);
                }
            }

            const apply = (hidden) => {
                container.classList.toggle('is-masked', hidden);
                eyeBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
                eyeBtn.setAttribute('aria-label', hidden ? `Show ${labelBase}` : `Hide ${labelBase}`);
                eyeBtn.setAttribute('title', hidden ? `Show ${labelBase}` : `Hide ${labelBase}`);
            };

            apply(Boolean(scopes[scopeKey]));
            eyeBtn.addEventListener('click', () => {
                const nextHidden = !container.classList.contains('is-masked');
                apply(nextHidden);
                const latest = loadMaskedScopes();
                latest[scopeKey] = nextHidden;
                saveMaskedScopes(latest);
            });
        });
    }

    let notifFilterMode = 'all'; // 'all' | 'unread'

    function getRouteUrl(route) {
        const inPages = window.location.pathname.replace(/\\/g, '/').includes('/pages/');
        const toRoot = inPages ? '../' : '';
        const toPages = inPages ? '' : 'pages/';
        if (route === 'home') return `${toRoot}index.html`;
        if (route === 'cards') return `${toPages}cards.html`;
        if (route === 'payments') return `${toPages}payments.html`;
        if (route === 'account') return `${toPages}account.html`;
        return `${toPages}activity.html`;
    }

    function inferNotifVisual(n) {
        const cat = n && n.category;
        const text = `${(n && n.title) || ''} ${(n && n.sub) || ''}`.toLowerCase();
        const kind = cat || (
            /^\+|cashed in|reversed|received|saved/.test(text) ? 'in'
                : /^-|withdrawn|sent |paid |dispute/.test(text) ? 'out'
                    : /card|gcash|gotyme|maribank|grabpay|linked|frozen/.test(text) ? 'card'
                        : /pin|profile|support|security|welcome/.test(text) ? 'security'
                            : 'info'
        );
        const route = (n && n.route) || (kind === 'card' ? 'cards' : kind === 'security' ? 'account' : 'activity');
        const icons = {
            in: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 15V5M6 9l4-4 4 4"/></svg>',
            out: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5v10M6 11l4 4 4-4"/></svg>',
            card: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2"/><line x1="2.5" y1="8.5" x2="17.5" y2="8.5"/></svg>',
            security: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.6 16 5v4.6c0 3.7-2.6 6.7-6 7.8-3.4-1.1-6-4.1-6-7.8V5l6-2.4Z"/></svg>',
            info: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><line x1="10" y1="9" x2="10" y2="13.5"/><circle cx="10" cy="6.5" r="0.7" fill="currentColor" stroke="none"/></svg>'
        };
        return { kind, route, icon: icons[kind] || icons.info };
    }

    function syncSidebarAndNotifications() {
        const user = global.EBulsaStore ? global.EBulsaStore.getActiveUser() : null;

        const initialsEl = document.querySelector('.sidebar-user .user-initials');
        const nameEl = document.querySelector('.sidebar-user .user-copy strong');
        const handleEl = document.querySelector('.sidebar-user .user-copy small');

        if (user) {
            if (initialsEl) initialsEl.textContent = user.initials || 'EB';
            if (nameEl) nameEl.textContent = user.fullName || 'E-Bulsa User';
            if (handleEl) handleEl.textContent = user.handle || '@user.ebulsa';
        }

        const badgeEl = document.querySelector('.notif-badge');
        const sheetEl = document.querySelector('.notif-sheet');
        const notifLabel = document.querySelector('label[for="notif-toggle"]');
        const alerts = user && Array.isArray(user.notifications) ? user.notifications : [];
        const unreadCount = alerts.filter((n) => n.unread).length;

        if (badgeEl) {
            badgeEl.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
            badgeEl.style.display = unreadCount > 0 ? 'grid' : 'none';
        }

        if (notifLabel) {
            notifLabel.setAttribute(
                'aria-label',
                unreadCount > 0 ? `Open notifications (${unreadCount} unread)` : 'Open notifications'
            );
        }

        if (sheetEl) {
            const actUrl = getActivityUrl();
            const filtered = notifFilterMode === 'unread' ? alerts.filter((n) => n.unread) : alerts;
            let itemsHtml = '';

            if (!filtered.length) {
                itemsHtml = `
                    <div class="notif-empty">
                        <strong>${notifFilterMode === 'unread' ? 'All caught up' : 'No notifications yet'}</strong>
                        <small>${notifFilterMode === 'unread' ? 'You have no unread alerts right now.' : 'Transfers, cash-ins, card freezes, and security alerts will appear here.'}</small>
                    </div>
                `;
            } else {
                itemsHtml = filtered.slice(0, 12).map((n) => {
                    const vis = inferNotifVisual(n);
                    const isUnread = Boolean(n.unread);
                    return `
                        <div class="notif-item${isUnread ? ' is-unread' : ''}" data-notif-open="${escapeHTML(n.id)}" data-notif-route="${escapeHTML(vis.route)}" role="button" tabindex="0">
                            <span class="notif-item-ico notif-item-ico--${vis.kind}" aria-hidden="true">${vis.icon}</span>
                            <div class="notif-item-copy">
                                <div class="notif-item-top">
                                    <strong>${escapeHTML(n.title)}</strong>
                                    ${isUnread ? '<span class="notif-unread-dot" aria-label="Unread"></span>' : ''}
                                </div>
                                <small>${escapeHTML(n.sub)}</small>
                            </div>
                            <button type="button" class="notif-dismiss-btn" data-notif-dismiss="${escapeHTML(n.id)}" aria-label="Dismiss notification" title="Dismiss">&times;</button>
                        </div>
                    `;
                }).join('');
            }

            const filterBar = alerts.length ? `
                <div class="notif-filter-row" role="tablist" aria-label="Filter notifications">
                    <button type="button" class="notif-filter-pill${notifFilterMode === 'all' ? ' is-active' : ''}" data-notif-filter="all" role="tab" aria-selected="${notifFilterMode === 'all'}">All (${alerts.length})</button>
                    <button type="button" class="notif-filter-pill${notifFilterMode === 'unread' ? ' is-active' : ''}" data-notif-filter="unread" role="tab" aria-selected="${notifFilterMode === 'unread'}">Unread (${unreadCount})</button>
                </div>
            ` : '';

            sheetEl.innerHTML = `
                <div class="notif-sheet-head">
                    <div class="notif-head-title">
                        <span>Notifications</span>
                        ${unreadCount > 0 ? `<span class="notif-new-pill">${unreadCount} new</span>` : ''}
                    </div>
                    <div class="notif-head-actions">
                        ${unreadCount > 0 ? '<button type="button" class="notif-action-btn" data-notif-mark-all="1">Mark read</button>' : ''}
                        ${alerts.length > 0 ? '<button type="button" class="notif-action-btn notif-action-btn--muted" data-notif-clear="1">Clear</button>' : ''}
                    </div>
                </div>
                ${filterBar}
                <div class="notif-list">${itemsHtml}</div>
                <div class="notif-sheet-foot">
                    <a href="${actUrl}" class="notif-foot-link">View full activity &rarr;</a>
                </div>
            `;
        }
    }

    /* Amount Prompt Modal — Returns Exact Integer Centavos */
    function openAmountDialog(opts) {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const Money = global.EBulsaMoney;
        const prevFocus = opts.returnFocusEl || document.activeElement;
        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-modal-title">
                <div class="section-head">
                    <h2 id="eb-modal-title">${escapeHTML(opts.title || 'Enter amount')}</h2>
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
                        <button type="submit" class="btn-primary">${escapeHTML(opts.confirmLabel || 'Continue')}</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(backdrop);

        const cardEl = backdrop.querySelector('.ebulsa-modal-card');
        const amountInput = backdrop.querySelector('#eb-modal-amount');
        const goalInput = backdrop.querySelector('#eb-modal-goal');
        let closed = false;
        let cleanupA11y = () => {};

        function close(restoreFocus = true) {
            if (closed) return;
            closed = true;
            cleanupA11y(restoreFocus);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 180);
        }

        cleanupA11y = attachModalAccessibility(backdrop, cardEl, () => close(true), prevFocus);

        if (amountInput) {
            window.setTimeout(() => {
                amountInput.focus();
                amountInput.select();
            }, 30);
        }

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) {
                close(true);
            }
        });

        backdrop.querySelector('.ebulsa-modal-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const amountCentavos = Money
                ? Money.parseInputToCentavos(amountInput ? amountInput.value : '')
                : Math.round((parseFloat(String(amountInput ? amountInput.value : '').replace(/[^0-9.]/g, '')) || 0) * 100);
            const rawGoal = goalInput ? String(goalInput.value).trim() : '';
            const goalCentavos = goalInput && rawGoal !== ''
                ? (Money ? Money.parseInputToCentavos(rawGoal) : Math.round((parseFloat(rawGoal.replace(/[^0-9.]/g, '')) || 0) * 100))
                : undefined;

            if (typeof opts.onConfirm === 'function') {
                const res = opts.onConfirm({
                    amountCentavos,
                    goalCentavos,
                    amount: amountCentavos / 100,
                    goal: goalCentavos !== undefined ? goalCentavos / 100 : undefined,
                    returnFocusEl: prevFocus
                });
                if (res === 'replace') {
                    closed = true;
                    cleanupA11y(false);
                    backdrop.remove();
                } else if (res !== false) {
                    close(true);
                }
            } else {
                close(true);
            }
        });
    }

    /* Confirmation Before Commitment + Simulated 4–6 Digit Transaction PIN Modal */
    function openReviewDialog(opts) {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const Store = global.EBulsaStore;
        const requirePin = opts.requirePin !== false && Boolean(Store);
        const hasPin = requirePin && Store ? Store.hasTransactionPin() : true;
        const prevFocus = opts.returnFocusEl || document.activeElement;
        const extraRowsHtml = [];

        if (opts.rail) {
            extraRowsHtml.push(`<div><dt>${escapeHTML(opts.railLabel || 'Method')}</dt><dd>${escapeHTML(opts.rail)}</dd></div>`);
        }
        if (opts.note) {
            extraRowsHtml.push(`<div><dt>Note</dt><dd>${escapeHTML(opts.note)}</dd></div>`);
        }

        const user = Store ? Store.getActiveUser() : null;
        const Bio = global.EBulsaBiometrics;
        const bioEnrolled = Boolean(
            user &&
            (user.biometricEnabled || (Bio && Bio.getEnrolledForUser(user.id)))
        );
        const bioCredId = (user && user.biometricCredentialId) ||
            (Bio && user && Bio.getEnrolledForUser(user.id)?.credentialId) || '';

        const disclaimer = opts.disclaimer || (
            requirePin && !hasPin
                ? 'Create a 6-digit MPIN to authorize this transfer and future cash-outs.'
                : (bioEnrolled
                    ? 'Authorize instantly with Fingerprint / Face ID, or enter your 6-digit MPIN fallback below.'
                    : 'Verify recipient, amount, fee, and total, then enter your 6-digit MPIN to confirm.')
        );

        const biometricBlockHtml = (requirePin && bioEnrolled && Bio) ? `
            <div class="ebulsa-bio-auth-box">
                <button type="button" class="btn-bio-verify" id="eb-review-bio-btn">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" width="20" height="20" aria-hidden="true">
                        <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    <span>Authorize with Biometrics (Fingerprint / Face ID)</span>
                </button>
                <div class="ebulsa-bio-divider"><span>or use 6-digit MPIN fallback</span></div>
            </div>
        ` : '';

        const pinFieldHtml = requirePin ? `
            ${biometricBlockHtml}
            <div class="field">
                <label for="eb-review-pin">${hasPin ? '6-Digit MPIN' : 'Create 6-Digit MPIN'}</label>
                <div class="input-box">
                    <input type="password" id="eb-review-pin" class="ebulsa-pin-input" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" placeholder="&bull;&bull;&bull;&bull;&bull;&bull;" autocomplete="one-time-code">
                    <button type="button" class="ebulsa-pin-toggle" data-toggle-review-pin aria-label="Show MPIN" aria-pressed="false">Show</button>
                </div>
            </div>
            <div class="ebulsa-pin-error" id="eb-review-pin-error" role="alert"></div>
        ` : '';

        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-review-title" aria-describedby="eb-review-note">
                <div class="section-head">
                    <h2 id="eb-review-title">${escapeHTML(opts.title || 'Review transaction')}</h2>
                    <span class="section-sub">${escapeHTML(opts.subtitle || 'Confirm details')}</span>
                </div>
                <form class="clean-form ebulsa-review-form" novalidate>
                    <dl class="ebulsa-review-dl">
                        <div>
                            <dt>${escapeHTML(opts.recipientLabel || 'Recipient')}</dt>
                            <dd>${escapeHTML(opts.recipient || '—')}</dd>
                        </div>
                        ${extraRowsHtml.join('')}
                        <div>
                            <dt>Amount</dt>
                            <dd>${escapeHTML(opts.amount || '₱0.00')}</dd>
                        </div>
                        <div>
                            <dt>Fee</dt>
                            <dd>${escapeHTML(opts.fee || '₱0.00')}</dd>
                        </div>
                        <div class="review-row--total">
                            <dt>Total</dt>
                            <dd>${escapeHTML(opts.total || opts.amount || '₱0.00')}</dd>
                        </div>
                    </dl>
                    ${pinFieldHtml}
                    <p class="ebulsa-review-note" id="eb-review-note">${escapeHTML(disclaimer)}</p>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-review-cancel>${escapeHTML(opts.cancelLabel || 'Cancel')}</button>
                        <button type="submit" class="btn-primary" data-review-confirm>${escapeHTML(opts.confirmLabel || 'Confirm')}</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(backdrop);

        const cardEl = backdrop.querySelector('.ebulsa-modal-card');
        const formEl = backdrop.querySelector('.ebulsa-review-form');
        const pinInput = backdrop.querySelector('#eb-review-pin');
        const pinError = backdrop.querySelector('#eb-review-pin-error');
        const pinToggle = backdrop.querySelector('[data-toggle-review-pin]');
        const bioBtn = backdrop.querySelector('#eb-review-bio-btn');
        const confirmBtn = backdrop.querySelector('[data-review-confirm]');
        let closed = false;
        let submitting = false;
        let cleanupA11y = () => {};

        if (bioBtn && Bio) {
            bioBtn.addEventListener('click', async () => {
                if (submitting) return;
                setPinError('');
                submitting = true;
                bioBtn.disabled = true;
                if (confirmBtn) confirmBtn.disabled = true;
                const origSpan = bioBtn.querySelector('span');
                const origText = origSpan ? origSpan.textContent : '';
                if (origSpan) origSpan.textContent = 'Waiting for device biometric…';
                try {
                    const ver = await Bio.verifyBiometric({
                        userId: user ? user.id : '',
                        credentialId: bioCredId
                    });
                    if (!ver.ok) {
                        setPinError(ver.error || 'Biometric verification did not complete. Enter your 6-digit MPIN below.');
                        return;
                    }
                    if (typeof opts.onConfirm === 'function') {
                        const ok = await opts.onConfirm({ authMethod: 'WEBAUTHN_BIOMETRIC' });
                        if (ok !== false) close(true);
                    } else {
                        close(true);
                    }
                } finally {
                    submitting = false;
                    bioBtn.disabled = false;
                    if (confirmBtn) confirmBtn.disabled = false;
                    if (origSpan) origSpan.textContent = origText;
                }
            });
        }

        function setPinError(msg) {
            if (!pinError) return;
            pinError.textContent = msg || '';
            pinError.classList.toggle('is-visible', Boolean(msg));
        }

        function close(restoreFocus = true) {
            if (closed) return;
            closed = true;
            cleanupA11y(restoreFocus);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 180);
        }

        function handleCancel() {
            if (submitting) return;
            if (typeof opts.onCancel === 'function') {
                const res = opts.onCancel();
                if (res === 'replace') {
                    closed = true;
                    cleanupA11y(false);
                    backdrop.remove();
                    return;
                }
            }
            close(true);
        }

        cleanupA11y = attachModalAccessibility(backdrop, cardEl, handleCancel, prevFocus);

        if (pinInput) {
            pinInput.addEventListener('input', () => {
                pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
                setPinError('');
            });
            window.setTimeout(() => pinInput.focus(), 30);
        } else if (confirmBtn) {
            window.setTimeout(() => confirmBtn.focus(), 30);
        }

        if (pinToggle && pinInput) {
            pinToggle.addEventListener('click', () => {
                const show = pinInput.type === 'password';
                pinInput.type = show ? 'text' : 'password';
                pinToggle.textContent = show ? 'Hide' : 'Show';
                pinToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
                pinToggle.setAttribute('aria-label', show ? 'Hide transaction PIN' : 'Show transaction PIN');
            });
        }

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-review-cancel]')) {
                handleCancel();
            }
        });

        formEl.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (submitting) return;
            setPinError('');

            if (requirePin && Store && pinInput) {
                const pinVal = pinInput.value.trim();
                submitting = true;
                if (confirmBtn) confirmBtn.disabled = true;

                try {
                    if (!hasPin) {
                        const setupRes = await Store.setTransactionPin(pinVal);
                        if (!setupRes.ok) {
                            setPinError(setupRes.error);
                            pinInput.focus();
                            return;
                        }
                    } else {
                        const verRes = await Store.verifyTransactionPin(pinVal);
                        if (!verRes.ok) {
                            setPinError(verRes.error);
                            pinInput.select();
                            return;
                        }
                    }
                } finally {
                    submitting = false;
                    if (confirmBtn) confirmBtn.disabled = false;
                }
            }

            if (typeof opts.onConfirm === 'function') {
                submitting = true;
                if (confirmBtn) confirmBtn.disabled = true;
                try {
                    const ok = await opts.onConfirm({ authMethod: 'MPIN' });
                    if (ok !== false) close(true);
                } finally {
                    submitting = false;
                    if (confirmBtn) confirmBtn.disabled = false;
                }
            } else {
                close(true);
            }
        });
    }

    /* Official Transfer Receipt Modal (shown after every cross-device / local P2P transfer) */
    function openTransferReceiptDialog(receipt, returnFocusEl) {
        if (!receipt) return;
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const Money = global.EBulsaMoney;
        const fmt = (c) => (Money ? Money.formatCentavos(c, 2) : `₱${(Number(c || 0) / 100).toFixed(2)}`);
        const prevFocus = returnFocusEl || document.activeElement;
        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card eb-receipt-modal" role="dialog" aria-modal="true" aria-labelledby="eb-receipt-title">
                <div class="eb-receipt-hero">
                    <span class="eb-receipt-check" aria-hidden="true">&#10003;</span>
                    <span class="eb-receipt-pill">Transfer Completed</span>
                    <h2 id="eb-receipt-title">${escapeHTML(fmt(receipt.amountCentavos))}</h2>
                    <p>Sent to <strong>${escapeHTML(receipt.recipientMasked || 'E-Bulsa Recipient')}</strong></p>
                </div>

                <dl class="ebulsa-review-dl">
                    <div><dt>Reference No.</dt><dd class="mono-value">${escapeHTML(receipt.reference || receipt.txId || 'EB-TX')}</dd></div>
                    <div><dt>Date &amp; Time</dt><dd>${escapeHTML(receipt.dateFull || 'Just now')}</dd></div>
                    ${receipt.recipientHandle ? `<div><dt>Recipient Handle</dt><dd>${escapeHTML(receipt.recipientHandle)}</dd></div>` : ''}
                    ${receipt.recipientPhoneMasked ? `<div><dt>Recipient Mobile</dt><dd class="mono-value">${escapeHTML(receipt.recipientPhoneMasked)}</dd></div>` : ''}
                    <div><dt>Transfer Rail</dt><dd>${escapeHTML(receipt.railLabel || 'E-Bulsa Express')}</dd></div>
                    <div><dt>Network Fee</dt><dd>${escapeHTML(fmt(receipt.feeCentavos || 0))}</dd></div>
                    ${receipt.note ? `<div><dt>Note</dt><dd>${escapeHTML(receipt.note)}</dd></div>` : ''}
                    <div class="review-row--total"><dt>Total Debited</dt><dd>${escapeHTML(fmt(receipt.totalCentavos || receipt.amountCentavos))}</dd></div>
                    <div><dt>New Wallet Balance</dt><dd>${escapeHTML(fmt(receipt.balanceAfterCentavos || 0))}</dd></div>
                </dl>

                <div class="ebulsa-modal-actions">
                    <button type="button" class="btn-secondary" id="eb-receipt-copy-btn">Copy Ref</button>
                    <button type="button" class="btn-primary" data-receipt-close>Done</button>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        const cardEl = backdrop.querySelector('.ebulsa-modal-card');
        let closed = false;
        let cleanupA11y = () => {};
        function close() {
            if (closed) return;
            closed = true;
            cleanupA11y(true);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 170);
        }
        cleanupA11y = attachModalAccessibility(backdrop, cardEl, close, prevFocus);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-receipt-close]')) close();
            if (e.target.closest('#eb-receipt-copy-btn')) {
                const ref = receipt.reference || receipt.txId || '';
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(ref).catch(() => {});
                }
                showToast(`Copied reference ${ref}`);
            }
        });
    }

    /* High-Priority Post-KYC Security Hardening Alert Modal (Step 4) */
    function openSecurityHardeningModal({ user, onComplete }) {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const Bio = global.EBulsaBiometrics;
        const Store = global.EBulsaStore;
        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card eb-sec-alert-modal" role="alertdialog" aria-modal="true" aria-labelledby="eb-sec-alert-title">
                <div class="eb-sec-alert-banner">
                    <span class="eb-sec-badge-warn">&#9888; Security Hardening Alert</span>
                    <span class="eb-sec-badge-kyc">&#10003; KYC Verified</span>
                </div>

                <h2 id="eb-sec-alert-title" class="eb-sec-alert-title">Protect Your E-Bulsa Wallet</h2>
                <p class="eb-sec-alert-copy">
                    Your KYC succeeded and your E-Bulsa Card is active! Secure your account with device biometrics before sending money:
                </p>

                <ul class="eb-sec-tips-list">
                    <li><strong>Never share your 6-digit MPIN or OTP</strong> &mdash; E-Bulsa staff will never ask for them.</li>
                    <li><strong>Check recipient names before paying</strong> &mdash; verify the masked name (<code class="mono-value">J*** D***</code>) on every transfer or QR scan.</li>
                    <li><strong>Enable hardware biometrics</strong> &mdash; lock quick logins &amp; outgoing transfers with Fingerprint or Face ID.</li>
                </ul>

                <div class="eb-sec-bio-status" id="eb-sec-bio-status">Checking device biometric sensor&hellip;</div>

                <div class="eb-sec-bio-grid">
                    <button type="button" class="btn-bio-setup btn-bio-setup--cyan" id="eb-setup-fingerprint-btn">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18" aria-hidden="true">
                            <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2" stroke-linecap="round" stroke-linejoin="round"/>
                        </svg>
                        <span>Fingerprint / Touch ID</span>
                    </button>
                    <button type="button" class="btn-bio-setup btn-bio-setup--yellow" id="eb-setup-faceid-btn">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18" aria-hidden="true">
                            <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" stroke-linecap="round"/>
                            <circle cx="9.5" cy="10" r="1" fill="currentColor" stroke="none"/>
                            <circle cx="14.5" cy="10" r="1" fill="currentColor" stroke="none"/>
                            <path d="M9.5 14.5c.8 1 1.6 1.5 2.5 1.5s1.7-.5 2.5-1.5" stroke-linecap="round"/>
                        </svg>
                        <span>Face ID / Windows Hello</span>
                    </button>
                </div>

                <div class="ebulsa-modal-actions eb-sec-alert-actions">
                    <button type="button" class="btn-secondary" id="eb-sec-skip-btn">Use MPIN Later</button>
                    <button type="button" class="btn-primary" id="eb-sec-continue-btn">Continue to Wallet &rarr;</button>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        const statusEl = backdrop.querySelector('#eb-sec-bio-status');
        const fpBtn = backdrop.querySelector('#eb-setup-fingerprint-btn');
        const faceBtn = backdrop.querySelector('#eb-setup-faceid-btn');
        const skipBtn = backdrop.querySelector('#eb-sec-skip-btn');
        const contBtn = backdrop.querySelector('#eb-sec-continue-btn');

        const setStatus = (msg, kind = 'info') => {
            if (!statusEl) return;
            statusEl.textContent = msg;
            statusEl.className = `eb-sec-bio-status eb-sec-bio-status--${kind}`;
        };

        if (Bio) {
            Bio.checkSupport().then((s) => {
                if (s.supported && s.platformAvailable) {
                    setStatus(s.reason, 'ready');
                } else {
                    setStatus(s.reason, 'warn');
                }
            });
        } else {
            setStatus('WebAuthn module unavailable. 6-digit MPIN protection is active.', 'warn');
        }

        async function runEnrollment(modality, triggerBtn) {
            if (!Bio || !Store || !user) return;
            fpBtn.disabled = true;
            faceBtn.disabled = true;
            setStatus(`Triggering device ${modality} prompt…`, 'info');
            try {
                const res = await Bio.registerBiometric({
                    userId: user.id,
                    userName: user.email || user.mobile,
                    displayName: user.fullName || 'E-Bulsa User',
                    modality
                });
                if (!res.ok) {
                    setStatus(res.error || 'Biometric enrollment was not completed. Your 6-digit MPIN remains active.', 'warn');
                    fpBtn.disabled = false;
                    faceBtn.disabled = false;
                    return;
                }
                await Store.saveBiometricEnrollment({ credentialId: res.credentialId, modality });
                setStatus(`✓ ${modality} active! Credential ID: ${res.credentialId.slice(0, 14)}…`, 'success');
                if (triggerBtn) triggerBtn.classList.add('is-enrolled');
                if (skipBtn) skipBtn.style.display = 'none';
                showToast(`${modality} enabled for E-Bulsa`);
            } catch (err) {
                setStatus(err?.message || 'Unable to register biometrics on this device.', 'warn');
                fpBtn.disabled = false;
                faceBtn.disabled = false;
            }
        }

        if (fpBtn) fpBtn.addEventListener('click', () => runEnrollment('Fingerprint / Touch ID', fpBtn));
        if (faceBtn) faceBtn.addEventListener('click', () => runEnrollment('Face ID / Windows Hello', faceBtn));

        function finish() {
            backdrop.classList.add('is-closing');
            window.setTimeout(() => {
                backdrop.remove();
                if (typeof onComplete === 'function') onComplete();
            }, 170);
        }

        if (skipBtn) skipBtn.addEventListener('click', finish);
        if (contBtn) contBtn.addEventListener('click', finish);
    }

    /* Set / Change 4–6 Digit Transaction PIN Dialog (Account > Security) */
    function openPinSetupDialog(returnFocusEl) {
        const Store = global.EBulsaStore;
        if (!Store || !Store.getActiveUser()) {
            showToast('Log in to manage your Transaction PIN');
            return;
        }
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const hasExistingPin = Store.hasTransactionPin();
        const prevFocus = returnFocusEl || document.activeElement;
        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card" role="dialog" aria-modal="true" aria-labelledby="eb-pin-setup-title">
                <div class="section-head">
                    <h2 id="eb-pin-setup-title">${hasExistingPin ? 'Change Transaction PIN' : 'Set Transaction PIN'}</h2>
                    <span class="section-sub">4&ndash;6 numeric digits</span>
                </div>
                <form class="clean-form ebulsa-pin-setup-form" novalidate>
                    ${hasExistingPin ? `
                    <div class="field">
                        <label for="eb-current-pin">Current Transaction PIN</label>
                        <div class="input-box">
                            <input type="password" id="eb-current-pin" class="ebulsa-pin-input" inputmode="numeric" maxlength="6" placeholder="&bull;&bull;&bull;&bull;" autocomplete="off">
                        </div>
                    </div>` : ''}
                    <div class="field">
                        <label for="eb-new-pin">New Transaction PIN (4&ndash;6 digits)</label>
                        <div class="input-box">
                            <input type="password" id="eb-new-pin" class="ebulsa-pin-input" inputmode="numeric" maxlength="6" placeholder="&bull;&bull;&bull;&bull;" autocomplete="one-time-code">
                        </div>
                    </div>
                    <div class="field">
                        <label for="eb-confirm-pin">Confirm new PIN</label>
                        <div class="input-box">
                            <input type="password" id="eb-confirm-pin" class="ebulsa-pin-input" inputmode="numeric" maxlength="6" placeholder="&bull;&bull;&bull;&bull;" autocomplete="one-time-code">
                        </div>
                    </div>
                    <div class="ebulsa-pin-error" id="eb-pin-setup-error" role="alert"></div>
                    <div class="ebulsa-modal-actions">
                        <button type="button" class="btn-secondary" data-modal-cancel>Cancel</button>
                        <button type="submit" class="btn-primary" data-pin-save>Save PIN</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(backdrop);

        const cardEl = backdrop.querySelector('.ebulsa-modal-card');
        const formEl = backdrop.querySelector('.ebulsa-pin-setup-form');
        const errEl = backdrop.querySelector('#eb-pin-setup-error');
        const saveBtn = backdrop.querySelector('[data-pin-save]');
        const pinFields = Array.from(backdrop.querySelectorAll('.ebulsa-pin-input'));
        let closed = false;
        let cleanupA11y = () => {};

        function close() {
            if (closed) return;
            closed = true;
            cleanupA11y(true);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 180);
        }

        cleanupA11y = attachModalAccessibility(backdrop, cardEl, close, prevFocus);

        pinFields.forEach((inp) => {
            inp.addEventListener('input', () => {
                inp.value = inp.value.replace(/\D/g, '').slice(0, 6);
                if (errEl) { errEl.textContent = ''; errEl.classList.remove('is-visible'); }
            });
        });

        if (pinFields[0]) window.setTimeout(() => pinFields[0].focus(), 30);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-modal-cancel]')) close();
        });

        formEl.addEventListener('submit', async (e) => {
            e.preventDefault();
            const cur = backdrop.querySelector('#eb-current-pin')?.value || '';
            const next = backdrop.querySelector('#eb-new-pin')?.value || '';
            const conf = backdrop.querySelector('#eb-confirm-pin')?.value || '';

            const showErr = (msg) => {
                if (errEl) {
                    errEl.textContent = msg;
                    errEl.classList.add('is-visible');
                }
            };

            if (next !== conf) {
                showErr('New PIN entries do not match.');
                return;
            }

            if (saveBtn) saveBtn.disabled = true;
            try {
                const res = await Store.setTransactionPin(next, cur);
                if (!res.ok) {
                    showErr(res.error);
                    return;
                }
                showToast('Transaction PIN updated');
                close();
            } finally {
                if (saveBtn) saveBtn.disabled = false;
            }
        });
    }

    function initMobileBottomNav() {
        const path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
        if (
            document.querySelector('.auth-shell, .auth-card, #login-form') ||
            /\/auth(\.html)?$/i.test(path) ||
            !document.querySelector('.sidebar') ||
            document.querySelector('.eb-bottom-nav')
        ) {
            return;
        }

        const inPages = path.includes('/pages/');
        const toRoot = inPages ? '../' : '';
        const toPages = inPages ? '' : 'pages/';

        let activeKey = 'home';
        if (/\/payments(\.html)?$/i.test(path)) activeKey = 'payments';
        else if (/\/cards(\.html)?$/i.test(path)) activeKey = 'cards';
        else if (/\/activity(\.html)?$/i.test(path)) activeKey = 'activity';
        else if (/\/account(\.html)?$/i.test(path)) activeKey = 'account';

        const tabs = [
            {
                key: 'home',
                label: 'Home',
                href: `${toRoot}index.html`,
                icon: `<svg class="eb-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="eb-tab-fill" d="M4 10.6 12 4l8 6.6V19a1.8 1.8 0 0 1-1.8 1.8H14.5v-5.3a1.2 1.2 0 0 0-1.2-1.2h-2.6a1.2 1.2 0 0 0-1.2 1.2v5.3H5.8A1.8 1.8 0 0 1 4 19v-8.4Z"/></svg>`
            },
            {
                key: 'cards',
                label: 'Cards',
                href: `${toPages}cards.html`,
                icon: `<svg class="eb-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect class="eb-tab-fill" x="2.5" y="5.2" width="19" height="13.6" rx="2.6"/><line x1="2.5" y1="10" x2="21.5" y2="10"/><rect x="6" y="13.4" width="4.2" height="2.4" rx="0.7" fill="currentColor" stroke="none"/></svg>`
            },
            {
                key: 'payments',
                label: 'Pay & QR',
                href: `${toPages}payments.html`,
                icon: `<svg class="eb-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect class="eb-tab-fill" x="7.5" y="7.5" width="3.5" height="3.5" rx="0.8"/><rect class="eb-tab-fill" x="13" y="7.5" width="3.5" height="3.5" rx="0.8"/><rect class="eb-tab-fill" x="7.5" y="13" width="3.5" height="3.5" rx="0.8"/><rect x="13.4" y="13.4" width="3.1" height="3.1" rx="0.7" fill="currentColor" stroke="none"/></svg>`
            },
            {
                key: 'activity',
                label: 'Activity',
                href: `${toPages}activity.html`,
                icon: `<svg class="eb-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="eb-tab-fill" d="M5.5 19.5V5.6A1.6 1.6 0 0 1 7.1 4h7.8a1.6 1.6 0 0 1 1.6 1.6v4.6"/><line x1="8.6" y1="8.2" x2="13.4" y2="8.2"/><line x1="8.6" y1="11.6" x2="12" y2="11.6"/><circle cx="15.8" cy="15.8" r="4.2"/><path d="M15.8 13.8v2.1l1.4 0.9"/></svg>`
            },
            {
                key: 'ecommerce',
                label: '<span class="eb-lbl-full">E-Pliances</span><span class="eb-lbl-short">Shop</span>',
                href: '#epliances',
                comingSoon: 'ecommerce',
                icon: `<svg class="eb-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="eb-tab-fill" d="M6 8h12l-1 11.2a2 2 0 0 1-2 1.8H9a2 2 0 0 1-2-1.8L6 8Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>`
            },
            {
                key: 'account',
                label: 'Account',
                href: `${toPages}account.html`,
                icon: `<svg class="eb-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle class="eb-tab-fill" cx="12" cy="12" r="9"/><circle cx="12" cy="9.4" r="2.8"/><path d="M6.8 18.6a6.4 6.4 0 0 1 10.4 0"/></svg>`
            }
        ];

        const nav = document.createElement('nav');
        nav.className = 'eb-bottom-nav';
        nav.setAttribute('aria-label', 'Mobile and tablet navigation');

        const inner = document.createElement('div');
        inner.className = 'eb-bottom-nav-inner';

        tabs.forEach((tab) => {
            const link = document.createElement('a');
            link.href = tab.href;
            const isActive = tab.key === activeKey;
            link.className = `eb-bottom-tab${isActive ? ' is-active' : ''}`;
            if (isActive) {
                link.setAttribute('aria-current', 'page');
            }
            if (tab.comingSoon) {
                link.setAttribute('data-coming-soon', tab.comingSoon);
            }
            link.innerHTML = `<span class="eb-bottom-icon" aria-hidden="true">${tab.icon}</span><span class="eb-bottom-label">${tab.label}</span>`;
            inner.appendChild(link);
        });

        nav.appendChild(inner);
        document.body.appendChild(nav);
    }

    function openComingSoonDialog(featureKey, returnFocusEl) {
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const isEcom = featureKey === 'ecommerce';
        const title = isEcom ? 'E-Pliances Partner Store' : 'Coming Soon';
        const copy = isEcom
            ? 'Shop authentic Philippine household & electrical appliances at E-Pliances using your live E-Bulsa Card balance and earn Starter, Plus, or Volt points (1 pt = ₱1.00).'
            : 'This E-Bulsa feature is currently under development.';

        const prevFocus = returnFocusEl || document.activeElement;
        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card eb-coming-soon-card" role="dialog" aria-modal="true" aria-labelledby="eb-cs-title">
                <div class="eb-cs-icon-wrap" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M6 8h12l-1 11.2a2 2 0 0 1-2 1.8H9a2 2 0 0 1-2-1.8L6 8Z"/>
                        <path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>
                    </svg>
                </div>
                <span class="eb-cs-pill">${isEcom ? 'Synced Live via Firebase' : 'Coming Soon!'}</span>
                <h2 id="eb-cs-title" class="eb-cs-title">${escapeHTML(title)}</h2>
                <p class="eb-cs-copy">${escapeHTML(copy)}</p>
                <div class="eb-cs-actions" style="display:flex; gap:10px; flex-wrap:wrap; justify-content:center;">
                    ${isEcom ? `<a href="${getHomeUrl()}#epliances-rewards" class="btn-primary" data-cs-close="1">View E-Pliances Rewards</a>` : ''}
                    <button type="button" class="${isEcom ? 'btn-secondary' : 'btn-primary'}" data-cs-close="1">${isEcom ? 'Close' : 'Got it'}</button>
                </div>
            </div>
        `;

        document.body.appendChild(backdrop);

        const card = backdrop.querySelector('.eb-coming-soon-card');
        if (card && typeof card.animate === 'function') {
            try {
                card.animate(
                    [
                        { opacity: 0, transform: 'translateY(12px) scale(0.96)' },
                        { opacity: 1, transform: 'translateY(0) scale(1)' }
                    ],
                    { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                );
            } catch (_) { /* ignore */ }
        }

        const closeBtn = backdrop.querySelector('[data-cs-close]');
        if (closeBtn) closeBtn.focus();

        function close() {
            document.removeEventListener('keydown', onKey);
            backdrop.classList.add('is-closing');
            window.setTimeout(() => {
                backdrop.remove();
                if (prevFocus && typeof prevFocus.focus === 'function') {
                    try { prevFocus.focus(); } catch (_) { /* ignore */ }
                }
            }, 160);
        }

        function onKey(e) {
            if (e.key === 'Escape') close();
        }

        document.addEventListener('keydown', onKey);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-cs-close]')) {
                close();
            }
        });
    }

    /* ==================== 2-MINUTE IDLE TEMPORARY LOCK (PIN UNLOCK) ==================== */
    const IDLE_LOCK_MS = 2 * 60 * 1000;
    const IDLE_LOCK_KEY = 'ebulsa_session_locked';
    const LAST_ACTIVE_KEY = 'ebulsa_last_active_at';

    function initIdlePinLock() {
        if (isAuthPage()) return;
        const Store = global.EBulsaStore;
        if (!Store || !Store.getActiveUser()) return;

        let idleTimer = 0;
        let lastWriteAt = 0;

        function getAssetPrefix() {
            const p = window.location.pathname.replace(/\\/g, '/').toLowerCase();
            return p.includes('/pages/') ? '../assets/' : 'assets/';
        }

        function isLocked() {
            try {
                return localStorage.getItem(IDLE_LOCK_KEY) === '1';
            } catch (_) {
                return Boolean(document.getElementById('eb-idle-lock-overlay'));
            }
        }

        function showIdleLockScreen() {
            if (document.getElementById('eb-idle-lock-overlay')) return;
            const user = Store.getActiveUser();
            if (!user) return;

            try {
                localStorage.setItem(IDLE_LOCK_KEY, '1');
            } catch (_) { /* ignore */ }

            if (idleTimer) {
                window.clearTimeout(idleTimer);
                idleTimer = 0;
            }

            const assetPrefix = getAssetPrefix();
            const hasPin = Store.hasTransactionPin();
            const overlay = document.createElement('div');
            overlay.id = 'eb-idle-lock-overlay';
            overlay.className = 'eb-idle-lock-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'eb-lock-title');
            overlay.innerHTML = `
                <div class="surface-sheet eb-idle-lock-card">
                    <div class="eb-lock-brand">
                        <img src="${assetPrefix}logo-mark.svg" alt="" width="44" height="44" class="eb-lock-mark">
                        <span class="eb-cs-pill">Session Locked</span>
                    </div>

                    <div class="eb-lock-user-pill">
                        <span class="eb-lock-avatar">${escapeHTML(user.initials || 'EB')}</span>
                        <div class="eb-lock-user-copy">
                            <strong>${escapeHTML(user.fullName || 'E-Bulsa User')}</strong>
                            <small>${escapeHTML(user.handle || '@user.ebulsa')}</small>
                        </div>
                    </div>

                    <h2 id="eb-lock-title" class="eb-lock-title">Temporarily locked</h2>
                    <p class="eb-lock-sub">${hasPin
                        ? 'You were idle for 2 minutes. Unlock with Biometrics or your 6-digit MPIN.'
                        : 'You were idle for 2 minutes. Create a 6-digit MPIN to unlock your wallet.'}</p>

                    ${(user.biometricEnabled && global.EBulsaBiometrics) ? `
                        <button type="button" class="btn-bio-verify" id="eb-lock-bio-btn" style="margin-bottom:10px;">
                            <span>Unlock with Fingerprint / Face ID</span>
                        </button>
                    ` : ''}

                    <form class="eb-lock-form" id="eb-idle-lock-form" novalidate>
                        <div class="field">
                            <label for="eb-lock-pin-input">Transaction PIN (4\u20136 digits)</label>
                            <div class="input-box">
                                <input type="password" id="eb-lock-pin-input" inputmode="numeric" maxlength="6" placeholder="Enter your PIN" autocomplete="off" required>
                                <button type="button" class="ebulsa-pin-toggle" id="eb-lock-pin-eye" aria-label="Show PIN" aria-pressed="false">Show</button>
                            </div>
                        </div>

                        <p class="ebulsa-modal-err" id="eb-lock-err" role="alert"></p>

                        <button type="submit" class="btn-primary btn-full" id="eb-lock-unlock-btn">Unlock wallet</button>
                    </form>

                    <button type="button" class="text-link eb-lock-logout-btn" id="eb-lock-logout-btn">Log out / Switch account</button>
                </div>
            `;

            document.body.appendChild(overlay);

            const card = overlay.querySelector('.eb-idle-lock-card');
            if (card && typeof card.animate === 'function') {
                try {
                    card.animate(
                        [
                            { opacity: 0, transform: 'translateY(14px) scale(0.96)' },
                            { opacity: 1, transform: 'translateY(0) scale(1)' }
                        ],
                        { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                    );
                } catch (_) { /* ignore */ }
            }

            const form = overlay.querySelector('#eb-idle-lock-form');
            const pinInput = overlay.querySelector('#eb-lock-pin-input');
            const eyeBtn = overlay.querySelector('#eb-lock-pin-eye');
            const errEl = overlay.querySelector('#eb-lock-err');
            const unlockBtn = overlay.querySelector('#eb-lock-unlock-btn');
            const lockBioBtn = overlay.querySelector('#eb-lock-bio-btn');
            const logoutBtn = overlay.querySelector('#eb-lock-logout-btn');

            function completeIdleUnlock() {
                try {
                    localStorage.removeItem(IDLE_LOCK_KEY);
                    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
                } catch (_) { /* ignore */ }
                if (typeof overlay.animate === 'function') {
                    try {
                        const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'both' });
                        fade.finished.then(() => overlay.remove()).catch(() => overlay.remove());
                    } catch (_) { overlay.remove(); }
                } else {
                    overlay.remove();
                }
                scheduleIdleTimer();
                showToast(`Welcome back, ${user.firstName || 'User'}`);
            }

            if (lockBioBtn && global.EBulsaBiometrics) {
                lockBioBtn.addEventListener('click', async () => {
                    lockBioBtn.disabled = true;
                    const res = await global.EBulsaBiometrics.verifyBiometric({
                        userId: user.id,
                        credentialId: user.biometricCredentialId
                    });
                    if (res.ok) {
                        completeIdleUnlock();
                    } else {
                        if (errEl) {
                            errEl.textContent = res.error || 'Biometric unlock cancelled. Use your MPIN below.';
                            errEl.classList.add('is-visible');
                        }
                        lockBioBtn.disabled = false;
                    }
                });
            }

            if (pinInput) {
                pinInput.focus();
                pinInput.addEventListener('input', () => {
                    pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
                    if (errEl) {
                        errEl.textContent = '';
                        errEl.classList.remove('is-visible');
                    }
                });
            }

            if (eyeBtn && pinInput) {
                eyeBtn.addEventListener('click', () => {
                    const showing = pinInput.type === 'text';
                    pinInput.type = showing ? 'password' : 'text';
                    eyeBtn.textContent = showing ? 'Show' : 'Hide';
                    eyeBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
                });
            }

            if (logoutBtn) {
                logoutBtn.addEventListener('click', () => {
                    Store.logout();
                    window.location.replace(getAuthPageUrl());
                });
            }

            if (form) {
                form.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (!pinInput) return;
                    const entered = pinInput.value.trim();

                    if (unlockBtn) unlockBtn.disabled = true;
                    try {
                        const res = Store.hasTransactionPin()
                            ? await Store.verifyTransactionPin(entered)
                            : await Store.setTransactionPin(entered);

                        if (!res.ok) {
                            if (errEl) {
                                errEl.textContent = res.error || 'Incorrect Transaction PIN.';
                                errEl.classList.add('is-visible');
                            }
                            pinInput.focus();
                            pinInput.select();
                            return;
                        }

                        try {
                            localStorage.removeItem(IDLE_LOCK_KEY);
                            localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
                        } catch (_) { /* ignore */ }

                        if (typeof overlay.animate === 'function') {
                            try {
                                const fade = overlay.animate(
                                    [{ opacity: 1 }, { opacity: 0 }],
                                    { duration: 220, easing: 'ease-out', fill: 'both' }
                                );
                                fade.finished.then(() => overlay.remove()).catch(() => overlay.remove());
                            } catch (_) {
                                overlay.remove();
                            }
                        } else {
                            overlay.remove();
                        }

                        scheduleIdleTimer();
                        showToast(`Welcome back, ${user.firstName || 'User'}`);
                    } finally {
                        if (unlockBtn) unlockBtn.disabled = false;
                    }
                });
            }
        }

        function scheduleIdleTimer() {
            if (idleTimer) {
                window.clearTimeout(idleTimer);
                idleTimer = 0;
            }
            if (isLocked()) return;

            let remaining = IDLE_LOCK_MS;
            try {
                const saved = Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0);
                if (saved > 0) {
                    const elapsed = Date.now() - saved;
                    if (elapsed >= IDLE_LOCK_MS) {
                        showIdleLockScreen();
                        return;
                    }
                    remaining = Math.max(1000, IDLE_LOCK_MS - elapsed);
                } else {
                    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
                }
            } catch (_) { /* ignore */ }

            idleTimer = window.setTimeout(() => {
                idleTimer = 0;
                showIdleLockScreen();
            }, remaining);
        }

        function recordActivity(throttleMs) {
            if (isLocked()) return;
            const now = Date.now();
            if (throttleMs && (now - lastWriteAt) < throttleMs) return;
            lastWriteAt = now;
            try {
                localStorage.setItem(LAST_ACTIVE_KEY, String(now));
            } catch (_) { /* ignore */ }
            scheduleIdleTimer();
        }

        // Check immediately on load (handles refresh while locked or returning after >2m)
        if (isLocked()) {
            showIdleLockScreen();
        } else {
            let expired = false;
            try {
                const saved = Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0);
                if (saved > 0 && (Date.now() - saved) >= IDLE_LOCK_MS) {
                    expired = true;
                } else {
                    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
                }
            } catch (_) { /* ignore */ }

            if (expired) {
                showIdleLockScreen();
            } else {
                scheduleIdleTimer();
            }
        }

        ['pointerdown', 'keydown', 'touchstart', 'click', 'scroll'].forEach((evt) => {
            window.addEventListener(evt, () => recordActivity(1000), { passive: true });
        });
        window.addEventListener('pointermove', () => recordActivity(5000), { passive: true });

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                if (isLocked()) {
                    showIdleLockScreen();
                } else {
                    scheduleIdleTimer();
                }
            }
        });
        window.addEventListener('focus', () => {
            if (isLocked()) showIdleLockScreen();
            else scheduleIdleTimer();
        });
        window.addEventListener('storage', (e) => {
            if (e.key === IDLE_LOCK_KEY && e.newValue === '1') {
                showIdleLockScreen();
            } else if (e.key === IDLE_LOCK_KEY && e.newValue !== '1') {
                const ov = document.getElementById('eb-idle-lock-overlay');
                if (ov) ov.remove();
                scheduleIdleTimer();
            }
        });
    }

    function initShellInteractions() {
        const notifToggle = document.getElementById('notif-toggle');
        const notifWrap = document.querySelector('.notif-wrap');

        initMobileBottomNav();
        initIdlePinLock();

        document.addEventListener('click', (e) => {
            const shopBtn = e.target.closest('[data-open-epliances]');
            if (shopBtn) {
                e.preventDefault();
                if (global.EBulsaSiteBridge) {
                    global.EBulsaSiteBridge.openEPliancesSite();
                }
                return;
            }
            const trigger = e.target.closest('[data-coming-soon]');
            if (!trigger) return;
            e.preventDefault();
            const key = trigger.getAttribute('data-coming-soon') || 'ecommerce';
            if (key === 'ecommerce' && global.EBulsaSiteBridge) {
                global.EBulsaSiteBridge.openEPliancesSite();
                return;
            }
            openComingSoonDialog(key, trigger);
        });

        const rootEl = document.documentElement;
        if (rootEl) {
            window.addEventListener('keydown', (e) => {
                if (e.key === 'Tab' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    rootEl.classList.add('eb-kb-nav');
                }
            }, { passive: true });
            const clearKbNav = () => rootEl.classList.remove('eb-kb-nav');
            window.addEventListener('pointerdown', clearKbNav, { passive: true });
            window.addEventListener('touchstart', clearKbNav, { passive: true });
        }

        initScopedPrivacyToggles();

        const notifLabel = document.querySelector('label[for="notif-toggle"]');
        const notifSheet = document.querySelector('.notif-sheet');

        function setNotifOpen(nextOpen) {
            const open = Boolean(nextOpen);
            if (notifToggle) notifToggle.checked = open;
            if (notifWrap) notifWrap.classList.toggle('is-open', open);
            if (notifLabel) notifLabel.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        if (notifToggle) {
            notifToggle.addEventListener('change', () => {
                setNotifOpen(notifToggle.checked);
            });
        }

        if (notifSheet) {
            notifSheet.addEventListener('click', (e) => {
                const filterBtn = e.target.closest('[data-notif-filter]');
                if (filterBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    notifFilterMode = filterBtn.getAttribute('data-notif-filter') === 'unread' ? 'unread' : 'all';
                    syncSidebarAndNotifications();
                    return;
                }

                const markAllBtn = e.target.closest('[data-notif-mark-all]');
                if (markAllBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (global.EBulsaStore && global.EBulsaStore.markNotificationsRead) {
                        global.EBulsaStore.markNotificationsRead();
                        showToast('All notifications marked as read');
                    }
                    return;
                }

                const clearBtn = e.target.closest('[data-notif-clear]');
                if (clearBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (global.EBulsaStore && global.EBulsaStore.clearNotifications) {
                        global.EBulsaStore.clearNotifications();
                        notifFilterMode = 'all';
                        showToast('Notifications cleared');
                    }
                    return;
                }

                const dismissBtn = e.target.closest('[data-notif-dismiss]');
                if (dismissBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    const id = dismissBtn.getAttribute('data-notif-dismiss');
                    if (id && global.EBulsaStore && global.EBulsaStore.dismissNotification) {
                        global.EBulsaStore.dismissNotification(id);
                    }
                    return;
                }

                const itemRow = e.target.closest('[data-notif-open]');
                if (itemRow) {
                    e.preventDefault();
                    e.stopPropagation();
                    const id = itemRow.getAttribute('data-notif-open');
                    const route = itemRow.getAttribute('data-notif-route') || 'activity';
                    if (id && global.EBulsaStore && global.EBulsaStore.markNotificationRead) {
                        global.EBulsaStore.markNotificationRead(id);
                    }
                    setNotifOpen(false);
                    const targetUrl = getRouteUrl(route);
                    const currentFile = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
                    const targetFile = targetUrl.split('/').pop().toLowerCase();
                    if (currentFile !== targetFile) {
                        window.location.href = targetUrl;
                    }
                }
            });

            notifSheet.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    const itemRow = e.target.closest('[data-notif-open]');
                    if (itemRow && !e.target.closest('[data-notif-dismiss]')) {
                        e.preventDefault();
                        itemRow.click();
                    }
                }
            });
        }

        // CRITICAL: Ignore synthetic clicks dispatched on #notif-toggle by <label for="notif-toggle">!
        document.addEventListener('click', (e) => {
            if (!notifToggle || !notifToggle.checked) return;
            if (e.target === notifToggle) return;
            if (notifWrap && notifWrap.contains(e.target)) return;
            setNotifOpen(false);
        });

        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (notifToggle && notifToggle.checked) setNotifOpen(false);
            }
        });

        syncSidebarAndNotifications();
        window.addEventListener('ebulsa:statechange', () => {
            syncSidebarAndNotifications();
            initScopedPrivacyToggles();
        });
    }

    if (global.EBulsaSiteBridge && typeof global.EBulsaSiteBridge.consumeIncomingEPliancesSync === 'function') {
        global.EBulsaSiteBridge.consumeIncomingEPliancesSync();
    }

    const allowed = checkAuthGuard();

    global.EBulsaShell = Object.freeze({
        showToast,
        escapeHTML,
        openAmountDialog,
        openReviewDialog,
        openTransferReceiptDialog,
        openSecurityHardeningModal,
        openPinSetupDialog,
        getAuthPageUrl,
        getHomeUrl,
        syncSidebarAndNotifications,
        syncScopedPrivacy: initScopedPrivacyToggles
    });

    if (allowed) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initShellInteractions);
        } else {
            initShellInteractions();
        }
    }
})(window);
