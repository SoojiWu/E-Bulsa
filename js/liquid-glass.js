/*!
 * E-Bulsa — Static Low-Spec Friendly Sapphire Liquid Glass Backdrop
 * • Renders the deep Navy + Light Blue silk-wave canvas ONCE at a fixed phase (zero movement on click/hover/tab switch)
 * • Redraws strictly at the same fixed geometry only if viewport dimensions actually change
 * • Zero continuous rAF background loop -> 100% GPU headroom reserved for card interactions
 */
(() => {
    'use strict';

    const perfProfile = (() => {
        const reducedMotion = Boolean(
            window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
        const coarsePointer = Boolean(
            window.matchMedia && window.matchMedia('(pointer: coarse)').matches
        );
        const smallViewport = window.innerWidth <= 960;
        const cores = Number(navigator.hardwareConcurrency) || 4;
        const memory = Number(navigator.deviceMemory) || 4;
        const saveData = Boolean(navigator.connection && navigator.connection.saveData);

        const isLowEnd = reducedMotion || saveData || cores <= 4 || memory <= 4 || coarsePointer || smallViewport;
        return {
            reducedMotion,
            coarsePointer,
            isLowEnd,
            canvasScale: isLowEnd ? 0.45 : 0.60,
            waveSteps: 28
        };
    })();

    if (perfProfile.isLowEnd && document.documentElement) {
        document.documentElement.classList.add('eb-low-end');
    }
    window.EBulsaPerf = perfProfile;
    window.EBulsaLiquidGlass = {
        setMotionActive() { /* background is permanently static */ }
    };

    function initStaticCardWaveBackdrop() {
        const stage = document.querySelector('.liquid-bg-stage');
        if (!stage) return;

        const canvas = document.createElement('canvas');
        canvas.className = 'liquid-wave-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        stage.prepend(canvas);

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;

        let lastWinW = 0;
        let lastWinH = 0;
        let width = 0;
        let height = 0;
        let resizeTimer = 0;

        const steps = perfProfile.waveSteps;
        const xs = new Float32Array(steps + 1);
        const ys = new Float32Array(steps + 1);

        const waveConfigs = [
            {
                baseY: 0.28, amp1: 0.08, amp2: 0.04, freq1: 3.4, freq2: 2.1,
                phase: 0.4, fillTop: true,
                gradY0: 0, gradY1: 0.48,
                c0: 'rgba(8, 42, 128, 0.32)', c1: 'rgba(16, 102, 238, 0.22)', c2: 'rgba(40, 196, 255, 0.14)',
                crest0: 'rgba(64, 196, 255, 0.28)', crest1: 'rgba(148, 240, 255, 0.68)', crest2: 'rgba(48, 184, 255, 0.30)',
                crestWidth: 1.2
            },
            {
                baseY: 0.58, amp1: 0.085, amp2: 0.045, freq1: 2.9, freq2: 4.1,
                phase: 2.2, fillTop: false,
                gradY0: 0.35, gradY1: 0.95,
                c0: 'rgba(4, 20, 72, 0.48)', c1: 'rgba(12, 72, 196, 0.26)', c2: 'rgba(32, 174, 255, 0.18)',
                crest0: 'rgba(56, 184, 255, 0.28)', crest1: 'rgba(168, 246, 255, 0.72)', crest2: 'rgba(84, 214, 255, 0.34)',
                crestWidth: 1.3
            }
        ];

        function drawStaticScene() {
            const baseGrad = ctx.createLinearGradient(0, 0, width, height);
            baseGrad.addColorStop(0, '#010410');
            baseGrad.addColorStop(0.40, '#030B26');
            baseGrad.addColorStop(0.75, '#071B52');
            baseGrad.addColorStop(1, '#020618');
            ctx.fillStyle = baseGrad;
            ctx.fillRect(0, 0, width, height);

            const r1 = Math.max(width, height) * 0.5;
            const bloomGrad1 = ctx.createRadialGradient(width * 0.80, height * 0.22, 0, width * 0.80, height * 0.22, r1);
            bloomGrad1.addColorStop(0, 'rgba(28, 162, 255, 0.24)');
            bloomGrad1.addColorStop(0.45, 'rgba(11, 54, 156, 0.14)');
            bloomGrad1.addColorStop(1, 'rgba(2, 6, 22, 0)');
            ctx.fillStyle = bloomGrad1;
            ctx.fillRect(0, 0, width, height);

            const r2 = Math.max(width, height) * 0.46;
            const bloomGrad2 = ctx.createRadialGradient(width * 0.18, height * 0.76, 0, width * 0.18, height * 0.76, r2);
            bloomGrad2.addColorStop(0, 'rgba(16, 98, 236, 0.22)');
            bloomGrad2.addColorStop(0.50, 'rgba(6, 28, 90, 0.12)');
            bloomGrad2.addColorStop(1, 'rgba(2, 6, 22, 0)');
            ctx.fillStyle = bloomGrad2;
            ctx.fillRect(0, 0, width, height);

            for (let w = 0; w < waveConfigs.length; w++) {
                const cfg = waveConfigs[w];
                const baseH = height * cfg.baseY;
                const amp1 = height * cfg.amp1;
                const amp2 = height * cfg.amp2;

                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                    const nx = i / steps;
                    const y =
                        baseH +
                        Math.sin(nx * cfg.freq1 + cfg.phase) * amp1 +
                        Math.cos(nx * cfg.freq2 + cfg.phase * 0.7) * amp2;
                    ys[i] = y;
                    if (i === 0) ctx.moveTo(xs[i], y);
                    else ctx.lineTo(xs[i], y);
                }

                if (cfg.fillTop) {
                    ctx.lineTo(width, 0);
                    ctx.lineTo(0, 0);
                } else {
                    ctx.lineTo(width, height);
                    ctx.lineTo(0, height);
                }
                ctx.closePath();

                const fg = ctx.createLinearGradient(0, height * cfg.gradY0, width, height * cfg.gradY1);
                fg.addColorStop(0, cfg.c0);
                fg.addColorStop(0.5, cfg.c1);
                fg.addColorStop(1, cfg.c2);
                ctx.fillStyle = fg;
                ctx.fill();

                ctx.beginPath();
                ctx.moveTo(xs[0], ys[0]);
                for (let i = 1; i <= steps; i++) {
                    ctx.lineTo(xs[i], ys[i]);
                }
                const sg = ctx.createLinearGradient(0, 0, width, 0);
                sg.addColorStop(0, cfg.crest0);
                sg.addColorStop(0.5, cfg.crest1);
                sg.addColorStop(1, cfg.crest2);
                ctx.strokeStyle = sg;
                ctx.lineWidth = cfg.crestWidth;
                ctx.stroke();
            }
        }

        function resize(force) {
            const winW = window.innerWidth;
            const winH = window.innerHeight;
            // Ignore synthetic resize events (like tab switches) when viewport size did not actually change
            if (!force && winW === lastWinW && winH === lastWinH) return;
            lastWinW = winW;
            lastWinH = winH;

            const scale = perfProfile.canvasScale;
            width = Math.max(200, Math.round(winW * scale));
            height = Math.max(200, Math.round(winH * scale));
            canvas.width = width;
            canvas.height = height;

            const stepX = width / steps;
            for (let i = 0; i <= steps; i++) {
                xs[i] = i * stepX;
            }
            drawStaticScene();
        }

        resize(true);
        window.addEventListener('resize', () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => resize(false), 180);
        }, { passive: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initStaticCardWaveBackdrop);
    } else {
        initStaticCardWaveBackdrop();
    }
})();
