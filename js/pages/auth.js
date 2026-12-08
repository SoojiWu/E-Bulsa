/*!
 * E-Bulsa — Standard Login & Sign Up Controller (pages/auth.html)
 */
(function (global) {
    'use strict';

    const Store = global.EBulsaStore;
    const Shell = global.EBulsaShell;
    const Splash = global.EBulsaSplash;

    function setFeedback(el, msg) {
        if (!el) return;
        el.className = 'auth-feedback';
        if (!msg) {
            el.textContent = '';
            return;
        }
        el.textContent = msg;
        el.classList.add('is-error');
    }

    function enterWallet(btnEl) {
        if (Splash && Splash.navigateWithCircle) {
            Splash.navigateWithCircle('../index.html', btnEl);
        } else {
            window.location.href = '../index.html';
        }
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

        if (tabsBar) tabsBar.classList.add('has-glider');

        function syncGlider() {
            if (!tabsBar || tabsBar.style.display === 'none') return;
            const activeBtn = tabBtns.find((b) => b.classList.contains('is-active')) || tabBtns[0];
            if (!activeBtn) return;
            tabsBar.style.setProperty('--glider-x', `${activeBtn.offsetLeft}px`);
            tabsBar.style.setProperty('--glider-w', `${activeBtn.offsetWidth}px`);
        }

        function switchView(mode) {
            setFeedback(loginFeedback, '');
            setFeedback(signupFeedback, '');
            setFeedback(forgotFeedback, '');

            if (mode === 'forgot') {
                if (tabsBar) tabsBar.style.display = 'none';
                if (heading) heading.textContent = 'Reset password';
                if (subheading) subheading.textContent = 'Enter your email or mobile and choose a new password';
                if (loginForm) loginForm.classList.remove('is-active');
                if (signupForm) signupForm.classList.remove('is-active');
                if (forgotForm) forgotForm.classList.add('is-active');
                const loginIdVal = document.getElementById('login-identifier')?.value || '';
                const forgotId = document.getElementById('forgot-identifier');
                if (forgotId && loginIdVal) forgotId.value = loginIdVal;
                return;
            }

            if (tabsBar) tabsBar.style.display = 'grid';
            const isSignup = mode === 'signup';

            tabBtns.forEach((b) => {
                const active = b.getAttribute('data-auth-tab') === (isSignup ? 'signup' : 'login');
                b.classList.toggle('is-active', active);
                b.setAttribute('aria-selected', active ? 'true' : 'false');
            });

            if (heading) heading.textContent = isSignup ? 'Create an account' : 'Welcome back';
            if (subheading) subheading.textContent = isSignup
                ? 'Sign up to open your E-Bulsa account'
                : 'Log in to your E-Bulsa account';

            if (forgotForm) forgotForm.classList.remove('is-active');
            if (loginForm) loginForm.classList.toggle('is-active', !isSignup);
            if (signupForm) signupForm.classList.toggle('is-active', isSignup);

            window.requestAnimationFrame(syncGlider);
        }

        tabBtns.forEach((btn) => {
            btn.addEventListener('click', () => switchView(btn.getAttribute('data-auth-tab')));
        });

        document.querySelectorAll('[data-switch-auth]').forEach((btn) => {
            btn.addEventListener('click', () => switchView(btn.getAttribute('data-switch-auth')));
        });

        const openForgotBtn = document.getElementById('open-forgot-btn');
        if (openForgotBtn) {
            openForgotBtn.addEventListener('click', () => switchView('forgot'));
        }

        // Password Show / Hide toggles
        document.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-toggle-pw');
                const inp = targetId ? document.getElementById(targetId) : null;
                if (!inp) return;
                const show = inp.type === 'password';
                inp.type = show ? 'text' : 'password';
                btn.textContent = show ? 'Hide' : 'Show';
            });
        });

        // Pre-fill remembered identifier if available
        try {
            const remembered = localStorage.getItem('ebulsa_remember_id');
            const idInput = document.getElementById('login-identifier');
            if (remembered && idInput && !idInput.value) {
                idInput.value = remembered;
            }
        } catch (_) { /* ignore */ }

        // 1. Log In Submit
        if (loginForm && Store) {
            loginForm.addEventListener('submit', (e) => {
                e.preventDefault();
                setFeedback(loginFeedback, '');

                const identifier = document.getElementById('login-identifier')?.value || '';
                const password = document.getElementById('login-password')?.value || '';
                const remember = document.getElementById('login-remember')?.checked;

                const res = Store.loginAccount(identifier, password);
                if (!res.ok) {
                    setFeedback(loginFeedback, res.error);
                    return;
                }

                try {
                    if (remember) localStorage.setItem('ebulsa_remember_id', identifier.trim());
                    else localStorage.removeItem('ebulsa_remember_id');
                } catch (_) { /* ignore */ }

                if (Shell) Shell.showToast(`Welcome back, ${res.user.firstName}`);
                enterWallet(document.getElementById('login-submit-btn'));
            });
        }

        // 2. Sign Up Submit
        if (signupForm && Store) {
            signupForm.addEventListener('submit', (e) => {
                e.preventDefault();
                setFeedback(signupFeedback, '');

                const fullName = document.getElementById('signup-name')?.value || '';
                const email = document.getElementById('signup-email')?.value || '';
                const mobile = document.getElementById('signup-mobile')?.value || '';
                const password = document.getElementById('signup-password')?.value || '';
                const confirm = document.getElementById('signup-confirm')?.value || '';

                if (password !== confirm) {
                    setFeedback(signupFeedback, 'Passwords do not match.');
                    return;
                }

                const res = Store.registerAccount({
                    fullName,
                    email,
                    mobile,
                    password
                });

                if (!res.ok) {
                    setFeedback(signupFeedback, res.error);
                    return;
                }

                try {
                    localStorage.setItem('ebulsa_remember_id', email.trim() || mobile.trim());
                } catch (_) { /* ignore */ }

                if (Shell) Shell.showToast('Account created!');
                enterWallet(document.getElementById('signup-submit-btn'));
            });
        }

        // 3. Forgot Password Submit
        if (forgotForm && Store) {
            forgotForm.addEventListener('submit', (e) => {
                e.preventDefault();
                setFeedback(forgotFeedback, '');

                const identifier = document.getElementById('forgot-identifier')?.value || '';
                const newPw = document.getElementById('forgot-password')?.value || '';
                const confirmPw = document.getElementById('forgot-confirm')?.value || '';

                if (newPw !== confirmPw) {
                    setFeedback(forgotFeedback, 'New passwords do not match.');
                    return;
                }

                const res = Store.resetPassword(identifier, newPw);
                if (!res.ok) {
                    setFeedback(forgotFeedback, res.error);
                    return;
                }

                if (Shell) Shell.showToast('Password updated!');
                enterWallet(document.getElementById('forgot-submit-btn'));
            });
        }

        if (window.location.hash.toLowerCase() === '#signup') {
            switchView('signup');
        } else {
            syncGlider();
        }

        window.addEventListener('resize', syncGlider, { passive: true });
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(syncGlider);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);