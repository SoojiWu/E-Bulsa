/*!
 * E-Bulsa — Connected Cross-Page Auth & Zero-Based Wallet State Store
 * • Persists accounts, MPIN sessions, ₱0.00-base pockets, transactions, alerts, cards, stashes & disputes
 * • Synchronizes live across index.html, auth.html, payments.html, cards.html, activity.html & account.html
 */
(function (global) {
    'use strict';

    const ACCOUNTS_KEY = 'ebulsa_accounts_v2';
    const SESSION_KEY = 'ebulsa_active_session_v2';

    function formatPHP(num, decimals = 2) {
        const safe = Number.isFinite(Number(num)) ? Number(num) : 0;
        return '\u20B1' + safe.toLocaleString('en-PH', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });
    }

    function normalizePHMobile(raw) {
        let digits = String(raw || '').replace(/\D/g, '');
        if (digits.startsWith('639') && digits.length === 12) {
            digits = '0' + digits.slice(2);
        } else if (digits.startsWith('9') && digits.length === 10) {
            digits = '0' + digits;
        }
        return digits;
    }

    function formatPHMobileDisplay(mobile11, withCountry = false) {
        const d = normalizePHMobile(mobile11);
        if (d.length !== 11) return String(mobile11 || '');
        const p1 = d.slice(1, 4);
        const p2 = d.slice(4, 7);
        const p3 = d.slice(7, 11);
        return withCountry ? `+63 ${p1} ${p2} ${p3}` : `0${p1} ${p2} ${p3}`;
    }

    function randomDigits(len) {
        let out = '';
        for (let i = 0; i < len; i++) {
            out += Math.floor(Math.random() * 10);
        }
        return out;
    }

    function randomHex(len) {
        const chars = '0123456789abcdef';
        let out = '';
        for (let i = 0; i < len; i++) {
            out += chars[Math.floor(Math.random() * chars.length)];
        }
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
            refCode: `EB-${ymd}-${randomDigits(4)}`
        };
    }

    function computeInitials(firstName, lastName) {
        const f = String(firstName || '').trim().charAt(0).toUpperCase();
        const l = String(lastName || '').trim().charAt(0).toUpperCase();
        return (f + l) || f || 'EB';
    }

    function createFreshZeroWallet({ firstName, lastName, mobile, email, password, mpin }) {
        const cleanFirst = String(firstName || 'E-Bulsa').trim();
        const cleanLast = String(lastName || 'User').trim();
        const fullName = `${cleanFirst} ${cleanLast}`.trim();
        const slug = cleanFirst.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';
        const normMobile = normalizePHMobile(mobile);
        const vLast4 = randomDigits(4);
        const pLast4 = randomDigits(4);

        return {
            id: 'usr_' + Date.now() + '_' + randomHex(4),
            firstName: cleanFirst,
            lastName: cleanLast,
            fullName,
            cardholderName: fullName.toUpperCase(),
            initials: computeInitials(cleanFirst, cleanLast),
            mobile: normMobile,
            email: String(email || '').trim(),
            handle: `@${slug}.ebulsa`,
            handleSlug: slug,
            password: String(password || mpin || ""),
            mpin: String(mpin || password || ""),
            pocketId: 'EB' + randomHex(17),
            otcCode: `${randomDigits(4)} \u00B7 ${randomDigits(4)} \u00B7 ${randomDigits(4)}`,
            createdAt: Date.now(),

            // All monetary balances start strictly at ₱0.00
            mainPocket: 0,
            savePocket: 0,
            upcomingBills: 0,
            totalIn: 0,
            totalOut: 0,

            transactions: [],
            notifications: [],
            disputes: [],

            stashes: [
                { id: 'siargao', name: 'Siargao Trip', saved: 0, goal: 0, accent: 'yellow' },
                { id: 'emergency', name: 'Emergency Fund', saved: 0, goal: 0, accent: 'cyan' },
                { id: 'workstation', name: 'Workstation', saved: 0, goal: 0, accent: 'magenta' }
            ],

            billers: [
                { id: 'meralco', name: 'Meralco', sub: 'CAN \u2022\u20226041', due: 0, autopay: false, paidCount: 0, category: 'Utilities' },
                { id: 'converge', name: 'Converge Fiber', sub: 'Acct \u2022\u20221192', due: 0, autopay: false, paidCount: 0, category: 'Utilities' },
                { id: 'globe', name: 'Globe 5G Load', sub: normMobile ? formatPHMobileDisplay(normMobile) : 'Mobile Prepaid', due: 0, autopay: false, paidCount: 0, category: 'Subscriptions' },
                { id: 'maynilad', name: 'Maynilad Water', sub: 'Acct \u2022\u20228320', due: 0, autopay: false, paidCount: 0, category: 'Utilities' }
            ],

            contacts: [
                { name: 'Maya Rivera', mobile: '0917 890 4421', handle: '@maya.ebulsa', lastSent: 0 },
                { name: 'Jordan Lee', mobile: '0918 412 9083', handle: '@jordan.ebulsa', lastSent: 0 },
                { name: 'Sam Kim', mobile: '0995 304 1172', handle: '@sam.ebulsa', lastSent: 0 }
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
                    limit: 0,
                    maxLimit: 100000
                },
                physical: {
                    last4: pLast4,
                    fullNumber: `5380  ${randomDigits(4)}  ${randomDigits(4)}  ${pLast4}`,
                    expiry: '11/29',
                    cvv: randomDigits(3),
                    frozen: false,
                    atmEnabled: true,
                    tapNoPin: false,
                    limit: 0,
                    maxLimit: 50000
                }
            },

            security: {
                passkeys: true,
                singleDevice: true,
                velocityShield: true,
                dailyCap: 0
            }
        };
    }

    function loadAccounts() {
        try {
            const raw = localStorage.getItem(ACCOUNTS_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function saveAccounts(accounts) {
        try {
            localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
        } catch (_) { /* ignore */ }
    }

    function emitChange() {
        window.dispatchEvent(new CustomEvent('ebulsa:statechange'));
    }

    function getActiveSessionId() {
        try {
            return localStorage.getItem(SESSION_KEY) || '';
        } catch (_) {
            return '';
        }
    }

    function getActiveUser() {
        const sid = getActiveSessionId();
        if (!sid) return null;
        const accounts = loadAccounts();
        return accounts.find((a) => a.id === sid) || null;
    }

    function mutateActiveUser(mutator) {
        const sid = getActiveSessionId();
        if (!sid) return { ok: false, error: 'Please log in to your E-Bulsa account.' };
        const accounts = loadAccounts();
        const idx = accounts.findIndex((a) => a.id === sid);
        if (idx === -1) return { ok: false, error: 'Account session expired. Please log in again.' };

        const user = accounts[idx];
        const res = mutator(user);
        if (res && res.ok === false) {
            return res;
        }

        // Recompute derived totals strictly
        user.savePocket = (user.stashes || []).reduce((sum, s) => sum + (Number(s.saved) || 0), 0);
        user.upcomingBills = (user.billers || []).reduce((sum, b) => sum + (Number(b.due) || 0), 0);
        accounts[idx] = user;
        saveAccounts(accounts);
        emitChange();
        return Object.assign({ ok: true, user }, res || {});
    }

/* ==================== STANDARD AUTHENTICATION (EMAIL / MOBILE + PASSWORD) ==================== */
    function findAccountByIdentifier(rawId) {
        const clean = String(rawId || '').trim();
        if (!clean) return null;
        const lower = clean.toLowerCase();
        const normMob = normalizePHMobile(clean);
        return loadAccounts().find((a) =>
            (a.email && a.email.toLowerCase() === lower) ||
            (normMob.length === 11 && a.mobile === normMob) ||
            (a.mobile && a.mobile === clean.replace(/\s+/g, '')) ||
            (a.handle && a.handle.toLowerCase() === lower)
        ) || null;
    }

    function findAccountByMobile(rawMobile) {
        return findAccountByIdentifier(rawMobile);
    }

    function registerAccount({ fullName, firstName, lastName, mobile, email, password, mpin }) {
        let fName = String(firstName || '').trim();
        let lName = String(lastName || '').trim();
        if (!fName && String(fullName || '').trim()) {
            const parts = String(fullName).trim().split(/\s+/);
            fName = parts[0] || '';
            lName = parts.slice(1).join(' ') || 'User';
        }
        if (!fName) {
            return { ok: false, error: 'Please enter your name.' };
        }
        if (!lName) lName = '';

        const cleanEmail = String(email || '').trim();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return { ok: false, error: 'Please enter a valid email address.' };
        }

        const rawMob = String(mobile || '').trim();
        const normMob = rawMob ? normalizePHMobile(rawMob) : '';
        if (rawMob && !/^09\d{9}$/.test(normMob)) {
            return { ok: false, error: 'Please enter a valid PH mobile number (e.g. 0917 123 4567).' };
        }

        const secret = String(password ?? mpin ?? '');
        if (secret.length < 4) {
            return { ok: false, error: 'Password must be at least 4 characters.' };
        }

        const accounts = loadAccounts();
        if (accounts.some((a) => a.email && a.email.toLowerCase() === cleanEmail.toLowerCase())) {
            return { ok: false, error: 'An account with this email already exists. Please log in.' };
        }
        if (normMob && accounts.some((a) => a.mobile === normMob)) {
            return { ok: false, error: 'This mobile number is already registered. Please log in.' };
        }

        const newUser = createFreshZeroWallet({
            firstName: fName,
            lastName: lName,
            mobile: normMob,
            email: cleanEmail,
            password: secret,
            mpin: secret
        });
        accounts.push(newUser);
        saveAccounts(accounts);
        try {
            localStorage.setItem(SESSION_KEY, newUser.id);
        } catch (_) { /* ignore */ }
        emitChange();
        return { ok: true, user: newUser };
    }

    function loginAccount(identifier, password) {
        const cleanId = String(identifier || '').trim();
        if (!cleanId) {
            return { ok: false, error: 'Please enter your email or mobile number.' };
        }
        if (!String(password || '')) {
            return { ok: false, error: 'Please enter your password.' };
        }

        const user = findAccountByIdentifier(cleanId);
        if (!user) {
            return { ok: false, error: 'Account not found. Please check your details or sign up.' };
        }

        const storedSecret = String(user.password ?? user.mpin ?? '');
        if (storedSecret !== String(password)) {
            return { ok: false, error: 'Incorrect password. Please try again.' };
        }

        try {
            localStorage.setItem(SESSION_KEY, user.id);
        } catch (_) { /* ignore */ }
        emitChange();
        return { ok: true, user };
    }

    function resetPassword(identifier, newPassword) {
        const user = findAccountByIdentifier(identifier);
        if (!user) {
            return { ok: false, error: 'No account found with that email or mobile number.' };
        }
        if (String(newPassword || '').length < 4) {
            return { ok: false, error: 'New password must be at least 4 characters.' };
        }

        const accounts = loadAccounts();
        const idx = accounts.findIndex((a) => a.id === user.id);
        if (idx === -1) return { ok: false, error: 'Account not found.' };

        accounts[idx].password = String(newPassword);
        accounts[idx].mpin = String(newPassword);
        saveAccounts(accounts);
        try {
            localStorage.setItem(SESSION_KEY, accounts[idx].id);
        } catch (_) { /* ignore */ }
        emitChange();
        return { ok: true, user: accounts[idx] };
    }

    const loginWithMpin = loginAccount;
    const resetMpin = resetPassword;

    function logout() {
        try {
            localStorage.removeItem(SESSION_KEY);
        } catch (_) { /* ignore */ }
        emitChange();
    }

    /* ==================== CONNECTED WALLET TRANSACTIONS ==================== */
    function pushAlert(user, title, sub) {
        user.notifications = user.notifications || [];
        user.notifications.unshift({
            id: 'ntf_' + Date.now() + '_' + randomHex(3),
            title,
            sub,
            unread: true
        });
        if (user.notifications.length > 15) {
            user.notifications.length = 15;
        }
    }

    function pushTransaction(user, tx) {
        const stamp = formatNowStamp();
        const entry = {
            id: 'tx_' + Date.now() + '_' + randomHex(4),
            title: tx.title,
            subtitle: `${stamp.shortDate} \u00B7 ${tx.method}`,
            amount: Number(tx.amount) || 0,
            direction: tx.direction, // 'in' | 'out' | 'internal'
            statusLabel: tx.statusLabel || (tx.direction === 'in' ? 'Received' : 'Completed'),
            dateFull: stamp.fullDate,
            monthLabel: stamp.monthLabel,
            reference: stamp.refCode,
            method: tx.method,
            category: tx.category || 'Transfers',
            note: tx.note || '',
            disputed: false
        };
        user.transactions = user.transactions || [];
        user.transactions.unshift(entry);
        return entry;
    }

    function cashIn({ bankName, amount }) {
        const val = Math.round((Number(amount) || 0) * 100) / 100;
        if (val <= 0) {
            return { ok: false, error: 'Enter a Cash In amount greater than \u20B10.00.' };
        }
        if (val > 100000) {
            return { ok: false, error: 'Single Cash In exceeds the \u20B1100,000 daily bank cap.' };
        }

        return mutateActiveUser((user) => {
            user.mainPocket = Math.round((user.mainPocket + val) * 100) / 100;
            user.totalIn = Math.round((user.totalIn + val) * 100) / 100;
            const stamp = formatNowStamp();
            const tx = pushTransaction(user, {
                title: bankName || 'Linked Bank Cash In',
                amount: val,
                direction: 'in',
                statusLabel: 'Cash In Completed',
                method: 'InstaPay \u00B7 Cash In',
                category: 'Cash In',
                note: 'Main Pocket top-up'
            });
            pushAlert(user, `+${formatPHP(val, 2)} cashed in`, `${bankName || 'Linked Bank'} \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function withdrawToBank({ bankName, amount }) {
        const val = Math.round((Number(amount) || 0) * 100) / 100;
        if (val <= 0) {
            return { ok: false, error: 'Enter a withdrawal amount greater than \u20B10.00.' };
        }

        return mutateActiveUser((user) => {
            if (user.mainPocket < val) {
                return { ok: false, error: `Insufficient Main Pocket balance (${formatPHP(user.mainPocket, 2)}).` };
            }
            user.mainPocket = Math.round((user.mainPocket - val) * 100) / 100;
            user.totalOut = Math.round((user.totalOut + val) * 100) / 100;
            const stamp = formatNowStamp();
            const tx = pushTransaction(user, {
                title: `${bankName || 'Bank'} Withdrawal`,
                amount: val,
                direction: 'out',
                statusLabel: 'Transferred Out',
                method: 'InstaPay \u00B7 Withdraw',
                category: 'Transfers',
                note: 'Cash out to linked bank'
            });
            pushAlert(user, `-${formatPHP(val, 2)} withdrawn`, `${bankName || 'Linked Bank'} \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function sendMoney({ recipient, amount, rail, note }) {
        const val = Math.round((Number(amount) || 0) * 100) / 100;
        const cleanRec = String(recipient || '').trim();
        if (!cleanRec) {
            return { ok: false, error: 'Enter a recipient mobile number or @username.' };
        }
        if (val <= 0) {
            return { ok: false, error: 'Enter an amount greater than \u20B10.00.' };
        }

        const fee = rail === 'instapay' ? 15 : 0;
        const railLabel = rail === 'instapay' ? 'InstaPay' : (rail === 'pesonet' ? 'PESONet' : 'E-Bulsa Express');
        const totalDebit = Math.round((val + fee) * 100) / 100;

        return mutateActiveUser((user) => {
            const cap = Number(user.security?.dailyCap) || 0;
            if (cap > 0 && totalDebit > cap) {
                return { ok: false, error: `Amount exceeds your ${formatPHP(cap, 0)}/day security cap (Account > Security).` };
            }
            if (user.mainPocket < totalDebit) {
                return { ok: false, error: `Insufficient Main Pocket balance (${formatPHP(user.mainPocket, 2)}). Cash in first.` };
            }

            user.mainPocket = Math.round((user.mainPocket - totalDebit) * 100) / 100;
            user.totalOut = Math.round((user.totalOut + totalDebit) * 100) / 100;

            // Update or add to Recent Contacts
            user.contacts = user.contacts || [];
            const match = user.contacts.find((c) =>
                cleanRec.toLowerCase().includes(c.handle.toLowerCase()) ||
                (c.mobile && cleanRec.replace(/\s/g, '').includes(c.mobile.replace(/\s/g, ''))) ||
                c.name.toLowerCase() === cleanRec.toLowerCase()
            );
            let displayRecipient = cleanRec;
            if (match) {
                match.lastSent = val;
                displayRecipient = match.name;
            } else {
                const shortName = cleanRec.split('\u00B7')[0].trim();
                user.contacts.unshift({
                    name: shortName,
                    mobile: /^(\+?63|09)/.test(shortName) ? shortName : '',
                    handle: shortName.startsWith('@') ? shortName : `@${shortName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'contact'}.ebulsa`,
                    lastSent: val
                });
                if (user.contacts.length > 5) user.contacts.length = 5;
            }

            const stamp = formatNowStamp();
            const tx = pushTransaction(user, {
                title: displayRecipient,
                amount: totalDebit,
                direction: 'out',
                statusLabel: 'Sent',
                method: railLabel,
                category: note && /dinner|food|cafe|coffee|lunch|bistro/i.test(note) ? 'Dining' :
                          (note && /grab|ride|trip|gas|beep|flight/i.test(note) ? 'Travel' : 'Transfers'),
                note: String(note || '').trim() || `Sent via ${railLabel}`
            });
            pushAlert(user, `Sent ${formatPHP(totalDebit, 2)}`, `${displayRecipient} \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function payBiller({ billerId, amount }) {
        const val = Math.round((Number(amount) || 0) * 100) / 100;
        if (val <= 0) {
            return { ok: false, error: 'Enter a bill/load amount greater than \u20B10.00.' };
        }

        return mutateActiveUser((user) => {
            if (user.cards?.virtual?.frozen) {
                return { ok: false, error: 'Your Virtual Card is frozen. Unfreeze it on the Cards page to pay bills/QR.' };
            }
            if (user.mainPocket < val) {
                return { ok: false, error: `Insufficient Main Pocket balance (${formatPHP(user.mainPocket, 2)}). Cash in first.` };
            }

            const biller = (user.billers || []).find((b) => b.id === billerId);
            const name = biller ? biller.name : 'Biller Payment';
            const cat = biller ? biller.category : 'Utilities';

            user.mainPocket = Math.round((user.mainPocket - val) * 100) / 100;
            user.totalOut = Math.round((user.totalOut + val) * 100) / 100;
            if (biller) {
                biller.due = Math.max(0, Math.round((biller.due - val) * 100) / 100);
                biller.paidCount = (biller.paidCount || 0) + 1;
            }

            const stamp = formatNowStamp();
            const tx = pushTransaction(user, {
                title: name,
                amount: val,
                direction: 'out',
                statusLabel: 'Bill Paid',
                method: `Virtual \u2022\u2022${user.cards?.virtual?.last4 || '8842'}`,
                category: cat,
                note: biller ? biller.sub : 'QR Ph Biller'
            });
            pushAlert(user, `Paid ${formatPHP(val, 2)} to ${name}`, `Confirmed \u00B7 ${stamp.shortDate}`);
            return { tx };
        });
    }

    function transferStash({ stashId, amount, direction, goal }) {
        const val = Math.round((Number(amount) || 0) * 100) / 100;
        return mutateActiveUser((user) => {
            const stash = (user.stashes || []).find((s) => s.id === stashId);
            if (!stash) return { ok: false, error: 'Savings stash not found.' };

            if (goal !== undefined && Number(goal) >= 0) {
                stash.goal = Math.round(Number(goal) * 100) / 100;
            }

            if (val <= 0) {
                if (goal !== undefined) return { stash };
                return { ok: false, error: 'Enter an amount greater than \u20B10.00.' };
            }

            const stamp = formatNowStamp();
            if (direction === 'toMain') {
                if (stash.saved < val) {
                    return { ok: false, error: `Stash only has ${formatPHP(stash.saved, 2)} available.` };
                }
                stash.saved = Math.round((stash.saved - val) * 100) / 100;
                user.mainPocket = Math.round((user.mainPocket + val) * 100) / 100;
                pushTransaction(user, {
                    title: `E-Bulsa Save \u2192 Main`,
                    amount: val,
                    direction: 'in',
                    statusLabel: 'Stash Withdrawal',
                    method: stash.name,
                    category: 'Savings',
                    note: `Moved from ${stash.name}`
                });
                pushAlert(user, `Moved ${formatPHP(val, 2)} to Main Pocket`, `${stash.name} \u00B7 ${stamp.shortDate}`);
            } else {
                if (user.mainPocket < val) {
                    return { ok: false, error: `Insufficient Main Pocket balance (${formatPHP(user.mainPocket, 2)}). Cash in first.` };
                }
                user.mainPocket = Math.round((user.mainPocket - val) * 100) / 100;
                stash.saved = Math.round((stash.saved + val) * 100) / 100;
                if (stash.goal < stash.saved) {
                    stash.goal = stash.saved;
                }
                pushTransaction(user, {
                    title: `Main \u2192 ${stash.name}`,
                    amount: val,
                    direction: 'out',
                    statusLabel: 'Saved to Stash',
                    method: 'E-Bulsa Save (5.5% p.a.)',
                    category: 'Savings',
                    note: `Saved into ${stash.name}`
                });
                pushAlert(user, `Saved ${formatPHP(val, 2)}`, `${stash.name} \u00B7 ${stamp.shortDate}`);
            }
            return { stash };
        });
    }

    function reportDispute(txId) {
        return mutateActiveUser((user) => {
            const tx = (user.transactions || []).find((t) => t.id === txId);
            if (!tx) return { ok: false, error: 'Transaction not found.' };
            if (tx.disputed) return { ok: false, error: 'A dispute is already open for this transaction.' };

            tx.disputed = true;
            tx.statusLabel = 'Under review';
            const caseCode = `#DSP-${randomDigits(4)}`;
            tx.disputeCase = caseCode;

            const stamp = formatNowStamp();
            user.disputes = user.disputes || [];
            user.disputes.unshift({
                id: 'dsp_' + Date.now(),
                caseCode,
                title: `${caseCode} \u00B7 ${tx.title}`,
                sub: `${stamp.shortDate} \u00B7 Ref ${tx.reference}`,
                status: 'Under review',
                amount: tx.amount
            });
            pushAlert(user, `Dispute ${caseCode} opened`, `${tx.title} \u00B7 ${formatPHP(tx.amount, 2)}`);
            return { caseCode };
        });
    }

    function updateCardSettings(cardType, patch) {
        return mutateActiveUser((user) => {
            if (cardType === 'activeCard') {
                user.cards.activeCard = patch;
                return {};
            }
            if (user.cards && user.cards[cardType]) {
                Object.assign(user.cards[cardType], patch);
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

    function updateSecurity(patch) {
        return mutateActiveUser((user) => {
            user.security = Object.assign(user.security || {}, patch);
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

    window.addEventListener('storage', (e) => {
        if (e.key === ACCOUNTS_KEY || e.key === SESSION_KEY) {
            emitChange();
        }
    });

    global.EBulsaStore = {
        formatPHP,
        normalizePHMobile,
        formatPHMobileDisplay,
        loadAccounts,
        findAccountByIdentifier,
        findAccountByMobile,
        loginAccount,
        resetPassword,
        getActiveUser,
        registerAccount,
        loginWithMpin,
        resetMpin,
        logout,
        cashIn,
        withdrawToBank,
        sendMoney,
        payBiller,
        transferStash,
        reportDispute,
        updateCardSettings,
        rotateVirtualCvv,
        issueNewVirtualCard,
        updateSecurity,
        toggleAutopay,
        markNotificationsRead
    };
})(window);
