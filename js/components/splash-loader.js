/*!
 * E-Bulsa — Instant Navigation Helper (No Blocking Loading Screen on Tab/Page Switches)
 * • Keeps EBulsaSplash.navigateWithCircle(url) API compatible while routing immediately
 */
(function (global) {
    'use strict';

    function removeAnySplash() {
        document.querySelectorAll('.ebulsa-splash, .ebulsa-circle-wipe, .ebulsa-iris-ring').forEach((el) => {
            el.remove();
        });
    }

    function navigateWithCircle(targetUrl) {
        if (targetUrl) {
            window.location.href = targetUrl;
        }
    }

    global.EBulsaSplash = {
        navigateWithCircle
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', removeAnySplash);
    } else {
        removeAnySplash();
    }
})(window);
