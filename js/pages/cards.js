/*!
 * E-Bulsa — Cards Page Controller (pages/cards.html)
 * • Persists Virtual & Physical card freeze toggles, Dynamic CVV, ATM/Tap switches & ₱0-base limits
 * • Issues fresh Virtual Cards with instant 3D deck focus & cross-page sync
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Shell = global.EBulsaShell;
    const Cards = global.EBulsaCards;

    function syncCardControlsFromStore() {
        if (!Store) return;
        const user = Store.getActiveUser();
        const vCard = user && user.cards && user.cards.virtual ? user.cards.virtual : {
            frozen: false, dynamicCvv: true, limit: 0
        };
        const pCard = user && user.cards && user.cards.physical ? user.cards.physical : {
            frozen: false, atmEnabled: true, tapNoPin: false, limit: 0
        };

        const freezeV = document.getElementById('freeze-card-toggle');
        const freezeP = document.getElementById('freeze-physical-toggle');
        if (freezeV) freezeV.checked = Boolean(vCard.frozen);
        if (freezeP) freezeP.checked = Boolean(pCard.frozen);

        const dynCvvBox = document.querySelector('[data-controls-for="virtual"] .toggle-switch input[type="checkbox"]');
        if (dynCvvBox) dynCvvBox.checked = Boolean(vCard.dynamicCvv);

        const physBoxes = document.querySelectorAll('[data-controls-for="physical"] .toggle-switch input[type="checkbox"]');
        if (physBoxes[0]) physBoxes[0].checked = Boolean(pCard.atmEnabled);
        if (physBoxes[1]) physBoxes[1].checked = Boolean(pCard.tapNoPin);

        const vRange = document.querySelector('[data-range-id="virtual-limit"]');
        const vOut = document.querySelector('[data-range-output="virtual-limit"]');
        if (vRange) vRange.value = String(Number(vCard.limit) || 0);
        if (vOut) vOut.textContent = `${Store.formatPHP(Number(vCard.limit) || 0, 0)} / \u20B1100,000`;

        const pRange = document.querySelector('[data-range-id="physical-limit"]');
        const pOut = document.querySelector('[data-range-output="physical-limit"]');
        if (pRange) pRange.value = String(Number(pCard.limit) || 0);
        if (pOut) pOut.textContent = `${Store.formatPHP(Number(pCard.limit) || 0, 0)} / \u20B150,000`;
    }

    function initCardsInteractions() {
        const freezeV = document.getElementById('freeze-card-toggle');
        const freezeP = document.getElementById('freeze-physical-toggle');
        const revealV = document.getElementById('reveal-card-toggle');
        const revealP = document.getElementById('reveal-physical-toggle');

        if (freezeV) {
            freezeV.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('virtual', { frozen: freezeV.checked });
                }
                if (Shell) Shell.showToast(freezeV.checked ? 'Virtual Card frozen' : 'Virtual Card unfrozen');
            });
        }

        if (freezeP) {
            freezeP.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { frozen: freezeP.checked });
                }
                if (Shell) Shell.showToast(freezeP.checked ? 'Physical Card frozen' : 'Physical Card unfrozen');
            });
        }

        if (revealV) {
            revealV.addEventListener('change', () => {
                if (Shell) Shell.showToast(revealV.checked ? 'Virtual Card details revealed' : 'Virtual Card details hidden');
            });
        }

        if (revealP) {
            revealP.addEventListener('change', () => {
                if (Shell) Shell.showToast(revealP.checked ? 'Physical Card details revealed' : 'Physical Card details hidden');
            });
        }

        const dynCvvBox = document.querySelector('[data-controls-for="virtual"] .toggle-switch input[type="checkbox"]');
        if (dynCvvBox) {
            dynCvvBox.addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('virtual', { dynamicCvv: dynCvvBox.checked });
                    if (dynCvvBox.checked) Store.rotateVirtualCvv();
                }
                if (Shell) Shell.showToast(dynCvvBox.checked ? 'Dynamic CVV enabled (rotated)' : 'Dynamic CVV paused');
            });
        }

        const physBoxes = document.querySelectorAll('[data-controls-for="physical"] .toggle-switch input[type="checkbox"]');
        if (physBoxes[0]) {
            physBoxes[0].addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { atmEnabled: physBoxes[0].checked });
                }
                if (Shell) Shell.showToast(physBoxes[0].checked ? 'ATM withdrawals enabled' : 'ATM withdrawals disabled');
            });
        }
        if (physBoxes[1]) {
            physBoxes[1].addEventListener('change', () => {
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { tapNoPin: physBoxes[1].checked });
                }
                if (Shell) Shell.showToast(physBoxes[1].checked ? 'Tap without PIN enabled' : 'Tap without PIN disabled');
            });
        }

        const vRange = document.querySelector('[data-range-id="virtual-limit"]');
        const vOut = document.querySelector('[data-range-output="virtual-limit"]');
        if (vRange) {
            vRange.addEventListener('input', () => {
                const val = Number(vRange.value) || 0;
                if (vOut && Store) vOut.textContent = `${Store.formatPHP(val, 0)} / \u20B1100,000`;
            });
            vRange.addEventListener('change', () => {
                const val = Number(vRange.value) || 0;
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('virtual', { limit: val });
                }
                if (Shell && Store) Shell.showToast(`Virtual monthly limit: ${Store.formatPHP(val, 0)}`);
            });
        }

        const pRange = document.querySelector('[data-range-id="physical-limit"]');
        const pOut = document.querySelector('[data-range-output="physical-limit"]');
        if (pRange) {
            pRange.addEventListener('input', () => {
                const val = Number(pRange.value) || 0;
                if (pOut && Store) pOut.textContent = `${Store.formatPHP(val, 0)} / \u20B150,000`;
            });
            pRange.addEventListener('change', () => {
                const val = Number(pRange.value) || 0;
                if (Store && Store.getActiveUser()) {
                    Store.updateCardSettings('physical', { limit: val });
                }
                if (Shell && Store) Shell.showToast(`Daily ATM cap: ${Store.formatPHP(val, 0)}`);
            });
        }

        const issueBtn = document.querySelector('.page-header .btn-primary');
        if (issueBtn) {
            issueBtn.addEventListener('click', () => {
                if (!Store || !Store.getActiveUser()) {
                    if (Shell) Shell.showToast('Log in or create an account to issue a Virtual Card');
                    return;
                }
                const res = Store.issueNewVirtualCard();
                if (res.ok && res.card) {
                    if (Cards) Cards.swapToCard('virtual');
                    if (Shell) Shell.showToast(`Issued new Virtual Card \u2022\u2022${res.card.last4}`);
                }
            });
        }
    }

    function boot() {
        syncCardControlsFromStore();
        initCardsInteractions();
        window.addEventListener('ebulsa:statechange', syncCardControlsFromStore);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);