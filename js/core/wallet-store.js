/*!
 * E-Bulsa — Domain Facade & Immutable Ledger Service (js/core/wallet-store.js)
 * • Composes modular EBulsaMoney (integer centavos), EBulsaSecurity (PBKDF2 + sanitization),
 *   EBulsaStorage (persistence + migration), and EBulsaValidators (business rules)
 * • Treats all completed transactions as immutable ledger entries; reversals append separate REVERSAL records
 */
(function (global) {
    'use strict';

    const Money = global.EBulsaMoney;
    const Sec = global.EBulsaSecurity;
    const Storage = global.EBulsaStorage;
    const Validators = global.EBulsaValidators;

    const PIN_MAX_ATTEMPTS = 5;
    const PIN_LOCKOUT_MS = 30000;
    let pinFailCount = 0;
    let pinLockedUntil = 0;

    function randomDigits(len) {
        const bytes = new Uint8Array(len);
        if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
            global.crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        let out = '';
        for (let i = 0; i < len; i++) out += String(bytes[i] % 10);
        return out;
    }

    function randomHex(len) {
        const chars = '0123456789abcdef';
        const bytes = new Uint8Array(len);
        if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
            global.crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        let out = '';
        for (let i = 0; i < len; i++) out += chars[bytes[i] % 16];
        return out;
    }

    function formatNowStamp() {
        const now = new Date();
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const mon = months[now.getMonth()];
        const day = String(now.getDate()).padStart(2, '0');
        const year = now.getFullYear();
        let hr = now.getHours();
        const ampm = hr >= 12 ? 'PM' : 'AM';
        hr = hr % 12 || 12;
        const min = String(now.getMinutes()).padStart(2, '0');
        const ymd = `${year}${String(now.getMonth() + 1).padStart(2, '0')}${day}`;
        return {
            shortDate: `${mon} ${day}`,
            fullDate: `${mon} ${day}, ${year} \u00B7 ${hr}:${min} ${ampm}`,
            monthLabel: `${mon} ${year}`,
            iso: now.toISOString(),
            refCode: `EB-${ymd}-${randomDigits(4)}`
        };
    }

    function computeInitials(firstName, lastName) {
        const f = String(firstName || '').trim().charAt(0).toUpperCase();
        const l = String(lastName || '').trim().charAt(0).toUpperCase();
        return (f + l) || f || 'EB';
    }

    function emitChange() {
        window.dispatchEvent(new CustomEvent('ebulsa:statechange'));
    }

    function createFreshZeroWallet({ firstName, lastName, mobile, email, passwordHash, pinHash }) {
        const cleanFirst = Sec.sanitizeText(firstName || 'E-Bulsa', 50);
        const cleanLast = Sec.sanitizeText(lastName || '', 50);
        const fullName = `${cleanFirst} ${cleanLast}`.trim();
        const slug = cleanFirst.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';
        const normMobile = Sec.normalizePHMobile(mobile);
        const vLast4 = randomDigits(4);
        const pLast4 = randomDigits(4);

        return {
            schemaVersion: Storage.SCHEMA_VERSION,
            id: 'usr_' + Date.now() + '_' + randomHex(4),
            firstName: cleanFirst,
            lastName: cleanLast,
            fullName,
            cardholderName: fullName.toUpperCase(),
            initials: computeInitials(cleanFirst, cleanLast),
            mobile: normMobile,
            email: Sec.sanitizeEmail(email),
            handle: `@${slug}.ebulsa`,
            handleSlug: slug,
            passwordHash,
            pinHash,
            pocketId: 'EB' + randomHex(17),
            otcCode: `${randomDigits(4)} \u00B7 ${randomDigits(4)} \u00B7 ${randomDigits(4)}`,
            createdAt: Date.now(),

            // Exact integer centavos (1 PHP = 100 centavos)
            mainPocketCentavos: 0,
            savePocketCentavos: 0,
            upcomingBillsCentavos: 0,
            totalInCentavos: 0,
            totalOutCentavos: 0,

            transactions: [],
            notifications: [],
            disputes: [],

            stashes: [
                { id: 'siargao', name: 'Siargao Trip', savedCentavos: 0, goalCentavos: 0, accent: 'yellow' },
                { id: 'emergency', name: 'Emergency Fund', savedCentavos: 0, goalCentavos: 0, accent: 'cyan' },
                { id: 'workstation', name: 'Workstation', savedCentavos: 0, goalCentavos: 0, accent: 'magenta' }
            ],

            billers: [
                { id: 'meralco', name: 'Meralco', sub: 'CAN \u2022\u20226041', dueCentavos: 0, autopay: false, paidCount: 0, category: 'Utilities' },
                { id: 'converge', name: 'Converge Fiber', sub: 'Acct \u2022\u20221192', dueCentavos: 0, autopay: false, paidCount: 0, category: 'Utilities' },
                { id: 'globe', name: 'Globe 5G Load', sub: normMobile ? Sec.formatPHMobileDisplay(normMobile) : 'Mobile Prepaid', dueCentavos: 0, autopay: false, paidCount: 0, category: 'Subscriptions' },
                { id: 'maynilad', name: 'Maynilad Water', sub: 'Acct \u2022\u20228320', dueCentavos: 0, autopay: false, paidCount: 0, category: 'Utilities' }
            ],

            contacts: [
                { name: 'Maya Rivera', mobile: '0917 890 4421', handle: '@maya.ebulsa', lastSentCentavos: 0 },
                { name: 'Jordan Lee', mobile: '0918 412 9083', handle: '@jordan.ebulsa', lastSentCentavos: 0 },
                { name: 'Sam Kim', mobile: '0995 304 1172', handle: '@sam.ebulsa', lastSentCentavos: 0 }
            ],

            cards: {
                activeCard: 'physical',
                virtual: {
                    last4: vLast4,
                    fullNumber: `4921  ${randomDigits(4)}  ${randomDigits(4)}  ${vLast4}`,
                    expiry: '09/29',
                    cvv: randomDigits(3),
                    frozen: false,
                    dynamicCvv: true,
                    limitCentavos: 0,
                    maxLimitCentavos: 10000000
                },
                physical: {
                    last4: pLast4,
                    fullNumber: `5380  ${randomDigits(4)}  ${randomDigits(4)}  ${pLast4}`,
                    expiry: '11/29',
                    cvv: randomDigits(3),
                    frozen: false,
                    atmEnabled: true,
                    tapNoPin: false,
                    limitCentavos: 0,
                    maxLimitCentavos: 5000000
                }
            },

            linkedCards: {
                activeProvider: 'gcash',
                gcash: null,
                gotyme: null,
                maribank: null,
                grabpay: null
            },

            security: {
                passkeys: true,
                singleDevice: true,
                velocityShield: true,
                dailyCapCentavos: 0
            }
        };
    }

    function getActiveUser() {
        const sid = Storage.getActiveSessionId();
        if (!sid) return null;
        const accounts = Storage.loadAccounts();
        return accounts.find((a) => a.id === sid) || null;
    }

    function mutateActiveUser(mutator) {
        const sid = Storage.getActiveSessionId();
        if (!sid) return { ok: false, error: 'Please log in to your E-Bulsa account.' };
        const accounts = Storage.loadAccounts();
        const idx = accounts.findIndex((a) => a.id === sid);
        if (idx === -1) return { ok: false, error: 'Account session expired. Please log in again.' };

        const user = accounts[idx];
        const res = mutator(user);
        if (res && res.ok === false) {
            return res;
        }

        // Recompute derived totals strictly in integer centavos
        user.savePocketCentavos = Money.sumCentavos(user.stashes, (s) => s.savedCentavos);
        user.upcomingBillsCentavos = Money.sumCentavos(user.billers, (b) => b.dueCentavos);
        accounts[idx] = user;
        Storage.saveAccounts(accounts);
        emitChange();
        return Object.assign({ ok: true, user }, res || {});
    }

    /* ==================== AUTHENTICATION & SALTED CREDENTIAL HASHING ==================== */
    function findAccountByIdentifier(rawId) {
        const clean = Sec.sanitizeText(rawId, 120);
        if (!clean) return null;
        const lower = clean.toLowerCase();
        const normMob = Sec.normalizePHMobile(clean);
        return Storage.loadAccounts().find((a) =>
            (a.email && a.email.toLowerCase() === lower) ||
            (normMob.length === 11 && a.mobile === normMob) ||
            (a.mobile && a.mobile === clean.replace(/\s+/g, '')) ||
            (a.handle && a.handle.toLowerCase() === lower)
        ) || null;
    }

    async function registerAccount(payload) {
        const check = Validators.validateRegistration(payload);
        if (!check.ok) return check;
        const { firstName, lastName, email, mobile, password, pin } = check.data;

        const accounts = Storage.loadAccounts();
        if (accounts.some((a) => a.email && a.email.toLowerCase() === email)) {
            return { ok: false, error: 'An account with this email already exists. Please log in.' };
        }
        if (mobile && accounts.some((a) => a.mobile === mobile)) {
            return { ok: false, error: 'This mobile number is already registered. Please log in.' };
        }

        const [passwordHash, pinHash] = await Promise.all([
            Sec.hashSecret(password),
            Sec.hashSecret(pin)
        ]);

        const newUser = createFreshZeroWallet({
            firstName,
            lastName,
            mobile,
            email,
            passwordHash,
            pinHash
        });

        pushAlert(
            newUser,
            `Welcome to E-Bulsa, ${firstName}`,
            `Wallet ${newUser.walletId} ready \u00B7 Cash In or link a partner card`,
            { category: 'info', route: 'home' }
        );

        accounts.push(newUser);
        Storage.saveAccounts(accounts);
        Storage.setActiveSessionId(newUser.id);
        try {
            localStorage.removeItem('ebulsa_session_locked');
            localStorage.setItem('ebulsa_last_active_at', String(Date.now()));
        } catch (_) { /* ignore */ }
        emitChange();
        return { ok: true, user: newUser };
    }

    async function loginAccount(identifier, password, pin) {
        const check = Validators.validateLogin(identifier, password, pin);
        if (!check.ok) return check;

        const now = Date.now();
        if (pinLockedUntil > now) {
            const waitSec = Math.ceil((pinLockedUntil - now) / 1000);
            return { ok: false, error: `Too many incorrect PIN attempts. Try again in ${waitSec}s.` };
        }

        const accounts = Storage.loadAccounts();
        const userIdx = accounts.findIndex((a) => {
            const clean = check.data.identifier;
            const lower = clean.toLowerCase();
            const normMob = Sec.normalizePHMobile(clean);
            return (
                (a.email && a.email.toLowerCase() === lower) ||
                (normMob.length === 11 && a.mobile === normMob) ||
                (a.mobile && a.mobile === clean.replace(/\s+/g, '')) ||
                (a.handle && a.handle.toLowerCase() === lower)
            );
        });

        if (userIdx === -1) {
            return { ok: false, error: 'Account not found. Please check your details or sign up.' };
        }

        const user = accounts[userIdx];
        let matched = false;

        if (user.passwordHash && user.passwordHash.hash) {
            matched = await Sec.verifySecret(check.data.password, user.passwordHash);
        } else {
            // Transparent one-time upgrade for legacy accounts that stored plaintext password
            const legacySecret = String(user.password ?? user.mpin ?? '');
            if (legacySecret && legacySecret === check.data.password) {
                matched = true;
                user.passwordHash = await Sec.hashSecret(check.data.password);
                delete user.password;
                delete user.mpin;
                accounts[userIdx] = user;
                Storage.saveAccounts(accounts);
            }
        }

        if (!matched) {
            return { ok: false, error: 'Incorrect password. Please try again.' };
        }

        // Verify 4–6 digit Transaction PIN before granting session access
        if (user.pinHash && user.pinHash.hash) {
            const pinOk = await Sec.verifySecret(check.data.pin, user.pinHash);
            if (!pinOk) {
                pinFailCount += 1;
                if (pinFailCount >= PIN_MAX_ATTEMPTS) {
                    pinLockedUntil = Date.now() + PIN_LOCKOUT_MS;
                    pinFailCount = 0;
                    return { ok: false, error: 'Too many incorrect PIN attempts. Locked for 30 seconds.' };
                }
                const remaining = PIN_MAX_ATTEMPTS - pinFailCount;
                return { ok: false, error: `Incorrect Transaction PIN (${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left).` };
            }
        } else {
            // Seamlessly initialize PIN hash for older accounts without a saved PIN
            user.pinHash = await Sec.hashSecret(check.data.pin);
            accounts[userIdx] = user;
            Storage.saveAccounts(accounts);
        }

        pinFailCount = 0;
        pinLockedUntil = 0;
        Storage.setActiveSessionId(user.id);
        try {
            localStorage.removeItem('ebulsa_session_locked');
            localStorage.setItem('ebulsa_last_active_at', String(Date.now()));
        } catch (_) { /* ignore */ }
        emitChange();
        return { ok: true, user };
    }

    async function resetPassword(identifier, newPassword) {
        const check = Validators.validatePasswordReset(identifier, newPassword);
        if (!check.ok) return check;

        const target = findAccountByIdentifier(check.data.identifier);
        if (!target) {
            return { ok: false, error: 'No account found with that email or mobile number.' };
        }

        const accounts = Storage.loadAccounts();
        const idx = accounts.findIndex((a) => a.id === target.id);
        if (idx === -1) return { ok: false, error: 'Account not found.' };

        accounts[idx].passwordHash = await Sec.hashSecret(check.data.newPassword);
        delete accounts[idx].password;
        delete accounts[idx].mpin;
        Storage.saveAccounts(accounts);
        Storage.setActiveSessionId(accounts[idx].id);
        emitChange();
        return { ok: true, user: accounts[idx] };
    }

    function hasTransactionPin() {
        const user = getActiveUser();
        return Boolean(user && user.pinHash && user.pinHash.hash);
    }

    async function setTransactionPin(newPin, currentPin) {
        const cleanNew = String(newPin ?? '').trim();
        if (!Sec.isValidPin(cleanNew)) {
            return { ok: false, error: 'Transaction PIN must be 4 to 6 numeric digits.' };
        }

        const sid = Storage.getActiveSessionId();
        if (!sid) return { ok: false, error: 'Please log in to your E-Bulsa account.' };
        const accounts = Storage.loadAccounts();
        const idx = accounts.findIndex((a) => a.id === sid);
        if (idx === -1) return { ok: false, error: 'Account session expired.' };

        const user = accounts[idx];
        if (user.pinHash && user.pinHash.hash) {
            const okCurrent = await Sec.verifySecret(String(currentPin ?? '').trim(), user.pinHash);
            if (!okCurrent) {
                return { ok: false, error: 'Current Transaction PIN is incorrect.' };
            }
        }

        user.pinHash = await Sec.hashSecret(cleanNew);
        const stamp = formatNowStamp();
        pushAlert(user, 'Transaction PIN updated', `Security check passed \u00B7 ${stamp.shortDate}`, { category: 'security', route: 'account' });
        accounts[idx] = user;
        Storage.saveAccounts(accounts);
        pinFailCount = 0;
        pinLockedUntil = 0;
        emitChange();
        return { ok: true };
    }

    async function verifyTransactionPin(pin) {
        const now = Date.now();
        if (pinLockedUntil > now) {
            const waitSec = Math.ceil((pinLockedUntil - now) / 1000);
            return { ok: false, error: `Too many incorrect PIN attempts. Try again in ${waitSec}s.` };
        }

        const cleanPin = String(pin ?? '').trim();
        if (!Sec.isValidPin(cleanPin)) {
            return { ok: false, error: 'Enter a valid 4- to 6-digit numeric Transaction PIN.' };
        }

        const user = getActiveUser();
        if (!user) return { ok: false, error: 'Please log in to continue.' };
        if (!user.pinHash || !user.pinHash.hash) {
            return { ok: false, needsSetup: true, error: 'Set up your 4- to 6-digit Transaction PIN first.' };
        }

        const valid = await Sec.verifySecret(cleanPin, user.pinHash);
        if (!valid) {
            pinFailCount += 1;
            if (pinFailCount >= PIN_MAX_ATTEMPTS) {
                pinLockedUntil = Date.now() + PIN_LOCKOUT_MS;
                pinFailCount = 0;
                return { ok: false, error: 'Too many incorrect PIN attempts. Locked for 30 seconds.' };
            }
            const remaining = PIN_MAX_ATTEMPTS - pinFailCount;
            return { ok: false, error: `Incorrect Transaction PIN (${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left).` };
        }

        pinFailCount = 0;
        pinLockedUntil = 0;
        return { ok: true };
    }

    function logout() {
        Storage.clearSession();
        try {
            localStorage.removeItem('ebulsa_session_locked');
            localStorage.removeItem('ebulsa_last_active_at');
        } catch (_) { /* ignore */ }
        emitChange();
    }

    async function terminateAccount(pin, opts) {
        const user = getActiveUser();
        if (!user) return { ok: false, error: 'Please log in to continue.' };

        if (user.pinHash && user.pinHash.hash) {
            const check = await verifyTransactionPin(pin);
            if (!check.ok) return check;
        }

        const deleteAll = Boolean(opts && opts.deleteAll);
        if (deleteAll) {
            Storage.saveAccounts([]);
        } else {
            const remaining = Storage.loadAccounts().filter((a) => a.id !== user.id);
            Storage.saveAccounts(remaining);
        }

        Storage.clearSession();
        try {
            localStorage.removeItem('ebulsa_session_locked');
            localStorage.removeItem('ebulsa_last_active_at');
            localStorage.removeItem('ebulsa_remember_id');
            localStorage.removeItem('ebulsa_masked_scopes');
            localStorage.removeItem('ebulsa_active_card');
            sessionStorage.removeItem('ebulsa_welcome_handoff_v1');
        } catch (_) { /* ignore */ }

        emitChange();
        return { ok: true, deletedAll: deleteAll };
    }

    /* ==================== IMMUTABLE AUDIT LEDGER & ALERTS ==================== */
    function inferAlertMeta(title, sub) {
        const text = `${title || ''} ${sub || ''}`.toLowerCase();
        if (/^\+|cashed in|reversed|received|saved|moved .*main pocket/.test(text)) {
            return { category: 'in', route: 'activity' };
        }
        if (/^-|withdrawn|sent |paid |dispute/.test(text)) {
            return { category: 'out', route: 'activity' };
        }
        if (/card|gcash|gotyme|maribank|grabpay|linked|unlinked|frozen|unfrozen/.test(text)) {
            return { category: 'card', route: 'cards' };
        }
        if (/pin|profile|support|security|password|login/.test(text)) {
            return { category: 'security', route: 'account' };
        }
        return { category: 'info', route: 'activity' };
    }

    function pushAlert(user, title, sub, opts) {
        user.notifications = user.notifications || [];
        const inferred = inferAlertMeta(title, sub);
        user.notifications.unshift({
            id: 'ntf_' + Date.now() + '_' + randomHex(3),
            title: Sec.sanitizeText(title, 90),
            sub: Sec.sanitizeText(sub, 110),
            category: (opts && opts.category) || inferred.category,
            route: (opts && opts.route) || inferred.route,
            createdAt: Date.now(),
            unread: true
        });
        if (user.notifications.length > 20) {
            user.notifications.length = 20;
        }
    }

    function appendLedgerEntry(user, tx) {
        const stamp = formatNowStamp();
        user.transactions = user.transactions || [];
        const nextSeq = user.transactions.length
            ? (Math.max(...user.transactions.map((t) => Number(t.seq) || 0)) + 1)
            : 1;

        const amountCentavos = Money.ensureCentavos(tx.amountCentavos);
        const feeCentavos = Money.ensureCentavos(tx.feeCentavos || 0);
        const principalCentavos = tx.principalCentavos !== undefined
            ? Money.ensureCentavos(tx.principalCentavos)
            : Math.max(0, Money.sub(amountCentavos, feeCentavos));

        const entry = Object.freeze({
            id: 'tx_' + Date.now() + '_' + randomHex(4),
            seq: nextSeq,
            entryType: tx.entryType || (tx.direction === 'in' ? 'CREDIT' : 'DEBIT'),
            reversesRef: tx.reversesRef ? Sec.sanitizeText(tx.reversesRef, 40) : '',
            title: Sec.sanitizeText(tx.title, 100),
            subtitle: `${stamp.shortDate} \u00B7 ${Sec.sanitizeText(tx.method, 60)}`,
            amountCentavos,
            principalCentavos,
            feeCentavos,
            direction: tx.direction === 'in' ? 'in' : 'out',
            statusLabel: Sec.sanitizeText(tx.statusLabel || (tx.direction === 'in' ? 'Received' : 'Completed'), 40),
            dateFull: stamp.fullDate,
            monthLabel: stamp.monthLabel,
            createdAtIso: stamp.iso,
            reference: stamp.refCode,
            method: Sec.sanitizeText(tx.method, 60),
            category: Sec.sanitizeText(tx.category || 'Transfers', 40),
            note: Sec.sanitizeNote(tx.note || ''),
            balanceAfterCentavos: Money.ensureCentavos(user.mainPocketCentavos),
            immutable: true
        });

        user.transactions.unshift(entry);
        return entry;
    }

    function getTransactionAuditMeta(user, tx) {
        if (!user || !tx) {
            return { disputed: false, disputeCase: '', reversed: false, reversalRef: '' };
        }
        const dispute = (user.disputes || []).find((d) => d.txId === tx.id || d.txReference === tx.reference);
        const reversal = (user.transactions || []).find((t) => t.entryType === 'REVERSAL' && t.reversesRef === tx.reference);
        return {
            disputed: Boolean(dispute),
            disputeCase: dispute ? dispute.caseCode : '',
            disputeStatus: dispute ? dispute.status : '',
            reversed: Boolean(reversal),
            reversalRef: reversal ? reversal.reference : ''
        };
    }

    /* ==================== CONNECTED WALLET TRANSACTIONS (EXACT CENTAVOS) ==================== */
    function cashIn({ bankName, amountCentavos, amount }) {
        const cents = amountCentavos !== undefined ? Money.ensureCentavos(amountCentavos) : Money.toCentavos(amount);
        const check = Validators.validateCashIn(cents);
        if (!check.ok) return check;

        const cleanBank = Sec.sanitizeText(bankName || 'Linked Bank Cash In', 60);

        return mutateActiveUser((user) => {
            user.mainPocketCentavos = Money.add(user.mainPocketCentavos, check.amountCentavos);
            user.totalInCentavos = Money.add(user.totalInCentavos, check.amountCentavos);
            const stamp = formatNowStamp();
            const tx = appendLedgerEntry(user, {
                entryType: 'CREDIT',
                title: cleanBank,
                amountCentavos: check.amountCentavos,
                principalCentavos: check.amountCentavos,
                feeCentavos: 0,
                direction: 'in',
                statusLabel: 'Cash In Completed',
                method: 'InstaPay \u00B7 Cash In',
                category: 'Cash In',
                note: 'Main Pocket top-up'
            });
            pushAlert(user, `+${Money.formatCentavos(check.amountCentavos)} cashed in`, `${cleanBank} \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function withdrawToBank({ bankName, amountCentavos, amount }) {
        const cents = amountCentavos !== undefined ? Money.ensureCentavos(amountCentavos) : Money.toCentavos(amount);
        const cleanBank = Sec.sanitizeText(bankName || 'Linked Bank', 60);

        return mutateActiveUser((user) => {
            const check = Validators.validateWithdrawal(user, cents);
            if (!check.ok) return check;

            user.mainPocketCentavos = Money.sub(user.mainPocketCentavos, check.totalCentavos);
            user.totalOutCentavos = Money.add(user.totalOutCentavos, check.totalCentavos);
            const stamp = formatNowStamp();
            const tx = appendLedgerEntry(user, {
                entryType: 'DEBIT',
                title: `${cleanBank} Withdrawal`,
                amountCentavos: check.totalCentavos,
                principalCentavos: check.amountCentavos,
                feeCentavos: check.feeCentavos,
                direction: 'out',
                statusLabel: 'Transferred Out',
                method: 'InstaPay \u00B7 Withdraw',
                category: 'Transfers',
                note: 'Cash out to linked bank'
            });
            pushAlert(user, `-${Money.formatCentavos(check.totalCentavos)} withdrawn`, `${cleanBank} \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function sendMoney({ recipient, amountCentavos, amount, rail, note }) {
        const cents = amountCentavos !== undefined ? Money.ensureCentavos(amountCentavos) : Money.toCentavos(amount);

        return mutateActiveUser((user) => {
            const check = Validators.validateTransfer(user, { recipient, amountCentavos: cents, rail, note });
            if (!check.ok) return check;

            const d = check.data;
            user.mainPocketCentavos = Money.sub(user.mainPocketCentavos, d.totalCentavos);
            user.totalOutCentavos = Money.add(user.totalOutCentavos, d.totalCentavos);

            user.contacts = user.contacts || [];
            const match = user.contacts.find((c) =>
                d.recipient.toLowerCase().includes(c.handle.toLowerCase()) ||
                (c.mobile && d.recipient.replace(/\s/g, '').includes(c.mobile.replace(/\s/g, ''))) ||
                c.name.toLowerCase() === d.recipient.toLowerCase()
            );
            let displayRecipient = d.recipient;
            if (match) {
                match.lastSentCentavos = d.amountCentavos;
                displayRecipient = match.name;
            } else {
                const shortName = Sec.sanitizeText(d.recipient.split('\u00B7')[0], 60);
                user.contacts.unshift({
                    name: shortName,
                    mobile: /^(\+?63|09)/.test(shortName) ? shortName : '',
                    handle: shortName.startsWith('@') ? shortName : `@${shortName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'contact'}.ebulsa`,
                    lastSentCentavos: d.amountCentavos
                });
                if (user.contacts.length > 5) user.contacts.length = 5;
            }

            const stamp = formatNowStamp();
            const tx = appendLedgerEntry(user, {
                entryType: 'DEBIT',
                title: displayRecipient,
                amountCentavos: d.totalCentavos,
                principalCentavos: d.amountCentavos,
                feeCentavos: d.feeCentavos,
                direction: 'out',
                statusLabel: 'Sent',
                method: d.railLabel,
                category: d.note && /dinner|food|cafe|coffee|lunch|bistro/i.test(d.note) ? 'Dining' :
                          (d.note && /grab|ride|trip|gas|beep|flight/i.test(d.note) ? 'Travel' : 'Transfers'),
                note: d.note || `Sent via ${d.railLabel}`
            });
            pushAlert(user, `Sent ${Money.formatCentavos(d.totalCentavos)}`, `${displayRecipient} \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function payBiller({ billerId, amountCentavos, amount }) {
        const cents = amountCentavos !== undefined ? Money.ensureCentavos(amountCentavos) : Money.toCentavos(amount);

        return mutateActiveUser((user) => {
            const check = Validators.validateBillPayment(user, cents);
            if (!check.ok) return check;

            const biller = (user.billers || []).find((b) => b.id === billerId);
            const name = biller ? biller.name : 'Biller Payment';
            const cat = biller ? biller.category : 'Utilities';

            user.mainPocketCentavos = Money.sub(user.mainPocketCentavos, check.totalCentavos);
            user.totalOutCentavos = Money.add(user.totalOutCentavos, check.totalCentavos);
            if (biller) {
                biller.dueCentavos = Money.clampNonNegative(Money.sub(biller.dueCentavos, check.amountCentavos));
                biller.paidCount = (biller.paidCount || 0) + 1;
            }

            const stamp = formatNowStamp();
            const tx = appendLedgerEntry(user, {
                entryType: 'DEBIT',
                title: name,
                amountCentavos: check.totalCentavos,
                principalCentavos: check.amountCentavos,
                feeCentavos: 0,
                direction: 'out',
                statusLabel: 'Bill Paid',
                method: `E-Bulsa Card \u2022\u2022${user.cards?.physical?.last4 || '0000'}`,
                category: cat,
                note: biller ? biller.sub : 'QR Ph Biller'
            });
            pushAlert(user, `Paid ${Money.formatCentavos(check.totalCentavos)} to ${name}`, `Confirmed \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function transferStash({ stashId, amountCentavos, amount, direction, goalCentavos, goal }) {
        const cents = amountCentavos !== undefined ? Money.ensureCentavos(amountCentavos) : Money.toCentavos(amount);
        const goalCents = goalCentavos !== undefined
            ? Money.ensureCentavos(goalCentavos)
            : (goal !== undefined ? Money.toCentavos(goal) : undefined);

        return mutateActiveUser((user) => {
            const check = Validators.validateStashTransfer(user, {
                stashId,
                amountCentavos: cents,
                direction,
                goalCentavos: goalCents
            });
            if (!check.ok) return check;

            const stash = check.stash;
            if (check.goalCentavos !== undefined && check.goalCentavos >= 0) {
                stash.goalCentavos = check.goalCentavos;
            }
            if (check.goalOnly) {
                return { stash };
            }

            const stamp = formatNowStamp();
            if (direction === 'toMain') {
                stash.savedCentavos = Money.sub(stash.savedCentavos, check.amountCentavos);
                user.mainPocketCentavos = Money.add(user.mainPocketCentavos, check.amountCentavos);
                appendLedgerEntry(user, {
                    entryType: 'CREDIT',
                    title: 'E-Bulsa Save \u2192 Main',
                    amountCentavos: check.amountCentavos,
                    principalCentavos: check.amountCentavos,
                    feeCentavos: 0,
                    direction: 'in',
                    statusLabel: 'Stash Withdrawal',
                    method: stash.name,
                    category: 'Savings',
                    note: `Moved from ${stash.name}`
                });
                pushAlert(user, `Moved ${Money.formatCentavos(check.amountCentavos)} to Main Pocket`, `${stash.name} \u00B7 ${stamp.shortDate}`);
            } else {
                user.mainPocketCentavos = Money.sub(user.mainPocketCentavos, check.amountCentavos);
                stash.savedCentavos = Money.add(stash.savedCentavos, check.amountCentavos);
                if (stash.goalCentavos < stash.savedCentavos) {
                    stash.goalCentavos = stash.savedCentavos;
                }
                appendLedgerEntry(user, {
                    entryType: 'DEBIT',
                    title: `Main \u2192 ${stash.name}`,
                    amountCentavos: check.amountCentavos,
                    principalCentavos: check.amountCentavos,
                    feeCentavos: 0,
                    direction: 'out',
                    statusLabel: 'Saved to Stash',
                    method: 'E-Bulsa Save (5.5% p.a.)',
                    category: 'Savings',
                    note: `Saved into ${stash.name}`
                });
                pushAlert(user, `Saved ${Money.formatCentavos(check.amountCentavos)}`, `${stash.name} \u00B7 ${stamp.shortDate}`);
            }
            return { stash };
        });
    }

    /**
     * Audit-safe Dispute Filing: NEVER mutates the original ledger transaction record.
     */
    function reportDispute(txId) {
        return mutateActiveUser((user) => {
            const tx = (user.transactions || []).find((t) => t.id === txId);
            if (!tx) return { ok: false, error: 'Transaction not found.' };

            const audit = getTransactionAuditMeta(user, tx);
            if (audit.reversed) {
                return { ok: false, error: `Transaction already reversed (${audit.reversalRef}).` };
            }
            if (audit.disputed) {
                return { ok: false, error: `Dispute ${audit.disputeCase} is already open for this transaction.` };
            }

            const caseCode = `#DSP-${randomDigits(4)}`;
            const stamp = formatNowStamp();
            user.disputes = user.disputes || [];
            user.disputes.unshift({
                id: 'dsp_' + Date.now() + '_' + randomHex(3),
                caseCode,
                txId: tx.id,
                txReference: tx.reference,
                title: `${caseCode} \u00B7 ${tx.title}`,
                sub: `${stamp.shortDate} \u00B7 Ref ${tx.reference}`,
                status: 'Under review',
                amountCentavos: Money.ensureCentavos(tx.amountCentavos)
            });
            pushAlert(user, `Dispute ${caseCode} opened`, `${tx.title} \u00B7 ${Money.formatCentavos(tx.amountCentavos)}`);
            return { caseCode };
        });
    }

    /**
     * Audit-safe Ledger Reversal: preserves the original immutable debit and appends a separate REVERSAL credit entry.
     */
    function reverseTransaction(txId, reason) {
        return mutateActiveUser((user) => {
            const tx = (user.transactions || []).find((t) => t.id === txId);
            if (!tx) return { ok: false, error: 'Original transaction not found.' };
            if (tx.direction !== 'out' || tx.category === 'Savings') {
                return { ok: false, error: 'Only completed outgoing payments or transfers can be reversed.' };
            }

            const audit = getTransactionAuditMeta(user, tx);
            if (audit.reversed) {
                return { ok: false, error: `Already reversed under ref ${audit.reversalRef}.` };
            }

            const refundCentavos = Money.ensureCentavos(tx.amountCentavos);
            user.mainPocketCentavos = Money.add(user.mainPocketCentavos, refundCentavos);
            user.totalInCentavos = Money.add(user.totalInCentavos, refundCentavos);

            const cleanReason = Sec.sanitizeNote(reason || `Reversal of ${tx.reference}`);
            const reversalTx = appendLedgerEntry(user, {
                entryType: 'REVERSAL',
                reversesRef: tx.reference,
                title: `Reversal \u00B7 ${tx.title}`,
                amountCentavos: refundCentavos,
                principalCentavos: refundCentavos,
                feeCentavos: 0,
                direction: 'in',
                statusLabel: 'Reversal Credit',
                method: `Ledger Reversal (${tx.reference})`,
                category: 'Reversal',
                note: cleanReason
            });

            // Mark matching dispute resolved (without altering original tx)
            const matchingDispute = (user.disputes || []).find((d) => d.txId === tx.id || d.txReference === tx.reference);
            if (matchingDispute) {
                matchingDispute.status = `Reversed (${reversalTx.reference})`;
            }

            const stamp = formatNowStamp();
            pushAlert(user, `+${Money.formatCentavos(refundCentavos)} reversed`, `Ref ${tx.reference} \u00B7 ${stamp.shortDate}`);
            return { tx: reversalTx };
        });
    }

    /* ==================== CARD, SECURITY & PREFERENCE MUTATORS ==================== */
    function updateCardSettings(cardType, patch) {
        return mutateActiveUser((user) => {
            if (cardType === 'activeCard') {
                user.cards.activeCard = patch === 'virtual' ? 'virtual' : 'physical';
                return {};
            }
            if (user.cards && user.cards[cardType]) {
                const prevFrozen = Boolean(user.cards[cardType].frozen);
                const safePatch = { ...patch };
                if (safePatch.limit !== undefined && safePatch.limitCentavos === undefined) {
                    safePatch.limitCentavos = Money.toCentavos(safePatch.limit);
                    delete safePatch.limit;
                }
                Object.assign(user.cards[cardType], safePatch);
                if (safePatch.frozen !== undefined && Boolean(safePatch.frozen) !== prevFrozen) {
                    const stamp = formatNowStamp();
                    const label = cardType === 'physical' ? 'E-Bulsa Physical Card' : 'E-Bulsa Card';
                    pushAlert(
                        user,
                        safePatch.frozen ? `${label} frozen` : `${label} unfrozen`,
                        `${safePatch.frozen ? 'ATM & POS paused' : 'Card active again'} \u00B7 ${stamp.shortDate}`,
                        { category: 'card', route: 'cards' }
                    );
                }
            }
            return {};
        });
    }

    function rotateVirtualCvv() {
        return mutateActiveUser((user) => {
            const nextCvv = randomDigits(3);
            user.cards.virtual.cvv = nextCvv;
            return { cvv: nextCvv };
        });
    }

    const VALID_LINKED_PROVIDERS = ['gcash', 'gotyme', 'maribank', 'grabpay'];
    const LINKED_PROVIDER_NAMES = {
        gcash: 'GCash Visa',
        gotyme: 'GoTyme Visa Debit',
        maribank: 'MariBank MariCard',
        grabpay: 'GrabPay Mastercard'
    };

    function ensureLinkedCardsContainer(user) {
        if (!user.linkedCards || typeof user.linkedCards !== 'object') {
            user.linkedCards = {
                activeProvider: 'gcash',
                gcash: null,
                gotyme: null,
                maribank: null,
                grabpay: null
            };
        }
        return user.linkedCards;
    }

    function saveLinkedCard(provider, payload) {
        const key = String(provider || '').toLowerCase();
        if (!VALID_LINKED_PROVIDERS.includes(key)) {
            return { ok: false, error: 'Unsupported card provider.' };
        }
        const rawDigits = String(payload && payload.cardNumber || '').replace(/\D/g, '');
        if (rawDigits.length !== 16) {
            return { ok: false, error: 'Please enter a valid 16-digit card number.' };
        }
        const holder = Sec.sanitizeText(payload && payload.cardholderName || '', 60).toUpperCase();
        if (holder.length < 2) {
            return { ok: false, error: 'Please enter the cardholder name.' };
        }
        const expClean = Sec.sanitizeText(payload && payload.expiry || '', 7);
        if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expClean)) {
            return { ok: false, error: 'Please enter expiry in MM/YY format (e.g. 12/28).' };
        }
        const cvvClean = String(payload && payload.cvv || '').replace(/\D/g, '');
        if (cvvClean.length !== 3) {
            return { ok: false, error: 'Please enter a 3-digit CVV.' };
        }
        const linkedMobile = Sec.sanitizeText(payload && payload.linkedAccount || '', 32);
        const limitCents = Money.ensureCentavos(payload && payload.limitCentavos !== undefined ? payload.limitCentavos : 5000000);
        const formattedPan = `${rawDigits.slice(0, 4)}  ${rawDigits.slice(4, 8)}  ${rawDigits.slice(8, 12)}  ${rawDigits.slice(12, 16)}`;
        const last4 = rawDigits.slice(12, 16);

        return mutateActiveUser((user) => {
            const container = ensureLinkedCardsContainer(user);
            const prev = container[key] || {};
            const cardRecord = {
                provider: key,
                brandName: LINKED_PROVIDER_NAMES[key],
                cardholderName: holder,
                fullNumber: formattedPan,
                last4,
                expiry: expClean,
                cvv: cvvClean,
                linkedAccount: linkedMobile || user.mobile || '',
                frozen: Boolean(prev.frozen),
                onlineEnabled: prev.onlineEnabled !== undefined ? Boolean(prev.onlineEnabled) : true,
                contactlessEnabled: prev.contactlessEnabled !== undefined ? Boolean(prev.contactlessEnabled) : true,
                limitCentavos: limitCents,
                maxLimitCentavos: 10000000,
                linkedAt: prev.linkedAt || new Date().toISOString()
            };
            container[key] = cardRecord;
            container.activeProvider = key;
            const stamp = formatNowStamp();
            pushAlert(user, `${LINKED_PROVIDER_NAMES[key]} linked`, `Card \u2022\u2022${last4} connected \u00B7 ${stamp.shortDate}`);
            return { card: cardRecord };
        });
    }

    function updateLinkedCard(provider, patch) {
        const key = String(provider || '').toLowerCase();
        if (key === 'activeProvider') {
            const nextKey = VALID_LINKED_PROVIDERS.includes(String(patch || '').toLowerCase())
                ? String(patch).toLowerCase()
                : 'gcash';
            return mutateActiveUser((user) => {
                const container = ensureLinkedCardsContainer(user);
                container.activeProvider = nextKey;
                return {};
            });
        }
        if (!VALID_LINKED_PROVIDERS.includes(key)) {
            return { ok: false, error: 'Unsupported card provider.' };
        }
        return mutateActiveUser((user) => {
            const container = ensureLinkedCardsContainer(user);
            if (!container[key]) return { ok: false, error: 'Card is not linked yet.' };
            const prevFrozen = Boolean(container[key].frozen);
            const safePatch = { ...patch };
            if (safePatch.limitCentavos !== undefined) {
                safePatch.limitCentavos = Money.ensureCentavos(safePatch.limitCentavos);
            }
            Object.assign(container[key], safePatch);
            if (safePatch.frozen !== undefined && Boolean(safePatch.frozen) !== prevFrozen) {
                const stamp = formatNowStamp();
                const name = LINKED_PROVIDER_NAMES[key] || key;
                pushAlert(
                    user,
                    safePatch.frozen ? `${name} frozen` : `${name} unfrozen`,
                    `Card \u2022\u2022${container[key].last4} \u00B7 ${stamp.shortDate}`,
                    { category: 'card', route: 'cards' }
                );
            }
            return { card: container[key] };
        });
    }

    function unlinkCard(provider) {
        const key = String(provider || '').toLowerCase();
        if (!VALID_LINKED_PROVIDERS.includes(key)) {
            return { ok: false, error: 'Unsupported card provider.' };
        }
        return mutateActiveUser((user) => {
            const container = ensureLinkedCardsContainer(user);
            const prev = container[key];
            container[key] = null;
            if (prev) {
                const stamp = formatNowStamp();
                pushAlert(user, `${LINKED_PROVIDER_NAMES[key]} unlinked`, `Card \u2022\u2022${prev.last4} removed \u00B7 ${stamp.shortDate}`);
            }
            return {};
        });
    }

    function issueNewVirtualCard() {
        return mutateActiveUser((user) => {
            const last4 = randomDigits(4);
            user.cards.virtual.last4 = last4;
            user.cards.virtual.fullNumber = `4921  ${randomDigits(4)}  ${randomDigits(4)}  ${last4}`;
            user.cards.virtual.cvv = randomDigits(3);
            user.cards.virtual.frozen = false;
            const stamp = formatNowStamp();
            pushAlert(user, `New Virtual Card \u2022\u2022${last4} issued`, `Ready for online & QR Ph \u00B7 ${stamp.shortDate}`);
            return { card: user.cards.virtual };
        });
    }

    function updateProfile({ fullName, mobile }) {
        const cleanName = Sec.sanitizeText(fullName, 80);
        if (!cleanName) {
            return { ok: false, error: 'Please enter your full name.' };
        }
        const rawMob = Sec.sanitizeText(mobile || '', 24);
        const normMob = rawMob ? Sec.normalizePHMobile(rawMob) : '';
        if (rawMob && !/^09\d{9}$/.test(normMob)) {
            return { ok: false, error: 'Please enter a valid PH mobile number (e.g. 0917 123 4567).' };
        }

        const parts = cleanName.split(/\s+/);
        const fName = parts[0] || cleanName;
        const lName = parts.slice(1).join(' ');
        const slug = fName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';

        return mutateActiveUser((user) => {
            user.firstName = fName;
            user.lastName = lName;
            user.fullName = cleanName;
            user.cardholderName = cleanName.toUpperCase();
            user.initials = computeInitials(fName, lName);
            user.handle = `@${slug}.ebulsa`;
            user.handleSlug = slug;
            if (normMob) {
                user.mobile = normMob;
                const globe = (user.billers || []).find((b) => b.id === 'globe');
                if (globe) globe.sub = Sec.formatPHMobileDisplay(normMob);
            }
            const stamp = formatNowStamp();
            pushAlert(user, 'Profile details updated', `${cleanName} \u00B7 ${stamp.shortDate}`);
            return {};
        });
    }

    function submitSupportTicket({ topic, message }) {
        const cleanTopic = Sec.sanitizeText(topic || 'General Inquiry', 60);
        const cleanMsg = Sec.sanitizeText(message || '', 300);
        if (cleanMsg.length < 6) {
            return { ok: false, error: 'Please enter a brief description (at least 6 characters).' };
        }

        return mutateActiveUser((user) => {
            const ticketCode = `#SUP-${randomDigits(4)}`;
            const stamp = formatNowStamp();
            user.supportTickets = user.supportTickets || [];
            user.supportTickets.unshift({
                id: 'sup_' + Date.now() + '_' + randomHex(3),
                ticketCode,
                topic: cleanTopic,
                message: cleanMsg,
                status: 'Received',
                createdAt: stamp.fullDate
            });
            pushAlert(user, `Support ${ticketCode} received`, `${cleanTopic} \u00B7 ${stamp.shortDate}`);
            return { ticketCode };
        });
    }

    function updateSecurity(patch) {
        return mutateActiveUser((user) => {
            const safePatch = { ...patch };
            if (safePatch.dailyCap !== undefined && safePatch.dailyCapCentavos === undefined) {
                safePatch.dailyCapCentavos = Money.toCentavos(safePatch.dailyCap);
                delete safePatch.dailyCap;
            }
            user.security = Object.assign(user.security || {}, safePatch);
            return {};
        });
    }

    function toggleAutopay(billerId, enabled) {
        return mutateActiveUser((user) => {
            const biller = (user.billers || []).find((b) => b.id === billerId);
            if (biller) biller.autopay = Boolean(enabled);
            return {};
        });
    }

    function markNotificationsRead() {
        return mutateActiveUser((user) => {
            (user.notifications || []).forEach((n) => { n.unread = false; });
            return {};
        });
    }

    function markNotificationRead(id) {
        return mutateActiveUser((user) => {
            const item = (user.notifications || []).find((n) => n.id === id);
            if (item) item.unread = false;
            return {};
        });
    }

    function dismissNotification(id) {
        return mutateActiveUser((user) => {
            user.notifications = (user.notifications || []).filter((n) => n.id !== id);
            return {};
        });
    }

    function clearNotifications() {
        return mutateActiveUser((user) => {
            user.notifications = [];
            return {};
        });
    }

    Storage.subscribeCrossTab(emitChange);

    global.EBulsaStore = Object.freeze({
        // Money & formatting delegates
        formatPHP: Money.formatPHP,
        formatCentavos: Money.formatCentavos,
        toCentavos: Money.toCentavos,
        fromCentavos: Money.fromCentavos,
        parseInputToCentavos: Money.parseInputToCentavos,
        // Security delegates
        normalizePHMobile: Sec.normalizePHMobile,
        formatPHMobileDisplay: Sec.formatPHMobileDisplay,
        // Account & auth
        loadAccounts: Storage.loadAccounts,
        findAccountByIdentifier,
        findAccountByMobile: findAccountByIdentifier,
        getActiveUser,
        registerAccount,
        loginAccount,
        loginWithMpin: loginAccount,
        resetPassword,
        resetMpin: resetPassword,
        hasTransactionPin,
        setTransactionPin,
        verifyTransactionPin,
        logout,
        terminateAccount,
        // Ledger & transactions
        getTransactionAuditMeta,
        cashIn,
        withdrawToBank,
        sendMoney,
        payBiller,
        transferStash,
        reportDispute,
        reverseTransaction,
        // Settings & Profile
        updateProfile,
        submitSupportTicket,
        updateCardSettings,
        saveLinkedCard,
        updateLinkedCard,
        unlinkCard,
        rotateVirtualCvv,
        issueNewVirtualCard,
        updateSecurity,
        toggleAutopay,
        markNotificationsRead,
        markNotificationRead,
        dismissNotification,
        clearNotifications
    });
})(window);
