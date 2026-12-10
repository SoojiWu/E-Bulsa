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
