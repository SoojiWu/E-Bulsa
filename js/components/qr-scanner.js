/*!
 * E-Bulsa — Live Camera QR Code Scanner (js/components/qr-scanner.js)
 * • Loads html5-qrcode (CDN) for reliable real-time QR decoding from laptop webcams & mobile cameras
 * • Supports live Front / Rear camera switching, camera device list, and "Upload QR Image" fallback
 * • Decodes EBULSA:v1:<uid>:<phone>[:amt=<amount>] payloads and gracefully handles camera errors
 */
(function (global) {
    'use strict';

    const HTML5_QR_CDNS = [
        'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js',
        'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js'
    ];

    let libLoadPromise = null;

    function loadHtml5QrLib() {
        if (global.Html5Qrcode) return Promise.resolve(global.Html5Qrcode);
        if (libLoadPromise) return libLoadPromise;

        libLoadPromise = new Promise((resolve, reject) => {
            let idx = 0;
            function tryNext() {
                if (idx >= HTML5_QR_CDNS.length) {
                    reject(new Error('Could not load QR scanner library from CDN.'));
                    return;
                }
                const script = document.createElement('script');
                script.src = HTML5_QR_CDNS[idx++];
                script.async = true;
                script.onload = () => {
                    if (global.Html5Qrcode) resolve(global.Html5Qrcode);
                    else tryNext();
                };
                script.onerror = () => tryNext();
                document.head.appendChild(script);
            }
            tryNext();
        });
        return libLoadPromise;
    }

    function mapScannerError(err) {
        const msg = String((err && err.message) || err || '');
        if (/NotAllowedError|Permission|denied/i.test(msg)) {
            return 'Camera permission was denied. Allow camera access in your browser bar or use "Upload QR Image" below.';
        }
        if (/NotFoundError|Requested device not found|no camera/i.test(msg)) {
            return 'No camera detected on this device. Use "Upload QR Image" below to scan a saved E-Bulsa QR code.';
        }
        if (/NotReadableError|TrackStartError/i.test(msg)) {
            return 'Camera is currently busy in another app. Close the other app and tap Retry, or upload a QR image.';
        }
        if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            return 'Live camera requires HTTPS or localhost. Use "Upload QR Image" below instead.';
        }
        return msg || 'Unable to start camera scanner. Use "Upload QR Image" below.';
    }

    function openScannerModal({ onDecoded, returnFocusEl }) {
        const QR = global.EBulsaQR;
        const Shell = global.EBulsaShell;
        const existing = document.querySelector('.ebulsa-modal-backdrop');
        if (existing) existing.remove();

        const prevFocus = returnFocusEl || document.activeElement;
        const scannerElId = 'eb-qr-live-reader-' + Date.now();
        const backdrop = document.createElement('div');
        backdrop.className = 'ebulsa-modal-backdrop';
        backdrop.innerHTML = `
            <div class="surface-sheet ebulsa-modal-card eb-qr-scanner-modal" role="dialog" aria-modal="true" aria-labelledby="eb-qr-scan-title">
                <div class="section-head">
                    <div>
                        <h2 id="eb-qr-scan-title">Scan E-Bulsa QR to Pay</h2>
                        <span class="section-sub">Point camera at a friend's E-Bulsa Receive QR</span>
                    </div>
                    <button type="button" class="btn-secondary btn-sm" data-scan-close aria-label="Close QR scanner">&times;</button>
                </div>

                <div class="eb-qr-viewport-wrap">
                    <div id="${scannerElId}" class="eb-qr-reader-surface"></div>
                    <div class="eb-qr-frame-overlay" aria-hidden="true">
                        <div class="eb-qr-reticle">
                            <span class="qr-corner qr-corner--tl"></span>
                            <span class="qr-corner qr-corner--tr"></span>
                            <span class="qr-corner qr-corner--bl"></span>
                            <span class="qr-corner qr-corner--br"></span>
                            <span class="qr-laser"></span>
                        </div>
                    </div>
                </div>

                <div class="eb-qr-scan-status" id="eb-qr-scan-status">Initializing live camera scanner&hellip;</div>

                <div class="eb-qr-scan-toolbar">
                    <button type="button" class="btn-secondary btn-sm" id="eb-qr-switch-cam-btn">
                        &#8644; Switch Camera (Front / Rear)
                    </button>
                    <label class="btn-ebulsa-yellow btn-sm" for="eb-qr-upload-input" style="cursor:pointer;">
                        Upload QR Image
                        <input type="file" id="eb-qr-upload-input" accept="image/*" class="sr-only">
                    </label>
                    <button type="button" class="btn-secondary btn-sm is-hidden" id="eb-qr-retry-btn">Retry Camera</button>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        const statusEl = backdrop.querySelector('#eb-qr-scan-status');
        const switchBtn = backdrop.querySelector('#eb-qr-switch-cam-btn');
        const uploadInput = backdrop.querySelector('#eb-qr-upload-input');
        const retryBtn = backdrop.querySelector('#eb-qr-retry-btn');

        let html5Qr = null;
        let running = false;
        let closed = false;
        let facingMode = 'environment';
        let cameras = [];
        let activeCamIdx = 0;

        function setStatus(msg, kind = 'info') {
            if (!statusEl) return;
            statusEl.textContent = msg;
            statusEl.className = `eb-qr-scan-status eb-qr-scan-status--${kind}`;
        }

        async function stopCameraSafe() {
            if (html5Qr && running) {
                try {
                    await html5Qr.stop();
                } catch (_) { /* ignore */ }
                running = false;
            }
            if (html5Qr) {
                try {
                    html5Qr.clear();
                } catch (_) { /* ignore */ }
            }
        }

        async function close(restoreFocus = true) {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown, true);
            await stopCameraSafe();
            backdrop.classList.add('is-closing');
            window.setTimeout(() => backdrop.remove(), 160);
            if (restoreFocus && prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
                prevFocus.focus();
            }
        }

        function onKeydown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                close(true);
            }
        }
        document.addEventListener('keydown', onKeydown, true);

        async function handleDecodedText(decodedText) {
            if (closed) return;
            const parsed = QR ? QR.parseEBulsaQrPayload(decodedText) : { ok: false, error: 'QR parser unavailable.' };
            if (!parsed.ok) {
                setStatus(parsed.error, 'error');
                return;
            }
            if (navigator.vibrate) {
                try { navigator.vibrate(60); } catch (_) { /* ignore */ }
            }
            setStatus('✓ E-Bulsa QR detected! Verifying recipient…', 'success');
            await close(false);
            if (typeof onDecoded === 'function') {
                onDecoded(parsed);
            }
        }

        async function startCamera(preferDeviceId = null) {
            if (closed) return;
            retryBtn?.classList.add('is-hidden');
            setStatus('Starting live camera…', 'info');

            try {
                const Html5Qrcode = await loadHtml5QrLib();
                if (closed) return;

                await stopCameraSafe();
                html5Qr = new Html5Qrcode(scannerElId, { verbose: false });

                if (!cameras.length && typeof Html5Qrcode.getCameras === 'function') {
                    try {
                        cameras = await Html5Qrcode.getCameras();
                        // Prefer rear camera first on mobile if available
                        const backIdx = cameras.findIndex((c) => /back|rear|environment/i.test(c.label || ''));
                        if (backIdx >= 0) activeCamIdx = backIdx;
                    } catch (_) {
                        cameras = [];
                    }
                }

                const cameraConfig = preferDeviceId
                    ? { deviceId: { exact: preferDeviceId } }
                    : (cameras.length > 0 && cameras[activeCamIdx]
                        ? cameras[activeCamIdx].id
                        : { facingMode });

                await html5Qr.start(
                    cameraConfig,
                    { fps: 12, qrbox: { width: 220, height: 220 }, aspectRatio: 1.0 },
                    (decodedText) => handleDecodedText(decodedText),
                    () => { /* ignore per-frame miss */ }
                );
                running = true;
                const camLabel = cameras[activeCamIdx] && cameras[activeCamIdx].label
                    ? cameras[activeCamIdx].label
                    : (facingMode === 'environment' ? 'Rear Camera' : 'Front Camera');
                setStatus(`Live scanning (${camLabel}) — Align QR code inside brackets`, 'ready');
            } catch (err) {
                running = false;
                setStatus(mapScannerError(err), 'error');
                retryBtn?.classList.remove('is-hidden');
            }
        }

        switchBtn?.addEventListener('click', async () => {
            if (cameras.length > 1) {
                activeCamIdx = (activeCamIdx + 1) % cameras.length;
                await startCamera(cameras[activeCamIdx].id);
            } else {
                facingMode = facingMode === 'environment' ? 'user' : 'environment';
                await startCamera(null);
            }
        });

        retryBtn?.addEventListener('click', () => startCamera(null));

        uploadInput?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            setStatus('Scanning uploaded QR image…', 'info');
            try {
                const Html5Qrcode = await loadHtml5QrLib();
                await stopCameraSafe();
                const fileScanner = new Html5Qrcode(scannerElId, { verbose: false });
                const decodedText = await fileScanner.scanFile(file, true);
                await handleDecodedText(decodedText);
            } catch (err) {
                setStatus('Could not decode an E-Bulsa QR code from that image. Ensure the QR is clear and sharp.', 'error');
                if (Shell) Shell.showToast('No QR code detected in uploaded image');
            } finally {
                uploadInput.value = '';
            }
        });

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop || e.target.closest('[data-scan-close]')) {
                close(true);
            }
        });

        startCamera(null);
    }

    global.EBulsaQRScanner = Object.freeze({
        openScannerModal
    });
})(window);
