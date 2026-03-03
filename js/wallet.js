/**
 * MESHROOM - Wallet Connection Module
 * Handles wallet integration for Ethereum Mainnet
 */

var WalletManager = (function() {
    'use strict';

    // EVM Mainnet Configurations
    var EVM_NETWORKS = {
        'eth-mainnet': {
            chainId: 1,
            chainIdHex: '0x1',
            chainName: 'Ethereum Mainnet',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://eth.llamarpc.com', 'https://rpc.ankr.com/eth'],
            blockExplorerUrls: ['https://etherscan.io']
        },
        'polygon-mainnet': {
            chainId: 137,
            chainIdHex: '0x89',
            chainName: 'Polygon Mainnet',
            nativeCurrency: { name: 'MATIC', symbol: 'MATIC', decimals: 18 },
            rpcUrls: ['https://polygon.llamarpc.com', 'https://rpc.ankr.com/polygon'],
            blockExplorerUrls: ['https://polygonscan.com']
        },
        'arb-mainnet': {
            chainId: 42161,
            chainIdHex: '0xa4b1',
            chainName: 'Arbitrum One',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://arb1.arbitrum.io/rpc', 'https://rpc.ankr.com/arbitrum'],
            blockExplorerUrls: ['https://arbiscan.io']
        },
        'opt-mainnet': {
            chainId: 10,
            chainIdHex: '0xa',
            chainName: 'Optimism',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://mainnet.optimism.io', 'https://rpc.ankr.com/optimism'],
            blockExplorerUrls: ['https://optimistic.etherscan.io']
        },
        'base-mainnet': {
            chainId: 8453,
            chainIdHex: '0x2105',
            chainName: 'Base',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://mainnet.base.org', 'https://rpc.ankr.com/base'],
            blockExplorerUrls: ['https://basescan.org']
        },
        'linea-mainnet': {
            chainId: 59144,
            chainIdHex: '0xe708',
            chainName: 'Linea',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://rpc.linea.build', 'https://rpc.ankr.com/linea'],
            blockExplorerUrls: ['https://lineascan.build']
        },
        'soneium-mainnet': {
            chainId: 1868,
            chainIdHex: '0x74c',
            chainName: 'Soneium',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://rpc.soneium.org'],
            blockExplorerUrls: ['https://soneium.blockscout.com']
        }
    };
    var activeNetworkKey = 'eth-mainnet';

    // WalletConnect Project ID - User must replace with their own
    var WALLETCONNECT_PROJECT_ID = 'YOUR_WALLETCONNECT_PROJECT_ID';

    // State
    var provider = null;
    var signer = null;
    var address = null;
    var isConnected = false;
    var connectionListeners = [];

    /**
     * Initialize WalletConnect provider
     */
    function initializeProvider() {
        return new Promise(function(resolve, reject) {
            try {
                // Check if ethereum provider exists (injected wallet)
                if (typeof window.ethereum !== 'undefined') {
                    provider = new ethers.BrowserProvider(window.ethereum);
                    resolve(provider);
                } else {
                    // Create WalletConnect provider using ethers
                    reject(new Error('No wallet detected. Please install MetaMask or use WalletConnect.'));
                }
            } catch (error) {
                reject(error);
            }
        });
    }

    function getActiveNetwork() {
        return EVM_NETWORKS[activeNetworkKey] || EVM_NETWORKS['eth-mainnet'];
    }

    function setActiveNetwork(networkKey) {
        if (networkKey && EVM_NETWORKS[networkKey]) {
            activeNetworkKey = networkKey;
        } else {
            activeNetworkKey = 'eth-mainnet';
        }
    }

    /**
     * Connect to wallet using WalletConnect or injected provider
     */
    function connect(networkKey, options) {
        return new Promise(function(resolve, reject) {
            options = options || {};
            if (networkKey) {
                setActiveNetwork(networkKey);
            }
            initializeProvider()
                .then(function(prov) {
                    return prov.send('eth_requestAccounts', []);
                })
                .then(function(accounts) {
                    if (!accounts || accounts.length === 0) {
                        throw new Error('No accounts returned');
                    }
                    address = accounts[0];
                    if (options.skipNetworkCheck) {
                        return;
                    }
                    return ensureCorrectNetwork();
                })
                .then(function() {
                    return provider.getSigner();
                })
                .then(function(s) {
                    signer = s;
                    isConnected = true;
                    notifyListeners('connected', { address: address });
                    setupEventListeners();
                    resolve({ address: address, provider: provider, signer: signer });
                })
                .catch(function(error) {
                    console.error('Wallet connection error:', error);
                    reject(error);
                });
        });
    }

    /**
     * Try to restore a previous wallet connection without prompting the user
     */
    function tryRestoreConnection() {
        return new Promise(function(resolve) {
            initializeProvider()
                .then(function() {
                    return provider.send('eth_accounts', []);
                })
                .then(function(accounts) {
                    if (!accounts || accounts.length === 0) {
                        resolve(false);
                        return;
                    }

                    address = accounts[0];

                    provider.getNetwork()
                        .then(function(network) {
                            var currentChainId = Number(network.chainId);
                            var expectedChainId = getActiveNetwork().chainId;
                            if (currentChainId !== expectedChainId) {
                                notifyListeners('wrongNetwork', { chainId: currentChainId });
                            }
                        })
                        .catch(function() {});

                    return provider.getSigner();
                })
                .then(function(s) {
                    if (s) {
                        signer = s;
                        isConnected = true;
                        setupEventListeners();
                        notifyListeners('connected', { address: address, restored: true });
                        resolve(true);
                    } else {
                        resolve(false);
                    }
                })
                .catch(function() {
                    resolve(false);
                });
        });
    }

    /**
     * Ensure connected to selected network
     */
    function ensureCorrectNetwork() {
        return new Promise(function(resolve, reject) {
            provider.getNetwork()
                .then(function(network) {
                    var currentChainId = Number(network.chainId);
                    var expectedChainId = getActiveNetwork().chainId;
                    if (currentChainId !== expectedChainId) {
                        return switchToNetwork();
                    }
                    resolve();
                })
                .then(function() {
                    resolve();
                })
                .catch(function(error) {
                    reject(error);
                });
        });
    }

    /**
     * Switch to selected network
     */
    function switchToNetwork() {
        return new Promise(function(resolve, reject) {
            var network = getActiveNetwork();
            window.ethereum.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: network.chainIdHex }]
            })
            .then(function() {
                resolve();
            })
            .catch(function(switchError) {
                // Chain not added, try adding it (shouldn't be needed for mainnet)
                if (switchError.code === 4902) {
                    window.ethereum.request({
                        method: 'wallet_addEthereumChain',
                        params: [{
                            chainId: network.chainIdHex,
                            chainName: network.chainName,
                            nativeCurrency: network.nativeCurrency,
                            rpcUrls: network.rpcUrls,
                            blockExplorerUrls: network.blockExplorerUrls
                        }]
                    })
                    .then(function() {
                        resolve();
                    })
                    .catch(function(addError) {
                        reject(addError);
                    });
                } else {
                    reject(switchError);
                }
            });
        });
    }

    /**
     * Sign a message with the connected wallet
     */
    function signMessage(message) {
        return new Promise(function(resolve, reject) {
            if (!signer) {
                reject(new Error('Wallet not connected'));
                return;
            }
            signer.signMessage(message)
                .then(function(signature) {
                    resolve(signature);
                })
                .catch(function(error) {
                    reject(error);
                });
        });
    }

    /**
     * Get connected address
     */
    function getAddress() {
        return address;
    }

    /**
     * Check if wallet is connected
     */
    function getIsConnected() {
        return isConnected;
    }

    /**
     * Get provider instance
     */
    function getProvider() {
        return provider;
    }

    /**
     * Get signer instance
     */
    function getSigner() {
        return signer;
    }

    /**
     * Disconnect wallet
     */
    function disconnect() {
        provider = null;
        signer = null;
        address = null;
        isConnected = false;
        notifyListeners('disconnected', {});
    }

    /**
     * Format address for display (truncated)
     */
    function formatAddress(addr) {
        if (!addr) return '';
        return addr.slice(0, 6) + '...' + addr.slice(-4);
    }

    /**
     * Format address for compact display (first 3 + last 3)
     */
    function formatAddressShort(addr) {
        if (!addr) return '';
        var clean = addr.indexOf('0x') === 0 ? addr.slice(2) : addr;
        if (clean.length <= 6) return clean;
        return clean.slice(0, 3) + '..' + clean.slice(-3);
    }

    /**
     * Generate avatar color from address
     */
    function generateAvatarGradient(addr) {
        if (!addr) return 'linear-gradient(135deg, #1a5a1a, #d4af37)';
        var hash = 0;
        for (var i = 0; i < addr.length; i++) {
            hash = addr.charCodeAt(i) + ((hash << 5) - hash);
        }
        var hue1 = Math.abs(hash % 360);
        var hue2 = (hue1 + 40) % 360;
        return 'linear-gradient(135deg, hsl(' + hue1 + ', 50%, 30%), hsl(' + hue2 + ', 60%, 40%))';
    }

    /**
     * Setup wallet event listeners
     */
    function setupEventListeners() {
        if (window.ethereum) {
            window.ethereum.on('accountsChanged', function(accounts) {
                if (accounts.length === 0) {
                    disconnect();
                } else {
                    address = accounts[0];
                    provider.getSigner().then(function(s) {
                        signer = s;
                        notifyListeners('accountChanged', { address: address });
                    });
                }
            });

            window.ethereum.on('chainChanged', function(chainId) {
                var newChainId = parseInt(chainId, 16);
                var expectedChainId = getActiveNetwork().chainId;
                if (newChainId !== expectedChainId) {
                    notifyListeners('wrongNetwork', { chainId: newChainId });
                }
            });

            window.ethereum.on('disconnect', function() {
                disconnect();
            });
        }
    }

    /**
     * Add connection state listener
     */
    function addListener(callback) {
        if (typeof callback === 'function') {
            connectionListeners.push(callback);
        }
    }

    /**
     * Remove connection state listener
     */
    function removeListener(callback) {
        var index = connectionListeners.indexOf(callback);
        if (index > -1) {
            connectionListeners.splice(index, 1);
        }
    }

    /**
     * Notify all listeners of state change
     */
    function notifyListeners(event, data) {
        connectionListeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('Listener error:', e);
            }
        });
    }

    /**
     * Create nickname from wallet address
     */
    function createNickname(addr) {
        if (!addr) return 'Anonymous';
        var prefix = addr.slice(2, 6).toUpperCase();
        return 'Ark-' + prefix;
    }

    // Public API
    return {
        connect: connect,
        tryRestoreConnection: tryRestoreConnection,
        disconnect: disconnect,
        signMessage: signMessage,
        getAddress: getAddress,
        isConnected: getIsConnected,
        getProvider: getProvider,
        getSigner: getSigner,
        formatAddress: formatAddress,
        formatAddressShort: formatAddressShort,
        generateAvatarGradient: generateAvatarGradient,
        createNickname: createNickname,
        addListener: addListener,
        removeListener: removeListener,
        setActiveNetwork: setActiveNetwork,
        getActiveNetworkKey: function() { return activeNetworkKey; },
        getActiveNetwork: getActiveNetwork,
        EVM_NETWORKS: EVM_NETWORKS
    };
})();
