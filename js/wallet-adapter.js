/**
 * YOGM - Wallet Adapter Module
 * Discovers Solana wallets via Wallet Standard + legacy detection
 * Shows picker modal for user to choose which wallet to connect
 */

var WalletAdapter = (function() {
    'use strict';

    // ── Wallet Standard discovery ──────────────────────────────────────
    var standardWallets = [];

    function handleStandardRegister(wallet) {
        if (!wallet || !wallet.chains) return;
        var hasSolana = false;
        for (var i = 0; i < wallet.chains.length; i++) {
            if (wallet.chains[i].indexOf('solana:') === 0) {
                hasSolana = true;
                break;
            }
        }
        if (!hasSolana) return;
        if (!wallet.features || !wallet.features['standard:connect']) return;

        for (var j = 0; j < standardWallets.length; j++) {
            if (standardWallets[j].name === wallet.name) return;
        }
        standardWallets.push(wallet);
    }

    function scanNavigatorWallets() {
        try {
            var navWallets = window.navigator.wallets;
            if (!navWallets) return;

            if (Array.isArray(navWallets)) {
                for (var i = 0; i < navWallets.length; i++) {
                    try {
                        if (typeof navWallets[i] === 'function') {
                            navWallets[i]({ register: handleStandardRegister });
                        }
                    } catch (e) {}
                }
            } else if (typeof navWallets.get === 'function') {
                var existing = navWallets.get();
                if (existing && existing.length) {
                    for (var k = 0; k < existing.length; k++) {
                        try { handleStandardRegister(existing[k]); } catch (e) {}
                    }
                }
                if (typeof navWallets.on === 'function') {
                    navWallets.on('register', function() {
                        for (var a = 0; a < arguments.length; a++) {
                            try { handleStandardRegister(arguments[a]); } catch (e) {}
                        }
                    });
                }
            }
        } catch (e) {}
    }

    function dispatchAppReady() {
        try {
            window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', {
                detail: { register: handleStandardRegister }
            }));
        } catch (e) {}
    }

    function initWalletStandard() {
        // Listen for future wallet registrations via events
        try {
            window.addEventListener('wallet-standard:register-wallet', function(event) {
                try {
                    if (event.detail && typeof event.detail === 'function') {
                        event.detail({ register: handleStandardRegister });
                    }
                } catch (e) {}
            });
        } catch (e) {}

        // Process wallets already in navigator.wallets
        scanNavigatorWallets();

        // Signal wallets that app is ready (MetaMask listens for this)
        dispatchAppReady();
    }

    initWalletStandard();

    // ── Wallet Standard → legacy adapter ───────────────────────────────
    function makePublicKey(address) {
        if (typeof solanaWeb3 !== 'undefined' && solanaWeb3.PublicKey) {
            return new solanaWeb3.PublicKey(address);
        }
        var bytes = null;
        return {
            toString: function() { return address; },
            toBase58: function() { return address; },
            toBuffer: function() {
                if (!bytes) { bytes = base58ToBytes(address); }
                return bytes;
            },
            toBytes: function() {
                if (!bytes) { bytes = base58ToBytes(address); }
                return new Uint8Array(bytes);
            }
        };
    }

    function base58ToBytes(str) {
        var ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
        var result = [0];
        for (var i = 0; i < str.length; i++) {
            var carry = ALPHABET.indexOf(str[i]);
            if (carry < 0) return new Uint8Array(32);
            for (var j = 0; j < result.length; j++) {
                carry += result[j] * 58;
                result[j] = carry & 0xff;
                carry >>= 8;
            }
            while (carry > 0) {
                result.push(carry & 0xff);
                carry >>= 8;
            }
        }
        for (var k = 0; k < str.length && str[k] === '1'; k++) {
            result.push(0);
        }
        var out = new Uint8Array(32);
        var reversed = result.reverse();
        var offset = 32 - reversed.length;
        if (offset < 0) offset = 0;
        for (var m = 0; m < reversed.length && m + offset < 32; m++) {
            out[m + offset] = reversed[m];
        }
        return out;
    }

    function createStandardAdapter(wallet) {
        var connectedAccount = null;

        var adapter = {
            _isStandardAdapter: true,
            _standardWallet: wallet,
            publicKey: null,

            connect: function(options) {
                var connectFn = wallet.features['standard:connect'];
                if (!connectFn || !connectFn.connect) {
                    return Promise.reject(new Error('Wallet does not support connect'));
                }
                var opts = {};
                if (options && options.onlyIfTrusted) {
                    opts.silent = true;
                }
                return connectFn.connect(opts).then(function(output) {
                    if (!output.accounts || output.accounts.length === 0) {
                        throw new Error('No accounts returned');
                    }
                    connectedAccount = output.accounts[0];
                    adapter.publicKey = makePublicKey(connectedAccount.address);
                    return { publicKey: adapter.publicKey };
                });
            },

            signMessage: function(message) {
                var signFn = wallet.features['solana:signMessage'];
                if (!signFn || !signFn.signMessage) {
                    return Promise.reject(new Error('Wallet does not support signMessage'));
                }
                var msgBytes = message;
                if (typeof message === 'string') {
                    msgBytes = new TextEncoder().encode(message);
                }
                return signFn.signMessage({ account: connectedAccount, message: msgBytes })
                    .then(function(outputs) {
                        var out = Array.isArray(outputs) ? outputs[0] : outputs;
                        return { signature: out.signature };
                    });
            },

            signAndSendTransaction: function(transaction) {
                var feature = wallet.features['solana:signAndSendTransaction'];
                if (!feature || !feature.signAndSendTransaction) {
                    return Promise.reject(new Error('Wallet does not support signAndSendTransaction'));
                }
                var serialized = transaction.serialize({
                    requireAllSignatures: false,
                    verifySignatures: false
                });
                return feature.signAndSendTransaction({
                    account: connectedAccount,
                    transaction: serialized,
                    chain: 'solana:mainnet'
                }).then(function(outputs) {
                    var out = Array.isArray(outputs) ? outputs[0] : outputs;
                    var sigBytes = out.signature;
                    var sigStr = typeof sigBytes === 'string' ? sigBytes : bytesToBase58(sigBytes);
                    return { signature: sigStr };
                });
            },

            signTransaction: function(transaction) {
                var feature = wallet.features['solana:signTransaction'];
                if (!feature || !feature.signTransaction) {
                    return Promise.reject(new Error('Wallet does not support signTransaction'));
                }
                var serialized = transaction.serialize({
                    requireAllSignatures: false,
                    verifySignatures: false
                });
                return feature.signTransaction({
                    account: connectedAccount,
                    transaction: serialized,
                    chain: 'solana:mainnet'
                }).then(function(outputs) {
                    var out = Array.isArray(outputs) ? outputs[0] : outputs;
                    return solanaWeb3.Transaction.from(out.signedTransaction);
                });
            },

            disconnect: function() {
                var disconnectFn = wallet.features['standard:disconnect'];
                if (disconnectFn && disconnectFn.disconnect) {
                    return disconnectFn.disconnect();
                }
                return Promise.resolve();
            }
        };

        return adapter;
    }

    function bytesToBase58(bytes) {
        var ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
        var result = [];
        var num = [0];
        for (var i = 0; i < bytes.length; i++) {
            var carry = bytes[i];
            for (var j = 0; j < num.length; j++) {
                carry += num[j] << 8;
                num[j] = carry % 58;
                carry = (carry / 58) | 0;
            }
            while (carry > 0) {
                num.push(carry % 58);
                carry = (carry / 58) | 0;
            }
        }
        for (var k = 0; k < bytes.length && bytes[k] === 0; k++) {
            result.push(ALPHABET[0]);
        }
        for (var m = num.length - 1; m >= 0; m--) {
            result.push(ALPHABET[num[m]]);
        }
        return result.join('');
    }

    // ── Legacy wallet detection ────────────────────────────────────────
    var LEGACY_WALLETS = [
        {
            name: 'Phantom',
            detect: function() {
                if (window.phantom && window.phantom.solana && window.phantom.solana.isPhantom) {
                    return window.phantom.solana;
                }
                if (window.solana && window.solana.isPhantom) {
                    return window.solana;
                }
                return null;
            }
        },
        {
            name: 'Solflare',
            detect: function() {
                if (window.solflare && window.solflare.isSolflare) {
                    return window.solflare;
                }
                if (window.solana && window.solana.isSolflare) {
                    return window.solana;
                }
                return null;
            }
        },
        {
            name: 'Backpack',
            detect: function() {
                if (window.backpack && window.backpack.isBackpack) {
                    return window.backpack;
                }
                if (window.xnft && window.xnft.solana) {
                    return window.xnft.solana;
                }
                if (window.solana && window.solana.isBackpack) {
                    return window.solana;
                }
                return null;
            }
        },
        {
            name: 'OKX Wallet',
            detect: function() {
                if (window.okxwallet && window.okxwallet.solana) {
                    return window.okxwallet.solana;
                }
                return null;
            }
        },
        {
            name: 'Trust Wallet',
            detect: function() {
                if (window.trustwallet && window.trustwallet.solana) {
                    return window.trustwallet.solana;
                }
                return null;
            }
        },
        {
            name: 'Brave Wallet',
            detect: function() {
                if (window.braveSolana) {
                    return window.braveSolana;
                }
                return null;
            }
        }
    ];

    // ── Combined detection ─────────────────────────────────────────────
    function detectAllWallets() {
        // Re-scan in case wallets registered after init
        scanNavigatorWallets();
        dispatchAppReady();

        var results = [];
        var seenNames = {};

        // 1. Wallet Standard wallets (MetaMask Solana, etc.)
        for (var i = 0; i < standardWallets.length; i++) {
            var sw = standardWallets[i];
            var iconHtml;
            if (sw.icon && sw.icon.indexOf('data:') === 0) {
                iconHtml = '<img src="' + sw.icon + '" width="32" height="32" alt="' + sw.name + '">';
            } else {
                iconHtml = '<span style="width:32px;height:32px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);border-radius:6px;font-size:14px;">' + (sw.name.charAt(0)) + '</span>';
            }
            results.push({
                name: sw.name,
                iconHtml: iconHtml,
                provider: createStandardAdapter(sw)
            });
            seenNames[sw.name.toLowerCase()] = true;
        }

        // 2. Legacy providers (only if not already found via Standard)
        for (var j = 0; j < LEGACY_WALLETS.length; j++) {
            var lw = LEGACY_WALLETS[j];
            if (seenNames[lw.name.toLowerCase()]) continue;
            var prov = lw.detect();
            if (!prov) continue;
            results.push({
                name: lw.name,
                iconHtml: getLegacyIcon(lw.name),
                provider: prov
            });
            seenNames[lw.name.toLowerCase()] = true;
        }

        return results;
    }

    function getLegacyIcon(name) {
        var icons = {
            'Phantom': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="32" height="32"><defs><linearGradient id="ph-g" x1="17%" y1="0%" x2="83%" y2="100%"><stop offset="0%" stop-color="#534BB1"/><stop offset="100%" stop-color="#551BF9"/></linearGradient></defs><rect width="128" height="128" rx="26" fill="url(#ph-g)"/><path d="M110.4 64.2C110.4 41 91.6 22 68.6 22H38.1C33.5 22 29.7 25.8 29.6 30.4c-.6 25.4-5 69.4 34.2 75.3 24.4 3.6 46.6-16.5 46.6-41.5zm-56 13.2a5.7 5.7 0 1 1 0-11.4 5.7 5.7 0 0 1 0 11.4zm22 0a5.7 5.7 0 1 1 0-11.4 5.7 5.7 0 0 1 0 11.4z" fill="#FFF"/></svg>',
            'Solflare': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="32" height="32"><defs><linearGradient id="sf-g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#FCC00A"/><stop offset="100%" stop-color="#FC7B23"/></linearGradient></defs><rect width="128" height="128" rx="26" fill="#181818"/><path d="M64 24l30 20-10 32-20 10-20-10-10-32z" fill="url(#sf-g)"/><path d="M64 24l30 20-10 32-20 10z" fill="url(#sf-g)" opacity="0.8"/><path d="M64 24v62l-20-10-10-32z" fill="#FCC00A" opacity="0.6"/></svg>',
            'Backpack': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="32" height="32"><rect width="128" height="128" rx="26" fill="#E33E3F"/><rect x="36" y="44" width="56" height="48" rx="8" fill="#FFF"/><rect x="44" y="28" width="40" height="24" rx="6" fill="none" stroke="#FFF" stroke-width="6"/><circle cx="52" cy="68" r="5" fill="#E33E3F"/><circle cx="76" cy="68" r="5" fill="#E33E3F"/></svg>',
            'OKX Wallet': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="32" height="32"><rect width="128" height="128" rx="26" fill="#000"/><rect x="28" y="28" width="28" height="28" rx="4" fill="#FFF"/><rect x="50" y="50" width="28" height="28" rx="4" fill="#FFF"/><rect x="72" y="28" width="28" height="28" rx="4" fill="#FFF"/><rect x="28" y="72" width="28" height="28" rx="4" fill="#FFF"/><rect x="72" y="72" width="28" height="28" rx="4" fill="#FFF"/></svg>',
            'Trust Wallet': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="32" height="32"><rect width="128" height="128" rx="26" fill="#0500FF"/><path d="M64 28c12 10 24 10 32 8 0 20-2 48-32 64-30-16-32-44-32-64 8 2 20 0 32-8z" fill="#FFF"/></svg>',
            'Brave Wallet': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="32" height="32"><rect width="128" height="128" rx="26" fill="#FB542B"/><path d="M90 40l-6-12H44l-6 12-8 8 4 8 4 14 6 16 10 12h20l10-12 6-16 4-14 4-8z" fill="#FFF"/><path d="M64 56l-8 8 8 16 8-16z" fill="#FB542B"/></svg>'
        };
        return icons[name] || '<span style="width:32px;height:32px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);border-radius:6px;font-size:14px;">' + name.charAt(0) + '</span>';
    }

    // ── State ────────────────────────────────────────────────────────
    var lastSelectedWalletName = null;

    function getLastSelectedName() {
        return lastSelectedWalletName;
    }

    // ── Modal ──────────────────────────────────────────────────────────
    var modalEl = null;
    var resolveCallback = null;
    var rejectCallback = null;

    function createModal(wallets) {
        if (modalEl) {
            modalEl.remove();
        }

        modalEl = document.createElement('div');
        modalEl.className = 'wallet-adapter-overlay';
        modalEl.innerHTML =
            '<div class="wallet-adapter-card">' +
                '<div class="wallet-adapter-header">' +
                    '<span class="wallet-adapter-title">Connect a wallet on<br>Solana to continue</span>' +
                    '<button class="wallet-adapter-close" type="button">' +
                        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
                    '</button>' +
                '</div>' +
                '<div class="wallet-adapter-list"></div>' +
            '</div>';

        var listEl = modalEl.querySelector('.wallet-adapter-list');

        for (var i = 0; i < wallets.length; i++) {
            (function(w) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'wallet-adapter-item';
                btn.innerHTML =
                    '<span class="wallet-adapter-icon">' + w.iconHtml + '</span>' +
                    '<span class="wallet-adapter-name">' + w.name + '</span>' +
                    '<span class="wallet-adapter-badge">Detected</span>';
                btn.addEventListener('click', function() {
                    closeModal();
                    lastSelectedWalletName = w.name;
                    if (resolveCallback) {
                        var cb = resolveCallback;
                        resolveCallback = null;
                        rejectCallback = null;
                        cb(w.provider);
                    }
                });
                listEl.appendChild(btn);
            })(wallets[i]);
        }

        var closeBtn = modalEl.querySelector('.wallet-adapter-close');
        closeBtn.addEventListener('click', function() {
            cancelModal();
        });

        modalEl.addEventListener('click', function(e) {
            if (e.target === modalEl) {
                cancelModal();
            }
        });

        document.body.appendChild(modalEl);

        requestAnimationFrame(function() {
            if (modalEl) modalEl.classList.add('is-open');
        });
    }

    function cancelModal() {
        closeModal();
        if (rejectCallback) {
            var cb = rejectCallback;
            resolveCallback = null;
            rejectCallback = null;
            cb(new Error('Wallet selection cancelled'));
        }
    }

    function closeModal() {
        if (!modalEl) return;
        modalEl.classList.remove('is-open');
        var el = modalEl;
        modalEl = null;
        setTimeout(function() {
            if (el && el.parentNode) {
                el.remove();
            }
        }, 200);
    }

    // ── Public API ─────────────────────────────────────────────────────
    function pickSolanaWallet() {
        return new Promise(function(resolve, reject) {
            var detected = detectAllWallets();

            if (detected.length === 0) {
                reject(new Error('No Solana wallet detected. Please install a wallet extension.'));
                return;
            }

            resolveCallback = resolve;
            rejectCallback = reject;
            createModal(detected);
        });
    }

    /**
     * Silently restore the previously selected Solana wallet by name.
     * Returns Promise<provider|null> – resolves with the adapter/provider
     * if the wallet is found and connects silently, null otherwise.
     */
    function tryRestoreSolanaWallet(walletName) {
        if (!walletName) return Promise.resolve(null);

        var detected = detectAllWallets();
        var match = null;
        for (var i = 0; i < detected.length; i++) {
            if (detected[i].name === walletName) {
                match = detected[i];
                break;
            }
        }

        if (!match) return Promise.resolve(null);

        var prov = match.provider;

        // Try silent/trusted connect
        return prov.connect({ onlyIfTrusted: true })
            .then(function() {
                lastSelectedWalletName = walletName;
                return prov;
            })
            .catch(function() {
                return null;
            });
    }

    return {
        pickSolanaWallet: pickSolanaWallet,
        tryRestoreSolanaWallet: tryRestoreSolanaWallet,
        getLastSelectedName: getLastSelectedName,
        close: closeModal,
        detectWallets: detectAllWallets
    };
})();
