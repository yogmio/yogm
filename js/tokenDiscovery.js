/**
 * MESHROOM - Token Discovery Module
 * Uses backend token discovery API (Helius for Solana)
 */

var TokenDiscovery = (function() {
    'use strict';

    // Backend API endpoint for token discovery
    // Gets from AuthManager if available, otherwise uses CONFIG or localhost
    function getBackendAPI() {
        if (typeof AuthManager !== 'undefined' && AuthManager.getApiBaseUrl) {
            return AuthManager.getApiBaseUrl();
        }
        if (typeof CONFIG !== 'undefined' && CONFIG.BACKEND_URL) {
            return CONFIG.BACKEND_URL;
        }
        if (typeof window !== 'undefined' && window.BACKEND_URL) {
            return window.BACKEND_URL;
        }
        return 'https://yogm.onrender.com'; // Fallback to production
    }

    // Tokens are dynamically fetched from user's wallet via backend API
    // No hardcoded list needed

    /**
     * Make API call to backend
     */
    function apiCall(endpoint, method, data) {
        return new Promise(function(resolve, reject) {
            var xhr = new XMLHttpRequest();
            var backendUrl = getBackendAPI();
            xhr.open(method, backendUrl + endpoint, true);
            xhr.setRequestHeader('Content-Type', 'application/json');
            xhr.timeout = 30000; // 30 second timeout for API calls

            xhr.onload = function() {
                try {
                    var response = JSON.parse(xhr.responseText);
                    if (xhr.status === 200) {
                        resolve(response);
                    } else {
                        reject(new Error(response.error || 'API error: ' + xhr.status));
                    }
                } catch (e) {
                    reject(new Error('Failed to parse API response: ' + e.message));
                }
            };

            xhr.onerror = function() {
                reject(new Error('API connection failed'));
            };

            xhr.ontimeout = function() {
                reject(new Error('API request timeout'));
            };

            xhr.send(data ? JSON.stringify(data) : null);
        });
    }

    function getChainContext() {
        if (typeof AuthManager !== 'undefined' && AuthManager.getChainType) {
            return {
                chainType: AuthManager.getChainType(),
                network: AuthManager.getNetwork()
            };
        }
        return {
            chainType: 'evm',
            network: 'eth-mainnet'
        };
    }

    /**
     * Format BigInt balance with decimals
     */
    function formatBalance(balance, decimals) {
        if (!balance || balance === 0 || balance === '0') {
            return '0';
        }

        // Convert to string if needed
        var balanceStr = balance.toString();

        // Handle scientific notation
        if (balanceStr.includes('e')) {
            // Convert from scientific to regular number
            var num = BigInt(balance);
            balanceStr = num.toString();
        }

        if (balanceStr.length <= decimals) {
            balanceStr = balanceStr.padStart(decimals + 1, '0');
        }

        var integerPart = balanceStr.slice(0, -decimals) || '0';
        var decimalPart = balanceStr.slice(-decimals).padEnd(decimals, '0');

        // Remove trailing zeros from decimal part
        decimalPart = decimalPart.replace(/0+$/, '');

        return decimalPart ? integerPart + '.' + decimalPart : integerPart;
    }

    /**
     * Discover tokens using backend API
     */
    function discoverTokens(walletAddress, options) {
        return new Promise(function(resolve, reject) {
            options = options || {};
            var onProgress = options.onProgress || function() {};

            console.log('Starting token discovery for ' + walletAddress);
            onProgress({ status: 'Connecting to API...', progress: 10 });

            var chainContext = getChainContext();
            apiCall('/api/discover-tokens', 'POST', {
                address: walletAddress,
                chainType: chainContext.chainType,
                network: chainContext.network
            })
                .then(function(data) {
                    console.log('Token discovery completed. Found ' + data.tokens.length + ' tokens with balance');
                    onProgress({
                        status: 'Complete!',
                        progress: 100
                    });

                    resolve(data.tokens);
                })
                .catch(function(error) {
                    console.error('Token discovery error:', error);
                    reject(error);
                });
        });
    }

    /**
     * Verify if user owns a specific token
     */
    function verifyTokenOwnership(tokenAddress, walletAddress) {
        return new Promise(function(resolve) {
            var chainContext = getChainContext();
            apiCall('/api/verify-token', 'POST', {
                address: walletAddress,
                tokenAddress: tokenAddress,
                chainType: chainContext.chainType,
                network: chainContext.network
            })
                .then(function(data) {
                    if (data.hasBalance) {
                        resolve({
                            address: tokenAddress,
                            symbol: data.symbol,
                            name: data.name,
                            decimals: data.decimals,
                            balance: data.balance,
                            formattedBalance: data.formattedBalance
                        });
                    } else {
                        resolve(false);
                    }
                })
                .catch(function(error) {
                    console.error('Token verification error:', error);
                    resolve(false);
                });
        });
    }

    /**
     * Get list of popular tokens (deprecated - tokens are now dynamically fetched)
     */
    function getPopularTokens() {
        return [];
    }

    // Public API
    return {
        discoverTokens: discoverTokens,
        verifyTokenOwnership: verifyTokenOwnership,
        getPopularTokens: getPopularTokens,
        formatBalance: formatBalance
    };
})();

