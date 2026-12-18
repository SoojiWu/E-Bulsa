/*!
 * E-Bulsa — Pure Domain & Transaction Validation Rules (js/core/validators.js)
 * • Strictly separated from UI rendering and persistence
 * • Validates all monetary checks using integer centavos
 */
(function (global) {
    'use strict';

    const Money = global.EBulsaMoney;
    const Sec = global.EBulsaSecurity;

    const MAX_CASHIN_CENTAVOS = 10000000; // ₱100,000.00
    const INSTAPAY_FEE_CENTAVOS = 1500;   // ₱15.00
    const MIN_KYC_AGE = 18;
    const MIN_POINTS_CONVERT = 100;

    const OFFICIAL_PH_IDS = Object.freeze([
        { id: 'philsys', label: 'Philippine National ID (PhilSys / ePhilID)' },
        { id: 'passport', label: 'Philippine Passport' },
        { id: 'drivers_license', label: "LTO Driver's License" },
        { id: 'umid_sss', label: 'UMID / SSS ID' },
        { id: 'prc', label: 'PRC ID' },
        { id: 'postal', label: 'Postal ID' },
        { id: 'voters', label: "COMELEC Voter's ID" },
        { id: 'tin_philhealth', label: 'TIN / PhilHealth ID' }
    ]);

    function calculateAgeFromDob(dobStr) {
        if (!dobStr) return null;
        const parts = String(dobStr).split('-').map(Number);
        if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
        const [y, m, d] = parts;
        const birth = new Date(y, m - 1, d);
        if (Number.isNaN(birth.getTime())) return null;
        const today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        const mDiff = today.getMonth() - birth.getMonth();
        if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
            age -= 1;
        }
        return age;
    }

    function evaluatePasswordStrength(password) {
        const s = String(password || '');
        let score = 0;
        if (s.length >= 8) score += 1;
        if (/[A-Z]/.test(s) && /[a-z]/.test(s)) score += 1;
        if (/\d/.test(s)) score += 1;
        if (/[^A-Za-z0-9]/.test(s)) score += 1;
        const labels = ['Too short', 'Weak', 'Fair', 'Strong', 'Very Strong'];
        return { score, label: labels[score] || 'Weak' };
    }

    function validateKycIdentity({ firstName, middleName, noMiddleName, lastName, dateOfBirth }) {
        const fName = Sec.sanitizeText(firstName || '', 50);
        const mName = noMiddleName ? '' : Sec.sanitizeText(middleName || '', 50);
        const lName = Sec.sanitizeText(lastName || '', 50);

        if (fName.length < 2) {
            return { ok: false, field: 'kyc-first-name', error: 'Please enter your legal First Name (at least 2 characters).' };
        }
        if (!noMiddleName && mName.length > 0 && mName.length < 2) {
            return { ok: false, field: 'kyc-middle-name', error: 'Enter your Middle Name or check "No Middle Name".' };
        }
        if (lName.length < 2) {
            return { ok: false, field: 'kyc-last-name', error: 'Please enter your legal Last Name / Surname.' };
        }

        const age = calculateAgeFromDob(dateOfBirth);
        if (age === null) {
            return { ok: false, field: 'kyc-dob', error: 'Please select your Date of Birth.' };
        }
        if (age < MIN_KYC_AGE) {
            return {
                ok: false,
                field: 'kyc-dob',
                error: `You must be at least ${MIN_KYC_AGE} years old to open an E-Bulsa KYC wallet (calculated age: ${Math.max(0, age)}).`
            };
        }
        if (age > 120) {
            return { ok: false, field: 'kyc-dob', error: 'Please enter a valid Date of Birth.' };
        }

        return {
            ok: true,
            data: {
                firstName: fName,
                middleName: mName,
                lastName: lName,
                dateOfBirth: String(dateOfBirth),
                age
            }
        };
    }

    function validateKycContact({ mobile, email }) {
        const rawMob = Sec.sanitizeText(mobile || '', 24);
        const normMob = Sec.normalizePHMobile(rawMob);
        if (!/^09\d{9}$/.test(normMob)) {
            return {
                ok: false,
                field: 'kyc-mobile',
                error: 'Enter a valid Philippine mobile number (+63 9XX XXX XXXX or 09XXXXXXXXX).'
            };
        }

        const cleanEmail = Sec.sanitizeEmail(email);
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return { ok: false, field: 'kyc-email', error: 'Please enter a valid email address.' };
        }

        return {
            ok: true,
            data: {
                mobile: normMob,
                email: cleanEmail
            }
        };
    }

    function validateKycSecurity({ password, confirmPassword, mpin }) {
        const secret = String(password ?? '');
        if (secret.length < 8 || !/[A-Za-z]/.test(secret) || !/\d/.test(secret)) {
            return {
                ok: false,
                field: 'kyc-password',
                error: 'Password must be at least 8 characters and include both letters and numbers.'
            };
        }
        if (confirmPassword !== undefined && secret !== String(confirmPassword)) {
            return { ok: false, field: 'kyc-confirm-password', error: 'Passwords do not match.' };
        }

        const cleanMpin = String(mpin ?? '').trim();
        if (!/^\d{6}$/.test(cleanMpin)) {
            return { ok: false, field: 'kyc-mpin', error: 'MPIN must be exactly 6 numeric digits (0–9).' };
        }

        return {
            ok: true,
            data: {
                password: secret,
                pin: cleanMpin
            }
        };
    }

    function validateKycStep1({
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
    }) {
        const idCheck = validateKycIdentity({ firstName, middleName, noMiddleName, lastName, dateOfBirth });
        if (!idCheck.ok) return idCheck;
        const contactCheck = validateKycContact({ mobile, email });
        if (!contactCheck.ok) return contactCheck;
        const secCheck = validateKycSecurity({ password, confirmPassword, mpin });
        if (!secCheck.ok) return secCheck;

        return {
            ok: true,
            data: {
                ...idCheck.data,
                ...contactCheck.data,
                ...secCheck.data
            }
        };
    }

    function validateKycStep2({ idType, idNumber, frontImageData }) {
        const validType = OFFICIAL_PH_IDS.find((x) => x.id === idType);
        if (!validType) {
            return { ok: false, field: 'kyc-id-type', error: 'Please select an official Philippine government ID.' };
        }
        const cleanIdNum = Sec.sanitizeText(idNumber || '', 40);
        if (cleanIdNum.length < 5) {
            return { ok: false, field: 'kyc-id-number', error: 'Enter your valid ID number (at least 5 characters).' };
        }
        if (!frontImageData) {
            return { ok: false, field: 'kyc-id-front', error: 'Capture or upload a clear photo of the front of your ID.' };
        }
        return {
            ok: true,
            data: {
                idType: validType.id,
                idLabel: validType.label,
                idNumber: cleanIdNum,
                frontImageData
            }
        };
    }

    function validateRegistration({ fullName, firstName, lastName, email, mobile, password, pin }) {
        let fName = Sec.sanitizeText(firstName || '', 50);
        let lName = Sec.sanitizeText(lastName || '', 50);
        if (!fName && fullName) {
            const parts = Sec.sanitizeText(fullName, 80).split(/\s+/);
            fName = parts[0] || '';
            lName = parts.slice(1).join(' ');
        }
        if (!fName) {
            return { ok: false, error: 'Please enter your full name.' };
        }

        const cleanEmail = Sec.sanitizeEmail(email);
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return { ok: false, error: 'Please enter a valid email address.' };
        }

        const rawMob = Sec.sanitizeText(mobile || '', 24);
        const normMob = rawMob ? Sec.normalizePHMobile(rawMob) : '';
        if (rawMob && !/^09\d{9}$/.test(normMob)) {
            return { ok: false, error: 'Please enter a valid PH mobile number (e.g. 0917 123 4567).' };
        }

        const secret = String(password ?? '');
        if (secret.length < 6) {
            return { ok: false, error: 'Password must be at least 6 characters.' };
        }

        const cleanPin = String(pin ?? '').trim();
        if (!Sec.isValidPin(cleanPin)) {
            return { ok: false, error: 'Transaction PIN must be 4 to 6 numeric digits.' };
        }

        return {
            ok: true,
            data: {
                firstName: fName,
                lastName: lName,
                email: cleanEmail,
                mobile: normMob,
                password: secret,
                pin: cleanPin
            }
        };
    }

    function validateLogin(identifier, password, pin) {
        const cleanId = Sec.sanitizeText(identifier, 120);
        if (!cleanId) {
            return { ok: false, error: 'Please enter your email or mobile number.' };
        }
        if (!String(password || '')) {
            return { ok: false, error: 'Please enter your password.' };
        }
        const cleanPin = String(pin ?? '').trim();
        if (!Sec.isValidPin(cleanPin)) {
            return { ok: false, error: 'Please enter your 4- to 6-digit numeric Transaction PIN.' };
        }
        return { ok: true, data: { identifier: cleanId, password: String(password), pin: cleanPin } };
    }

    function validatePasswordReset(identifier, newPassword) {
        const cleanId = Sec.sanitizeText(identifier, 120);
        if (!cleanId) {
            return { ok: false, error: 'Please enter your registered email or mobile number.' };
        }
        if (String(newPassword || '').length < 6) {
            return { ok: false, error: 'New password must be at least 6 characters.' };
        }
        return { ok: true, data: { identifier: cleanId, newPassword: String(newPassword) } };
    }

    function getRailFeeCentavos(rail) {
        return rail === 'instapay' ? INSTAPAY_FEE_CENTAVOS : 0;
    }

    function getRailLabel(rail) {
        if (rail === 'instapay') return 'InstaPay';
        if (rail === 'pesonet') return 'PESONet';
        return 'E-Bulsa Express';
    }

    function validateCashIn(amountCentavos) {
        const cents = Money.ensureCentavos(amountCentavos);
        if (cents <= 0) {
            return { ok: false, error: 'Enter a Cash In amount greater than \u20B10.00.' };
        }
        if (cents > MAX_CASHIN_CENTAVOS) {
            return { ok: false, error: `Single Cash In exceeds the ${Money.formatCentavos(MAX_CASHIN_CENTAVOS, 0)} daily bank cap.` };
        }
        return { ok: true, amountCentavos: cents };
    }

    function validateWithdrawal(user, amountCentavos) {
        const cents = Money.ensureCentavos(amountCentavos);
        if (cents <= 0) {
            return { ok: false, error: 'Enter a withdrawal amount greater than \u20B10.00.' };
        }
        const capCentavos = Money.ensureCentavos(user.security && user.security.dailyCapCentavos);
        if (capCentavos > 0 && cents > capCentavos) {
            return { ok: false, error: `Amount exceeds your ${Money.formatCentavos(capCentavos, 0)}/day security cap (Account > Security).` };
        }
        const available = Money.ensureCentavos(user.mainPocketCentavos);
        if (available < cents) {
            return { ok: false, error: `Insufficient Main Pocket balance (${Money.formatCentavos(available)}).` };
        }
        return { ok: true, amountCentavos: cents, feeCentavos: 0, totalCentavos: cents };
    }

    function validateTransfer(user, { recipient, amountCentavos, rail, note }) {
        const cleanRec = Sec.sanitizeText(recipient, 80);
        if (!cleanRec) {
            return { ok: false, error: 'Enter a recipient mobile number or @username.' };
        }
        const cents = Money.ensureCentavos(amountCentavos);
        if (cents <= 0) {
            return { ok: false, error: 'Enter an amount greater than \u20B10.00.' };
        }
        const feeCentavos = getRailFeeCentavos(rail);
        const totalCentavos = Money.add(cents, feeCentavos);
        const capCentavos = Money.ensureCentavos(user.security && user.security.dailyCapCentavos);
        if (capCentavos > 0 && totalCentavos > capCentavos) {
            return { ok: false, error: `Amount exceeds your ${Money.formatCentavos(capCentavos, 0)}/day security cap (Account > Security).` };
        }
        const available = Money.ensureCentavos(user.mainPocketCentavos);
        if (available < totalCentavos) {
            return { ok: false, error: `Insufficient Main Pocket balance (${Money.formatCentavos(available)}). Cash in first.` };
        }
        return {
            ok: true,
            data: {
                recipient: cleanRec,
                amountCentavos: cents,
                feeCentavos,
                totalCentavos,
                rail: rail || 'express',
                railLabel: getRailLabel(rail),
                note: Sec.sanitizeNote(note || '')
            }
        };
    }

    function validateBillPayment(user, amountCentavos) {
        const cents = Money.ensureCentavos(amountCentavos);
        if (cents <= 0) {
            return { ok: false, error: 'Enter a bill/load amount greater than \u20B10.00.' };
        }
        if (user.cards && user.cards.physical && user.cards.physical.frozen) {
            return { ok: false, error: 'Your E-Bulsa Card is frozen. Unfreeze it on the Cards page to pay bills/QR.' };
        }
        const pLimit = Money.ensureCentavos(user.cards && user.cards.physical && user.cards.physical.limitCentavos);
        if (pLimit > 0 && cents > pLimit) {
            return { ok: false, error: `Exceeds your E-Bulsa Card daily limit (${Money.formatCentavos(pLimit, 0)}). Adjust it on Cards.` };
        }
        const available = Money.ensureCentavos(user.mainPocketCentavos);
        if (available < cents) {
            return { ok: false, error: `Insufficient Main Pocket balance (${Money.formatCentavos(available)}). Cash in first.` };
        }
        return { ok: true, amountCentavos: cents, feeCentavos: 0, totalCentavos: cents };
    }

    function validateStashTransfer(user, { stashId, amountCentavos, direction, goalCentavos }) {
        const stash = (user.stashes || []).find((s) => s.id === stashId);
        if (!stash) {
            return { ok: false, error: 'Savings stash not found.' };
        }
        const cents = Money.ensureCentavos(amountCentavos);
        if (cents <= 0) {
            if (goalCentavos !== undefined && Money.ensureCentavos(goalCentavos) >= 0) {
                return { ok: true, goalOnly: true, stash, goalCentavos: Money.ensureCentavos(goalCentavos) };
            }
            return { ok: false, error: 'Enter an amount greater than \u20B10.00.' };
        }
        if (direction === 'toMain') {
            if (Money.ensureCentavos(stash.savedCentavos) < cents) {
                return { ok: false, error: `Stash only has ${Money.formatCentavos(stash.savedCentavos)} available.` };
            }
        } else {
            const available = Money.ensureCentavos(user.mainPocketCentavos);
            if (available < cents) {
                return { ok: false, error: `Insufficient Main Pocket balance (${Money.formatCentavos(available)}). Cash in first.` };
            }
        }
        return {
            ok: true,
            goalOnly: false,
            stash,
            amountCentavos: cents,
            feeCentavos: 0,
            totalCentavos: cents,
            goalCentavos: goalCentavos !== undefined ? Money.ensureCentavos(goalCentavos) : undefined
        };
    }

    global.EBulsaValidators = Object.freeze({
        MAX_CASHIN_CENTAVOS,
        INSTAPAY_FEE_CENTAVOS,
        MIN_KYC_AGE,
        MIN_POINTS_CONVERT,
        OFFICIAL_PH_IDS,
        calculateAgeFromDob,
        evaluatePasswordStrength,
        validateKycIdentity,
        validateKycContact,
        validateKycSecurity,
        validateKycStep1,
        validateKycStep2,
        getRailFeeCentavos,
        getRailLabel,
        validateRegistration,
        validateLogin,
        validatePasswordReset,
        validateCashIn,
        validateWithdrawal,
        validateTransfer,
        validateBillPayment,
        validateStashTransfer
    });
})(window);
