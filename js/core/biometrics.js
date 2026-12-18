/*!
 * E-Bulsa — Real Device Biometrics via WebAuthn Platform Authenticator (js/core/biometrics.js)
 * • Triggers real Windows Hello Face/Fingerprint, Mac Touch ID, Android Fingerprint, or iOS Face ID
 * • Uses navigator.credentials.create() & navigator.credentials.get() with:
 *     authenticatorAttachment: "platform", userVerification: "required"
 * • Gracefully degrades on unsupported browsers or non-HTTPS/non-localhost contexts to 6-digit MPIN
 */
(function (global) {
    'use strict';

    const CRED_MAP_KEY = 'ebulsa_webauthn_creds_v1';

    function bufferToBase64Url(buf) {
        const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function base64UrlToUint8Array(base64url) {
        const padded = String(base64url || '')
            .replace(/-/g, '+')
            .replace(/_/g, '/')
            .padEnd(Math.ceil(String(base64url || '').length / 4) * 4, '=');
        const binary = atob(padded);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    function randomBytes(len = 32) {
        const out = new Uint8Array(len);
        if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
            global.crypto.getRandomValues(out);
        } else {
            for (let i = 0; i < len; i++) out[i] = Math.floor(Math.random() * 256);
        }
        return out;
    }

    function loadCredentialMap() {
        try {
            const raw = localStorage.getItem(CRED_MAP_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    function saveCredentialMap(map) {
        try {
            localStorage.setItem(CRED_MAP_KEY, JSON.stringify(map));
        } catch (_) { /* ignore */ }
    }

    function getRpId() {
        const host = window.location.hostname;
        if (!host) return 'localhost';
        return host;
    }

    async function checkSupport() {
        const isSecure = window.isSecureContext || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if (!isSecure) {
            return {
                supported: false,
                platformAvailable: false,
                reason: 'Biometrics require HTTPS or localhost. Use your 6-digit MPIN on insecure origins.'
            };
        }
        if (typeof window.PublicKeyCredential === 'undefined' || !navigator.credentials) {
            return {
                supported: false,
                platformAvailable: false,
                reason: 'This browser does not support WebAuthn biometrics. You can use your 6-digit MPIN.'
            };
        }
        try {
            const platformAvailable = typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
                ? await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
                : false;

            return {
                supported: true,
                platformAvailable,
                reason: platformAvailable
                    ? 'Platform biometric sensor ready (Windows Hello / Touch ID / Face ID / Fingerprint).'
                    : 'No built-in fingerprint or face sensor detected on this device. 6-digit MPIN fallback is active.'
            };
        } catch (_) {
            return {
                supported: true,
                platformAvailable: false,
                reason: 'Unable to probe platform authenticator. 6-digit MPIN fallback is available.'
            };
        }
    }

    function mapWebAuthnError(err) {
        const name = err && err.name ? err.name : '';
        if (name === 'NotAllowedError') {
            return 'Biometric prompt was cancelled or timed out. You can try again or use your 6-digit MPIN.';
        }
        if (name === 'InvalidStateError') {
            return 'A biometric passkey is already enrolled on this device for this account.';
        }
        if (name === 'NotSupportedError') {
            return 'This device authenticator does not support required biometric algorithms.';
        }
        if (name === 'SecurityError') {
            return 'WebAuthn requires HTTPS or localhost domain context.';
        }
        return (err && err.message) || 'Device biometric authentication did not complete. Please use your 6-digit MPIN.';
    }

    async function registerBiometric({ userId, userName, displayName, modality = 'Biometric Passkey' }) {
        const support = await checkSupport();
        if (!support.supported) {
            return { ok: false, error: support.reason, unsupported: true };
        }
        if (!support.platformAvailable) {
            return { ok: false, error: support.reason, unsupported: true };
        }

        const enc = new TextEncoder();
        const uidBytes = enc.encode(String(userId || 'ebulsa-user')).slice(0, 64);

        try {
            const credential = await navigator.credentials.create({
                publicKey: {
                    challenge: randomBytes(32),
                    rp: {
                        name: 'E-Bulsa PH E-Wallet',
                        id: getRpId()
                    },
                    user: {
                        id: uidBytes,
                        name: String(userName || 'user@ebulsa.ph'),
                        displayName: String(displayName || 'E-Bulsa User')
                    },
                    pubKeyCredParams: [
                        { type: 'public-key', alg: -7 },   // ES256
                        { type: 'public-key', alg: -257 }  // RS256
                    ],
                    authenticatorSelection: {
                        authenticatorAttachment: 'platform',
                        userVerification: 'required',
                        residentKey: 'preferred'
                    },
                    timeout: 60000,
                    attestation: 'none'
                }
            });

            if (!credential || !credential.rawId) {
                return { ok: false, error: 'Device did not return a biometric credential.' };
            }

            const credentialId = bufferToBase64Url(credential.rawId);
            const record = {
                credentialId,
                userId: String(userId),
                userName: String(userName || ''),
                displayName: String(displayName || ''),
                modality,
                enrolledAt: new Date().toISOString()
            };

            const map = loadCredentialMap();
            map[String(userId)] = record;
            map.__lastActive = record;
            saveCredentialMap(map);

            return { ok: true, credentialId, record };
        } catch (err) {
            return { ok: false, error: mapWebAuthnError(err) };
        }
    }

    async function verifyBiometric({ userId, credentialId }) {
        const support = await checkSupport();
        if (!support.supported || !support.platformAvailable) {
            return { ok: false, error: support.reason, unsupported: true };
        }

        const map = loadCredentialMap();
        const stored = (userId && map[String(userId)]) || map.__lastActive || null;
        const targetCredId = credentialId || (stored && stored.credentialId) || '';
        if (!targetCredId) {
            return { ok: false, error: 'No biometric passkey is registered on this device yet.' };
        }

        try {
            const assertion = await navigator.credentials.get({
                publicKey: {
                    challenge: randomBytes(32),
                    rpId: getRpId(),
                    allowCredentials: [
                        {
                            type: 'public-key',
                            id: base64UrlToUint8Array(targetCredId),
                            transports: ['internal']
                        }
                    ],
                    userVerification: 'required',
                    timeout: 60000
                }
            });

            if (!assertion) {
                return { ok: false, error: 'Biometric verification returned no assertion.' };
            }

            return {
                ok: true,
                credentialId: targetCredId,
                userId: (stored && stored.userId) || userId || '',
                userName: (stored && stored.userName) || ''
            };
        } catch (err) {
            return { ok: false, error: mapWebAuthnError(err) };
        }
    }

    function getEnrolledForUser(userId) {
        const map = loadCredentialMap();
        if (userId && map[String(userId)]) return map[String(userId)];
        return null;
    }

    function getLastEnrolled() {
        const map = loadCredentialMap();
        return map.__lastActive || null;
    }

    function removeForUser(userId) {
        const map = loadCredentialMap();
        if (userId && map[String(userId)]) {
            delete map[String(userId)];
        }
        if (map.__lastActive && map.__lastActive.userId === String(userId)) {
            delete map.__lastActive;
        }
        saveCredentialMap(map);
    }

    global.EBulsaBiometrics = Object.freeze({
        checkSupport,
        registerBiometric,
        verifyBiometric,
        getEnrolledForUser,
        getLastEnrolled,
        removeForUser
    });
})(window);
