/*!
 * E-Bulsa — Overview Page Controller (index.html)
 * • Hydrates ₱0.00-base Total Balance, In/Out Flow Pill, 3 Pockets & Recent Activity Ledger
 * • Updates live whenever Cash In, Send, Bill Pay, Stash Save or Disputes occur on connected pages
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Shell = global.EBulsaShell;

    function renderOverview() {
        if (!Store) return;
        const user = Store.getActiveUser();
        const esc = Shell ? Shell.escapeHTML : (s) => String(s ?? '');

        const mainPocket = user ? (Number(user.mainPocket) || 0) : 0;
        const savePocket = user ? (Number(user.savePocket) || 0) : 0;
        const upcomingBills = user ? (Number(user.upcomingBills) || 0) : 0;
        const totalIn = user ? (Number(user.totalIn) || 0) : 0;
        const totalOut = user ? (Number(user.totalOut) || 0) : 0;
        const totalBalance = Math.round((mainPocket + savePocket) * 100) / 100;

        const totalEl = document.querySelector('.balance-amount-display');
        if (totalEl) totalEl.textContent = Store.formatPHP(totalBalance, 2);

        const flowPill = document.querySelector('.balance-flow-pill');
        if (flowPill) {
            flowPill.innerHTML =
                `<span><strong>+${Store.formatPHP(totalIn, 2)}</strong> in</span>` +
                `<span>&middot;</span>` +
                `<span>-${Store.formatPHP(totalOut, 2)} out</span>`;
        }

        const pocketCards = document.querySelectorAll('.secondary-cards-grid .pocket-stat-card');
        if (pocketCards[0]) {
            const strong = pocketCards[0].querySelector('strong');
            const foot = pocketCards[0].querySelector('.pocket-stat-foot');
            if (strong) strong.textContent = Store.formatPHP(mainPocket, 2);
            if (foot) foot.textContent = 'Available';
        }
        if (pocketCards[1]) {
            const activeStashes = user && Array.isArray(user.stashes)
                ? user.stashes.filter((s) => (Number(s.saved) || 0) > 0).length
                : 0;
            const strong = pocketCards[1].querySelector('strong');
            const foot = pocketCards[1].querySelector('.pocket-stat-foot');
            if (strong) strong.textContent = Store.formatPHP(savePocket, 2);
            if (foot) foot.textContent = `5.5% p.a. \u00B7 ${activeStashes} ${activeStashes === 1 ? 'stash' : 'stashes'}`;
        }
        if (pocketCards[2]) {
            const dueCount = user && Array.isArray(user.billers)
                ? user.billers.filter((b) => (Number(b.due) || 0) > 0).length
                : 0;
            const strong = pocketCards[2].querySelector('strong');
            const foot = pocketCards[2].querySelector('.pocket-stat-foot');
            if (strong) strong.textContent = Store.formatPHP(upcomingBills, 2);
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
                            <small>Cash in on Send &amp; Pay to fund your &#8369;0.00 pocket</small>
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
                    const amtClass = isCredit ? 'amount amount--credit sensitive-figure' : 'amount sensitive-figure';
                    const statusHtml = tx.disputed
                        ? '<span class="status-text status-text--accent">Under review</span>'
                        : '';
                    return `
                        <li class="ledger-row">
                            <div class="ledger-main">
                                <strong>${esc(tx.title)}</strong>
                                <small>${esc(tx.subtitle)}</small>
                            </div>
                            <div class="ledger-right">
                                ${statusHtml}
                                <span class="${amtClass}">${sign}${Store.formatPHP(tx.amount, 2)}</span>
                            </div>
                        </li>
                    `;
                }).join('');
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', renderOverview);
    } else {
        renderOverview();
    }

    window.addEventListener('ebulsa:statechange', renderOverview);
})(window);