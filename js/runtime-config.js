/**
 * YOGM runtime configuration bootstrap.
 * Loads backend URLs from /api/runtime-config when available (Vercel / vercel dev)
 * and exposes them globally before the rest of the app initializes.
 */
(function() {
    'use strict';

    var DEFAULT_BACKEND_URL = 'https://yogm.onrender.com';

    function normalizeBackendUrl(url) {
        return String(url || DEFAULT_BACKEND_URL).replace(/\/$/, '');
    }

    function toSignalingUrl(url) {
        return normalizeBackendUrl(url).replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
    }

    function applyConfig(backendUrl) {
        var normalizedBackendUrl = normalizeBackendUrl(backendUrl);
        var signalingUrl = toSignalingUrl(normalizedBackendUrl);

        window.BACKEND_URL = normalizedBackendUrl;
        window.SIGNALING_URL = signalingUrl;
        window.YOGM_RUNTIME_CONFIG = {
            BACKEND_URL: normalizedBackendUrl,
            SIGNALING_URL: signalingUrl
        };
    }

    function loadFromRuntimeApi() {
        if (!window.XMLHttpRequest || !window.location || window.location.protocol === 'file:') {
            return;
        }

        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', '/api/runtime-config', false);
            xhr.send(null);

            if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
                var data = JSON.parse(xhr.responseText);
                if (data && data.backendUrl) {
                    applyConfig(data.backendUrl);
                    return;
                }
            }
        } catch (e) {}
    }

    applyConfig(DEFAULT_BACKEND_URL);
    loadFromRuntimeApi();
})();
