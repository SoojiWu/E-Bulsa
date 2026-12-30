/*!
 * E-Bulsa <-> E-Pliances — Live 2-Website Link & Cross-Origin Session Bridge (js/core/site-bridge.js)
 * • Links E-Bulsa (http://localhost:8098) and E-Pliances (http://localhost:8097) seamlessly
 * • Handles Partner Sign-In handoff (?partner=epliances&returnUrl=...) and live balance/points return sync
 */
(function (global) {
    'use strict';

    const EPLIANCES_URL_KEY = 'ebulsa_linked_epliances_url_v1';
    const DEFAULT_LOCAL_EPLIANCES_URL = 'http://localhost:8097';
    const DEFAULT_PROD_EPLIANCES_URL = 'https://e-pliances.vercel.app';

    function getEPliancesSiteUrl() {
        try {
            const custom = localStorage.getItem(EPLIANCES_URL_KEY);
            if (custom && /^https?:\/\//i.test(custom.trim())) {
                return custom.trim().replace(/\/+$/, '');
            }
        } catch (_) { /* ignore */ }

        const host = (window.location && window.location.hostname) || '';
        if (!host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
            return DEFAULT_LOCAL_EPLIANCES_URL;
        }
        return DEFAULT_PROD_EPLIANCES_URL;
    }

    function encodePayload(obj) {
        const json = JSON.stringify(obj);
        const bytes = new TextEncoder().encode(json);
        let bin = '';
        bytes.forEach((b) => { bin += String.fromCharCode(b); });
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function decodePayload(token) {
        try {
            const padded = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
            const padLen = (4 - (padded.length % 4)) % 4;
            const bin = atob(padded + '='.repeat(padLen));
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) {
                bytes[i] = bin.charCodeAt(i);
            }
            const json = new TextDecoder().decode(bytes);
            return JSON.parse(json);
        } catch (_) {
            return null;
        }
    }

    function sanitizeReturnUrl(rawUrl) {
        try {
            const parsed = new URL(String(rawUrl || ''));
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                return parsed.toString();
            }
        } catch (_) { /* ignore */ }
        return '';
    }

    function getPartnerContext() {
        try {
            const params = new URLSearchParams(window.location.search || '');
            const partner = (params.get('partner') || '').toLowerCase();
            const returnUrl = sanitizeReturnUrl(params.get('returnUrl') || '');
            if (partner === 'epliances') {
                return {
                    isPartner: true,
                    partner: 'epliances',
                    partnerName: 'E-Pliances',
                    returnUrl: returnUrl || `${getEPliancesSiteUrl()}/`
                };
            }
        } catch (_) { /* ignore */ }
        return { isPartner: false, partner: '', partnerName: '', returnUrl: '' };
    }

    function buildUserHandoffPacket(user, opts) {
        if (!user) return null;
        const Money = global.EBulsaMoney;
        const balancePhp = Money
            ? Money.fromCentavos(Money.ensureCentavos(user.mainPocketCentavos))
            : Number(user.balance || 0);
        const cardNum = user.ebulsaCardNumber
            || (user.cards && user.cards.physical && user.cards.physical.fullNumber
                ? user.cards.physical.fullNumber.replace(/\s+/g, ' ').trim()
                : '5380 0000 0000 0000');

        return {
            v: 1,
            ts: Date.now(),
            uid: user.cloudUid || user.id,
            firstName: user.firstName || 'E-Bulsa',
            middleName: user.middleName || '',
            lastName: user.lastName || 'Member',
            age: Number(user.age) || 25,
            phone: user.mobile || '',
            email: user.email || '',
            ebulsaCardNumber: cardNum,
            balance: balancePhp,
            loyaltyTier: user.loyaltyTier || 'Starter',
            annualSpend: Number(user.annualSpend) || 0,
            availablePoints: Math.max(0, Math.floor(Number(user.availablePoints) || 0)),
            pendingPoints: Math.max(0, Math.floor(Number(user.pendingPoints) || 0)),
            kycVerified: Boolean(user.kycVerified),
            isNewSignup: Boolean(opts && opts.isNewSignup)
        };
    }

    function buildPartnerReturnUrl(returnUrl, user, opts) {
        const safeBase = sanitizeReturnUrl(returnUrl) || `${getEPliancesSiteUrl()}/`;
        const url = new URL(safeBase);
        const packet = buildUserHandoffPacket(user, opts);
        if (packet) {
            url.hash = `#ebulsa_auth=${encodePayload(packet)}`;
        }
        return url.toString();
    }

    function openEPliancesSite(user) {
        const base = `${getEPliancesSiteUrl()}/`;
        const activeUser = user || (global.EBulsaStore ? global.EBulsaStore.getActiveUser() : null);
        if (activeUser) {
            window.location.href = buildPartnerReturnUrl(base, activeUser, { isNewSignup: false });
        } else {
            window.location.href = base;
        }
    }

    /**
     * Ingests #ebulsa_sync=<token> when the user clicks "Open E-Bulsa Wallet" from E-Pliances
     * so purchases, balances, and points stay synced across both local origins.
     */
    function consumeIncomingEPliancesSync() {
        const hash = window.location.hash || '';
        const match = hash.match(/ebulsa_sync=([A-Za-z0-9\-_]+)/);
        if (!match) return null;

        const packet = decodePayload(match[1]);
        try {
            const cleanUrl = window.location.pathname + window.location.search;
            window.history.replaceState(null, '', cleanUrl);
        } catch (_) { /* ignore */ }

        if (!packet || !packet.uid) return null;

        const Storage = global.EBulsaStorage;
        const Money = global.EBulsaMoney;
        if (!Storage || !Money) return packet;

        const accounts = Storage.loadAccounts();
        const idx = accounts.findIndex((a) =>
            a.id === packet.uid ||
            a.cloudUid === packet.uid ||
            (packet.email && a.email && a.email.toLowerCase() === String(packet.email).toLowerCase())
        );
        if (idx === -1) return packet;

        const u = accounts[idx];
        if (typeof packet.balance === 'number' && Number.isFinite(packet.balance)) {
            u.mainPocketCentavos = Money.toCentavos(Math.max(0, packet.balance));
        }
        if (packet.loyaltyTier) u.loyaltyTier = packet.loyaltyTier;
        if (typeof packet.annualSpend === 'number') u.annualSpend = Math.max(0, packet.annualSpend);
        if (typeof packet.availablePoints === 'number') u.availablePoints = Math.max(0, Math.floor(packet.availablePoints));
        if (typeof packet.pendingPoints === 'number') u.pendingPoints = Math.max(0, Math.floor(packet.pendingPoints));

        if (packet.recentTx && packet.recentTx.id) {
            u.transactions = u.transactions || [];
            if (!u.transactions.some((t) => t.id === packet.recentTx.id || t.reference === packet.recentTx.id)) {
                const amtCents = Money.toCentavos(packet.recentTx.amount || 0);
                const isRefund = packet.recentTx.type === 'REFUND';
                const now = new Date();
                const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const shortDate = `${months[now.getMonth()]} ${String(now.getDate()).padStart(2, '0')}`;
                u.transactions.unshift({
                    id: packet.recentTx.id,
                    seq: u.transactions.length + 1,
                    entryType: isRefund ? 'CREDIT' : 'DEBIT',
                    reversesRef: '',
                    title: packet.recentTx.merchantName || 'E-Pliances Purchase',
                    subtitle: `${shortDate} · E-Pliances Checkout`,
                    amountCentavos: amtCents,
                    principalCentavos: amtCents,
                    feeCentavos: 0,
                    direction: isRefund ? 'in' : 'out',
                    statusLabel: isRefund ? 'Refunded' : 'Paid',
                    dateFull: now.toLocaleString('en-PH', { month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
                    monthLabel: `${months[now.getMonth()]} ${now.getFullYear()}`,
                    createdAtIso: now.toISOString(),
                    reference: packet.recentTx.id,
                    method: 'E-Bulsa Card · E-Pliances',
                    category: 'Shopping',
                    note: packet.recentTx.pointsEarned ? `+${packet.recentTx.pointsEarned} pending E-Pliances pts` : 'E-Pliances Order',
                    balanceAfterCentavos: u.mainPocketCentavos,
                    immutable: true
                });
                u.totalInCentavos = Money.sumCentavos(u.transactions.filter((t) => t.direction === 'in'), (t) => t.amountCentavos);
                u.totalOutCentavos = Money.sumCentavos(u.transactions.filter((t) => t.direction === 'out'), (t) => t.amountCentavos);
            }
        }

        if (packet.recentOrder && packet.recentOrder.id) {
            u.orders = Array.isArray(u.orders) ? u.orders : [];
            if (!u.orders.some((o) => o.id === packet.recentOrder.id)) {
                u.orders.unshift(packet.recentOrder);
            }
        }

        accounts[idx] = u;
        Storage.saveAccounts(accounts);
        Storage.setActiveSessionId(u.id);
        window.dispatchEvent(new CustomEvent('ebulsa:statechange', { detail: { syncedFrom: 'epliances' } }));
        return packet;
    }

    global.EBulsaSiteBridge = Object.freeze({
        getEPliancesSiteUrl,
        getPartnerContext,
        buildPartnerReturnUrl,
        openEPliancesSite,
        consumeIncomingEPliancesSync
    });
})(window);
