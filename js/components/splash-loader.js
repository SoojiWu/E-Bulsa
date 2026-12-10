/*!
 * E-Bulsa — First-Visit Brand Loading Screen & Smooth Login/Sign-Up Welcome Transition
 * • ONLY plays on:
 *   1) Initial website open (once per browser session via sessionStorage)
 *   2) Smooth personalized Welcome Transition right after Login or Sign Up
 * • Zero loading screen on internal tab/page switches (Home / Cards / Pay & QR / Activity / Account)
 * • 100% GPU-composited Web Animations API (transform + opacity) for 60fps on low-spec hardware
 */
(function (global) {
    'use strict';

    const BOOT_KEY = 'ebulsa_site_booted_v1';
    const WELCOME_KEY = 'ebulsa_welcome_handoff_v1';

    function getAssetPrefix() {
        const path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
        return path.includes('/pages/') ? '../assets/' : 'assets/';
    }

    function isAuthRoute() {
        return /\/auth(\.html)?$/i.test(window.location.pathname.replace(/\\/g, '/'));
    }

    function escapeText(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function anim(el, keyframes, options) {
        if (!el || typeof el.animate !== 'function') return null;
        try {
            return el.animate(keyframes, Object.assign({ fill: 'both' }, options));
        } catch (_) {
            return null;
        }
    }

    /* ==================== 1. FIRST-OPEN E-BULSA WEBSITE LOADING SCREEN ==================== */
    function playBootSplash() {
        if (document.querySelector('.ebulsa-boot-splash')) return;

        const assetPrefix = getAssetPrefix();
        const overlay = document.createElement('div');
        overlay.className = 'ebulsa-boot-splash';
        overlay.setAttribute('role', 'status');
        overlay.setAttribute('aria-label', 'Loading E-Bulsa');
        overlay.innerHTML = `
            <div class="eb-boot-stage">
                <div class="eb-boot-emblem" aria-hidden="true">
                    <span class="eb-boot-ring eb-boot-ring--outer"></span>
                    <span class="eb-boot-ring eb-boot-ring--inner"></span>
                    <img src="${assetPrefix}logo-mark.svg" alt="" class="eb-boot-mark" width="68" height="68">
                </div>
                <div class="eb-boot-wordmark-wrap">
                    <img src="${assetPrefix}logo-ebulsa.svg" alt="E-Bulsa" class="eb-boot-wordmark">
                    <span class="eb-boot-tagline">Digital Wallet</span>
                </div>
                <div class="eb-boot-track" aria-hidden="true">
                    <span class="eb-boot-fill"></span>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        const stage = overlay.querySelector('.eb-boot-stage');
        const outerRing = overlay.querySelector('.eb-boot-ring--outer');
        const innerRing = overlay.querySelector('.eb-boot-ring--inner');
        const mark = overlay.querySelector('.eb-boot-mark');
        const wordmarkWrap = overlay.querySelector('.eb-boot-wordmark-wrap');
        const fill = overlay.querySelector('.eb-boot-fill');

        anim(mark, [
            { opacity: 0, transform: 'scale(0.68) translateY(10px)' },
            { opacity: 1, transform: 'scale(1.04) translateY(0)' },
            { opacity: 1, transform: 'scale(1) translateY(0)' }
        ], { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(innerRing, [
            { opacity: 0, transform: 'scale(0.65)' },
            { opacity: 0.9, transform: 'scale(1.06)' },
            { opacity: 0.45, transform: 'scale(1.16)' }
        ], { duration: 920, delay: 90, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(outerRing, [
            { opacity: 0, transform: 'scale(0.6)' },
            { opacity: 0.55, transform: 'scale(1.08)' },
            { opacity: 0.12, transform: 'scale(1.3)' }
        ], { duration: 1020, delay: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(wordmarkWrap, [
            { opacity: 0, transform: 'translateY(12px)' },
            { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 480, delay: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(fill, [
            { transform: 'scaleX(0.05)' },
            { transform: 'scaleX(0.76)', offset: 0.65 },
            { transform: 'scaleX(1)' }
        ], { duration: 960, delay: 120, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        window.setTimeout(() => {
            anim(stage, [
                { opacity: 1, transform: 'scale(1) translateY(0)' },
                { opacity: 0, transform: 'scale(1.04) translateY(-6px)' }
            ], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

            const fade = anim(overlay, [
                { opacity: 1 },
                { opacity: 0 }
            ], { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

            if (fade && typeof fade.finished === 'object') {
                fade.finished.then(() => overlay.remove()).catch(() => overlay.remove());
            } else {
                window.setTimeout(() => overlay.remove(), 360);
            }
        }, 1080);
    }

    /* ==================== 2. SMOOTH LOGIN / SIGN-UP WELCOME TRANSITION ==================== */
    function playWelcomeTransition(opts) {
        const targetUrl = (opts && opts.url) || '../index.html';
        const firstName = (opts && opts.name ? String(opts.name).trim() : '') || 'there';
        const mode = (opts && opts.mode) || 'login';

        try {
            sessionStorage.setItem(BOOT_KEY, '1');
            sessionStorage.setItem(WELCOME_KEY, JSON.stringify({
                name: firstName,
                mode,
                ts: Date.now()
            }));
        } catch (_) { /* ignore */ }

        const authCard = document.querySelector('.auth-card');
        if (authCard) {
            anim(authCard, [
                { opacity: 1, transform: 'scale(1) translateY(0)' },
                { opacity: 0, transform: 'scale(0.95) translateY(-10px)' }
            ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        }

        document.querySelectorAll('.ebulsa-welcome-overlay').forEach((el) => el.remove());

        const headline = mode === 'signup'
            ? `Welcome to E-Bulsa, ${escapeText(firstName)}`
            : mode === 'reset'
                ? `You\u2019re back in, ${escapeText(firstName)}`
                : `Welcome back, ${escapeText(firstName)}`;

        const subtitle = mode === 'signup'
            ? 'Your E-Bulsa wallet is ready'
            : mode === 'reset'
                ? 'Password updated \u00B7 Opening your wallet\u2026'
                : 'Opening your E-Bulsa wallet\u2026';

        const assetPrefix = getAssetPrefix();
        const overlay = document.createElement('div');
        overlay.className = 'ebulsa-welcome-overlay';
        overlay.setAttribute('role', 'status');
        overlay.setAttribute('aria-live', 'polite');
        overlay.innerHTML = `
            <div class="eb-welcome-card">
                <div class="eb-welcome-emblem" aria-hidden="true">
                    <span class="eb-welcome-halo"></span>
                    <img src="${assetPrefix}logo-mark.svg" alt="" class="eb-welcome-mark" width="66" height="66">
                    <span class="eb-welcome-check">
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4.5 10.4 8.2 14l7.3-7.6"/>
                        </svg>
                    </span>
                </div>
                <h2 class="eb-welcome-title">${headline}</h2>
                <p class="eb-welcome-sub">${subtitle}</p>
                <div class="eb-welcome-bar" aria-hidden="true">
                    <span class="eb-welcome-bar-fill"></span>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        const card = overlay.querySelector('.eb-welcome-card');
        const halo = overlay.querySelector('.eb-welcome-halo');
        const mark = overlay.querySelector('.eb-welcome-mark');
        const check = overlay.querySelector('.eb-welcome-check');
        const title = overlay.querySelector('.eb-welcome-title');
        const sub = overlay.querySelector('.eb-welcome-sub');
        const barFill = overlay.querySelector('.eb-welcome-bar-fill');

        anim(overlay, [
            { opacity: 0 },
            { opacity: 1 }
        ], { duration: 240, easing: 'ease-out' });

        anim(card, [
            { opacity: 0, transform: 'translateY(18px) scale(0.95)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' }
        ], { duration: 420, delay: 40, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(mark, [
            { opacity: 0, transform: 'scale(0.72)' },
            { opacity: 1, transform: 'scale(1)' }
        ], { duration: 420, delay: 70, easing: 'cubic-bezier(0.18, 1.18, 0.36, 1)' });

        anim(halo, [
            { opacity: 0, transform: 'scale(0.65)' },
            { opacity: 0.85, transform: 'scale(1.12)' },
            { opacity: 0.35, transform: 'scale(1.24)' }
        ], { duration: 860, delay: 110, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(check, [
            { opacity: 0, transform: 'scale(0.35)' },
            { opacity: 1, transform: 'scale(1.12)' },
            { opacity: 1, transform: 'scale(1)' }
        ], { duration: 380, delay: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(title, [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 380, delay: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(sub, [
            { opacity: 0, transform: 'translateY(8px)' },
            { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 360, delay: 250, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        anim(barFill, [
            { transform: 'scaleX(0.06)' },
            { transform: 'scaleX(1)' }
        ], { duration: 780, delay: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        window.setTimeout(() => {
            window.location.href = targetUrl;
        }, 980);
    }

    /* Smooth Arrival Glide on Dashboard Right After Login / Sign-Up */
    function playWelcomeArrival() {
        const veil = document.createElement('div');
        veil.className = 'ebulsa-arrival-veil';
        veil.setAttribute('aria-hidden', 'true');
        document.body.appendChild(veil);

        const main = document.querySelector('.workspace') || document.querySelector('.page-main');
        if (main) {
            anim(main, [
                { opacity: 0, transform: 'translateY(14px) scale(0.992)' },
                { opacity: 1, transform: 'translateY(0) scale(1)' }
            ], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        }

        const fade = anim(veil, [
            { opacity: 1 },
            { opacity: 0 }
        ], { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

        if (fade && typeof fade.finished === 'object') {
            fade.finished.then(() => veil.remove()).catch(() => veil.remove());
        } else {
            window.setTimeout(() => veil.remove(), 380);
        }
    }

    function navigateWithCircle(targetUrl) {
        if (targetUrl) {
            window.location.href = targetUrl;
        }
    }

    function bootTransitions() {
        // If unauthenticated on a protected page, checkAuthGuard is redirecting to auth.html -> don't burn boot flag yet!
        const hasSession = Boolean(global.EBulsaStore && global.EBulsaStore.getActiveUser());
        if (!isAuthRoute() && !hasSession) {
            return;
        }

        // Case 1: Arriving at Dashboard right after Login / Sign-Up Welcome Transition
        let handoff = null;
        try {
            const raw = sessionStorage.getItem(WELCOME_KEY);
            if (raw) {
                sessionStorage.removeItem(WELCOME_KEY);
                const parsed = JSON.parse(raw);
                if (parsed && parsed.ts && (Date.now() - parsed.ts) < 6000) {
                    handoff = parsed;
                }
            }
        } catch (_) { /* ignore */ }

        if (handoff && !isAuthRoute()) {
            try { sessionStorage.setItem(BOOT_KEY, '1'); } catch (_) { /* ignore */ }
            playWelcomeArrival();
            return;
        }

        // Case 2: First-open of the website in this browser session -> E-Bulsa Brand Loading Animation ONLY
        let alreadyBooted = false;
        try {
            alreadyBooted = sessionStorage.getItem(BOOT_KEY) === '1';
        } catch (_) {
            alreadyBooted = true;
        }

        if (!alreadyBooted) {
            try { sessionStorage.setItem(BOOT_KEY, '1'); } catch (_) { /* ignore */ }
            playBootSplash();
        }
    }

    global.EBulsaSplash = Object.freeze({
        navigateWithCircle,
        playWelcomeTransition,
        playBootSplash
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootTransitions);
    } else {
        bootTransitions();
    }
})(window);
