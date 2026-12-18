/*!
 * E-Bulsa — Data Access, Persistence & Schema Migration Layer (js/core/storage.js)
 * • Isolates localStorage access from UI & business logic
 * • Automatically migrates legacy float-PHP accounts into integer-centavo & immutable-ledger records
 */
(function (global) {
    'use strict';

    const ACCOUNTS_KEY = 'ebulsa_accounts_v2';
    const SESSION_KEY = 'ebulsa_active_session_v2';
    const SCHEMA_VERSION = 4;

    const Money = global.EBulsaMoney;
    const Sec = global.EBulsaSecurity;

    function toCents(centavosVal, legacyMajorVal) {
        if (centavosVal !== undefined && centavosVal !== null && Number.isFinite(Number(centavosVal))) {
            return Money.ensureCentavos(centavosVal);
        }
        return Money.toCentavos(legacyMajorVal || 0);
    }

    function migrateUserRecord(rawUser) {
        if (!rawUser || typeof rawUser !== 'object') return rawUser;
        const u = JSON.parse(JSON.stringify(rawUser));

        const stashes = Array.isArray(u.stashes) ? u.stashes.map((s) => ({
            id: Sec.sanitizeText(s.id, 40),
            name: Sec.sanitizeText(s.name, 60),
            savedCentavos: toCents(s.savedCentavos, s.saved),
            goalCentavos: toCents(s.goalCentavos, s.goal),
            accent: s.accent || 'cyan'
        })) : [];

        const billers = Array.isArray(u.billers) ? u.billers.map((b) => ({
            id: Sec.sanitizeText(b.id, 40),
            name: Sec.sanitizeText(b.name, 60),
            sub: Sec.sanitizeText(b.sub, 80),
            dueCentavos: toCents(b.dueCentavos, b.due),
            autopay: Boolean(b.autopay),
            paidCount: Math.max(0, Math.trunc(Number(b.paidCount) || 0)),
            category: Sec.sanitizeText(b.category || 'Utilities', 40)
        })) : [];

        const contacts = Array.isArray(u.contacts) ? u.contacts.map((c) => ({
            name: Sec.sanitizeText(c.name, 60),
            mobile: Sec.sanitizeText(c.mobile || '', 24),
            handle: Sec.sanitizeText(c.handle || '', 60),
            lastSentCentavos: toCents(c.lastSentCentavos, c.lastSent)
        })) : [];

        const disputes = Array.isArray(u.disputes) ? u.disputes.map((d) => ({
            id: Sec.sanitizeText(d.id, 60),
            caseCode: Sec.sanitizeText(d.caseCode || '', 24),
            txId: Sec.sanitizeText(d.txId || '', 80),
            txReference: Sec.sanitizeText(d.txReference || '', 40),
            title: Sec.sanitizeText(d.title, 100),
            sub: Sec.sanitizeText(d.sub, 120),
            status: Sec.sanitizeText(d.status || 'Under review', 40),
            amountCentavos: toCents(d.amountCentavos, d.amount)
        })) : [];

        // Immutable ledger entries: migrate floats to centavos & preserve historical immutability
        const transactions = Array.isArray(u.transactions) ? u.transactions.map((t, idx, arr) => {
            const amountCentavos = toCents(t.amountCentavos, t.amount);
            const feeCentavos = toCents(t.feeCentavos, t.fee || 0);
            const principalCentavos = t.principalCentavos !== undefined
                ? Money.ensureCentavos(t.principalCentavos)
                : Math.max(0, amountCentavos - feeCentavos);
            return {
                id: Sec.sanitizeText(t.id, 80),
                seq: Number.isFinite(Number(t.seq)) ? Math.trunc(Number(t.seq)) : (arr.length - idx),
                entryType: t.entryType || (t.direction === 'in' ? 'CREDIT' : 'DEBIT'),
                reversesRef: t.reversesRef ? Sec.sanitizeText(t.reversesRef, 40) : '',
                title: Sec.sanitizeText(t.title, 100),
                subtitle: Sec.sanitizeText(t.subtitle, 120),
                amountCentavos,
                principalCentavos,
                feeCentavos,
                direction: t.direction === 'in' ? 'in' : 'out',
                statusLabel: Sec.sanitizeText(t.statusLabel || (t.direction === 'in' ? 'Received' : 'Completed'), 40),
                dateFull: Sec.sanitizeText(t.dateFull, 60),
                monthLabel: Sec.sanitizeText(t.monthLabel, 30),
                reference: Sec.sanitizeText(t.reference, 40),
                method: Sec.sanitizeText(t.method, 60),
                category: Sec.sanitizeText(t.category || 'Transfers', 40),
                note: Sec.sanitizeNote(t.note || ''),
                balanceAfterCentavos: t.balanceAfterCentavos !== undefined ? Money.ensureCentavos(t.balanceAfterCentavos) : null,
                immutable: true
            };
        }) : [];

        // Reconcile any legacy dispute references from mutated transactions into disputes array
        if (Array.isArray(u.transactions)) {
            u.transactions.forEach((legacyTx) => {
                if (legacyTx && legacyTx.disputed && legacyTx.disputeCase) {
                    const match = disputes.find((d) => d.caseCode === legacyTx.disputeCase);
                    if (match && !match.txId) {
                        match.txId = legacyTx.id;
                        match.txReference = legacyTx.reference;
                    }
                }
            });
        }

        const vCard = u.cards && u.cards.virtual ? u.cards.virtual : {};
        const pCard = u.cards && u.cards.physical ? u.cards.physical : {};

        u.schemaVersion = SCHEMA_VERSION;
        u.middleName = Sec.sanitizeText(u.middleName || '', 50);
        u.dateOfBirth = Sec.sanitizeText(u.dateOfBirth || '', 20);
        u.age = Number.isFinite(Number(u.age)) ? Math.max(18, Math.trunc(Number(u.age))) : 21;
        u.cloudUid = Sec.sanitizeText(u.cloudUid || u.id || '', 80);
        u.ebulsaCardNumber = Sec.sanitizeText(
            u.ebulsaCardNumber || (pCard.fullNumber ? String(pCard.fullNumber).replace(/\s+/g, '') : '5380000000000000'),
            24
        );
        u.annualSpend = Math.max(0, Number(u.annualSpend) || 0);
        u.loyaltyTier = u.loyaltyTier || (u.annualSpend >= 75000 ? 'Volt' : (u.annualSpend >= 25000 ? 'Plus' : 'Starter'));
        u.availablePoints = Math.max(0, Math.floor(Number(u.availablePoints) || 0));
        u.pendingPoints = Math.max(0, Math.floor(Number(u.pendingPoints) || 0));
        u.kycVerified = Boolean(u.kycVerified);
        u.kycIdType = Sec.sanitizeText(u.kycIdType || '', 60);
        u.kycIdNumber = Sec.sanitizeText(u.kycIdNumber || '', 40);
        u.kycVerifiedAt = u.kycVerifiedAt || null;
        u.biometricCredentialId = Sec.sanitizeText(u.biometricCredentialId || '', 240);
        u.biometricEnabled = Boolean(u.biometricEnabled);
        u.biometricModality = Sec.sanitizeText(u.biometricModality || '', 60);
        u.orders = Array.isArray(u.orders) ? u.orders : [];

        u.mainPocketCentavos = toCents(u.mainPocketCentavos, u.mainPocket);
        u.savePocketCentavos = Money.sumCentavos(stashes, (s) => s.savedCentavos);
        u.upcomingBillsCentavos = Money.sumCentavos(billers, (b) => b.dueCentavos);
        u.totalInCentavos = toCents(u.totalInCentavos, u.totalIn);
        u.totalOutCentavos = toCents(u.totalOutCentavos, u.totalOut);

        u.stashes = stashes;
        u.billers = billers;
        u.contacts = contacts;
        u.disputes = disputes;
        u.transactions = transactions;

        u.cards = {
            activeCard: u.cards && u.cards.activeCard === 'virtual' ? 'virtual' : 'physical',
            virtual: {
                last4: vCard.last4 || '0000',
                fullNumber: vCard.fullNumber || '4921  0000  0000  0000',
                expiry: vCard.expiry || '09/29',
                cvv: vCard.cvv || '000',
                frozen: Boolean(vCard.frozen),
                dynamicCvv: vCard.dynamicCvv !== false,
                limitCentavos: toCents(vCard.limitCentavos, vCard.limit),
                maxLimitCentavos: toCents(vCard.maxLimitCentavos, vCard.maxLimit || 100000)
            },
            physical: {
                last4: pCard.last4 || '0000',
                fullNumber: pCard.fullNumber || '5380  0000  0000  0000',
                expiry: pCard.expiry || '11/29',
                cvv: pCard.cvv || '000',
                frozen: Boolean(pCard.frozen),
                atmEnabled: pCard.atmEnabled !== false,
                tapNoPin: Boolean(pCard.tapNoPin),
                limitCentavos: toCents(pCard.limitCentavos, pCard.limit),
                maxLimitCentavos: toCents(pCard.maxLimitCentavos, pCard.maxLimit || 50000)
            }
        };

        u.security = {
            passkeys: u.security ? u.security.passkeys !== false : true,
            singleDevice: u.security ? u.security.singleDevice !== false : true,
            velocityShield: u.security ? u.security.velocityShield !== false : true,
            dailyCapCentavos: toCents(u.security && u.security.dailyCapCentavos, u.security && u.security.dailyCap)
        };

        // Remove legacy float-only duplicate keys on disk so centavos are the single source of truth
        delete u.mainPocket;
        delete u.savePocket;
        delete u.upcomingBills;
        delete u.totalIn;
        delete u.totalOut;

        return u;
    }

    function loadAccounts() {
        try {
            const raw = localStorage.getItem(ACCOUNTS_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(parsed)) return [];
            let needsSave = false;
            const migrated = parsed.map((acct) => {
                if (!acct || acct.schemaVersion !== SCHEMA_VERSION) {
                    needsSave = true;
                    return migrateUserRecord(acct);
                }
                return acct;
            });
            if (needsSave) {
                saveAccounts(migrated);
            }
            return migrated;
        } catch (_) {
            return [];
        }
    }

    function saveAccounts(accounts) {
        try {
            localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
            return true;
        } catch (_) {
            return false;
        }
    }

    function getActiveSessionId() {
        try {
            return localStorage.getItem(SESSION_KEY) || '';
        } catch (_) {
            return '';
        }
    }

    function setActiveSessionId(userId) {
        try {
            localStorage.setItem(SESSION_KEY, String(userId || ''));
        } catch (_) { /* ignore */ }
    }

    function clearSession() {
        try {
            localStorage.removeItem(SESSION_KEY);
        } catch (_) { /* ignore */ }
    }

    function subscribeCrossTab(callback) {
        window.addEventListener('storage', (e) => {
            if (e.key === ACCOUNTS_KEY || e.key === SESSION_KEY) {
                callback();
            }
        });
    }

    global.EBulsaStorage = Object.freeze({
        ACCOUNTS_KEY,
        SESSION_KEY,
        SCHEMA_VERSION,
        migrateUserRecord,
        loadAccounts,
        saveAccounts,
        getActiveSessionId,
        setActiveSessionId,
        clearSession,
        subscribeCrossTab
    });
})(window);
