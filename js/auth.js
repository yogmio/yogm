/**
 * MESHROOM - Authentication Module
 * Handles nonce-based signature verification and session management
 */

var AuthManager = (function() {
    'use strict';

    // Configuration
    var API_BASE_URL = (typeof window !== 'undefined' && window.BACKEND_URL)
        ? window.BACKEND_URL
        : 'https://yogm.onrender.com';
    var SESSION_CHECK_INTERVAL = 60000; // Check session validity every minute
    var TOKEN_REVALIDATION_INTERVAL = 300000; // Revalidate token every 5 minutes
    var SESSION_STORAGE_KEY = 'ark_session_token';
    var TOKENS_STORAGE_KEY = 'ark_available_tokens';
    var SELECTED_TOKEN_KEY = 'ark_selected_token';
    var LAST_ROOM_KEY = 'ark_last_room'; // Store last room for auto-reconnect
    var CHAIN_TYPE_KEY = 'ark_chain_type';
    var NETWORK_KEY = 'ark_network';

    // State
    var sessionToken = null;
    var sessionCheckTimer = null;
    var tokenRevalidationTimer = null;
    var userAddress = null;
    var availableTokens = [];
    var selectedToken = null;
    var chainType = 'evm';
    var network = 'eth-mainnet';
    var authListeners = [];
    var SOLANA_MAIN_LOBBY_ADDRESS = 'solana:main-lobby';
    var consecutiveSessionFailures = 0;
    var MAX_SESSION_FAILURES = 3;

    /**
     * Set the API base URL (call before any auth operations)
     */
    function setApiBaseUrl(url) {
        API_BASE_URL = url.replace(/\/$/, '');
    }

    /**
     * Get API base URL
     */
    function getApiBaseUrl() {
        return API_BASE_URL;
    }

    function setChainContext(type, networkKey) {
        chainType = type || 'evm';
        network = networkKey || 'eth-mainnet';
        try {
            localStorage.setItem(CHAIN_TYPE_KEY, chainType);
            localStorage.setItem(NETWORK_KEY, network);
        } catch (e) {}
    }

    function loadChainContext() {
        try {
            chainType = localStorage.getItem(CHAIN_TYPE_KEY) || 'evm';
            network = localStorage.getItem(NETWORK_KEY) || 'eth-mainnet';
        } catch (e) {}
    }

    function getChainType() {
        return chainType || 'evm';
    }

    function getNetwork() {
        return network || 'eth-mainnet';
    }

    function buildSolanaMainLobbyToken() {
        return {
            address: SOLANA_MAIN_LOBBY_ADDRESS,
            symbol: 'MAIN LOBBY',
            name: 'MAIN LOBBY',
            type: 'lobby',
            network: getNetwork(),
            networkName: 'Solana Mainnet',
            isMainLobby: true,
            isNative: true
        };
    }

    function ensureSolanaMainLobby(tokens) {
        if (getChainType() !== 'solana') {
            return Array.isArray(tokens) ? tokens : [];
        }

        var list = Array.isArray(tokens) ? tokens.slice() : [];
        var hasLobby = list.some(function(token) {
            return token && (token.isMainLobby || token.address === SOLANA_MAIN_LOBBY_ADDRESS);
        });

        if (!hasLobby) {
            list.unshift(buildSolanaMainLobbyToken());
        }

        return list;
    }

    /**
     * Request a nonce from the backend
     */
    function requestNonce(address) {
        return new Promise(function(resolve, reject) {
            var xhr = new XMLHttpRequest();
            xhr.open('POST', API_BASE_URL + '/auth/nonce', true);
            xhr.setRequestHeader('Content-Type', 'application/json');

            xhr.onreadystatechange = function() {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200) {
                        try {
                            var response = JSON.parse(xhr.responseText);
                            if (response.nonce) {
                                resolve(response.nonce);
                            } else {
                                reject(new Error('Invalid nonce response'));
                            }
                        } catch (e) {
                            reject(new Error('Failed to parse nonce response'));
                        }
                    } else {
                        var errorMsg = 'Failed to get nonce';
                        try {
                            var errResponse = JSON.parse(xhr.responseText);
                            errorMsg = errResponse.error || errorMsg;
                        } catch (e) {}
                        reject(new Error(errorMsg));
                    }
                }
            };

            xhr.onerror = function() {
                reject(new Error('Network error while requesting nonce'));
            };

            xhr.send(JSON.stringify({
                address: address,
                chainType: getChainType(),
                network: getNetwork()
            }));
        });
    }

    /**
     * Create the message to be signed
     */
    function createSignMessage(address, nonce) {
        var chainLabel = getChainType() === 'solana' ? 'Solana' : 'EVM';
        return 'Yogm Login\nChain: ' + chainLabel + '\nNetwork: ' + getNetwork() + '\nAddress: ' + address + '\nNonce: ' + nonce;
    }

    /**
     * Verify signature with backend
     */
    function verifySignature(address, signature, nonce) {
        return new Promise(function(resolve, reject) {
            var xhr = new XMLHttpRequest();
            xhr.open('POST', API_BASE_URL + '/auth/verify', true);
            xhr.setRequestHeader('Content-Type', 'application/json');

            xhr.onreadystatechange = function() {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200) {
                        try {
                            var response = JSON.parse(xhr.responseText);
                            if (response.sessionToken) {
                                sessionToken = response.sessionToken;
                                persistSessionToken(sessionToken);
                                startSessionMonitoring();
                                resolve({
                                    sessionToken: response.sessionToken,
                                    expiresAt: response.expiresAt
                                });
                            } else {
                                reject(new Error('No session token returned'));
                            }
                        } catch (e) {
                            reject(new Error('Failed to parse verification response'));
                        }
                    } else {
                        var errorMsg = 'Verification failed';
                        try {
                            var errResponse = JSON.parse(xhr.responseText);
                            errorMsg = errResponse.error || errorMsg;
                        } catch (e) {}
                        reject(new Error(errorMsg));
                    }
                }
            };

            xhr.onerror = function() {
                reject(new Error('Network error during verification'));
            };

            xhr.send(JSON.stringify({
                address: address,
                signature: signature,
                nonce: nonce,
                chainType: getChainType(),
                network: getNetwork()
            }));
        });
    }

    /**
     * Full authentication flow with token discovery
     */
    function authenticate(address, options) {
        var storedNonce;
        options = options || {};
        if (options.chainType || options.network) {
            setChainContext(options.chainType || chainType, options.network || network);
        }
        userAddress = address;
        return requestNonce(address)
            .then(function(nonce) {
                storedNonce = nonce;
                var message = createSignMessage(address, nonce);
                if (options.signMessage) {
                    return options.signMessage(message);
                }
                return WalletManager.signMessage(message);
            })
            .then(function(signature) {
                return verifySignature(address, signature, storedNonce);
            })
            .then(function(result) {
                // After authentication, discover available tokens
                return discoverTokens(address);
            })
            .then(function(tokens) {
                return { tokens: tokens };
            });
    }

    /**
     * Discover available tokens for wallet
     */
    function discoverTokens(address) {
        return new Promise(function(resolve, reject) {
            if (typeof TokenDiscovery === 'undefined') {
                console.error('TokenDiscovery module not loaded');
                resolve([]);
                return;
            }

            // Start discovery with progress updates
            TokenDiscovery.discoverTokens(address, {
                blockRange: 5000,
                maxBlocks: 50000,
                onProgress: function(progress) {
                    console.log('Token discovery:', progress.status, progress.progress + '%');
                    notifyListeners('discoveryProgress', progress);
                }
            })
            .then(function(tokens) {
                var hydratedTokens = ensureSolanaMainLobby(tokens);
                availableTokens = hydratedTokens;
                persistAvailableTokens(hydratedTokens);
                console.log('Discovered ' + hydratedTokens.length + ' tokens');
                notifyListeners('tokensDiscovered', { tokens: hydratedTokens });
                resolve(hydratedTokens);
            })
            .catch(function(error) {
                console.error('Token discovery error:', error);
                notifyListeners('discoveryError', { error: error.message });
                resolve([]); // Continue even if discovery fails
            });
        });
    }

    /**
     * Get available tokens
     */
    function getAvailableTokens() {
        return availableTokens;
    }

    /**
     * Select token to join chat room
     */
    function selectToken(tokenAddress) {
        var token = availableTokens.find(function(t) {
            if (getChainType() === 'solana') {
                return t.address === tokenAddress;
            }
            return t.address.toLowerCase() === tokenAddress.toLowerCase();
        });

        if (!token) {
            throw new Error('Token not available');
        }

        selectedToken = token;
        persistSelectedToken(token);
        notifyListeners('tokenSelected', { token: token });
        return token;
    }

    /**
     * Get selected token
     */
    function getSelectedToken() {
        return selectedToken;
    }

    /**
     * Clear selected token
     */
    function clearSelectedToken() {
        selectedToken = null;
        try {
            localStorage.removeItem(SELECTED_TOKEN_KEY);
        } catch (e) {}
    }

    /**
     * Get current session token
     */
    function getSessionToken() {
        return sessionToken;
    }

    /**
     * Restore session token (from storage or provided)
     */
    function restoreSession(token) {
        sessionToken = token || getStoredSessionToken();
        loadChainContext();
        if (sessionToken) {
            startSessionMonitoring();
        }
        return sessionToken;
    }

    /**
     * Check if user is authenticated
     */
    function isAuthenticated() {
        return sessionToken !== null;
    }

    /**
     * Clear session
     */
    function clearSession() {
        sessionToken = null;
        consecutiveSessionFailures = 0;
        clearStoredSessionToken();
        stopSessionMonitoring();
        notifyListeners('sessionEnded', {});
    }

    function registerSessionValidationResult(isValid) {
        if (isValid) {
            consecutiveSessionFailures = 0;
            return false;
        }
        consecutiveSessionFailures += 1;
        return consecutiveSessionFailures >= MAX_SESSION_FAILURES;
    }

    /**
     * Start session validity monitoring
     */
    function startSessionMonitoring() {
        stopSessionMonitoring();

        // Periodic session check
        sessionCheckTimer = setInterval(function() {
            validateSession();
        }, SESSION_CHECK_INTERVAL);

        // Periodic token revalidation
        tokenRevalidationTimer = setInterval(function() {
            revalidateToken();
        }, TOKEN_REVALIDATION_INTERVAL);
    }

    /**
     * Stop session monitoring
     */
    function stopSessionMonitoring() {
        if (sessionCheckTimer) {
            clearInterval(sessionCheckTimer);
            sessionCheckTimer = null;
        }
        if (tokenRevalidationTimer) {
            clearInterval(tokenRevalidationTimer);
            tokenRevalidationTimer = null;
        }
    }

    /**
     * Validate current session with backend
     */
    function validateSession() {
        if (!sessionToken) return;

        var xhr = new XMLHttpRequest();
        xhr.open('POST', API_BASE_URL + '/auth/validate', true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('Authorization', 'Bearer ' + sessionToken);

        xhr.onreadystatechange = function() {
            if (xhr.readyState === 4) {
                if (xhr.status === 200) {
                    registerSessionValidationResult(true);
                    return;
                }
                if (registerSessionValidationResult(false)) {
                    clearSession();
                    notifyListeners('sessionInvalid', {});
                }
            }
        };

        xhr.send();
    }

    /**
     * Validate current session and return a promise
     */
    function validateSessionToken() {
        return new Promise(function(resolve) {
            if (!sessionToken) {
                resolve(false);
                return;
            }

            var xhr = new XMLHttpRequest();
            xhr.open('POST', API_BASE_URL + '/auth/validate', true);
            xhr.setRequestHeader('Content-Type', 'application/json');
            xhr.setRequestHeader('Authorization', 'Bearer ' + sessionToken);

            xhr.onreadystatechange = function() {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200) {
                        registerSessionValidationResult(true);
                        resolve(true);
                    } else {
                        if (registerSessionValidationResult(false)) {
                            clearSession();
                            notifyListeners('sessionInvalid', {});
                        }
                        resolve(false);
                    }
                }
            };

            xhr.onerror = function() {
                registerSessionValidationResult(false);
                resolve(false);
            };

            xhr.send();
        });
    }

    /**
     * Request token revalidation (checks token balance)
     */
    function revalidateToken() {
        if (!sessionToken) return;

        var xhr = new XMLHttpRequest();
        xhr.open('POST', API_BASE_URL + '/auth/revalidate', true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('Authorization', 'Bearer ' + sessionToken);

        xhr.onreadystatechange = function() {
            if (xhr.readyState === 4) {
                if (xhr.status === 200) {
                    try {
                        var response = JSON.parse(xhr.responseText);
                        if (!response.valid || !response.hasTokens) {
                            clearSession();
                            notifyListeners('tokenBalanceZero', {});
                        }
                    } catch (e) {
                        console.error('Revalidation parse error:', e);
                    }
                } else if (xhr.status === 401 || xhr.status === 403) {
                    clearSession();
                    notifyListeners('sessionInvalid', {});
                }
            }
        };

        xhr.send();
    }

    /**
     * Add authentication state listener
     */
    function addListener(callback) {
        if (typeof callback === 'function') {
            authListeners.push(callback);
        }
    }

    /**
     * Remove authentication state listener
     */
    function removeListener(callback) {
        var index = authListeners.indexOf(callback);
        if (index > -1) {
            authListeners.splice(index, 1);
        }
    }

    /**
     * Notify all listeners
     */
    function notifyListeners(event, data) {
        authListeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('Auth listener error:', e);
            }
        });
    }

    /**
     * Create authorization header
     */
    function getAuthHeader() {
        if (!sessionToken) return null;
        return 'Bearer ' + sessionToken;
    }

    /**
     * Persist session token to local storage
     */
    function persistSessionToken(token) {
        try {
            localStorage.setItem(SESSION_STORAGE_KEY, token);
        } catch (e) {}
    }

    /**
     * Get stored session token
     */
    function getStoredSessionToken() {
        try {
            return localStorage.getItem(SESSION_STORAGE_KEY);
        } catch (e) {
            return null;
        }
    }

    /**
     * Clear stored session token
     */
    function clearStoredSessionToken() {
        try {
            localStorage.removeItem(SESSION_STORAGE_KEY);
        } catch (e) {}
    }

    /**
     * Persist available tokens to local storage
     */
    function persistAvailableTokens(tokens) {
        try {
            localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(tokens));
        } catch (e) {}
    }

    /**
     * Get stored available tokens
     */
    function getStoredAvailableTokens() {
        try {
            var stored = localStorage.getItem(TOKENS_STORAGE_KEY);
            return stored ? JSON.parse(stored) : [];
        } catch (e) {
            return [];
        }
    }

    /**
     * Persist selected token to local storage
     */
    function persistSelectedToken(token) {
        try {
            localStorage.setItem(SELECTED_TOKEN_KEY, JSON.stringify(token));
        } catch (e) {}
    }

    /**
     * Get stored selected token
     */
    function getStoredSelectedToken() {
        try {
            var stored = localStorage.getItem(SELECTED_TOKEN_KEY);
            return stored ? JSON.parse(stored) : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * Save last room info for auto-reconnect
     */
    function saveLastRoom(token) {
        try {
            if (!token || !token.address) {
                console.warn('Invalid token to save as last room');
                return;
            }
            var roomData = {
                chainType: getChainType(),
                network: getNetwork(),
                token: {
                    address: token.address,
                    symbol: token.symbol,
                    name: token.name,
                    balance: token.balance,
                    formattedBalance: token.formattedBalance,
                    decimals: token.decimals,
                    type: token.type
                },
                timestamp: Date.now()
            };
            localStorage.setItem(LAST_ROOM_KEY, JSON.stringify(roomData));
            console.log('Saved last room:', roomData.token.symbol || roomData.token.address);
        } catch (e) {
            console.error('Error saving last room:', e);
        }
    }

    /**
     * Get last room info
     */
    function getLastRoom() {
        try {
            var stored = localStorage.getItem(LAST_ROOM_KEY);
            if (!stored) {
                console.log('No last room in storage');
                return null;
            }
            var data = JSON.parse(stored);
            console.log('Loaded last room from storage:', data.token.symbol || data.token.address);
            return data;
        } catch (e) {
            console.error('Error loading last room:', e);
            return null;
        }
    }

    /**
     * Clear last room info
     */
    function clearLastRoom() {
        try {
            localStorage.removeItem(LAST_ROOM_KEY);
        } catch (e) {}
    }

    // Public API
    return {
        setApiBaseUrl: setApiBaseUrl,
        getApiBaseUrl: getApiBaseUrl,
        authenticate: authenticate,
        getSessionToken: getSessionToken,
        restoreSession: restoreSession,
        isAuthenticated: isAuthenticated,
        clearSession: clearSession,
        getAuthHeader: getAuthHeader,
        addListener: addListener,
        removeListener: removeListener,
        validateSession: validateSession,
        validateSessionToken: validateSessionToken,
        revalidateToken: revalidateToken,
        discoverTokens: discoverTokens,
        getAvailableTokens: getAvailableTokens,
        selectToken: selectToken,
        getSelectedToken: getSelectedToken,
        clearSelectedToken: clearSelectedToken,
        getStoredAvailableTokens: getStoredAvailableTokens,
        getStoredSelectedToken: getStoredSelectedToken,
        setChainContext: setChainContext,
        getChainType: getChainType,
        getNetwork: getNetwork,
        saveLastRoom: saveLastRoom,
        getLastRoom: getLastRoom,
        clearLastRoom: clearLastRoom
    };
})();


