/*!
 * E-Bulsa — Live Camera ID Capture & MediaPipe Client-Side Face Scanner (js/components/kyc-camera.js)
 * • Step 2: Live getUserMedia ID card capture with alignment guide + camera switcher + photo upload fallback
 * • Step 3: Circular front-facing face scanner with MediaPipe FaceDetector (CDN), native FaceDetector
 *           fallback, and live canvas facial-motion/blink liveness verification
 * • Gracefully handles denied permissions, missing webcams, and non-HTTPS contexts
 */
(function (global) {
    'use strict';

    let activeIdStream = null;
    let activeFaceStream = null;
    let faceRafId = 0;
    let mpFaceDetectorPromise = null;
    let mpFaceDetectorInstance = null;

    function stopTracks(stream) {
        if (!stream) return;
        try {
            stream.getTracks().forEach((t) => t.stop());
        } catch (_) { /* ignore */ }
    }

    function mapCameraError(err) {
        const name = err && err.name ? err.name : '';
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            return {
                code: 'UNSUPPORTED',
                message: 'Camera access requires a modern browser over HTTPS or localhost. Use the Upload Photo option instead.'
            };
        }
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            return {
                code: 'DENIED',
                message: 'Camera permission was denied. Allow camera access in your browser bar and tap Retry, or upload a photo.'
            };
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            return {
                code: 'NO_CAMERA',
                message: 'No webcam or front-facing camera was detected on this device.'
            };
        }
        if (name === 'NotReadableError' || name === 'TrackStartError') {
            return {
                code: 'IN_USE',
                message: 'Your camera is currently being used by another application. Close it and tap Retry.'
            };
        }
        return {
            code: 'UNKNOWN',
            message: (err && err.message) || 'Could not start camera stream. Please retry or upload an image.'
        };
    }

    /* ==================== STEP 2: PH ID CAMERA CAPTURE ==================== */
    async function startIdCamera(videoEl, facingMode = 'environment') {
        stopIdCamera();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            return { ok: false, ...mapCameraError(null) };
        }
        try {
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
                    audio: false
                });
            } catch (_) {
                stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
            activeIdStream = stream;
            if (videoEl) {
                videoEl.srcObject = stream;
                videoEl.setAttribute('playsinline', 'true');
                await videoEl.play();
            }
            return { ok: true, stream };
        } catch (err) {
            return { ok: false, ...mapCameraError(err) };
        }
    }

    function captureVideoFrame(videoEl, maxWidth = 760, mirror = false) {
        if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return '';
        const scale = Math.min(1, maxWidth / videoEl.videoWidth);
        const w = Math.max(160, Math.round(videoEl.videoWidth * scale));
        const h = Math.max(120, Math.round(videoEl.videoHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (mirror) {
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
        }
        ctx.drawImage(videoEl, 0, 0, w, h);
        return canvas.toDataURL('image/jpeg', 0.86);
    }

    function stopIdCamera(videoEl) {
        stopTracks(activeIdStream);
        activeIdStream = null;
        if (videoEl) videoEl.srcObject = null;
    }

    /* ==================== STEP 3: MEDIAPIPE FACE DETECTOR LOADER ==================== */
    async function loadMediaPipeFaceDetector() {
        if (mpFaceDetectorInstance) return mpFaceDetectorInstance;
        if (mpFaceDetectorPromise) return mpFaceDetectorPromise;

        mpFaceDetectorPromise = (async () => {
            try {
                const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
                const filesetResolver = await vision.FilesetResolver.forVisionTasks(
                    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
                );
                const detector = await vision.FaceDetector.createFromOptions(filesetResolver, {
                    baseOptions: {
                        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
                        delegate: 'GPU'
                    },
                    runningMode: 'VIDEO',
                    minDetectionConfidence: 0.52
                });
                mpFaceDetectorInstance = { engine: 'mediapipe', detector };
                return mpFaceDetectorInstance;
            } catch (_) {
                // Retry CPU delegate if WebGL GPU delegate unavailable
                try {
                    const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
                    const filesetResolver = await vision.FilesetResolver.forVisionTasks(
                        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
                    );
                    const detector = await vision.FaceDetector.createFromOptions(filesetResolver, {
                        baseOptions: {
                            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite'
                        },
                        runningMode: 'VIDEO',
                        minDetectionConfidence: 0.5
                    });
                    mpFaceDetectorInstance = { engine: 'mediapipe-cpu', detector };
                    return mpFaceDetectorInstance;
                } catch (__) {
                    // Fallback 2: Native browser Shape Detection FaceDetector API
                    if (typeof window.FaceDetector === 'function') {
                        try {
                            const nativeDet = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
                            mpFaceDetectorInstance = { engine: 'native', detector: nativeDet };
                            return mpFaceDetectorInstance;
                        } catch (___) { /* ignore */ }
                    }
                    // Fallback 3: Built-in live skin-chroma & motion analyzer (zero-crash offline fallback)
                    mpFaceDetectorInstance = { engine: 'canvas-liveness', detector: null };
                    return mpFaceDetectorInstance;
                }
            }
        })();

        return mpFaceDetectorPromise;
    }

    /**
     * Built-in lightweight skin-chroma + temporal motion detector used only when CDN is offline.
     */
    function analyzeCanvasFallback(videoEl, workCanvas, prevGray) {
        const w = 160;
        const h = 120;
        if (workCanvas.width !== w) workCanvas.width = w;
        if (workCanvas.height !== h) workCanvas.height = h;
        const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(videoEl, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h).data;

        let skinPixels = 0;
        let sumX = 0;
        let sumY = 0;
        let motionSum = 0;
        const curGray = new Uint8Array(w * h);

        // Focus on central oval region
        for (let y = 14; y < h - 14; y++) {
            for (let x = 32; x < w - 32; x++) {
                const idx = (y * w + x) * 4;
                const r = img[idx];
                const g = img[idx + 1];
                const b = img[idx + 2];
                const gray = (r * 77 + g * 150 + b * 29) >> 8;
                curGray[y * w + x] = gray;
                if (prevGray) {
                    motionSum += Math.abs(gray - prevGray[y * w + x]);
                }

                // Broad YCbCr skin tone bounds across all complexions
                const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
                const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
                if (r > 45 && g > 30 && b > 20 && cb >= 75 && cb <= 132 && cr >= 130 && cr <= 178) {
                    skinPixels++;
                    sumX += x;
                    sumY += y;
                }
            }
        }

        const regionPixels = (w - 64) * (h - 28);
        const skinRatio = skinPixels / regionPixels;
        const avgMotion = prevGray ? (motionSum / regionPixels) : 0;
        const detected = skinRatio >= 0.11;
        const cx = skinPixels > 0 ? (sumX / skinPixels) / w : 0.5;
        const cy = skinPixels > 0 ? (sumY / skinPixels) / h : 0.5;

        return {
            detected,
            centered: detected && cx > 0.28 && cx < 0.72 && cy > 0.22 && cy < 0.78,
            cx,
            cy,
            boxWidthRatio: Math.min(0.6, Math.sqrt(skinRatio) * 0.9),
            motionScore: avgMotion,
            curGray
        };
    }

    async function startFaceScanner({ videoEl, onStatus, onProgress, onVerified, onError }) {
        stopFaceScanner(videoEl);
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            const errInfo = mapCameraError(null);
            if (onError) onError(errInfo);
            return { ok: false, ...errInfo };
        }

        if (onStatus) onStatus('Opening front camera & loading AI face detector…', 'loading');

        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 } },
                audio: false
            });
        } catch (err) {
            const errInfo = mapCameraError(err);
            if (onError) onError(errInfo);
            return { ok: false, ...errInfo };
        }

        activeFaceStream = stream;
        if (videoEl) {
            videoEl.srcObject = stream;
            videoEl.setAttribute('playsinline', 'true');
            try {
                await videoEl.play();
            } catch (_) { /* ignore */ }
        }

        const detBundle = await loadMediaPipeFaceDetector();
        const engineLabel = detBundle.engine.startsWith('mediapipe')
            ? 'MediaPipe Face AI'
            : (detBundle.engine === 'native' ? 'Device Face AI' : 'Live Liveness Vision');

        if (onStatus) onStatus(`${engineLabel} ready — Center your face inside the ring`, 'align');

        const workCanvas = document.createElement('canvas');
        let prevGray = null;
        let phase = 'ALIGN'; // 'ALIGN' -> 'LIVENESS' -> 'DONE'
        let alignedFrames = 0;
        let livenessScore = 0;
        let baselineCenterX = null;
        let baselineEyeY = null;
        let lastRunTs = 0;
        const challengePrompt = Math.random() > 0.5
            ? 'Liveness Check: Gently turn your head slightly left or right'
            : 'Liveness Check: Hold still, then blink naturally or nod slightly';

        async function tick(now) {
            if (!activeFaceStream || phase === 'DONE') return;

            if (now - lastRunTs >= 110 && videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
                lastRunTs = now;
                let detected = false;
                let centered = false;
                let cx = 0.5;
                let cy = 0.5;
                let motionDelta = 0;

                const vw = videoEl.videoWidth;
                const vh = videoEl.videoHeight;

                // Always compute subtle frame motion delta for blink/micro-movement liveness
                const fallbackStats = analyzeCanvasFallback(videoEl, workCanvas, prevGray);
                prevGray = fallbackStats.curGray;
                motionDelta = fallbackStats.motionScore;

                if (detBundle.engine.startsWith('mediapipe') && detBundle.detector) {
                    try {
                        const result = detBundle.detector.detectForVideo(videoEl, performance.now());
                        const faces = result && result.detections ? result.detections : [];
                        if (faces.length === 1) {
                            const box = faces[0].boundingBox;
                            const bwRatio = box.width / vw;
                            cx = (box.originX + box.width * 0.5) / vw;
                            cy = (box.originY + box.height * 0.5) / vh;
                            detected = bwRatio >= 0.14;
                            centered = detected && cx >= 0.24 && cx <= 0.76 && cy >= 0.18 && cy <= 0.82;
                        } else if (faces.length > 1) {
                            if (onStatus) onStatus('Multiple faces detected — ensure only you are in frame', 'warn');
                        }
                    } catch (_) {
                        detected = fallbackStats.detected;
                        centered = fallbackStats.centered;
                        cx = fallbackStats.cx;
                        cy = fallbackStats.cy;
                    }
                } else if (detBundle.engine === 'native' && detBundle.detector) {
                    try {
                        const faces = await detBundle.detector.detect(videoEl);
                        if (faces.length === 1) {
                            const b = faces[0].boundingBox;
                            cx = (b.x + b.width * 0.5) / vw;
                            cy = (b.y + b.height * 0.5) / vh;
                            detected = (b.width / vw) >= 0.14;
                            centered = detected && cx >= 0.24 && cx <= 0.76 && cy >= 0.18 && cy <= 0.82;
                        }
                    } catch (_) {
                        detected = fallbackStats.detected;
                        centered = fallbackStats.centered;
                        cx = fallbackStats.cx;
                        cy = fallbackStats.cy;
                    }
                } else {
                    detected = fallbackStats.detected;
                    centered = fallbackStats.centered;
                    cx = fallbackStats.cx;
                    cy = fallbackStats.cy;
                }

                if (phase === 'ALIGN') {
                    if (centered) {
                        alignedFrames += 1;
                        const pct = Math.min(45, Math.round((alignedFrames / 8) * 45));
                        if (onProgress) onProgress(pct);
                        if (onStatus) onStatus('Face centered! Hold steady…', 'detecting');
                        if (alignedFrames >= 8) {
                            phase = 'LIVENESS';
                            baselineCenterX = cx;
                            baselineEyeY = cy;
                            if (onStatus) onStatus(challengePrompt, 'liveness');
                        }
                    } else {
                        alignedFrames = Math.max(0, alignedFrames - 1);
                        if (onProgress) onProgress(Math.round((alignedFrames / 8) * 45));
                        if (onStatus) {
                            onStatus(
                                detected ? 'Move slightly closer and center your face in the circle' : 'No human face detected — look straight at the camera',
                                'align'
                            );
                        }
                    }
                } else if (phase === 'LIVENESS') {
                    if (detected) {
                        const headShift = Math.abs(cx - baselineCenterX) + Math.abs(cy - baselineEyeY);
                        // Real head turn, nod, or blink/facial micro-movement advances liveness score
                        if (headShift > 0.028 || motionDelta > 2.4) {
                            livenessScore += 20;
                        } else if (centered && motionDelta > 0.8) {
                            livenessScore += 8;
                        }
                        const pct = Math.min(100, 45 + Math.round((livenessScore / 100) * 55));
                        if (onProgress) onProgress(pct);

                        if (livenessScore >= 100) {
                            phase = 'DONE';
                            const snapshot = captureVideoFrame(videoEl, 420, true);
                            stopFaceScanner(videoEl);
                            if (onProgress) onProgress(100);
                            if (onStatus) onStatus('✓ Face & liveness verified!', 'verified');
                            if (onVerified) {
                                onVerified({
                                    snapshot,
                                    engine: engineLabel,
                                    livenessPassed: true,
                                    verifiedAt: new Date().toISOString()
                                });
                            }
                            return;
                        }
                    } else {
                        if (onStatus) onStatus('Keep your face inside the circular frame for liveness check', 'warn');
                    }
                }
            }

            faceRafId = window.requestAnimationFrame(tick);
        }

        faceRafId = window.requestAnimationFrame(tick);
        return { ok: true, engine: engineLabel };
    }

    function stopFaceScanner(videoEl) {
        if (faceRafId) {
            window.cancelAnimationFrame(faceRafId);
            faceRafId = 0;
        }
        stopTracks(activeFaceStream);
        activeFaceStream = null;
        if (videoEl) videoEl.srcObject = null;
    }

    function stopAll() {
        stopIdCamera();
        stopFaceScanner();
    }

    global.EBulsaKycCamera = Object.freeze({
        startIdCamera,
        captureVideoFrame,
        stopIdCamera,
        startFaceScanner,
        stopFaceScanner,
        stopAll
    });
})(window);
