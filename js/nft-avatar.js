/**
 * MESHROOM - NFT Avatar Module
 * Handles NFT avatar state and optional chain fetch helpers
 */

var NFTAvatarManager = (function() {
    'use strict';

    // Supported chains configuration
    var CHAINS = {
        soneium: {
            chainId: 1868,
            name: 'Soneium',
            rpcUrl: 'https://rpc.soneium.org',
            explorerUrl: 'https://soneium.blockscout.com'
        }
    };

    // ERC-721 ABI for tokenURI
    var ERC721_ABI = [
        'function tokenURI(uint256 tokenId) view returns (string)',
        'function balanceOf(address owner) view returns (uint256)',
        'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
        'function ownerOf(uint256 tokenId) view returns (address)'
    ];

    // ERC-1155 ABI
    var ERC1155_ABI = [
        'function uri(uint256 id) view returns (string)',
        'function balanceOf(address account, uint256 id) view returns (uint256)'
    ];

    // State
    var cachedAvatars = {};
    var selectedAvatar = null;
    var listeners = [];

    /**
     * Legacy EVM NFT fetch stub (disabled in Solana-only mode)
     */
    function fetchEthereumNFTs(address) {
        return new Promise(function(resolve, reject) {
            resolve([]);
        });
    }

    /**
     * Fetch NFTs from Soneium using direct RPC calls
     */
    function fetchSoneiumNFTs(address, knownContracts) {
        return new Promise(function(resolve, reject) {
            if (!window.ethers) {
                resolve([]);
                return;
            }

            var provider = new ethers.JsonRpcProvider(CHAINS.soneium.rpcUrl);
            var nfts = [];
            var promises = [];

            // If known contracts provided, query them
            if (knownContracts && knownContracts.length > 0) {
                knownContracts.forEach(function(contractInfo) {
                    var promise = fetchNFTsFromContract(provider, contractInfo.address, address, 'soneium', contractInfo.type || 'ERC721')
                        .then(function(contractNfts) {
                            nfts = nfts.concat(contractNfts);
                        })
                        .catch(function(err) {
                            console.warn('Failed to fetch from contract:', contractInfo.address, err);
                        });
                    promises.push(promise);
                });
            }

            Promise.all(promises)
                .then(function() {
                    resolve(nfts);
                })
                .catch(function() {
                    resolve(nfts);
                });
        });
    }

    /**
     * Fetch NFTs from a specific contract
     */
    function fetchNFTsFromContract(provider, contractAddress, ownerAddress, chain, tokenType) {
        return new Promise(function(resolve, reject) {
            var contract;
            var nfts = [];

            try {
                if (tokenType === 'ERC1155') {
                    contract = new ethers.Contract(contractAddress, ERC1155_ABI, provider);
                } else {
                    contract = new ethers.Contract(contractAddress, ERC721_ABI, provider);
                }

                contract.balanceOf(ownerAddress)
                    .then(function(balance) {
                        var balanceNum = Number(balance);
                        if (balanceNum === 0) {
                            resolve([]);
                            return;
                        }

                        // Get token IDs
                        var tokenPromises = [];
                        for (var i = 0; i < Math.min(balanceNum, 20); i++) {
                            tokenPromises.push(
                                contract.tokenOfOwnerByIndex(ownerAddress, i)
                                    .catch(function() { return null; })
                            );
                        }

                        return Promise.all(tokenPromises);
                    })
                    .then(function(tokenIds) {
                        if (!tokenIds) {
                            resolve([]);
                            return;
                        }

                        var metadataPromises = tokenIds
                            .filter(function(id) { return id !== null; })
                            .map(function(tokenId) {
                                return fetchTokenMetadata(contract, tokenId, contractAddress, chain, tokenType);
                            });

                        return Promise.all(metadataPromises);
                    })
                    .then(function(results) {
                        if (results) {
                            nfts = results.filter(function(nft) { return nft !== null; });
                        }
                        resolve(nfts);
                    })
                    .catch(function(error) {
                        console.warn('Contract fetch error:', error);
                        resolve([]);
                    });
            } catch (error) {
                resolve([]);
            }
        });
    }

    /**
     * Fetch metadata for a specific token
     */
    function fetchTokenMetadata(contract, tokenId, contractAddress, chain, tokenType) {
        return new Promise(function(resolve) {
            var uriMethod = tokenType === 'ERC1155' ? 'uri' : 'tokenURI';

            contract[uriMethod](tokenId)
                .then(function(uri) {
                    uri = resolveIPFS(uri);

                    // Handle data URIs
                    if (uri.startsWith('data:application/json')) {
                        var base64Data = uri.split(',')[1];
                        var jsonStr = atob(base64Data);
                        return JSON.parse(jsonStr);
                    }

                    return fetch(uri).then(function(res) { return res.json(); });
                })
                .then(function(metadata) {
                    resolve({
                        contractAddress: contractAddress,
                        tokenId: tokenId.toString(),
                        name: metadata.name || 'NFT #' + tokenId,
                        image: resolveIPFS(metadata.image || metadata.image_url),
                        chain: chain,
                        collection: metadata.collection?.name || 'NFT Collection'
                    });
                })
                .catch(function() {
                    resolve(null);
                });
        });
    }

    /**
     * Resolve IPFS URLs to HTTP gateway
     */
    function resolveIPFS(url) {
        if (!url) return null;

        if (url.startsWith('ipfs://')) {
            return 'https://ipfs.io/ipfs/' + url.slice(7);
        }

        if (url.startsWith('ar://')) {
            return 'https://arweave.net/' + url.slice(5);
        }

        return url;
    }

    /**
     * Fetch all NFTs from supported chains
     */
    function fetchAllNFTs(address, options) {
        options = options || {};

        return new Promise(function(resolve, reject) {
            var allNfts = [];

            // Check cache first
            if (cachedAvatars[address]) {
                resolve(cachedAvatars[address]);
                return;
            }

            var promises = [
                fetchEthereumNFTs(address),
                fetchSoneiumNFTs(address, options.soneiumContracts)
            ];

            Promise.all(promises)
                .then(function(results) {
                    results.forEach(function(nfts) {
                        allNfts = allNfts.concat(nfts);
                    });

                    // Cache results
                    cachedAvatars[address] = allNfts;

                    resolve(allNfts);
                })
                .catch(function(error) {
                    console.error('Failed to fetch NFTs:', error);
                    resolve([]);
                });
        });
    }

    /**
     * Set selected avatar
     */
    function setSelectedAvatar(avatarData) {
        selectedAvatar = avatarData;

        // Store in localStorage
        try {
            if (avatarData) {
                localStorage.setItem('ark_user_avatar', JSON.stringify(avatarData));
            } else {
                localStorage.removeItem('ark_user_avatar');
            }
        } catch (e) {}

        notifyListeners('avatarChanged', { avatar: avatarData });
    }

    /**
     * Get selected avatar
     */
    function getSelectedAvatar() {
        if (selectedAvatar) return selectedAvatar;

        // Try to load from localStorage
        try {
            var stored = localStorage.getItem('ark_user_avatar');
            if (stored) {
                selectedAvatar = JSON.parse(stored);
                return selectedAvatar;
            }
        } catch (e) {}

        return null;
    }

    /**
     * Clear selected avatar (use generated gradient)
     */
    function clearSelectedAvatar() {
        selectedAvatar = null;
        try {
            localStorage.removeItem('ark_user_avatar');
        } catch (e) {}
        notifyListeners('avatarChanged', { avatar: null });
    }

    /**
     * Get avatar display HTML/element
     */
    function getAvatarElement(address, size) {
        size = size || 32;
        var avatar = getSelectedAvatar();

        var element = document.createElement('div');
        element.className = 'nft-avatar';
        element.style.width = size + 'px';
        element.style.height = size + 'px';
        element.style.borderRadius = '50%';
        element.style.overflow = 'hidden';

        if (avatar && avatar.image) {
            var img = document.createElement('img');
            img.src = avatar.image;
            img.alt = avatar.name || 'Avatar';
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'cover';
            img.onerror = function() {
                // Fallback to gradient on error
                element.innerHTML = '';
                element.style.background = WalletManager.generateAvatarGradient(address);
            };
            element.appendChild(img);
        } else {
            element.style.background = WalletManager.generateAvatarGradient(address);
        }

        return element;
    }

    /**
     * Update avatar display in DOM element
     */
    function updateAvatarDisplay(element, address) {
        if (!element) return;

        var avatar = getSelectedAvatar();

        if (avatar && avatar.image) {
            element.style.background = 'none';
            element.innerHTML = '<img src="' + avatar.image + '" alt="Avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.parentElement.style.background=WalletManager.generateAvatarGradient(\'' + address + '\');this.remove();">';
        } else {
            element.innerHTML = '';
            element.style.background = WalletManager.generateAvatarGradient(address);
        }
    }

    /**
     * Add event listener
     */
    function addListener(callback) {
        if (typeof callback === 'function') {
            listeners.push(callback);
        }
    }

    /**
     * Remove event listener
     */
    function removeListener(callback) {
        var index = listeners.indexOf(callback);
        if (index > -1) {
            listeners.splice(index, 1);
        }
    }

    /**
     * Notify all listeners
     */
    function notifyListeners(event, data) {
        listeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('NFTAvatarManager listener error:', e);
            }
        });
    }

    /**
     * Clear cache
     */
    function clearCache() {
        cachedAvatars = {};
    }

    // Public API
    return {
        fetchAllNFTs: fetchAllNFTs,
        fetchEthereumNFTs: fetchEthereumNFTs,
        fetchSoneiumNFTs: fetchSoneiumNFTs,
        setSelectedAvatar: setSelectedAvatar,
        getSelectedAvatar: getSelectedAvatar,
        clearSelectedAvatar: clearSelectedAvatar,
        getAvatarElement: getAvatarElement,
        updateAvatarDisplay: updateAvatarDisplay,
        addListener: addListener,
        removeListener: removeListener,
        clearCache: clearCache,
        resolveIPFS: resolveIPFS
    };
})();
