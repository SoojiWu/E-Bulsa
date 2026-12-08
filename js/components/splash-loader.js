/*!
 * E-Bulsa — Creative Kinetic Brand Loader & 60fps Circle Iris Reveal Component
 * • Choreographs the E-Bulsa 3D App Mark, Gold EMV Chip, Swoosh & Skewed Wordmark
 * • Opens the interface via an expanding Circular Iris Cutout + Glowing Cyan Shockwave Ring
 * • Exposes EBulsaSplash.navigateWithCircle(url, originEl) for Login / Sign Up / Logout transitions
 */
(function (global) {
    'use strict';

    const HOP_KEY = 'ebulsa_internal_hop';
    const FORCE_IRIS_KEY = 'ebulsa_force_iris';

    const KINETIC_LOGO_MARKUP = `
        <span class="ebulsa-splash-orbit" aria-hidden="true"></span>
        <span class="ebulsa-splash-orbit ebulsa-splash-orbit--outer" aria-hidden="true"></span>
        <div class="ebulsa-splash-stage">
            <svg class="ebulsa-kinetic-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 404 120" fill="none" aria-label="E-Bulsa">
                <defs>
                    <linearGradient id="spBg" x1="8" y1="8" x2="104" y2="110" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#2FA6FF"/>
                        <stop offset="22%" stop-color="#0D62F2"/>
                        <stop offset="52%" stop-color="#051B5C"/>
                        <stop offset="100%" stop-color="#020617"/>
                    </linearGradient>
                    <radialGradient id="spGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(20 18) rotate(44) scale(68 62)">
                        <stop offset="0%" stop-color="#5AC8FF" stop-opacity="0.55"/>
                        <stop offset="100%" stop-color="#0D62F2" stop-opacity="0"/>
                    </radialGradient>
                    <linearGradient id="spFacet" x1="42" y1="56" x2="112" y2="114" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#126BFF" stop-opacity="0.18"/>
                        <stop offset="100%" stop-color="#010410" stop-opacity="0.78"/>
                    </linearGradient>
                    <linearGradient id="spRim" x1="6" y1="6" x2="114" y2="114" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#7EE2FF" stop-opacity="0.94"/>
                        <stop offset="42%" stop-color="#186CEB" stop-opacity="0.44"/>
                        <stop offset="100%" stop-color="#1A52C4" stop-opacity="0.72"/>
                    </linearGradient>
                    <linearGradient id="spLetter" x1="56" y1="22" x2="46" y2="84" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#FFFFFF"/>
                        <stop offset="65%" stop-color="#EFF4FC"/>
                        <stop offset="100%" stop-color="#C2D0E6"/>
                    </linearGradient>
                    <linearGradient id="spSwoosh" x1="19" y1="92" x2="104" y2="56" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#0EA5FF"/>
                        <stop offset="30%" stop-color="#28E0FF"/>
                        <stop offset="72%" stop-color="#15B4FF"/>
                        <stop offset="100%" stop-color="#52E5FF"/>
                    </linearGradient>
                    <linearGradient id="spChip" x1="70" y1="49" x2="88" y2="65" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#FFE852"/>
                        <stop offset="55%" stop-color="#FFC700"/>
                        <stop offset="100%" stop-color="#EA9B00"/>
                    </linearGradient>
                    <clipPath id="spClip">
                        <rect x="4" y="4" width="112" height="112" rx="27"/>
                    </clipPath>
                    <linearGradient id="spArc" x1="108" y1="28" x2="270" y2="16" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#0D63FF"/>
                        <stop offset="50%" stop-color="#149EFF"/>
                        <stop offset="100%" stop-color="#2CE0FF"/>
                    </linearGradient>
                    <linearGradient id="spHyphen" x1="40" y1="-20" x2="60" y2="-20" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#0D70FF"/>
                        <stop offset="100%" stop-color="#25D2FF"/>
                    </linearGradient>
                    <linearGradient id="spWmChip" x1="242" y1="19" x2="260" y2="36" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#FFE63B"/>
                        <stop offset="100%" stop-color="#FFBF00"/>
                    </linearGradient>
                </defs>

                <!-- 1. Glossy 3D Sapphire App Squircle -->
                <g class="eb-k-squircle">
                    <g clip-path="url(#spClip)">
                        <rect x="4" y="4" width="112" height="112" rx="27" fill="url(#spBg)"/>
                        <rect x="4" y="4" width="112" height="112" rx="27" fill="url(#spGlow)"/>
                        <path d="M4 98C38 90 76 66 116 30V116H4V98Z" fill="url(#spFacet)"/>
                    </g>
                    <rect x="5" y="5" width="110" height="110" rx="26" stroke="url(#spRim)" stroke-width="2"/>
                </g>

                <!-- 2. Monogram 'E' -->
                <g class="eb-k-monogram">
                    <path d="M53.5 24.5H93.5L87.2 39.2H56C54 39.2 52.6 40.5 52.2 42.5L50.9 48.8H68.8L66.1 61.6H48.2L46.7 69.2C46.2 71.5 47.5 72.8 50 72.8H73.5L60.8 81.8C54.2 84.1 46.8 84.6 40.8 83.4C33.4 81.9 30.2 76.8 31.9 68.4L38.4 38.4C40.4 29.4 45.8 24.5 53.5 24.5Z" fill="#010617" fill-opacity="0.55" transform="translate(1.5 3)"/>
                    <path d="M53.5 24.5H93.5L87.2 39.2H56C54 39.2 52.6 40.5 52.2 42.5L50.9 48.8H68.8L66.1 61.6H48.2L46.7 69.2C46.2 71.5 47.5 72.8 50 72.8H73.5L60.8 81.8C54.2 84.1 46.8 84.6 40.8 83.4C33.4 81.9 30.2 76.8 31.9 68.4L38.4 38.4C40.4 29.4 45.8 24.5 53.5 24.5Z" fill="url(#spLetter)"/>
                </g>

                <!-- 3. Gold EMV Chip & Electric Cyan Swoosh -->
                <g class="eb-k-chip" transform="translate(72.2 48.5) skewX(-11)">
                    <rect x="0" y="0" width="17.2" height="13.6" rx="3" fill="url(#spChip)"/>
                    <path d="M5.7 0.5V13.1M11.5 0.5V13.1M0.5 4.7H5.7M11.5 4.7H16.7M0.5 8.9H5.7M11.5 8.9H16.7" stroke="#684100" stroke-width="1.05" stroke-opacity="0.74"/>
                    <rect x="5.7" y="3.6" width="5.8" height="6.4" rx="1.1" stroke="#684100" stroke-width="0.95" stroke-opacity="0.68"/>
                </g>
                <path class="eb-k-swoosh" d="M25.6 66.2C20.2 77.4 21.4 87.8 29.2 92.8C38.8 98.9 58.2 93.2 81.2 77.4C89.8 71.5 97.2 64.5 103.8 56.5C95.4 63.0 86.2 69.2 76.0 74.6C55.4 85.6 38.8 89.2 31.6 84.0C27.2 80.8 25.4 74.2 25.6 66.2Z" fill="url(#spSwoosh)"/>

                <!-- 4. Staggered Kinetic 'E-Bulsa' Wordmark + Top Cyan Arc & Gold Chip Dot -->
                <g transform="translate(124 15)">
                    <path class="eb-k-arc" d="M107 32.5C141 9.5 198 1.2 242.5 5.4C264.8 7.5 275.4 16.5 269.6 29.2C267.8 33.2 264.4 36.8 260.2 39.8C263.0 35.4 263.9 30.5 261.8 26.2C256.8 16.2 238.5 12.2 210.4 13.8C176.8 15.8 139.2 22.8 107 32.5Z" fill="url(#spArc)"/>
                    <rect class="eb-k-dot" x="242.5" y="20.2" width="15.2" height="14.2" rx="3.2" transform="skewX(-10)" fill="url(#spWmChip)"/>

                    <g transform="translate(8 74) skewX(-10)" fill="#FFFFFF">
                        <path class="eb-k-letter" style="--d:0.28s" d="M3 -44H39.5L37.7 -34H14.5L13.1 -26.4H34L32.3 -16.8H11.4L9.9 -9H36.2L34.4 1H-5.2L3 -44Z"/>
                        <rect class="eb-k-letter" style="--d:0.34s" x="40.5" y="-23.8" width="18.5" height="8.6" rx="2.1" fill="url(#spHyphen)"/>
                        <path class="eb-k-letter" style="--d:0.40s" d="M66.5 -44H93.2C102.6 -44 107.6 -40.1 107.6 -33.2C107.6 -28.1 104.6 -24.5 99.5 -22.9C104.6 -21.4 107.2 -17.6 107.2 -12.1C107.2 -3.9 101.1 1 90.2 1H58.2L66.5 -44ZM76.5 -26.2H88.9C93 -26.2 95.4 -28.1 95.4 -31.3C95.4 -34.1 93.2 -35.7 89.2 -35.7H78.2L76.5 -26.2ZM73 -7.4H87.1C91.6 -7.4 94.3 -9.4 94.3 -12.9C94.3 -16.2 91.9 -17.9 87.5 -17.9H74.9L73 -7.4Z"/>
                        <path class="eb-k-letter" style="--d:0.46s" d="M115.2 -32.2H126.6L123 -12.6C122.2 -8.5 124.2 -6.4 128 -6.4C132.2 -6.4 135.2 -8.8 136.1 -13.7L139.5 -32.2H150.9L144.8 1H133.9L134.8 -3.9C131.6 -0.2 127.1 1.7 121.9 1.7C113.9 1.7 109.8 -3.1 111.5 -11.8L115.2 -32.2Z"/>
                        <path class="eb-k-letter" style="--d:0.52s" d="M161.5 -45.5H172.9L164.3 1H152.9L161.5 -45.5Z"/>
                        <path class="eb-k-letter" style="--d:0.58s" d="M171.8 -9.6H182.4C182.7 -6.7 185.2 -5.1 189.6 -5.1C193.5 -5.1 195.9 -6.4 195.9 -8.4C195.9 -10.3 194.1 -11.2 189.2 -12.1L183.4 -13.1C176.3 -14.4 173.1 -17.7 173.1 -22.8C173.1 -29.3 179.3 -33.0 189.8 -33.0C199.6 -33.0 205.5 -29.2 206.0 -22.6H195.7C195.4 -25.1 193.1 -26.4 189.2 -26.4C185.7 -26.4 183.6 -25.2 183.6 -23.3C183.6 -21.6 185.3 -20.7 189.8 -19.9L195.5 -18.9C203.1 -17.5 206.4 -14.3 206.4 -9.1C206.4 -2.1 199.8 1.8 188.8 1.8C177.7 1.8 171.8 -2.3 171.8 -9.6Z"/>
                        <path class="eb-k-letter" style="--d:0.64s" d="M247.6 -20.6L243.6 1H233.0L233.8 -3.5C230.8 -0.1 226.4 1.8 221.1 1.8C213.8 1.8 209.1 -2.1 209.1 -8.1C209.1 -15.0 215.0 -18.9 226.4 -18.9H236.3L236.6 -20.4C237.2 -23.8 235.1 -25.6 230.8 -25.6C227.0 -25.6 224.6 -24.3 223.7 -21.8H213.2C214.8 -28.9 221.3 -33.0 231.9 -33.0C243.0 -33.0 249.0 -28.2 247.6 -20.6ZM235.0 -13.0H227.8C222.9 -13.0 220.2 -11.4 220.2 -8.6C220.2 -6.2 222.4 -4.8 226.0 -4.8C230.7 -4.8 234.1 -7.5 235.0 -13.0Z"/>
                    </g>
                </g>
            </svg>

            <div class="ebulsa-splash-meta">
                <div class="ebulsa-splash-bar"><span class="ebulsa-splash-bar-fill"></span></div>
                <span class="ebulsa-splash-caption">Philippine Digital Pocket</span>
            </div>
        </div>
    `;

    function easeInOutQuart(t) {
        return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
    }

    function runCircleIrisReveal(splashEl, delayMs = 1280, durationMs = 760) {
        const ring = document.createElement('div');
        ring.className = 'ebulsa-iris-ring';
        ring.setAttribute('aria-hidden', 'true');
        document.body.appendChild(ring);

        window.setTimeout(() => {
            splashEl.classList.add('is-iris-opening');
            ring.classList.add('is-active');

            const start = performance.now();
            const maxRadius = Math.hypot(window.innerWidth, window.innerHeight) * 0.72 + 120;

            function frame(now) {
                const raw = Math.min(1, Math.max(0, (now - start) / durationMs));
                const k = easeInOutQuart(raw);
                const r = k * maxRadius;

                splashEl.style.setProperty('--iris-r', `${r.toFixed(1)}px`);
                ring.style.width = `${(r * 2).toFixed(1)}px`;
                ring.style.height = `${(r * 2).toFixed(1)}px`;
                ring.style.opacity = String(Math.max(0, 1 - Math.pow(raw, 2.4)).toFixed(3));

                if (raw < 1) {
                    window.requestAnimationFrame(frame);
                } else {
                    splashEl.classList.add('is-hidden');
                    splashEl.style.display = 'none';
                    ring.remove();
                }
            }

            window.requestAnimationFrame(frame);
        }, delayMs);
    }

    function ensureSplashElement() {
        let splash = document.querySelector('.ebulsa-splash');
        if (!splash) {
            splash = document.createElement('div');
            splash.className = 'ebulsa-splash';
            splash.setAttribute('aria-hidden', 'true');
            document.body.prepend(splash);
        }
        return splash;
    }

    function initSplash() {
        const params = new URLSearchParams(window.location.search);
        const noSplash = params.get('nosplash') === '1';

        let isInternalHop = false;
        let forceIris = false;
        try {
            isInternalHop = sessionStorage.getItem(HOP_KEY) === '1';
            forceIris = sessionStorage.getItem(FORCE_IRIS_KEY) === '1';
            sessionStorage.removeItem(HOP_KEY);
            sessionStorage.removeItem(FORCE_IRIS_KEY);
        } catch (_) { /* ignore */ }

        const existingSplash = document.querySelector('.ebulsa-splash');

        if (noSplash || (isInternalHop && !forceIris)) {
            if (existingSplash) {
                existingSplash.classList.add('is-hidden');
                existingSplash.style.display = 'none';
            }
            return;
        }

        const splash = ensureSplashElement();
        splash.style.display = 'flex';
        splash.classList.remove('is-hidden');
        splash.innerHTML = KINETIC_LOGO_MARKUP;

        // Fast iris reveal after an auth circle wipe (420ms hold), full kinetic logo on fresh load/refresh (1280ms)
        runCircleIrisReveal(splash, forceIris ? 460 : 1280, forceIris ? 680 : 780);
    }

    // Mark internal app links so navigating between E-Wallet tabs doesn't re-play the full splash
    function wireInternalNavHops() {
        document.addEventListener('click', (e) => {
            const link = e.target.closest ? e.target.closest('a[href]') : null;
            if (!link) return;
            const href = link.getAttribute('href') || '';
            if (!href || href.startsWith('#') || href.startsWith('http') || href.startsWith('mailto:')) return;
            try {
                sessionStorage.setItem(HOP_KEY, '1');
            } catch (_) { /* ignore */ }
        }, true);
    }

    /**
     * Creative outbound Circle Wipe -> Page Navigation -> Circle Iris Reveal!
     */
    function navigateWithCircle(targetUrl, originEl) {
        let x = Math.round(window.innerWidth * 0.5);
        let y = Math.round(window.innerHeight * 0.5);
        if (originEl && originEl.getBoundingClientRect) {
            const rect = originEl.getBoundingClientRect();
            x = Math.round(rect.left + rect.width * 0.5);
            y = Math.round(rect.top + rect.height * 0.5);
        }

        const logoPath = window.location.pathname.replace(/\\/g, '/').includes('/pages/')
            ? '../assets/logo-ebulsa.svg'
            : 'assets/logo-ebulsa.svg';

        const wipe = document.createElement('div');
        wipe.className = 'ebulsa-circle-wipe';
        wipe.style.setProperty('--wipe-x', `${x}px`);
        wipe.style.setProperty('--wipe-y', `${y}px`);
        wipe.innerHTML = `<img src="${logoPath}" alt="">`;
        document.body.appendChild(wipe);

        try {
            sessionStorage.setItem(FORCE_IRIS_KEY, '1');
        } catch (_) { /* ignore */ }

        // Force style flush before expanding circle clip-path
        void wipe.offsetWidth;
        wipe.classList.add('is-expanding');

        window.setTimeout(() => {
            window.location.href = targetUrl;
        }, 590);
    }

    global.EBulsaSplash = {
        navigateWithCircle
    };

    wireInternalNavHops();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSplash);
    } else {
        initSplash();
    }
})(window);
