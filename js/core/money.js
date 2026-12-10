/*!
 * E-Bulsa — Exact Integer Minor-Unit Money Engine (js/core/money.js)
 * • Stores and computes all monetary values strictly as integer centavos (1 PHP = 100 centavos)
 * • Eliminates floating-point precision drift across transfers, fees, caps, stashes & ledger totals
 */
(function (global) {
    'use strict';

    const CURRENCY_SYMBOL = '\u20B1';
    const MINOR_UNITS_PER_MAJOR = 100;

    function toCentavos(majorValue) {
        if (typeof majorValue === 'number') {
            if (!Number.isFinite(majorValue)) return 0;
            return Math.round(majorValue * MINOR_UNITS_PER_MAJOR);
        }
        return parseInputToCentavos(majorValue);
    }

    /**
     * Exact string decimal parser -> integer centavos without binary float rounding error.
     * Examples: "1,234.56" -> 123456, "19.99" -> 1999, "500" -> 50000, ".5" -> 50
     */
    function parseInputToCentavos(raw) {
        const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
        if (!cleaned) return 0;

        const parts = cleaned.split('.');
        const wholeStr = parts[0] || '0';
        const fracRaw = parts.length > 1 ? parts.slice(1).join('') : '';

        const whole = parseInt(wholeStr, 10);
        if (!Number.isFinite(whole) || whole < 0) return 0;

        const paddedFrac = (fracRaw + '00').slice(0, 2);
        const frac = parseInt(paddedFrac, 10) || 0;

        // Round half-up if a 3rd decimal digit >= 5 was supplied
        const thirdDigit = fracRaw.length > 2 ? parseInt(fracRaw.charAt(2), 10) || 0 : 0;
        const carry = thirdDigit >= 5 ? 1 : 0;

        const total = whole * MINOR_UNITS_PER_MAJOR + frac + carry;
        return Number.isSafeInteger(total) ? total : 0;
    }

    function ensureCentavos(val) {
        const n = Number(val);
        if (!Number.isFinite(n)) return 0;
        return Math.trunc(n);
    }

    function fromCentavos(centavos) {
        return ensureCentavos(centavos) / MINOR_UNITS_PER_MAJOR;
    }

    function add(aCentavos, bCentavos) {
        return ensureCentavos(aCentavos) + ensureCentavos(bCentavos);
    }

    function sub(aCentavos, bCentavos) {
        return ensureCentavos(aCentavos) - ensureCentavos(bCentavos);
    }

    function clampNonNegative(centavos) {
        const c = ensureCentavos(centavos);
        return c < 0 ? 0 : c;
    }

    function sumCentavos(list, selector) {
        if (!Array.isArray(list)) return 0;
        let total = 0;
        for (let i = 0; i < list.length; i++) {
            const val = typeof selector === 'function' ? selector(list[i]) : list[i];
            total += ensureCentavos(val);
        }
        return total;
    }

    function formatCentavos(centavos, decimals = 2) {
        const safe = ensureCentavos(centavos);
        const negative = safe < 0;
        const abs = Math.abs(safe);
        const whole = Math.floor(abs / MINOR_UNITS_PER_MAJOR);
        const minor = abs % MINOR_UNITS_PER_MAJOR;

        const formattedWhole = whole.toLocaleString('en-PH');
        const sign = negative ? '-' : '';
        if (decimals <= 0) {
            const roundedWhole = minor >= 50 ? whole + 1 : whole;
            return `${sign}${CURRENCY_SYMBOL}${roundedWhole.toLocaleString('en-PH')}`;
        }
        return `${sign}${CURRENCY_SYMBOL}${formattedWhole}.${String(minor).padStart(2, '0')}`;
    }

    function formatPHP(majorValue, decimals = 2) {
        return formatCentavos(toCentavos(majorValue), decimals);
    }

    function formatInputCentavos(centavos) {
        const abs = Math.abs(ensureCentavos(centavos));
        const whole = Math.floor(abs / MINOR_UNITS_PER_MAJOR);
        const minor = abs % MINOR_UNITS_PER_MAJOR;
        return `${whole.toLocaleString('en-PH')}.${String(minor).padStart(2, '0')}`;
    }

    global.EBulsaMoney = Object.freeze({
        CURRENCY_SYMBOL,
        MINOR_UNITS_PER_MAJOR,
        toCentavos,
        parseInputToCentavos,
        ensureCentavos,
        fromCentavos,
        add,
        sub,
        clampNonNegative,
        sumCentavos,
        formatCentavos,
        formatPHP,
        formatInputCentavos
    });
})(window);
