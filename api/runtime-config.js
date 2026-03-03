module.exports = function handler(req, res) {
    var defaultBackendUrl = 'https://yogm.onrender.com';
    var backendUrl = String(process.env.YOGM_BACKEND_URL || defaultBackendUrl).replace(/\/$/, '');
    var signalingUrl = backendUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');

    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(200).json({
        backendUrl: backendUrl,
        signalingUrl: signalingUrl
    });
};
