/*!
 * E-Bulsa — Security Hygiene, Sanitization & Salted PBKDF2 Credential Hashing (js/core/security.js)
 * • Zero hardcoded secrets; salted PBKDF2-SHA256 hashing via Web Crypto API for passwords & transaction PINs
 * • Strict user input sanitization, HTML escaping & safe URL validation
 */
(function (global) {
    'use strict';

    const PBKDF2_ITERATIONS = 100000;
    const SALT_BYTES = 16;

    function escapeHTML(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /** Strip control characters, HTML tags & collapse whitespace cleanly */
    function sanitizeText(raw, maxLen = 120) {
        return String(raw ?? '')
            .replace(/[\u0000-\u001F\u007F]/g, '')
            .replace(/[<>]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxLen);
    }

    function sanitizeEmail(raw) {
        return sanitizeText(raw, 120).toLowerCase();
    }

    function sanitizeNote(raw) {
        return sanitizeText(raw, 140);
    }

    function sanitizeUrl(raw) {
        const clean = String(raw ?? '').trim();
        if (!clean) return '';
        const normalized = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
        try {
            const parsed = new URL(normalized);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
            return parsed.href;
        } catch (_) {
            return '';
        }
    }

    function normalizePHMobile(raw) {
        let digits = String(raw ?? '').replace(/\D/g, '');
        if (digits.startsWith('639') && digits.length === 12) {
            digits = '0' + digits.slice(2);
        } else if (digits.startsWith('9') && digits.length === 10) {
            digits = '0' + digits;
        }
        return digits;
    }

    function formatPHMobileDisplay(mobile11, withCountry = false) {
        const d = normalizePHMobile(mobile11);
        if (d.length !== 11) return sanitizeText(mobile11, 20);
        const p1 = d.slice(1, 4);
        const p2 = d.slice(4, 7);
        const p3 = d.slice(7, 11);
        return withCountry ? `+63 ${p1} ${p2} ${p3}` : `0${p1} ${p2} ${p3}`;
    }

    function isValidPin(pin) {
        return /^\d{4,6}$/.test(String(pin ?? '').trim());
    }

    function bytesToHex(bytes) {
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
            out += bytes[i].toString(16).padStart(2, '0');
        }
        return out;
    }

    function hexToBytes(hex) {
        const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
        const out = new Uint8Array(Math.floor(clean.length / 2));
        for (let i = 0; i < out.length; i++) {
            out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    function generateSalt(byteLen = SALT_BYTES) {
        const bytes = new Uint8Array(byteLen);
        if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
            global.crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < byteLen; i++) {
                bytes[i] = Math.floor(Math.random() * 256);
            }
        }
        return bytesToHex(bytes);
    }

    function constantTimeEqual(a, b) {
        const strA = String(a ?? '');
        const strB = String(b ?? '');
        if (strA.length !== strB.length) return false;
        let diff = 0;
        for (let i = 0; i < strA.length; i++) {
            diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
        }
        return diff === 0;
    }

    /* Fallback salted iterative hash only when running on non-secure file:// where crypto.subtle is unavailable */
    function fallbackSaltedHash(secret, saltHex) {
        let h1 = 0x811c9dc5;
        let h2 = 0x9e3779b9;
        const input = `${saltHex}:${String(secret ?? '')}:ebulsa-kdf`;
        for (let round = 0; round < 2048; round++) {
            const payload = round === 0 ? input : `${h1.toString(16)}:${h2.toString(16)}:${saltHex}`;
            for (let i = 0; i < payload.length; i++) {
                const c = payload.charCodeAt(i);
                h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
                h2 = Math.imul(h2 ^ (c + round), 0x85ebca6b) >>> 0;
            }
        }
        return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
    }

    async function hashSecret(secret, existingSaltHex) {
        const salt = existingSaltHex || generateSalt();
        const rawSecret = String(secret ?? '');

        if (global.crypto && global.crypto.subtle && typeof TextEncoder !== 'undefined') {
            try {
                const enc = new TextEncoder();
                const keyMaterial = await global.crypto.subtle.importKey(
                    'raw',
                    enc.encode(rawSecret),
                    { name: 'PBKDF2' },
                    false,
                    ['deriveBits']
                );
                const derived = await global.crypto.subtle.deriveBits(
                    {
                        name: 'PBKDF2',
                        salt: hexToBytes(salt),
                        iterations: PBKDF2_ITERATIONS,
                        hash: 'SHA-256'
                    },
                    keyMaterial,
                    256
                );
                return {
                    algo: 'PBKDF2-SHA256',
                    iterations: PBKDF2_ITERATIONS,
                    salt,
                    hash: bytesToHex(new Uint8Array(derived))
                };
            } catch (_) { /* fall through to fallback */ }
        }

        return {
            algo: 'FNV-KDF-FALLBACK',
            iterations: 2048,
            salt,
            hash: fallbackSaltedHash(rawSecret, salt)
        };
    }

    async function verifySecret(secret, record) {
        if (!record || !record.salt || !record.hash) return false;
        const rawSecret = String(secret ?? '');

        if (record.algo === 'PBKDF2-SHA256' && global.crypto && global.crypto.subtle && typeof TextEncoder !== 'undefined') {
            try {
                const enc = new TextEncoder();
                const keyMaterial = await global.crypto.subtle.importKey(
                    'raw',
                    enc.encode(rawSecret),
                    { name: 'PBKDF2' },
                    false,
                    ['deriveBits']
                );
                const derived = await global.crypto.subtle.deriveBits(
                    {
                        name: 'PBKDF2',
                        salt: hexToBytes(record.salt),
                        iterations: Number(record.iterations) || PBKDF2_ITERATIONS,
                        hash: 'SHA-256'
                    },
                    keyMaterial,
                    256
                );
                return constantTimeEqual(bytesToHex(new Uint8Array(derived)), record.hash);
            } catch (_) {
                return false;
            }
        }

        if (record.algo === 'FNV-KDF-FALLBACK') {
            return constantTimeEqual(fallbackSaltedHash(rawSecret, record.salt), record.hash);
        }

        return false;
    }

    global.EBulsaSecurity = Object.freeze({
        escapeHTML,
        sanitizeText,
        sanitizeEmail,
        sanitizeNote,
        sanitizeUrl,
        normalizePHMobile,
        formatPHMobileDisplay,
        isValidPin,
        generateSalt,
        hashSecret,
        verifySecret
    });
})(window);
