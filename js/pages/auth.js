/*!
 * E-Bulsa — Login, Quick Biometrics (WebAuthn) & 5-Stage Zero-Scroll PH KYC Controller (pages/auth.html)
 * Stages:
 *   1. Identity (First, Middle / No Middle, Last, DOB & 18+ check)
 *   2. Contact (PH Mobile +63/09 & Email)
 *   3. Security (Strong Password, Confirm Password, 6-Digit MPIN)
 *   4. PH Civilian ID (Official ID Dropdown, ID Number, Live Camera / Upload)
 *   5. Live Face Scan (Circular Camera + Liveness) -> Immediate Post-KYC Security Hardening Modal
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Sec = global.EBulsaSecurity;
    const Validators = global.EBulsaValidators;
    const Bio = global.EBulsaBiometrics;
    const KycCam = global.EBulsaKycCamera;
    const Shell = global.EBulsaShell;
    const Splash = global.EBulsaSplash;
    const SiteBridge = global.EBulsaSiteBridge;
    const partnerCtx = SiteBridge ? SiteBridge.getPartnerContext() : { isPartner: false, returnUrl: '' };

    const STAGE_META = {
        1: { title: 'Legal Name & Birthday', heading: 'Who are you?', sub: 'Enter your legal name and date of birth (18+)' },
        2: { title: 'PH Mobile & Email', heading: 'How can we reach you?', sub: 'Add your Philippine mobile number and email' },
        3: { title: 'Password & 6-Digit MPIN', heading: 'Secure your account', sub: 'Create a strong password and 6-digit MPIN' },
        4: { title: 'Valid Philippine ID', heading: 'Verify your PH ID', sub: 'Pick an official ID and capture or upload a clear photo' },
        5: { title: 'Live Camera Face Scan', heading: 'Quick live face check', sub: 'Center your face inside the ring to unlock your card' }
    };

    const kycState = {
        step: 1,
        maxReachedStep: 1,
        idCameraFacing: 'environment',
        frontImageData: '',
        backImageData: '',
        faceSnapshot: '',
        faceVerified: false
    };

    function setFeedback(el, msg, kind = 'error') {
        if (!el) return;
        el.className = 'auth-feedback';
        if (!msg) {
            el.textContent = '';
            return;
        }
        el.textContent = msg;
        el.classList.add(kind === 'success' ? 'is-success' : 'is-error');
    }

    function enterWallet(user, mode) {
        if (partnerCtx && partnerCtx.isPartner && SiteBridge) {
            const backUrl = SiteBridge.buildPartnerReturnUrl(partnerCtx.returnUrl, user, {
                isNewSignup: mode === 'signup'
            });
            window.location.href = backUrl;
            return;
        }
        const firstName = (user && user.firstName) || '';
        if (Splash && typeof Splash.playWelcomeTransition === 'function') {
            Splash.playWelcomeTransition({
                url: '../index.html',
                name: firstName,
                mode: mode || 'login'
            });
        } else {
            window.location.href = '../index.html';
        }
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            if (!file) return reject(new Error('No file selected.'));
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Unable to read image file.'));
            reader.readAsDataURL(file);
        });
    }

    function updateCloudPill() {
        const pill = document.getElementById('auth-cloud-pill');
        const lbl = document.getElementById('auth-cloud-label');
        if (!pill || !lbl) return;
        const live = Boolean(Store && Store.isCloudSyncActive && Store.isCloudSyncActive());
        pill.classList.toggle('is-live', live);
        lbl.textContent = live
            ? 'Firebase Cloud Sync · Shared with E-Pliances'
            : 'Local Multi-Account Mode · Ready for Firebase';
    }

    function boot() {
        const tabsBar = document.getElementById('auth-tabs-bar');
        const tabBtns = Array.from(document.querySelectorAll('[data-auth-tab]'));
        const heading = document.getElementById('auth-heading');
        const subheading = document.getElementById('auth-subheading');

        const loginForm = document.getElementById('login-form');
        const signupForm = document.getElementById('signup-form');
        const forgotForm = document.getElementById('forgot-form');

        const loginFeedback = document.getElementById('login-feedback');
        const signupFeedback = document.getElementById('signup-feedback');
        const forgotFeedback = document.getElementById('forgot-feedback');

        const stageBadge = document.getElementById('kyc-stage-badge');
        const stageTitle = document.getElementById('kyc-stage-title');
        const progressFill = document.getElementById('kyc-progress-fill');

        updateCloudPill();
        window.addEventListener('ebulsa:firebase-ready', updateCloudPill);

        // Partner Connect UI (when redirected from E-Pliances "Sign in with E-Bulsa")
        if (partnerCtx && partnerCtx.isPartner) {
            const pBanner = document.getElementById('partner-connect-banner');
            const pBack = document.getElementById('partner-back-link');
            if (pBanner) pBanner.classList.remove('is-hidden');
            if (pBack && partnerCtx.returnUrl) pBack.href = partnerCtx.returnUrl;
            if (subheading) {
                subheading.textContent = 'Sign in to link your E-Bulsa wallet & return to E-Pliances';
            }

            // If user already has an active E-Bulsa session, offer instant 1-tap authorize & return!
            const activeUser = Store ? Store.getActiveUser() : null;
            const qcBox = document.getElementById('partner-quick-continue');
            const qcName = document.getElementById('partner-qc-name');
            const qcMeta = document.getElementById('partner-qc-meta');
            const qcBtn = document.getElementById('partner-qc-btn');
            const Money = global.EBulsaMoney;
            if (activeUser && qcBox && qcBtn) {
                qcBox.classList.remove('is-hidden');
                if (qcName) qcName.textContent = `Signed in as ${activeUser.fullName}`;
                if (qcMeta) {
                    const balTxt = Money ? Money.formatCentavos(activeUser.mainPocketCentavos || 0, 2) : '₱0.00';
                    const ptsTxt = `${(activeUser.availablePoints || 0).toLocaleString('en-PH')} pts`;
                    qcMeta.textContent = `${balTxt} · ${activeUser.loyaltyTier || 'Starter'} Tier · ${ptsTxt}`;
                }
                qcBtn.addEventListener('click', () => enterWallet(activeUser, 'login'));
            }
        }

        function setKycStep(stepNum, direction = 'forward') {
            const clamped = Math.max(1, Math.min(5, Number(stepNum) || 1));
            kycState.step = clamped;
            if (clamped > kycState.maxReachedStep) kycState.maxReachedStep = clamped;
            setFeedback(signupFeedback, '');

            if (KycCam) {
                if (clamped !== 4) {
                    KycCam.stopIdCamera(document.getElementById('kyc-id-video'));
                    document.getElementById('kyc-id-cam-box')?.classList.add('is-hidden');
                    document.getElementById('kyc-id-previews')?.classList.remove('is-hidden');
                }
                if (clamped !== 5) {
                    KycCam.stopFaceScanner(document.getElementById('kyc-face-video'));
                    document.getElementById('kyc-face-ring-wrap')?.classList.remove('is-scanning');
                }
            }

            document.querySelectorAll('[data-kyc-pane]').forEach((pane) => {
                const isTarget = Number(pane.getAttribute('data-kyc-pane')) === clamped;
                pane.classList.remove('is-active', 'anim-forward', 'anim-back');
                if (isTarget) {
                    pane.classList.add('is-active', direction === 'back' ? 'anim-back' : 'anim-forward');
                }
            });

            document.querySelectorAll('[data-step-indicator]').forEach((item) => {
                const n = Number(item.getAttribute('data-step-indicator'));
                item.classList.toggle('is-active', n === clamped);
                item.classList.toggle('is-done', n < clamped);
                item.classList.toggle('is-clickable', n <= kycState.maxReachedStep && n !== clamped);
            });

            const meta = STAGE_META[clamped] || STAGE_META[1];
            if (stageBadge) stageBadge.textContent = `Stage ${clamped} of 5`;
            if (stageTitle) stageTitle.textContent = meta.title;
            if (progressFill) progressFill.style.width = `${clamped * 20}%`;
            if (heading) heading.textContent = meta.heading;
            if (subheading) subheading.textContent = meta.sub;

            // Auto-focus first unfilled input on the stage for fast keyboard flow
            const activePane = document.querySelector(`[data-kyc-pane="${clamped}"]`);
            if (activePane && clamped <= 4) {
                const firstInp = activePane.querySelector('input:not([type="checkbox"]):not([type="file"]):not(:disabled), select');
                if (firstInp) window.setTimeout(() => firstInp.focus({ preventScroll: true }), 40);
            }
        }

        // Allow clicking any previously completed stage pill to jump back effortlessly
        document.querySelectorAll('[data-step-indicator]').forEach((item) => {
            item.addEventListener('click', () => {
                const target = Number(item.getAttribute('data-step-indicator'));
                if (target < kycState.step) {
                    setKycStep(target, 'back');
                } else if (target <= kycState.maxReachedStep && target !== kycState.step) {
                    setKycStep(target, 'forward');
                }
            });
        });

        function switchView(mode) {
            setFeedback(loginFeedback, '');
            setFeedback(signupFeedback, '');
            setFeedback(forgotFeedback, '');
            if (KycCam) KycCam.stopAll();

            if (mode === 'forgot') {
                if (tabsBar) tabsBar.style.display = 'none';
                if (heading) heading.textContent = 'Reset password';
                if (subheading) subheading.textContent = 'Enter your email or mobile and choose a new password';
                loginForm?.classList.remove('is-active');
                signupForm?.classList.remove('is-active');
                forgotForm?.classList.add('is-active');
                const loginIdVal = document.getElementById('login-identifier')?.value || '';
                const forgotId = document.getElementById('forgot-identifier');
                if (forgotId && loginIdVal) forgotId.value = loginIdVal;
                return;
            }

            if (tabsBar) {
                tabsBar.style.display = 'grid';
                tabsBar.classList.toggle('is-signup-active', mode === 'signup');
            }
            const isSignup = mode === 'signup';

            tabBtns.forEach((b) => {
                const active = b.getAttribute('data-auth-tab') === (isSignup ? 'signup' : 'login');
                b.classList.toggle('is-active', active);
                b.setAttribute('aria-selected', active ? 'true' : 'false');
            });

            forgotForm?.classList.remove('is-active');
            loginForm?.classList.toggle('is-active', !isSignup);
            signupForm?.classList.toggle('is-active', isSignup);

            if (isSignup) {
                setKycStep(kycState.step || 1, 'forward');
            } else {
                if (heading) heading.textContent = 'Welcome back';
                if (subheading) subheading.textContent = 'Log in to your E-Bulsa e-wallet account';
            }
        }

        tabBtns.forEach((btn) => btn.addEventListener('click', () => switchView(btn.getAttribute('data-auth-tab'))));
        document.querySelectorAll('[data-switch-auth]').forEach((btn) => btn.addEventListener('click', () => switchView(btn.getAttribute('data-switch-auth'))));
        document.getElementById('open-forgot-btn')?.addEventListener('click', () => switchView('forgot'));

        // Password & MPIN Show / Hide toggles
        document.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const inp = document.getElementById(btn.getAttribute('data-toggle-pw'));
                if (!inp) return;
                const show = inp.type === 'password';
                inp.type = show ? 'text' : 'password';
                btn.textContent = show ? 'Hide' : 'Show';
                btn.setAttribute('aria-pressed', show ? 'true' : 'false');
            });
        });

        // Numeric MPIN guards
        [document.getElementById('login-pin'), document.getElementById('kyc-mpin')].forEach((el) => {
            if (!el) return;
            el.addEventListener('input', () => {
                el.value = el.value.replace(/\D/g, '').slice(0, 6);
            });
        });

        // Pre-fill remembered identifier
        try {
            const remembered = localStorage.getItem('ebulsa_remember_id');
            const idInput = document.getElementById('login-identifier');
            if (remembered && idInput && !idInput.value) idInput.value = remembered;
        } catch (_) { /* ignore */ }

        /* ==================== QUICK BIOMETRIC LOGIN (WebAuthn) ==================== */
        async function initQuickBiometricLogin() {
            const box = document.getElementById('bio-quick-login-box');
            const btn = document.getElementById('bio-quick-login-btn');
            const lbl = document.getElementById('bio-quick-login-label');
            if (!box || !btn || !Bio || !Store) return;

            const enrolled = Bio.getLastEnrolled();
            const support = await Bio.checkSupport();
            if (!enrolled || !support.supported || !support.platformAvailable) {
                box.classList.add('is-hidden');
                return;
            }

            box.classList.remove('is-hidden');
            if (lbl) {
                const who = enrolled.displayName ? ` as ${enrolled.displayName.split(' ')[0]}` : '';
                lbl.textContent = `Quick Login with ${enrolled.modality || 'Biometrics'}${who}`;
            }

            btn.addEventListener('click', async () => {
                setFeedback(loginFeedback, '');
                btn.disabled = true;
                try {
                    const ver = await Bio.verifyBiometric({
                        userId: enrolled.userId,
                        credentialId: enrolled.credentialId
                    });
                    if (!ver.ok) {
                        setFeedback(loginFeedback, ver.error || 'Biometric login cancelled. Enter your credentials & 6-digit MPIN below.');
                        return;
                    }
                    const loginRes = await Store.loginWithBiometrics(enrolled.userId);
                    if (!loginRes.ok) {
                        setFeedback(loginFeedback, loginRes.error);
                        return;
                    }
                    enterWallet(loginRes.user, 'login');
                } finally {
                    btn.disabled = false;
                }
            });
        }
        initQuickBiometricLogin();

        /* ==================== STANDARD LOG IN SUBMIT ==================== */
        if (loginForm && Store) {
            loginForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                setFeedback(loginFeedback, '');
                const submitBtn = document.getElementById('login-submit-btn');
                const identifier = document.getElementById('login-identifier')?.value || '';
                const password = document.getElementById('login-password')?.value || '';
                const pin = document.getElementById('login-pin')?.value || '';
                const remember = document.getElementById('login-remember')?.checked;

                if (submitBtn) submitBtn.disabled = true;
                let succeeded = false;
                try {
                    const res = await Store.loginAccount(identifier, password, pin);
                    if (!res.ok) {
                        setFeedback(loginFeedback, res.error);
                        return;
                    }
                    try {
                        if (remember) localStorage.setItem('ebulsa_remember_id', identifier.trim());
                        else localStorage.removeItem('ebulsa_remember_id');
                    } catch (_) { /* ignore */ }
                    succeeded = true;
                    enterWallet(res.user, 'login');
                } finally {
                    if (submitBtn && !succeeded) submitBtn.disabled = false;
                }
            });
        }

        /* ==================== LIVE INPUT HELPERS (STAGES 1–3) ==================== */
        const noMiddleChk = document.getElementById('kyc-no-middle');
        const middleInput = document.getElementById('kyc-middle-name');
        if (noMiddleChk && middleInput) {
            noMiddleChk.addEventListener('change', () => {
                middleInput.disabled = noMiddleChk.checked;
                if (noMiddleChk.checked) {
                    middleInput.value = '';
                    middleInput.placeholder = 'N/A (No Middle Name)';
                } else {
                    middleInput.placeholder = 'Reyes (optional)';
                }
            });
        }

        const dobInput = document.getElementById('kyc-dob');
        const agePill = document.getElementById('kyc-age-pill');
        if (dobInput && agePill && Validators) {
            dobInput.addEventListener('input', () => {
                const age = Validators.calculateAgeFromDob(dobInput.value);
                agePill.classList.remove('is-valid', 'is-underage');
                if (age === null) {
                    agePill.textContent = 'Age: --';
                } else if (age < 18) {
                    agePill.textContent = `Age: ${Math.max(0, age)} (18+ req)`;
                    agePill.classList.add('is-underage');
                } else {
                    agePill.textContent = `Age: ${age} ✓`;
                    agePill.classList.add('is-valid');
                }
            });
        }

        const kycMobileInput = document.getElementById('kyc-mobile');
        const kycMobilePill = document.getElementById('kyc-mobile-pill');
        if (kycMobileInput && kycMobilePill && Sec) {
            kycMobileInput.addEventListener('input', () => {
                const norm = Sec.normalizePHMobile(kycMobileInput.value);
                kycMobilePill.classList.remove('is-valid', 'is-invalid');
                if (!kycMobileInput.value.trim()) {
                    kycMobilePill.textContent = '+63 / 09 format';
                } else if (/^09\d{9}$/.test(norm)) {
                    kycMobilePill.textContent = `${Sec.formatPHMobileDisplay(norm)} ✓`;
                    kycMobilePill.classList.add('is-valid');
                } else {
                    kycMobilePill.textContent = 'Invalid PH mobile';
                    kycMobilePill.classList.add('is-invalid');
                }
            });
        }

        const kycPwInput = document.getElementById('kyc-password');
        const kycPwStrength = document.getElementById('kyc-pw-strength');
        if (kycPwInput && kycPwStrength && Validators) {
            kycPwInput.addEventListener('input', () => {
                const res = Validators.evaluatePasswordStrength(kycPwInput.value);
                kycPwStrength.classList.remove('is-strong', 'is-weak');
                if (!kycPwInput.value) {
                    kycPwStrength.textContent = '8+ chars, A–z & 0–9';
                } else if (res.score >= 3) {
                    kycPwStrength.textContent = `${res.label} ✓`;
                    kycPwStrength.classList.add('is-strong');
                } else {
                    kycPwStrength.textContent = res.label;
                    kycPwStrength.classList.add('is-weak');
                }
            });
        }

        function collectProfileData() {
            return {
                firstName: document.getElementById('kyc-first-name')?.value || '',
                middleName: document.getElementById('kyc-middle-name')?.value || '',
                noMiddleName: Boolean(document.getElementById('kyc-no-middle')?.checked),
                lastName: document.getElementById('kyc-last-name')?.value || '',
                dateOfBirth: document.getElementById('kyc-dob')?.value || '',
                mobile: document.getElementById('kyc-mobile')?.value || '',
                email: document.getElementById('kyc-email')?.value || '',
                password: document.getElementById('kyc-password')?.value || '',
                confirmPassword: document.getElementById('kyc-confirm-password')?.value || '',
                mpin: document.getElementById('kyc-mpin')?.value || ''
            };
        }

        // Stage 1 -> Stage 2
        function advanceFromStage1() {
            setFeedback(signupFeedback, '');
            const check = Validators.validateKycIdentity(collectProfileData());
            if (!check.ok) {
                setFeedback(signupFeedback, check.error);
                if (check.field) document.getElementById(check.field)?.focus();
                return;
            }
            setKycStep(2, 'forward');
        }

        // Stage 2 -> Stage 3
        function advanceFromStage2() {
            setFeedback(signupFeedback, '');
            const check = Validators.validateKycContact(collectProfileData());
            if (!check.ok) {
                setFeedback(signupFeedback, check.error);
                if (check.field) document.getElementById(check.field)?.focus();
                return;
            }
            setKycStep(3, 'forward');
        }

        // Stage 3 -> Stage 4
        function advanceFromStage3() {
            setFeedback(signupFeedback, '');
            const check = Validators.validateKycSecurity(collectProfileData());
            if (!check.ok) {
                setFeedback(signupFeedback, check.error);
                if (check.field) document.getElementById(check.field)?.focus();
                return;
            }
            setKycStep(4, 'forward');
        }

        // Stage 4 -> Stage 5
        function advanceFromStage4() {
            setFeedback(signupFeedback, '');
            const check = Validators.validateKycStep2({
                idType: document.getElementById('kyc-id-type')?.value || '',
                idNumber: document.getElementById('kyc-id-number')?.value || '',
                frontImageData: kycState.frontImageData
            });
            if (!check.ok) {
                setFeedback(signupFeedback, check.error);
                if (check.field) document.getElementById(check.field)?.focus();
                return;
            }
            setKycStep(5, 'forward');
            startLiveFaceScan();
        }

        document.getElementById('kyc-next-to-step2')?.addEventListener('click', advanceFromStage1);
        document.getElementById('kyc-back-to-step1')?.addEventListener('click', () => setKycStep(1, 'back'));
        document.getElementById('kyc-next-to-step3')?.addEventListener('click', advanceFromStage2);
        document.getElementById('kyc-back-to-step2')?.addEventListener('click', () => setKycStep(2, 'back'));
        document.getElementById('kyc-next-to-step4')?.addEventListener('click', advanceFromStage3);
        document.getElementById('kyc-back-to-step3')?.addEventListener('click', () => setKycStep(3, 'back'));
        document.getElementById('kyc-next-to-step5')?.addEventListener('click', advanceFromStage4);
        document.getElementById('kyc-back-to-step4')?.addEventListener('click', () => setKycStep(4, 'back'));

        // Keyboard Enter advances the active registration stage naturally
        signupForm?.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            const tag = (e.target && e.target.tagName || '').toLowerCase();
            if (tag !== 'input' && tag !== 'select') return;
            e.preventDefault();
            if (kycState.step === 1) advanceFromStage1();
            else if (kycState.step === 2) advanceFromStage2();
            else if (kycState.step === 3) advanceFromStage3();
            else if (kycState.step === 4) advanceFromStage4();
        });

        /* ==================== STAGE 4: PH CIVILIAN ID CAPTURE & UPLOAD ==================== */
        const idCamBox = document.getElementById('kyc-id-cam-box');
        const idPreviews = document.getElementById('kyc-id-previews');
        const idVideo = document.getElementById('kyc-id-video');
        const idCamErr = document.getElementById('kyc-id-cam-error');
        const frontPreviewImg = document.getElementById('kyc-front-preview-img');
        const frontPlaceholder = document.getElementById('kyc-front-placeholder');
        const frontSlot = document.getElementById('kyc-front-preview-slot');
        const backPreviewImg = document.getElementById('kyc-back-preview-img');
        const backPlaceholder = document.getElementById('kyc-back-placeholder');
        const backSlot = document.getElementById('kyc-back-preview-slot');

        function setIdPreview(side, dataUrl) {
            if (side === 'front') {
                kycState.frontImageData = dataUrl;
                if (frontPreviewImg) {
                    frontPreviewImg.src = dataUrl;
                    frontPreviewImg.classList.remove('is-hidden');
                }
                frontPlaceholder?.classList.add('is-hidden');
                frontSlot?.classList.add('has-photo');
            } else {
                kycState.backImageData = dataUrl;
                if (backPreviewImg) {
                    backPreviewImg.src = dataUrl;
                    backPreviewImg.classList.remove('is-hidden');
                }
                backPlaceholder?.classList.add('is-hidden');
                backSlot?.classList.add('has-photo');
            }
        }

        function closeIdCameraUi() {
            KycCam?.stopIdCamera(idVideo);
            idCamBox?.classList.add('is-hidden');
            idPreviews?.classList.remove('is-hidden');
        }

        async function openIdCamera() {
            if (!KycCam || !idVideo) return;
            idCamErr?.classList.add('is-hidden');
            idPreviews?.classList.add('is-hidden');
            idCamBox?.classList.remove('is-hidden');
            const res = await KycCam.startIdCamera(idVideo, kycState.idCameraFacing);
            if (!res.ok) {
                closeIdCameraUi();
                if (idCamErr) {
                    idCamErr.textContent = res.message;
                    idCamErr.classList.remove('is-hidden');
                }
            }
        }

        document.getElementById('kyc-open-id-cam-btn')?.addEventListener('click', openIdCamera);
        document.getElementById('kyc-id-flip-btn')?.addEventListener('click', () => {
            kycState.idCameraFacing = kycState.idCameraFacing === 'environment' ? 'user' : 'environment';
            openIdCamera();
        });
        document.getElementById('kyc-id-close-cam-btn')?.addEventListener('click', closeIdCameraUi);
        document.getElementById('kyc-id-snap-btn')?.addEventListener('click', () => {
            const snap = KycCam ? KycCam.captureVideoFrame(idVideo, 760, false) : '';
            if (!snap) {
                setFeedback(signupFeedback, 'Camera frame is not ready yet. Please try capturing again.');
                return;
            }
            const side = !kycState.frontImageData ? 'front' : 'back';
            setIdPreview(side, snap);
            closeIdCameraUi();
            if (Shell) Shell.showToast(side === 'front' ? 'Front of PH ID captured!' : 'Back of PH ID captured!');
        });

        document.getElementById('kyc-id-front-file')?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const url = await readFileAsDataUrl(file);
                setIdPreview('front', url);
                setFeedback(signupFeedback, '');
            } catch (err) {
                setFeedback(signupFeedback, err.message);
            }
        });

        document.getElementById('kyc-id-back-file')?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const url = await readFileAsDataUrl(file);
                setIdPreview('back', url);
            } catch (err) {
                setFeedback(signupFeedback, err.message);
            }
        });

        /* ==================== STAGE 5: LIVE CAMERA FACE-SCANNER ==================== */
        const faceRingWrap = document.getElementById('kyc-face-ring-wrap');
        const faceVideo = document.getElementById('kyc-face-video');
        const faceSnapImg = document.getElementById('kyc-face-snapshot-img');
        const faceIdle = document.getElementById('kyc-face-idle-state');
        const faceHud = document.getElementById('kyc-face-hud');
        const faceFill = document.getElementById('kyc-face-progress-fill');
        const faceBar = document.getElementById('kyc-face-progressbar');
        const faceCamErr = document.getElementById('kyc-face-cam-error');
        const startFaceBtn = document.getElementById('kyc-start-face-btn');
        const retakeFaceBtn = document.getElementById('kyc-retake-face-btn');
        const noCamFallbackBtn = document.getElementById('kyc-nocam-fallback-btn');
        const selfieFileInput = document.getElementById('kyc-selfie-fallback-file');
        const completeBtn = document.getElementById('kyc-complete-btn');

        function setFaceHud(text, stateClass = '') {
            if (!faceHud) return;
            faceHud.textContent = text;
            faceHud.className = 'kyc-face-hud' + (stateClass ? ` is-${stateClass}` : '');
        }

        function setFaceProgress(pct) {
            const clean = Math.max(0, Math.min(100, Math.round(pct)));
            if (faceFill) faceFill.style.width = `${clean}%`;
            if (faceBar) faceBar.setAttribute('aria-valuenow', String(clean));
        }

        async function startLiveFaceScan() {
            if (!KycCam || !faceVideo) return;
            kycState.faceVerified = false;
            kycState.faceSnapshot = '';
            if (completeBtn) completeBtn.disabled = true;
            faceCamErr?.classList.add('is-hidden');
            faceSnapImg?.classList.add('is-hidden');
            faceVideo.classList.remove('is-hidden');
            faceIdle?.classList.add('is-hidden');
            retakeFaceBtn?.classList.add('is-hidden');
            faceRingWrap?.classList.remove('is-verified');
            faceRingWrap?.classList.add('is-scanning');
            setFaceProgress(0);
            if (startFaceBtn) {
                startFaceBtn.disabled = true;
                startFaceBtn.textContent = 'Scanning Live…';
            }

            await KycCam.startFaceScanner({
                videoEl: faceVideo,
                onStatus(msg, state) {
                    setFaceHud(msg, state === 'liveness' ? 'liveness' : (state === 'verified' ? 'verified' : (state === 'warn' ? 'warn' : '')));
                },
                onProgress(pct) {
                    setFaceProgress(pct);
                },
                onVerified(result) {
                    kycState.faceVerified = true;
                    kycState.faceSnapshot = result.snapshot;
                    faceRingWrap?.classList.remove('is-scanning');
                    faceRingWrap?.classList.add('is-verified');
                    faceVideo.classList.add('is-hidden');
                    if (faceSnapImg && result.snapshot) {
                        faceSnapImg.src = result.snapshot;
                        faceSnapImg.classList.remove('is-hidden');
                    }
                    if (startFaceBtn) {
                        startFaceBtn.disabled = false;
                        startFaceBtn.classList.add('is-hidden');
                    }
                    retakeFaceBtn?.classList.remove('is-hidden');
                    noCamFallbackBtn?.classList.add('is-hidden');
                    if (completeBtn) completeBtn.disabled = false;
                    setFaceHud(`✓ Face & Liveness Verified (${result.engine})`, 'verified');
                },
                onError(errInfo) {
                    faceRingWrap?.classList.remove('is-scanning');
                    faceIdle?.classList.remove('is-hidden');
                    if (startFaceBtn) {
                        startFaceBtn.disabled = false;
                        startFaceBtn.classList.remove('is-hidden');
                        startFaceBtn.textContent = 'Retry Camera Scan';
                    }
                    if (faceCamErr) {
                        faceCamErr.textContent = errInfo.message;
                        faceCamErr.classList.remove('is-hidden');
                    }
                    setFaceHud('Camera unavailable — Retry or upload verification selfie', 'warn');
                    noCamFallbackBtn?.classList.remove('is-hidden');
                }
            });
        }

        startFaceBtn?.addEventListener('click', startLiveFaceScan);
        retakeFaceBtn?.addEventListener('click', () => {
            startFaceBtn?.classList.remove('is-hidden');
            startLiveFaceScan();
        });
        noCamFallbackBtn?.addEventListener('click', () => selfieFileInput?.click());
        selfieFileInput?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const url = await readFileAsDataUrl(file);
                kycState.faceVerified = true;
                kycState.faceSnapshot = url;
                faceRingWrap?.classList.remove('is-scanning');
                faceRingWrap?.classList.add('is-verified');
                faceVideo?.classList.add('is-hidden');
                faceIdle?.classList.add('is-hidden');
                if (faceSnapImg) {
                    faceSnapImg.src = url;
                    faceSnapImg.classList.remove('is-hidden');
                }
                setFaceProgress(100);
                setFaceHud('✓ Verification Selfie Uploaded', 'verified');
                faceCamErr?.classList.add('is-hidden');
                if (completeBtn) completeBtn.disabled = false;
            } catch (err) {
                setFeedback(signupFeedback, err.message);
            }
        });

        /* ==================== COMPLETE KYC -> POST-KYC SECURITY HARDENING MODAL ==================== */
        completeBtn?.addEventListener('click', async () => {
            setFeedback(signupFeedback, '');
            if (!kycState.faceVerified) {
                setFeedback(signupFeedback, 'Complete the live face verification scan before activating your account.');
                return;
            }
            completeBtn.disabled = true;
            completeBtn.textContent = 'Activating Verified E-Bulsa Account…';
            try {
                const s1 = collectProfileData();
                const res = await Store.registerKycAccount({
                    ...s1,
                    idType: document.getElementById('kyc-id-type')?.value || 'philsys',
                    idNumber: document.getElementById('kyc-id-number')?.value || '',
                    frontImageData: kycState.frontImageData,
                    faceSnapshot: kycState.faceSnapshot
                });
                if (!res.ok) {
                    setFeedback(signupFeedback, res.error || 'Could not complete registration.');
                    completeBtn.disabled = false;
                    completeBtn.textContent = 'Complete KYC & Activate Card';
                    return;
                }

                try {
                    localStorage.setItem('ebulsa_remember_id', s1.email.trim() || s1.mobile.trim());
                } catch (_) { /* ignore */ }

                if (Shell && typeof Shell.openSecurityHardeningModal === 'function') {
                    Shell.openSecurityHardeningModal({
                        user: res.user,
                        onComplete() {
                            enterWallet(res.user, 'signup');
                        }
                    });
                } else {
                    enterWallet(res.user, 'signup');
                }
            } catch (err) {
                setFeedback(signupFeedback, err?.message || 'Registration error. Please try again.');
                completeBtn.disabled = false;
                completeBtn.textContent = 'Complete KYC & Activate Card';
            }
        });

        /* ==================== FORGOT PASSWORD ==================== */
        if (forgotForm && Store) {
            forgotForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                setFeedback(forgotFeedback, '');
                const submitBtn = document.getElementById('forgot-submit-btn');
                const identifier = document.getElementById('forgot-identifier')?.value || '';
                const newPw = document.getElementById('forgot-password')?.value || '';
                const confirmPw = document.getElementById('forgot-confirm')?.value || '';
                if (newPw !== confirmPw) {
                    setFeedback(forgotFeedback, 'New passwords do not match.');
                    return;
                }
                if (submitBtn) submitBtn.disabled = true;
                let succeeded = false;
                try {
                    const res = await Store.resetPassword(identifier, newPw);
                    if (!res.ok) {
                        setFeedback(forgotFeedback, res.error);
                        return;
                    }
                    succeeded = true;
                    enterWallet(res.user, 'reset');
                } finally {
                    if (submitBtn && !succeeded) submitBtn.disabled = false;
                }
            });
        }

        window.addEventListener('beforeunload', () => KycCam?.stopAll());

        if (window.location.hash.toLowerCase() === '#signup') {
            switchView('signup');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
