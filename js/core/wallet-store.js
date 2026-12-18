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

    function maskPersonName(firstName, lastName) {
        const maskWord = (w) => {
            const clean = String(w || '').trim();
            if (!clean) return '';
            if (clean.length <= 1) return clean.toUpperCase() + '***';
            return clean.charAt(0).toUpperCase() + '*'.repeat(Math.min(4, Math.max(2, clean.length - 1)));
        };
        const f = maskWord(firstName);
        const l = maskWord(lastName);
        return [f, l].filter(Boolean).join(' ') || 'E*** U***';
    }

    function maskPhone(phone11) {
        const d = Sec.normalizePHMobile(phone11);
        if (d.length !== 11) return phone11 || '';
        return `${d.slice(0, 4)} \u2022\u2022\u2022 ${d.slice(-4)}`;
    }

    function computeLoyaltyTier(annualSpend) {
        const s = Math.max(0, Number(annualSpend) || 0);
        if (s >= 75000) return 'Volt';
        if (s >= 25000) return 'Plus';
        return 'Starter';
    }

    function createFreshZeroWallet({
        id,
        cloudUid,
        firstName,
        middleName = '',
        lastName,
        dateOfBirth = '',
        age = 21,
        mobile,
        email,
        passwordHash,
        pinHash,
        kycVerified = false,
        kycIdType = '',
        kycIdNumber = '',
        kycSnapshot = '',
        startingBalanceCentavos = 0,
        startingPoints = 0
    }) {
        const cleanFirst = Sec.sanitizeText(firstName || 'E-Bulsa', 50);
        const cleanMiddle = Sec.sanitizeText(middleName || '', 50);
        const cleanLast = Sec.sanitizeText(lastName || '', 50);
        const fullName = [cleanFirst, cleanMiddle, cleanLast].filter(Boolean).join(' ').trim();
        const slug = cleanFirst.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';
        const normMobile = Sec.normalizePHMobile(mobile);
        const vLast4 = randomDigits(4);
        const pMid1 = randomDigits(4);
        const pMid2 = randomDigits(4);
        const pLast4 = randomDigits(4);
        const ebulsaCardNumber = `5380${pMid1}${pMid2}${pLast4}`;
        const uid = id || ('usr_' + Date.now() + '_' + randomHex(4));
        const initBal = Money.ensureCentavos(startingBalanceCentavos);

        return {
            schemaVersion: Storage.SCHEMA_VERSION,
            id: uid,
            cloudUid: cloudUid || uid,
            firstName: cleanFirst,
            middleName: cleanMiddle,
            lastName: cleanLast,
            fullName,
            dateOfBirth: Sec.sanitizeText(dateOfBirth, 20),
            age: Math.max(18, Math.trunc(Number(age) || 21)),
            cardholderName: `${cleanFirst} ${cleanLast}`.trim().toUpperCase(),
            initials: computeInitials(cleanFirst, cleanLast),
            mobile: normMobile,
            email: Sec.sanitizeEmail(email),
            handle: `@${slug}.ebulsa`,
            handleSlug: slug,
            passwordHash,
            pinHash,
            pocketId: 'EB' + randomHex(17),
            ebulsaCardNumber,
            otcCode: `${randomDigits(4)} \u00B7 ${randomDigits(4)} \u00B7 ${randomDigits(4)}`,
            createdAt: Date.now(),

            // Shared E-Pliances Loyalty & KYC Schema
            loyaltyTier: 'Starter',
            annualSpend: 0,
            availablePoints: Math.max(0, Math.floor(Number(startingPoints) || 0)),
            pendingPoints: 0,
            kycVerified: Boolean(kycVerified),
            kycIdType: Sec.sanitizeText(kycIdType, 60),
            kycIdNumber: Sec.sanitizeText(kycIdNumber, 40),
            kycVerifiedAt: kycVerified ? new Date().toISOString() : null,
            kycFaceVerified: Boolean(kycVerified),
            kycFaceThumb: kycSnapshot || '',
            biometricCredentialId: '',
            biometricEnabled: false,
            biometricModality: '',
            orders: [],

            // Exact integer centavos (1 PHP = 100 centavos)
            mainPocketCentavos: initBal,
            savePocketCentavos: 0,
            upcomingBillsCentavos: 0,
            totalInCentavos: initBal,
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
                    fullNumber: `5380  ${pMid1}  ${pMid2}  ${pLast4}`,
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
                passkeys: false,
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

    /**
     * Full 4-Step Philippine E-Wallet KYC Account Registration
     * Assigns unique 16-digit E-Bulsa Card, kycVerified: true, ₱5,000.00 testing balance,
     * and 150 welcome E-Pliances points; syncs live to Firebase Auth + Firestore if configured.
     */
    async function registerKycAccount({
        firstName,
        middleName,
        noMiddleName,
        lastName,
        dateOfBirth,
        mobile,
        email,
        password,
        confirmPassword,
        mpin,
        idType,
        idNumber,
        frontImageData,
        faceSnapshot
    }) {
        const s1 = Validators.validateKycStep1({
            firstName,
            middleName,
            noMiddleName,
            lastName,
            dateOfBirth,
            mobile,
            email,
            password,
            confirmPassword,
            mpin
        });
        if (!s1.ok) return s1;

        const s2 = Validators.validateKycStep2({ idType, idNumber, frontImageData });
        if (!s2.ok) return s2;

        const d1 = s1.data;
        const d2 = s2.data;

        const accounts = Storage.loadAccounts();
        if (accounts.some((a) => a.email && a.email.toLowerCase() === d1.email)) {
            return { ok: false, error: 'An account with this email already exists. Please log in.' };
        }
        if (d1.mobile && accounts.some((a) => a.mobile === d1.mobile)) {
            return { ok: false, error: 'This Philippine mobile number is already registered. Please log in.' };
        }

        const [passwordHash, pinHash] = await Promise.all([
            Sec.hashSecret(d1.password),
            Sec.hashSecret(d1.pin)
        ]);

        const starterCentavos = 500000; // ₱5,000.00 KYC testing wallet balance
        const starterPoints = 150;      // 150 E-Pliances Welcome Points (₱150.00 convertible)

        const newUser = createFreshZeroWallet({
            firstName: d1.firstName,
            middleName: d1.middleName,
            lastName: d1.lastName,
            dateOfBirth: d1.dateOfBirth,
            age: d1.age,
            mobile: d1.mobile,
            email: d1.email,
            passwordHash,
            pinHash,
            kycVerified: true,
            kycIdType: d2.idLabel,
            kycIdNumber: d2.idNumber,
            kycSnapshot: faceSnapshot || '',
            startingBalanceCentavos: starterCentavos,
            startingPoints: starterPoints
        });

        // Sync to shared Firebase Auth + Firestore if configured
        const fb = global.EBulsaFirebase;
        if (fb && fb.isConfigured()) {
            const cloudRes = await fb.registerCloudAccount({
                firstName: newUser.firstName,
                middleName: newUser.middleName,
                lastName: newUser.lastName,
                dateOfBirth: newUser.dateOfBirth,
                age: newUser.age,
                phone: newUser.mobile,
                email: newUser.email,
                handle: newUser.handle,
                password: d1.password,
                pinHash,
                ebulsaCardNumber: newUser.ebulsaCardNumber,
                balance: Money.fromCentavos(starterCentavos),
                availablePoints: starterPoints,
                kycVerified: true,
                kycIdType: d2.idLabel,
                kycIdNumber: d2.idNumber
            });
            if (!cloudRes.ok && !cloudRes.skipped) {
                return { ok: false, error: cloudRes.error || 'Could not register cloud E-Bulsa account.' };
            }
            if (cloudRes.uid) {
                newUser.id = cloudRes.uid;
                newUser.cloudUid = cloudRes.uid;
            }
        }

        const stamp = formatNowStamp();
        appendLedgerEntry(newUser, {
            entryType: 'CREDIT',
            title: 'KYC Starter Wallet Credit',
            amountCentavos: starterCentavos,
            principalCentavos: starterCentavos,
            feeCentavos: 0,
            direction: 'in',
            statusLabel: 'Verified Credit',
            method: 'E-Bulsa KYC Onboarding',
            category: 'Cash In',
            note: `Verified via ${d2.idLabel} + Live Face Scan`
        });

        pushAlert(
            newUser,
            `KYC Verified! Welcome, ${newUser.firstName}`,
            `Card ••${newUser.cards.physical.last4} active · ₱5,000.00 testing balance & 150 E-Pliances pts credited · ${stamp.shortDate}`,
            { category: 'security', route: 'home' }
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

    async function loginWithBiometrics(userId) {
        const accounts = Storage.loadAccounts();
        const target = accounts.find((a) => a.id === userId || a.cloudUid === userId) || null;
        if (!target) {
            return { ok: false, error: 'Enrolled E-Bulsa account was not found on this device. Please log in with email/phone & MPIN.' };
        }
        pinFailCount = 0;
        pinLockedUntil = 0;
        Storage.setActiveSessionId(target.id);
        try {
            localStorage.removeItem('ebulsa_session_locked');
            localStorage.setItem('ebulsa_last_active_at', String(Date.now()));
        } catch (_) { /* ignore */ }
        emitChange();
        return { ok: true, user: target };
    }

    async function saveBiometricEnrollment({ credentialId, modality = 'Platform Biometrics' }) {
        const res = mutateActiveUser((user) => {
            user.biometricCredentialId = Sec.sanitizeText(credentialId, 240);
            user.biometricEnabled = true;
            user.biometricModality = Sec.sanitizeText(modality, 60);
            user.security = Object.assign(user.security || {}, { passkeys: true });
            const stamp = formatNowStamp();
            pushAlert(user, `${modality} enabled`, `Hardware biometric verification active · ${stamp.shortDate}`, {
                category: 'security',
                route: 'account'
            });
            return {};
        });
        const fb = global.EBulsaFirebase;
        if (res.ok && res.user && fb && fb.isConfigured()) {
            await fb.patchUserProfile(res.user.cloudUid || res.user.id, {
                biometricCredentialId: res.user.biometricCredentialId,
                biometricEnabled: true,
                biometricModality: res.user.biometricModality
            });
        }
        return res;
    }

    async function disableBiometrics() {
        const active = getActiveUser();
        if (active && global.EBulsaBiometrics) {
            global.EBulsaBiometrics.removeForUser(active.id);
        }
        const res = mutateActiveUser((user) => {
            user.biometricCredentialId = '';
            user.biometricEnabled = false;
            user.biometricModality = '';
            user.security = Object.assign(user.security || {}, { passkeys: false });
            return {};
        });
        const fb = global.EBulsaFirebase;
        if (res.ok && res.user && fb && fb.isConfigured()) {
            await fb.patchUserProfile(res.user.cloudUid || res.user.id, {
                biometricCredentialId: '',
                biometricEnabled: false
            });
        }
        return res;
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

        // If Firebase is configured, authenticate against shared cloud Auth first & hydrate local mirror
        const fb = global.EBulsaFirebase;
        if (fb && fb.isConfigured()) {
            const cloudRes = await fb.signInCloud(check.data.identifier, check.data.password);
            if (!cloudRes.ok && !cloudRes.skipped) {
                return { ok: false, error: cloudRes.error || 'Invalid E-Bulsa credentials.' };
            }
            if (cloudRes.ok && cloudRes.uid) {
                const accounts = Storage.loadAccounts();
                const docData = cloudRes.userDoc || {};
                let idx = accounts.findIndex((a) => a.id === cloudRes.uid || a.cloudUid === cloudRes.uid || (docData.email && a.email === docData.email));
                const [passwordHash, pinHash] = await Promise.all([
                    Sec.hashSecret(check.data.password),
                    Sec.hashSecret(check.data.pin)
                ]);
                if (idx === -1) {
                    const hydrated = createFreshZeroWallet({
                        id: cloudRes.uid,
                        cloudUid: cloudRes.uid,
                        firstName: docData.firstName || 'E-Bulsa',
                        middleName: docData.middleName || '',
                        lastName: docData.lastName || 'User',
                        dateOfBirth: docData.dateOfBirth || '',
                        age: docData.age || 21,
                        mobile: docData.phone || '',
                        email: docData.email || check.data.identifier,
                        passwordHash,
                        pinHash: docData.mpinHash || pinHash,
                        kycVerified: Boolean(docData.kycVerified),
                        kycIdType: docData.kycIdType || '',
                        kycIdNumber: docData.kycIdNumber || '',
                        startingBalanceCentavos: Money.toCentavos(docData.balance || 0),
                        startingPoints: docData.availablePoints || 0
                    });
                    hydrated.loyaltyTier = docData.loyaltyTier || 'Starter';
                    hydrated.annualSpend = Number(docData.annualSpend) || 0;
                    hydrated.pendingPoints = Number(docData.pendingPoints) || 0;
                    if (docData.ebulsaCardNumber) hydrated.ebulsaCardNumber = docData.ebulsaCardNumber;
                    accounts.push(hydrated);
                    idx = accounts.length - 1;
                } else {
                    accounts[idx].id = cloudRes.uid;
                    accounts[idx].cloudUid = cloudRes.uid;
                    if (docData.balance !== undefined) {
                        accounts[idx].mainPocketCentavos = Money.toCentavos(docData.balance);
                    }
                    if (docData.availablePoints !== undefined) accounts[idx].availablePoints = Math.max(0, Math.floor(Number(docData.availablePoints) || 0));
                    if (docData.pendingPoints !== undefined) accounts[idx].pendingPoints = Math.max(0, Math.floor(Number(docData.pendingPoints) || 0));
                    if (docData.loyaltyTier) accounts[idx].loyaltyTier = docData.loyaltyTier;
                    if (docData.kycVerified !== undefined) accounts[idx].kycVerified = Boolean(docData.kycVerified);
                }

                // Verify MPIN against saved mpinHash if present
                const targetPinHash = docData.mpinHash || accounts[idx].pinHash;
                if (targetPinHash && targetPinHash.hash) {
                    const pinOk = await Sec.verifySecret(check.data.pin, targetPinHash);
                    if (!pinOk) {
                        return { ok: false, error: 'Incorrect 6-digit MPIN.' };
                    }
                }

                Storage.saveAccounts(accounts);
                Storage.setActiveSessionId(accounts[idx].id);
                try {
                    localStorage.removeItem('ebulsa_session_locked');
                    localStorage.setItem('ebulsa_last_active_at', String(Date.now()));
                } catch (_) { /* ignore */ }
                emitChange();
                return { ok: true, user: accounts[idx] };
            }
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
        const fb = global.EBulsaFirebase;
        if (fb && fb.isConfigured() && typeof fb.signOutCloud === 'function') {
            fb.signOutCloud().catch(() => {});
        }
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

    /* ==================== CROSS-DEVICE RECIPIENT LOOKUP & ATOMIC P2P TRANSFER ==================== */
    const DEMO_DIRECTORY = [
        { uid: 'demo_maya', firstName: 'Maya', lastName: 'Rivera', phone: '09178904421', handle: '@maya.ebulsa', kycVerified: true },
        { uid: 'demo_jordan', firstName: 'Jordan', lastName: 'Lee', phone: '09184129083', handle: '@jordan.ebulsa', kycVerified: true },
        { uid: 'demo_sam', firstName: 'Sam', lastName: 'Kim', phone: '09953041172', handle: '@sam.ebulsa', kycVerified: true }
    ];

    async function lookupRecipientAsync(rawQuery) {
        const clean = Sec.sanitizeText(rawQuery, 120);
        if (!clean) return { ok: false, error: 'Enter a recipient mobile number or @handle.' };
        const active = getActiveUser();
        const activeUid = active ? (active.cloudUid || active.id) : '';
        const activePhone = active ? Sec.normalizePHMobile(active.mobile) : '';
        const activeHandle = active ? String(active.handle || '').toLowerCase() : '';

        // 1. Live Firestore lookup when Firebase is configured
        const fb = global.EBulsaFirebase;
        if (fb && fb.isConfigured()) {
            const cloudRes = await fb.lookupRecipient(clean, activeUid);
            if (!cloudRes.skipped) return cloudRes;
        }

        // 2. Local multi-account directory lookup (supports real registered 2nd accounts in same browser/tabs!)
        const accounts = Storage.loadAccounts();
        const lower = clean.toLowerCase();
        const normMob = Sec.normalizePHMobile(clean);
        const uidLookup = clean.startsWith('uid:') ? clean.slice(4).trim() : '';

        const matchedLocal = accounts.find((a) => {
            if (uidLookup && (a.id === uidLookup || a.cloudUid === uidLookup)) return true;
            if (normMob.length === 11 && a.mobile === normMob) return true;
            if (a.handle && a.handle.toLowerCase() === lower) return true;
            if (a.handle && a.handle.toLowerCase() === `@${lower}`) return true;
            if (a.email && a.email.toLowerCase() === lower) return true;
            return false;
        });

        if (matchedLocal) {
            if (active && (matchedLocal.id === active.id || (activePhone && matchedLocal.mobile === activePhone))) {
                return { ok: false, error: 'Self-transfers are not allowed. Choose another E-Bulsa recipient.' };
            }
            return {
                ok: true,
                recipient: {
                    uid: matchedLocal.cloudUid || matchedLocal.id,
                    localAccountId: matchedLocal.id,
                    maskedName: maskPersonName(matchedLocal.firstName, matchedLocal.lastName),
                    firstName: matchedLocal.firstName,
                    lastName: matchedLocal.lastName,
                    handle: matchedLocal.handle,
                    phone: matchedLocal.mobile,
                    phoneMasked: maskPhone(matchedLocal.mobile),
                    kycVerified: Boolean(matchedLocal.kycVerified),
                    source: 'local_account'
                }
            };
        }

        // Self-check by phone/handle before checking demo directory
        if ((normMob.length === 11 && normMob === activePhone) || (activeHandle && (lower === activeHandle || `@${lower}` === activeHandle))) {
            return { ok: false, error: 'Self-transfers are not allowed. Choose another E-Bulsa recipient.' };
        }

        // 3. Built-in demo directory fallback (for instant single-device testing when Firebase keys unset)
        const demoMatch = DEMO_DIRECTORY.find((d) =>
            (uidLookup && d.uid === uidLookup) ||
            (normMob.length === 11 && d.phone === normMob) ||
            d.handle.toLowerCase() === lower ||
            d.handle.toLowerCase() === `@${lower}`
        );
        if (demoMatch) {
            return {
                ok: true,
                recipient: {
                    uid: demoMatch.uid,
                    maskedName: maskPersonName(demoMatch.firstName, demoMatch.lastName),
                    firstName: demoMatch.firstName,
                    lastName: demoMatch.lastName,
                    handle: demoMatch.handle,
                    phone: demoMatch.phone,
                    phoneMasked: maskPhone(demoMatch.phone),
                    kycVerified: true,
                    source: 'demo_directory'
                }
            };
        }

        return { ok: false, error: 'No registered E-Bulsa account found for that number or handle.' };
    }

    async function sendMoneyAtomic({ recipientUid, recipient, amountCentavos, rail = 'express', note = '' }) {
        const sender = getActiveUser();
        if (!sender) return { ok: false, error: 'Please log in to your E-Bulsa account.' };

        const cents = Money.ensureCentavos(amountCentavos);
        const check = Validators.validateTransfer(sender, {
            recipient: recipient || recipientUid,
            amountCentavos: cents,
            rail,
            note
        });
        if (!check.ok) return check;
        const d = check.data;

        // Resolve verified recipient (prevent self-transfer)
        let resolvedRec = null;
        if (recipientUid) {
            const lookup = await lookupRecipientAsync(`uid:${recipientUid}`);
            if (lookup.ok) resolvedRec = lookup.recipient;
        }
        if (!resolvedRec && d.recipient) {
            const lookup = await lookupRecipientAsync(d.recipient);
            if (!lookup.ok && lookup.error && lookup.error.toLowerCase().includes('self-transfer')) {
                return lookup;
            }
            if (lookup.ok) resolvedRec = lookup.recipient;
        }

        const fb = global.EBulsaFirebase;
        if (fb && fb.isConfigured() && resolvedRec && resolvedRec.source === 'firestore') {
            const cloudRes = await fb.transferFunds({
                senderUid: sender.cloudUid || sender.id,
                receiverUid: resolvedRec.uid,
                amountPhp: Money.fromCentavos(d.amountCentavos),
                feePhp: Money.fromCentavos(d.feeCentavos),
                rail: d.railLabel,
                note: d.note
            });
            if (!cloudRes.ok) return cloudRes;

            // Mirror immediately into local state while onSnapshot confirms
            const localMirror = mutateActiveUser((user) => {
                user.mainPocketCentavos = Money.toCentavos(cloudRes.nextSenderBal);
                user.totalOutCentavos = Money.add(user.totalOutCentavos, d.totalCentavos);
                const stamp = formatNowStamp();
                const tx = appendLedgerEntry(user, {
                    entryType: 'DEBIT',
                    title: resolvedRec.maskedName,
                    amountCentavos: d.totalCentavos,
                    principalCentavos: d.amountCentavos,
                    feeCentavos: d.feeCentavos,
                    direction: 'out',
                    statusLabel: 'Sent (Cloud Synced)',
                    method: d.railLabel,
                    category: 'Transfers',
                    note: d.note || `Transfer to ${resolvedRec.maskedName} (${resolvedRec.phoneMasked})`
                });
                pushAlert(user, `Sent ${Money.formatCentavos(d.totalCentavos)}`, `${resolvedRec.maskedName} · ${stamp.shortDate}`, {
                    category: 'out',
                    route: 'activity'
                });
                return { tx };
            });

            return {
                ok: true,
                cloudSynced: true,
                receipt: {
                    reference: cloudRes.reference,
                    txId: cloudRes.txId,
                    dateFull: formatNowStamp().fullDate,
                    recipientMasked: cloudRes.receiverMasked,
                    recipientHandle: cloudRes.receiverHandle,
                    recipientPhoneMasked: cloudRes.receiverPhoneMasked,
                    railLabel: d.railLabel,
                    amountCentavos: d.amountCentavos,
                    feeCentavos: d.feeCentavos,
                    totalCentavos: d.totalCentavos,
                    note: d.note,
                    balanceAfterCentavos: Money.toCentavos(cloudRes.nextSenderBal)
                },
                tx: localMirror.tx
            };
        }

        // Local Multi-Account Atomic Transfer (debits sender AND credits receiver if registered locally!)
        const accounts = Storage.loadAccounts();
        const sIdx = accounts.findIndex((a) => a.id === sender.id);
        if (sIdx === -1) return { ok: false, error: 'Active session expired. Please log in again.' };
        const liveSender = accounts[sIdx];

        const recheck = Validators.validateTransfer(liveSender, {
            recipient: d.recipient,
            amountCentavos: d.amountCentavos,
            rail: d.rail,
            note: d.note
        });
        if (!recheck.ok) return recheck;

        const rIdx = resolvedRec && resolvedRec.localAccountId
            ? accounts.findIndex((a) => a.id === resolvedRec.localAccountId)
            : -1;
        if (rIdx === sIdx) {
            return { ok: false, error: 'Self-transfers are not allowed. Choose another E-Bulsa recipient.' };
        }

        const stamp = formatNowStamp();
        const displayName = resolvedRec ? resolvedRec.maskedName : d.recipient;
        const recHandle = resolvedRec ? resolvedRec.handle : '';
        const recPhoneMasked = resolvedRec ? resolvedRec.phoneMasked : '';

        liveSender.mainPocketCentavos = Money.sub(liveSender.mainPocketCentavos, d.totalCentavos);
        liveSender.totalOutCentavos = Money.add(liveSender.totalOutCentavos, d.totalCentavos);

        const senderTx = appendLedgerEntry(liveSender, {
            entryType: 'DEBIT',
            title: displayName,
            amountCentavos: d.totalCentavos,
            principalCentavos: d.amountCentavos,
            feeCentavos: d.feeCentavos,
            direction: 'out',
            statusLabel: 'Sent',
            method: d.railLabel,
            category: 'Transfers',
            note: d.note || `Transfer to ${displayName}`
        });

        pushAlert(liveSender, `Sent ${Money.formatCentavos(d.totalCentavos)}`, `${displayName} · ${stamp.shortDate}`, {
            category: 'out',
            route: 'activity'
        });

        // Update recent contacts
        liveSender.contacts = liveSender.contacts || [];
        const existingContact = liveSender.contacts.find((c) =>
            (recHandle && c.handle.toLowerCase() === recHandle.toLowerCase()) ||
            (resolvedRec && resolvedRec.phone && Sec.normalizePHMobile(c.mobile) === resolvedRec.phone)
        );
        if (existingContact) {
            existingContact.lastSentCentavos = d.amountCentavos;
        } else if (resolvedRec) {
            liveSender.contacts.unshift({
                name: resolvedRec.maskedName,
                mobile: Sec.formatPHMobileDisplay(resolvedRec.phone),
                handle: resolvedRec.handle,
                lastSentCentavos: d.amountCentavos
            });
            if (liveSender.contacts.length > 5) liveSender.contacts.length = 5;
        }

        // Atomically credit local receiver account too (live cross-tab sync via localStorage event!)
        if (rIdx !== -1) {
            const liveReceiver = accounts[rIdx];
            liveReceiver.mainPocketCentavos = Money.add(liveReceiver.mainPocketCentavos, d.amountCentavos);
            liveReceiver.totalInCentavos = Money.add(liveReceiver.totalInCentavos, d.amountCentavos);
            const senderMasked = maskPersonName(liveSender.firstName, liveSender.lastName);
            appendLedgerEntry(liveReceiver, {
                entryType: 'CREDIT',
                title: `From ${senderMasked}`,
                amountCentavos: d.amountCentavos,
                principalCentavos: d.amountCentavos,
                feeCentavos: 0,
                direction: 'in',
                statusLabel: 'Received',
                method: d.railLabel,
                category: 'Transfers',
                note: d.note || `Received from ${senderMasked}`
            });
            pushAlert(liveReceiver, `+${Money.formatCentavos(d.amountCentavos)} received`, `From ${senderMasked} · ${stamp.shortDate}`, {
                category: 'in',
                route: 'activity'
            });
            accounts[rIdx] = liveReceiver;
        }

        accounts[sIdx] = liveSender;
        Storage.saveAccounts(accounts);
        emitChange();

        return {
            ok: true,
            cloudSynced: false,
            receipt: {
                reference: senderTx.reference,
                txId: senderTx.id,
                dateFull: senderTx.dateFull,
                recipientMasked: displayName,
                recipientHandle: recHandle,
                recipientPhoneMasked: recPhoneMasked,
                railLabel: d.railLabel,
                amountCentavos: d.amountCentavos,
                feeCentavos: d.feeCentavos,
                totalCentavos: d.totalCentavos,
                note: d.note,
                balanceAfterCentavos: liveSender.mainPocketCentavos
            },
            tx: senderTx
        };
    }

    /* ==================== E-PLIANCES REWARDS: 1:1 POINTS -> E-BULSA CASH ==================== */
    async function convertPointsToCashAtomic(pointsToConvert) {
        const active = getActiveUser();
        if (!active) return { ok: false, error: 'Please log in to convert E-Pliances points.' };

        const pts = Math.floor(Number(pointsToConvert) || 0);
        if (pts < 100) {
            return { ok: false, error: 'Minimum conversion is 100 E-Pliances points (₱100.00).' };
        }
        const avail = Math.max(0, Math.floor(Number(active.availablePoints) || 0));
        if (pts > avail) {
            return { ok: false, error: `You only have ${avail.toLocaleString('en-PH')} available points.` };
        }

        const fb = global.EBulsaFirebase;
        if (fb && fb.isConfigured()) {
            const cloudRes = await fb.convertPointsToCash({
                uid: active.cloudUid || active.id,
                points: pts
            });
            if (!cloudRes.ok && !cloudRes.skipped) return cloudRes;
        }

        const addCentavos = Money.toCentavos(pts);
        return mutateActiveUser((user) => {
            const curPts = Math.max(0, Math.floor(Number(user.availablePoints) || 0));
            if (pts > curPts) {
                return { ok: false, error: `Insufficient points (${curPts} available).` };
            }
            user.availablePoints = curPts - pts;
            user.mainPocketCentavos = Money.add(user.mainPocketCentavos, addCentavos);
            user.totalInCentavos = Money.add(user.totalInCentavos, addCentavos);
            const stamp = formatNowStamp();
            const tx = appendLedgerEntry(user, {
                entryType: 'CREDIT',
                title: 'E-Pliances Points to Cash (1:1)',
                amountCentavos: addCentavos,
                principalCentavos: addCentavos,
                feeCentavos: 0,
                direction: 'in',
                statusLabel: 'Points Converted',
                method: `E-Pliances Rewards · ${user.loyaltyTier || 'Starter'}`,
                category: 'Cash In',
                note: `Converted ${pts.toLocaleString('en-PH')} pts → ${Money.formatCentavos(addCentavos, 2)}`
            });
            pushAlert(
                user,
                `+${Money.formatCentavos(addCentavos)} from E-Pliances Points`,
                `${pts.toLocaleString('en-PH')} pts converted 1:1 · ${stamp.shortDate}`,
                { category: 'in', route: 'home' }
            );
            return { tx, convertedPoints: pts, addedCentavos: addCentavos };
        });
    }

    async function completeKycForActiveUser({ idType, idNumber, frontImageData, faceSnapshot }) {
        const s2 = Validators.validateKycStep2({ idType, idNumber, frontImageData });
        if (!s2.ok) return s2;
        const d2 = s2.data;
        const res = mutateActiveUser((user) => {
            user.kycVerified = true;
            user.kycIdType = d2.idLabel;
            user.kycIdNumber = d2.idNumber;
            user.kycVerifiedAt = new Date().toISOString();
            user.kycFaceVerified = true;
            if (faceSnapshot) user.kycFaceThumb = faceSnapshot;
            const stamp = formatNowStamp();
            pushAlert(user, 'KYC Identity Verified', `${d2.idLabel} + Live Face Scan approved · ${stamp.shortDate}`, {
                category: 'security',
                route: 'account'
            });
            return {};
        });
        const fb = global.EBulsaFirebase;
        if (res.ok && res.user && fb && fb.isConfigured()) {
            await fb.patchUserProfile(res.user.cloudUid || res.user.id, {
                kycVerified: true,
                kycIdType: d2.idLabel,
                kycIdNumber: d2.idNumber
            });
        }
        return res;
    }

    function isCloudSyncActive() {
        return Boolean(global.EBulsaFirebase && global.EBulsaFirebase.isConfigured());
    }

    // Real-time Firestore onSnapshot hydrator: instantly updates balance, points, tier, & transactions across devices!
    function hydrateFromCloudSync(detail) {
        if (!detail || !detail.configured || !detail.uid || !detail.user) return;
        const accounts = Storage.loadAccounts();
        const idx = accounts.findIndex((a) => a.id === detail.uid || a.cloudUid === detail.uid);
        if (idx === -1) return;

        const u = accounts[idx];
        const c = detail.user;
        u.mainPocketCentavos = Money.toCentavos(c.balance || 0);
        u.annualSpend = Math.max(0, Number(c.annualSpend) || 0);
        u.loyaltyTier = c.loyaltyTier || computeLoyaltyTier(u.annualSpend);
        u.availablePoints = Math.max(0, Math.floor(Number(c.availablePoints) || 0));
        u.pendingPoints = Math.max(0, Math.floor(Number(c.pendingPoints) || 0));
        if (c.kycVerified !== undefined) u.kycVerified = Boolean(c.kycVerified);
        if (c.ebulsaCardNumber) u.ebulsaCardNumber = c.ebulsaCardNumber;
        if (c.biometricCredentialId) u.biometricCredentialId = c.biometricCredentialId;
        if (c.biometricEnabled !== undefined) u.biometricEnabled = Boolean(c.biometricEnabled);
        if (Array.isArray(detail.orders)) u.orders = detail.orders;

        // Merge cloud transactions (P2P transfers, E-Pliances purchases, points conversions)
        if (Array.isArray(detail.transactions) && detail.transactions.length) {
            const existingById = new Map((u.transactions || []).map((t) => [t.id, t]));
            detail.transactions.forEach((ct) => {
                if (existingById.has(ct.id)) return;
                const isIncoming = ct.receiverUid === detail.uid && ct.senderUid !== detail.uid;
                const amtCents = Money.toCentavos(ct.amount || 0);
                const feeCents = Money.toCentavos(ct.fee || 0);
                const createdMs = ct.createdAt && typeof ct.createdAt.toMillis === 'function'
                    ? ct.createdAt.toMillis()
                    : (Date.parse(ct.createdAt) || Date.now());
                const dt = new Date(createdMs);
                const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const shortDate = `${months[dt.getMonth()]} ${String(dt.getDate()).padStart(2, '0')}`;
                const title = ct.type === 'TRANSFER'
                    ? (isIncoming ? `From ${ct.senderName || 'E-Bulsa User'}` : (ct.receiverMasked || ct.receiverName || 'E-Bulsa Transfer'))
                    : (ct.merchantName || ct.type || 'E-Bulsa Activity');

                u.transactions.unshift({
                    id: ct.id,
                    seq: (u.transactions.length || 0) + 1,
                    entryType: isIncoming ? 'CREDIT' : 'DEBIT',
                    reversesRef: '',
                    title,
                    subtitle: `${shortDate} · ${ct.rail || ct.type || 'Cloud Sync'}`,
                    amountCentavos: isIncoming ? amtCents : Money.add(amtCents, feeCents),
                    principalCentavos: amtCents,
                    feeCentavos: isIncoming ? 0 : feeCents,
                    direction: isIncoming ? 'in' : 'out',
                    statusLabel: ct.status || (isIncoming ? 'Received' : 'Completed'),
                    dateFull: dt.toLocaleString('en-PH', { month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
                    monthLabel: `${months[dt.getMonth()]} ${dt.getFullYear()}`,
                    createdAtIso: dt.toISOString(),
                    reference: ct.reference || ct.id,
                    method: ct.rail || (ct.type === 'PURCHASE' ? 'E-Pliances Checkout' : 'E-Bulsa Cloud'),
                    category: ct.type === 'PURCHASE' ? 'Shopping' : (ct.type === 'POINTS_CONVERSION' ? 'Cash In' : 'Transfers'),
                    note: ct.note || '',
                    balanceAfterCentavos: u.mainPocketCentavos,
                    immutable: true
                });
            });
            u.totalInCentavos = Money.sumCentavos(u.transactions.filter((t) => t.direction === 'in'), (t) => t.amountCentavos);
            u.totalOutCentavos = Money.sumCentavos(u.transactions.filter((t) => t.direction === 'out'), (t) => t.amountCentavos);
        }

        accounts[idx] = u;
        Storage.saveAccounts(accounts);
        emitChange();
    }

    window.addEventListener('ebulsa:cloud-sync', (e) => hydrateFromCloudSync(e.detail));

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
        maskPersonName,
        maskPhone,
        computeLoyaltyTier,
        // Cloud & Biometrics
        isCloudSyncActive,
        loginWithBiometrics,
        saveBiometricEnrollment,
        disableBiometrics,
        // Account & auth
        loadAccounts: Storage.loadAccounts,
        findAccountByIdentifier,
        findAccountByMobile: findAccountByIdentifier,
        getActiveUser,
        registerAccount,
        registerKycAccount,
        completeKycForActiveUser,
        loginAccount,
        loginWithMpin: loginAccount,
        resetPassword,
        resetMpin: resetPassword,
        hasTransactionPin,
        setTransactionPin,
        verifyTransactionPin,
        logout,
        terminateAccount,
        // Ledger, P2P Transfers & E-Pliances Rewards
        getTransactionAuditMeta,
        lookupRecipientAsync,
        sendMoneyAtomic,
        convertPointsToCashAtomic,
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
