/**
 * ============================================================================
 * E-Bulsa x E-Pliances — Shared Cloud Firebase Bridge (Modular CDN v10.14.1)
 * ============================================================================
 *
 * SHARED PROJECT SETUP (Connect E-Bulsa & E-Pliances for real-time cross-device sync):
 * 1. Open Firebase Console (https://console.firebase.google.com/) and use the
 *    EXACT same Firebase project keys pasted in E-Commerce/js/firebase-config.js.
 * 2. Enable Authentication > Sign-in method > Email/Password.
 * 3. Enable Cloud Firestore with these shared collections:
 *      - users/{uid}        : { firstName, middleName, lastName, dateOfBirth, age,
 *                               phone, phoneNormalized, email, handle, ebulsaCardNumber,
 *                               balance, loyaltyTier, annualSpend, availablePoints,
 *                               pendingPoints, kycVerified, kycIdType, kycIdNumber,
 *                               biometricCredentialId, biometricEnabled, createdAt }
 *      - transactions/{txId}: { type, senderUid, receiverUid, senderName, receiverName,
 *                               merchantName, amount, fee, pointsEarned, rail, note,
 *                               reference, status, createdAt }
 *      - orders/{orderId}   : { uid, items, subtotal, discountFromPoints,
 *                               totalPaid, paymentMethod, pointsEarned,
 *                               status, createdAt }
 *
 * RECOMMENDED FIRESTORE SECURITY RULES (for cross-device P2P transfers & E-Pliances sync):
 *   rules_version = '2';
 *   service cloud.firestore {
 *     match /databases/{database}/documents {
 *       match /users/{uid} {
 *         // Authenticated users may read profiles for phone/QR recipient lookup (masked in UI)
 *         allow read: if request.auth != null;
 *         allow create: if request.auth != null && request.auth.uid == uid;
 *         // Owner can update own profile; another authenticated user may ONLY credit balance during P2P transfer
 *         allow update: if request.auth != null && (
 *           request.auth.uid == uid ||
 *           (
 *             request.resource.data.diff(resource.data).affectedKeys().hasOnly(['balance']) &&
 *             request.resource.data.balance > resource.data.balance
 *           )
 *         );
 *       }
 *       match /transactions/{txId} {
 *         allow read: if request.auth != null && (
 *           resource.data.senderUid == request.auth.uid ||
 *           resource.data.receiverUid == request.auth.uid
 *         );
 *         allow create: if request.auth != null && request.resource.data.senderUid == request.auth.uid;
 *       }
 *       match /orders/{orderId} {
 *         allow read: if request.auth != null && resource.data.uid == request.auth.uid;
 *         allow create, update: if request.auth != null && (
 *           request.resource.data.uid == request.auth.uid ||
 *           resource.data.uid == request.auth.uid
 *         );
 *       }
 *     }
 *   }
 * ============================================================================
 */

import {
    initializeApp,
    getApps,
    getApp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';

import {
    getAuth,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

import {
    getFirestore,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    getDocs,
    collection,
    query,
    where,
    onSnapshot,
    runTransaction,
    serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

/**
 * Paste the EXACT same Firebase config object used in E-Commerce/js/firebase-config.js.
 * While placeholder values remain, E-Bulsa seamlessly operates in Local Cross-Tab Sync Mode
 * while preserving 100% of KYC, WebAuthn, QR, P2P Transfer, and E-Pliances Rewards functionality.
 */
export const firebaseConfig = {
    apiKey: 'YOUR_FIREBASE_API_KEY',
    authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
    projectId: 'YOUR_PROJECT_ID',
    storageBucket: 'YOUR_PROJECT_ID.appspot.com',
    messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
    appId: 'YOUR_FIREBASE_APP_ID'
};

export function isFirebaseConfigured() {
    const required = ['apiKey', 'authDomain', 'projectId', 'appId'];
    return required.every((key) => {
        const val = String(firebaseConfig[key] || '').trim();
        return Boolean(val) && !val.startsWith('YOUR_') && !val.includes('YOUR_PROJECT_ID');
    });
}

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured()) {
    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
}

function normalizePHPhone(raw) {
    let digits = String(raw ?? '').replace(/\D/g, '');
    if (digits.startsWith('639') && digits.length === 12) digits = '0' + digits.slice(2);
    else if (digits.startsWith('9') && digits.length === 10) digits = '0' + digits;
    return digits;
}

function toE164PH(phone11) {
    const n = normalizePHPhone(phone11);
    return n.length === 11 && n.startsWith('09') ? `+63${n.slice(1)}` : n;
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
    const d = normalizePHPhone(phone11);
    if (d.length !== 11) return phone11 || '';
    return `${d.slice(0, 4)} ••• ${d.slice(-4)}`;
}

function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
}

function tsToMillis(ts) {
    if (!ts) return Date.now();
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.toDate === 'function') return ts.toDate().getTime();
    if (typeof ts === 'number') return ts;
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? Date.now() : parsed;
}

function computeLoyaltyTier(annualSpend) {
    const s = Number(annualSpend) || 0;
    if (s >= 75000) return 'Volt';
    if (s >= 25000) return 'Plus';
    return 'Starter';
}

function generateId(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function mapAuthError(err) {
    const code = err?.code || '';
    switch (code) {
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
            return 'Invalid email/phone or password. Please check your E-Bulsa credentials.';
        case 'auth/email-already-in-use':
            return 'An E-Bulsa account with this email already exists. Please log in instead.';
        case 'auth/weak-password':
            return 'Password must be at least 6 characters long.';
        case 'auth/network-request-failed':
            return 'Network error while reaching Firebase. Please verify your internet connection.';
        case 'auth/too-many-requests':
            return 'Too many attempts. Please wait a moment and try again.';
        default:
            return err?.message || 'Authentication failed. Please try again.';
    }
}

class EBulsaCloudBridge {
    constructor() {
        this.configured = isFirebaseConfigured();
        this.unsubs = [];
        this.currentUid = null;
        this.lastUserDoc = null;
        this.sentTxs = [];
        this.receivedTxs = [];
        this.orders = [];
        this.listeners = new Set();
        this.syncError = null;

        if (this.configured && auth) {
            onAuthStateChanged(auth, (fbUser) => {
                this._teardownSnapshots();
                if (!fbUser) {
                    this.currentUid = null;
                    this.lastUserDoc = null;
                    this.sentTxs = [];
                    this.receivedTxs = [];
                    this.orders = [];
                    this._notify();
                    return;
                }
                this.currentUid = fbUser.uid;
                this._attachSnapshots(fbUser.uid);
            });
        }
    }

    isConfigured() {
        return this.configured;
    }

    subscribe(cb) {
        this.listeners.add(cb);
        return () => this.listeners.delete(cb);
    }

    _notify() {
        const mergedTxMap = new Map();
        [...this.sentTxs, ...this.receivedTxs].forEach((tx) => {
            mergedTxMap.set(tx.id, tx);
        });
        const transactions = Array.from(mergedTxMap.values())
            .sort((a, b) => tsToMillis(b.createdAt) - tsToMillis(a.createdAt));

        const payload = {
            configured: this.configured,
            uid: this.currentUid,
            user: this.lastUserDoc,
            transactions,
            orders: [...this.orders],
            syncError: this.syncError
        };

        this.listeners.forEach((cb) => {
            try { cb(payload); } catch (_) { /* ignore */ }
        });
        window.dispatchEvent(new CustomEvent('ebulsa:cloud-sync', { detail: payload }));
    }

    _teardownSnapshots() {
        this.unsubs.forEach((fn) => {
            try { fn(); } catch (_) { /* ignore */ }
        });
        this.unsubs = [];
    }

    _attachSnapshots(uid) {
        if (!db || !uid) return;
        const userRef = doc(db, 'users', uid);

        const u1 = onSnapshot(
            userRef,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    this.lastUserDoc = { uid, ...data };
                    this.syncError = null;
                }
                this._notify();
            },
            (err) => {
                console.error('[E-Bulsa Cloud] User listener error:', err);
                this.syncError = 'Live cloud sync interrupted. Check Firestore rules or network.';
                this._notify();
            }
        );

        const sentQ = query(collection(db, 'transactions'), where('senderUid', '==', uid));
        const u2 = onSnapshot(
            sentQ,
            (snap) => {
                this.sentTxs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                this._notify();
            },
            (err) => console.error('[E-Bulsa Cloud] Sent tx listener error:', err)
        );

        const recvQ = query(collection(db, 'transactions'), where('receiverUid', '==', uid));
        const u3 = onSnapshot(
            recvQ,
            (snap) => {
                this.receivedTxs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                this._notify();
            },
            (err) => console.error('[E-Bulsa Cloud] Received tx listener error:', err)
        );

        const ordersQ = query(collection(db, 'orders'), where('uid', '==', uid));
        const u4 = onSnapshot(
            ordersQ,
            (snap) => {
                const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                rows.sort((a, b) => tsToMillis(b.createdAt) - tsToMillis(a.createdAt));
                this.orders = rows;
                this._notify();
            },
            (err) => console.error('[E-Bulsa Cloud] Orders listener error:', err)
        );

        this.unsubs.push(u1, u2, u3, u4);
    }

    async registerCloudAccount(profile) {
        if (!this.configured || !auth || !db) {
            return { ok: false, skipped: true };
        }
        try {
            const cred = await createUserWithEmailAndPassword(auth, profile.email, profile.password);
            const uid = cred.user.uid;
            const normPhone = normalizePHPhone(profile.phone);
            const userDoc = {
                firstName: profile.firstName,
                middleName: profile.middleName || '',
                lastName: profile.lastName,
                dateOfBirth: profile.dateOfBirth || '',
                age: Number(profile.age) || 18,
                phone: normPhone,
                phoneE164: toE164PH(normPhone),
                email: profile.email.toLowerCase(),
                handle: profile.handle,
                ebulsaCardNumber: profile.ebulsaCardNumber,
                balance: round2(profile.balance || 0),
                loyaltyTier: 'Starter',
                annualSpend: 0,
                availablePoints: Number(profile.availablePoints) || 0,
                pendingPoints: 0,
                kycVerified: Boolean(profile.kycVerified),
                kycIdType: profile.kycIdType || '',
                kycIdNumber: profile.kycIdNumber || '',
                kycVerifiedAt: profile.kycVerified ? serverTimestamp() : null,
                biometricCredentialId: profile.biometricCredentialId || '',
                biometricEnabled: Boolean(profile.biometricEnabled),
                mpinHash: profile.pinHash || null,
                createdAt: serverTimestamp()
            };

            await setDoc(doc(db, 'users', uid), userDoc, { merge: true });
            return { ok: true, uid, userDoc };
        } catch (err) {
            return { ok: false, error: mapAuthError(err) };
        }
    }

    async signInCloud(identifier, password) {
        if (!this.configured || !auth || !db) {
            return { ok: false, skipped: true };
        }
        try {
            let emailToUse = String(identifier || '').trim().toLowerCase();
            if (!emailToUse.includes('@')) {
                const norm = normalizePHPhone(emailToUse);
                const candidates = [norm, toE164PH(norm), emailToUse].filter(Boolean);
                let resolved = null;
                for (const c of candidates) {
                    try {
                        const q = query(collection(db, 'users'), where('phone', '==', c));
                        const snap = await getDocs(q);
                        if (!snap.empty && snap.docs[0].data().email) {
                            resolved = snap.docs[0].data().email;
                            break;
                        }
                    } catch (_) { /* ignore */ }
                }
                emailToUse = resolved || `${norm}@ebulsa.ph`;
            }

            const cred = await signInWithEmailAndPassword(auth, emailToUse, password);
            const snap = await getDoc(doc(db, 'users', cred.user.uid));
            return {
                ok: true,
                uid: cred.user.uid,
                userDoc: snap.exists() ? { uid: cred.user.uid, ...snap.data() } : null
            };
        } catch (err) {
            return { ok: false, error: mapAuthError(err) };
        }
    }

    async signOutCloud() {
        if (!this.configured || !auth) return;
        this._teardownSnapshots();
        await signOut(auth);
    }

    async patchUserProfile(uid, fields) {
        if (!this.configured || !db || !uid) return { ok: false, skipped: true };
        try {
            await setDoc(doc(db, 'users', uid), fields, { merge: true });
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err?.message || 'Unable to update cloud profile.' };
        }
    }

    async lookupRecipient(rawQuery, currentUid = '') {
        if (!this.configured || !db) return { ok: false, skipped: true };
        const clean = String(rawQuery || '').trim();
        if (!clean) return { ok: false, error: 'Enter a recipient mobile number or @handle.' };

        try {
            // 1. Direct UID lookup (e.g., from EBULSA:v1:<uid>:<phone>)
            if (clean.startsWith('uid:')) {
                const targetUid = clean.slice(4).trim();
                const snap = await getDoc(doc(db, 'users', targetUid));
                if (!snap.exists()) return { ok: false, error: 'Recipient E-Bulsa account not found.' };
                return this._formatRecipientMatch(targetUid, snap.data(), currentUid);
            }

            // 2. Mobile number lookup (09XXXXXXXXX or +639XXXXXXXXX)
            const normMob = normalizePHPhone(clean);
            if (/^09\d{9}$/.test(normMob)) {
                const q1 = query(collection(db, 'users'), where('phone', '==', normMob));
                const s1 = await getDocs(q1);
                if (!s1.empty) {
                    return this._formatRecipientMatch(s1.docs[0].id, s1.docs[0].data(), currentUid);
                }
                const q2 = query(collection(db, 'users'), where('phoneE164', '==', toE164PH(normMob)));
                const s2 = await getDocs(q2);
                if (!s2.empty) {
                    return this._formatRecipientMatch(s2.docs[0].id, s2.docs[0].data(), currentUid);
                }
            }

            // 3. @handle lookup
            const handleNorm = clean.startsWith('@') ? clean.toLowerCase() : `@${clean.toLowerCase()}`;
            const qHandle = query(collection(db, 'users'), where('handle', '==', handleNorm));
            const sHandle = await getDocs(qHandle);
            if (!sHandle.empty) {
                return this._formatRecipientMatch(sHandle.docs[0].id, sHandle.docs[0].data(), currentUid);
            }

            // 4. Email lookup
            if (clean.includes('@')) {
                const qEmail = query(collection(db, 'users'), where('email', '==', clean.toLowerCase()));
                const sEmail = await getDocs(qEmail);
                if (!sEmail.empty) {
                    return this._formatRecipientMatch(sEmail.docs[0].id, sEmail.docs[0].data(), currentUid);
                }
            }

            return { ok: false, error: 'No registered E-Bulsa user found for that number or handle.' };
        } catch (err) {
            return { ok: false, error: err?.message || 'Unable to verify recipient right now.' };
        }
    }

    _formatRecipientMatch(uid, data, currentUid) {
        if (currentUid && uid === currentUid) {
            return { ok: false, error: 'Self-transfers are not allowed. Choose another E-Bulsa recipient.' };
        }
        return {
            ok: true,
            recipient: {
                uid,
                maskedName: maskPersonName(data.firstName, data.lastName),
                firstName: data.firstName || 'E-Bulsa',
                lastName: data.lastName || 'User',
                handle: data.handle || '',
                phone: normalizePHPhone(data.phone || ''),
                phoneMasked: maskPhone(data.phone || ''),
                kycVerified: Boolean(data.kycVerified),
                source: 'firestore'
            }
        };
    }

    async transferFunds({ senderUid, receiverUid, amountPhp, feePhp = 0, rail = 'E-Bulsa Express', note = '' }) {
        if (!this.configured || !db) return { ok: false, skipped: true };
        if (!senderUid || !receiverUid) return { ok: false, error: 'Missing sender or receiver account.' };
        if (senderUid === receiverUid) return { ok: false, error: 'Cannot transfer money to your own account.' };

        const amt = round2(amountPhp);
        const fee = round2(feePhp);
        const totalDebit = round2(amt + fee);
        if (amt <= 0) return { ok: false, error: 'Transfer amount must be greater than ₱0.00.' };

        const senderRef = doc(db, 'users', senderUid);
        const receiverRef = doc(db, 'users', receiverUid);
        const txId = generateId('TX-TR');
        const txRef = doc(db, 'transactions', txId);

        try {
            const result = await runTransaction(db, async (tx) => {
                const [senderSnap, receiverSnap] = await Promise.all([
                    tx.get(senderRef),
                    tx.get(receiverRef)
                ]);
                if (!senderSnap.exists()) throw new Error('Sender account not found in Firestore.');
                if (!receiverSnap.exists()) throw new Error('Recipient account not found in Firestore.');

                const sender = senderSnap.data();
                const receiver = receiverSnap.data();
                const senderBal = round2(sender.balance || 0);
                const receiverBal = round2(receiver.balance || 0);

                if (senderBal < totalDebit) {
                    throw new Error(`Insufficient E-Bulsa balance (₱${senderBal.toLocaleString('en-PH', { minimumFractionDigits: 2 })} available).`);
                }

                const nextSenderBal = round2(senderBal - totalDebit);
                const nextReceiverBal = round2(receiverBal + amt);

                tx.update(senderRef, { balance: nextSenderBal });
                tx.update(receiverRef, { balance: nextReceiverBal });

                const reference = `EB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
                const txPayload = {
                    type: 'TRANSFER',
                    senderUid,
                    receiverUid,
                    senderName: `${sender.firstName || ''} ${sender.lastName || ''}`.trim() || 'E-Bulsa User',
                    receiverName: `${receiver.firstName || ''} ${receiver.lastName || ''}`.trim() || 'E-Bulsa User',
                    receiverMasked: maskPersonName(receiver.firstName, receiver.lastName),
                    merchantName: `Transfer to ${maskPersonName(receiver.firstName, receiver.lastName)}`,
                    amount: amt,
                    fee,
                    totalDebited: totalDebit,
                    pointsEarned: 0,
                    rail,
                    note: String(note || '').slice(0, 140),
                    reference,
                    status: 'COMPLETED',
                    createdAt: serverTimestamp()
                };
                tx.set(txRef, txPayload);

                return {
                    txId,
                    reference,
                    amount: amt,
                    fee,
                    totalDebited: totalDebit,
                    nextSenderBal,
                    receiverMasked: maskPersonName(receiver.firstName, receiver.lastName),
                    receiverHandle: receiver.handle || '',
                    receiverPhoneMasked: maskPhone(receiver.phone || '')
                };
            });

            return { ok: true, ...result };
        } catch (err) {
            return { ok: false, error: err?.message || 'Atomic transfer failed. Please try again.' };
        }
    }

    async convertPointsToCash({ uid, points }) {
        if (!this.configured || !db || !uid) return { ok: false, skipped: true };
        const pts = Math.floor(Number(points) || 0);
        if (pts < 100) {
            return { ok: false, error: 'Minimum conversion is 100 E-Pliances points (₱100.00).' };
        }

        const userRef = doc(db, 'users', uid);
        const txId = generateId('TX-PT');
        const txRef = doc(db, 'transactions', txId);

        try {
            const result = await runTransaction(db, async (tx) => {
                const snap = await tx.get(userRef);
                if (!snap.exists()) throw new Error('E-Bulsa user profile not found.');

                const u = snap.data();
                const availPts = Math.max(0, Math.floor(Number(u.availablePoints) || 0));
                if (availPts < pts) {
                    throw new Error(`Only ${availPts.toLocaleString('en-PH')} available points can be converted.`);
                }

                const nextPoints = availPts - pts;
                const nextBalance = round2((Number(u.balance) || 0) + pts);
                const nextTier = computeLoyaltyTier(u.annualSpend || 0);

                tx.update(userRef, {
                    availablePoints: nextPoints,
                    balance: nextBalance,
                    loyaltyTier: nextTier
                });

                const reference = `EB-PTS-${Math.floor(100000 + Math.random() * 900000)}`;
                tx.set(txRef, {
                    type: 'POINTS_CONVERSION',
                    senderUid: 'EPLIANCES_REWARDS',
                    receiverUid: uid,
                    merchantName: 'E-Pliances Rewards Conversion (1:1)',
                    amount: pts,
                    fee: 0,
                    pointsEarned: -pts,
                    reference,
                    status: 'COMPLETED',
                    createdAt: serverTimestamp()
                });

                return { txId, reference, convertedPoints: pts, nextPoints, nextBalance };
            });

            return { ok: true, ...result };
        } catch (err) {
            return { ok: false, error: err?.message || 'Points conversion failed.' };
        }
    }

    async syncWalletCashDelta({ uid, deltaPhp, type, title, reference }) {
        if (!this.configured || !db || !uid) return { ok: false, skipped: true };
        const userRef = doc(db, 'users', uid);
        const txId = generateId('TX-EB');
        const txRef = doc(db, 'transactions', txId);
        try {
            await runTransaction(db, async (tx) => {
                const snap = await tx.get(userRef);
                if (!snap.exists()) return;
                const cur = round2(snap.data().balance || 0);
                const next = round2(cur + Number(deltaPhp));
                if (next < 0) throw new Error('Insufficient cloud balance.');
                tx.update(userRef, { balance: next });
                tx.set(txRef, {
                    type: type || (deltaPhp >= 0 ? 'CASH_IN' : 'PAYMENT'),
                    senderUid: deltaPhp >= 0 ? 'EXTERNAL_BANK' : uid,
                    receiverUid: deltaPhp >= 0 ? uid : 'MERCHANT',
                    merchantName: title || 'E-Bulsa Activity',
                    amount: Math.abs(round2(deltaPhp)),
                    pointsEarned: 0,
                    reference: reference || txId,
                    status: 'COMPLETED',
                    createdAt: serverTimestamp()
                });
            });
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err?.message || 'Cloud balance sync failed.' };
        }
    }
}

const bridge = new EBulsaCloudBridge();
window.EBulsaFirebase = bridge;
window.dispatchEvent(new CustomEvent('ebulsa:firebase-ready', { detail: { configured: bridge.isConfigured() } }));

export { bridge as EBulsaFirebase, maskPersonName, maskPhone, normalizePHPhone };
