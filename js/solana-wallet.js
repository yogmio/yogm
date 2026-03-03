/**
 * MESHROOM - Solana Wallet Connection Module
 * Handles Solana wallet integration
 */

var SolanaWalletManager = (function() {
    'use strict';

    var provider = null;
    var address = null;
    var isConnected = false;
    var connectionListeners = [];

    function getProvider() {
        return provider;
    }

    function pickProvider() {
        if (typeof window === 'undefined') return null;
        var solana = window.solana;
        if (!solana) return null;

        if (solana.isPhantom || solana.isBackpack || solana.isSolflare) {
            return solana;
        }

        if (Array.isArray(solana.providers) && solana.providers.length) {
            var preferred = solana.providers.find(function(p) { return p.isPhantom; }) ||
                solana.providers.find(function(p) { return p.isBackpack; }) ||
                solana.providers.find(function(p) { return p.isSolflare; }) ||
                solana.providers[0];
            return preferred || solana;
        }

        return solana;
    }

    function hasProvider() {
        return !!pickProvider();
    }

    function connect(specificProvider) {
        return new Promise(function(resolve, reject) {
            if (specificProvider) {
                provider = specificProvider;
            } else {
                if (!hasProvider()) {
                    reject(new Error('No Solana wallet detected.'));
                    return;
                }
                provider = pickProvider();
                if (!provider) {
                    reject(new Error('No Solana wallet detected.'));
                    return;
                }
            }

            var didFallback = false;

            function handleSuccess(result) {
                address = result && result.publicKey ? result.publicKey.toString() : provider.publicKey.toString();
                isConnected = true;
                notifyListeners('connected', { address: address });
                resolve({ address: address, provider: provider });
            }

            function handleError(error) {
                if (!didFallback) {
                    didFallback = true;
                    try {
                        var fallbackPromise = provider.connect();
                        if (fallbackPromise && typeof fallbackPromise.then === 'function') {
                            fallbackPromise.then(handleSuccess).catch(function(fallbackError) {
                                console.error('Solana connect error (fallback):', fallbackError);
                                reject(fallbackError);
                            });
                        } else {
                            handleSuccess(fallbackPromise);
                        }
                    } catch (fallbackError) {
                        console.error('Solana connect error (fallback):', fallbackError);
                        reject(fallbackError);
                    }
                    return;
                }
                console.error('Solana connect error:', error);
                reject(error);
            }

            try {
                var connectPromise = provider.isSolflare ? provider.connect() : provider.connect({ onlyIfTrusted: false });
                if (connectPromise && typeof connectPromise.then === 'function') {
                    connectPromise.then(handleSuccess).catch(handleError);
                } else {
                    handleSuccess(connectPromise);
                }
            } catch (error) {
                handleError(error);
            }
        });
    }

    function tryRestoreConnection() {
        return new Promise(function(resolve) {
            if (!hasProvider()) {
                resolve(false);
                return;
            }

            provider = pickProvider();
            if (!provider) {
                resolve(false);
                return;
            }

            provider.connect({ onlyIfTrusted: true })
                .then(function(result) {
                    address = result && result.publicKey ? result.publicKey.toString() : provider.publicKey.toString();
                    isConnected = true;
                    notifyListeners('connected', { address: address, restored: true });
                    resolve(true);
                })
                .catch(function() {
                    resolve(false);
                });
        });
    }

    function signMessage(message) {
        return new Promise(function(resolve, reject) {
            if (!provider || !provider.signMessage) {
                reject(new Error('Solana wallet not connected'));
                return;
            }

            var encoder = new TextEncoder();
            var messageBytes = encoder.encode(message);

            provider.signMessage(messageBytes, 'utf8')
                .then(function(result) {
                    var signatureBytes = result && result.signature ? result.signature : null;
                    if (!signatureBytes) {
                        reject(new Error('Invalid Solana signature'));
                        return;
                    }
                    resolve(bytesToBase64(signatureBytes));
                })
                .catch(function(error) {
                    reject(error);
                });
        });
    }

    function bytesToBase64(bytes) {
        var binary = '';
        for (var i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    function getAddress() {
        return address;
    }

    function isWalletConnected() {
        return isConnected;
    }

    function disconnect() {
        if (provider && provider.disconnect) {
            provider.disconnect();
        }
        provider = null;
        address = null;
        isConnected = false;
        notifyListeners('disconnected', {});
    }

    function formatAddress(addr) {
        if (!addr) return '';
        return addr.slice(0, 4) + '...' + addr.slice(-4);
    }

    function addListener(callback) {
        if (typeof callback === 'function') {
            connectionListeners.push(callback);
        }
    }

    function removeListener(callback) {
        var index = connectionListeners.indexOf(callback);
        if (index > -1) {
            connectionListeners.splice(index, 1);
        }
    }

    function notifyListeners(event, data) {
        connectionListeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('Solana listener error:', e);
            }
        });
    }

    return {
        connect: connect,
        tryRestoreConnection: tryRestoreConnection,
        signMessage: signMessage,
        disconnect: disconnect,
        getAddress: getAddress,
        isConnected: isWalletConnected,
        formatAddress: formatAddress,
        getProvider: getProvider,
        addListener: addListener,
        removeListener: removeListener
    };
})();
