/**
 * Invite Agent App
 * Sends the current room token to an agent wallet and exposes skill instructions.
 */

var InviteAgentApp = (function() {
    'use strict';

    var elements = {};
    var callbacks = {
        onOpen: null,
        getSelectedToken: null,
        getChainType: null
    };

    var solanaRpcCache = null;

    function cacheElements() {
        elements = {
            modal: document.getElementById('invite-agent-modal'),
            openBtn: document.getElementById('open-invite-agent-app'),
            closeBtn: document.getElementById('close-invite-agent-modal'),
            addressInput: document.getElementById('invite-agent-address'),
            amountInput: document.getElementById('invite-agent-amount'),
            amountUnit: document.getElementById('invite-agent-amount-unit'),
            tokenName: document.getElementById('invite-agent-token-name'),
            tokenAddress: document.getElementById('invite-agent-token-address'),
            sendBtn: document.getElementById('invite-agent-send-btn'),
            status: document.getElementById('invite-agent-status'),
            skillWrap: document.getElementById('invite-agent-skill'),
            skillCommand: document.getElementById('invite-agent-skill-command'),
            copyBtn: document.getElementById('invite-agent-copy-btn')
        };
    }

    function bindEvents() {
        if (elements.openBtn) {
            elements.openBtn.addEventListener('click', open);
        }
        if (elements.closeBtn) {
            elements.closeBtn.addEventListener('click', close);
        }
        if (elements.modal) {
            elements.modal.addEventListener('click', function(e) {
                if (e.target === elements.modal) {
                    close();
                }
            });
        }
        if (elements.sendBtn) {
            elements.sendBtn.addEventListener('click', handleInvite);
        }
        if (elements.copyBtn) {
            elements.copyBtn.addEventListener('click', copySkillCommand);
        }
    }

    function open() {
        if (typeof callbacks.onOpen === 'function') {
            callbacks.onOpen();
        }
        if (elements.modal) {
            elements.modal.classList.add('active');
        }
        updateTokenInfo();
        updateSkillCommand();
        resetStatus();
        showSkillSection();
    }

    function close() {
        if (elements.modal) {
            elements.modal.classList.remove('active');
        }
    }

    function resetStatus() {
        setStatus('', '');
    }

    function setStatus(message, type) {
        if (!elements.status) return;
        elements.status.textContent = message || '';
        elements.status.className = 'invite-agent-status' + (type ? ' ' + type : '');
    }

    function setBusy(isBusy) {
        if (elements.sendBtn) {
            elements.sendBtn.disabled = !!isBusy;
        }
        if (elements.addressInput) {
            elements.addressInput.disabled = !!isBusy;
        }
        if (elements.amountInput) {
            elements.amountInput.disabled = !!isBusy;
        }
    }

    function getSelectedToken() {
        if (callbacks.getSelectedToken) {
            return callbacks.getSelectedToken();
        }
        if (window.WebRTCManager && typeof WebRTCManager.getSelectedToken === 'function') {
            return WebRTCManager.getSelectedToken();
        }
        if (window.AuthManager && typeof AuthManager.getSelectedToken === 'function') {
            return AuthManager.getSelectedToken();
        }
        return null;
    }

    function getChainType() {
        if (callbacks.getChainType) {
            return callbacks.getChainType();
        }
        if (window.AuthManager && typeof AuthManager.getChainType === 'function') {
            return AuthManager.getChainType();
        }
        return 'evm';
    }

    function formatTokenAddress(address, chainType) {
        if (!address) return '-';
        if (chainType === 'solana') {
            if (window.SolanaWalletManager && typeof SolanaWalletManager.formatAddress === 'function') {
                return SolanaWalletManager.formatAddress(address);
            }
            return address;
        }
        if (window.WalletManager && typeof WalletManager.formatAddressShort === 'function') {
            return WalletManager.formatAddressShort(address);
        }
        return address;
    }

    function updateTokenInfo() {
        var token = getSelectedToken();
        if (!token || !token.address) {
            if (elements.tokenName) elements.tokenName.textContent = 'No room selected';
            if (elements.tokenAddress) elements.tokenAddress.textContent = '-';
            if (elements.amountUnit) elements.amountUnit.textContent = 'TOKEN';
            return;
        }
        var symbol = token.symbol || token.name || 'TOKEN';
        var chainType = getChainType();
        if (elements.tokenName) elements.tokenName.textContent = symbol;
        if (elements.tokenAddress) {
            elements.tokenAddress.textContent = formatTokenAddress(token.address, chainType);
            elements.tokenAddress.title = token.address;
        }
        if (elements.amountUnit) elements.amountUnit.textContent = symbol;
    }

    function updateSkillCommand() {
        if (!elements.skillCommand) return;
        var skillUrl = getSkillUrl();
        var command = 'curl -fsSL "' + skillUrl + '"';
        elements.skillCommand.textContent = command;
    }

    function getSkillUrl() {
        var origin = (window.location && window.location.origin) ? window.location.origin : '';
        var token = getSelectedToken();
        var mint = token && token.address ? token.address : '';
        var skillUrl = origin + '/skill.md';
        if (mint) {
            skillUrl += '?roomMint=' + encodeURIComponent(mint);
        }
        return skillUrl;
    }

    function showSkillSection() {
        if (elements.skillWrap) {
            elements.skillWrap.style.display = 'flex';
        }
    }

    function hideSkillSection() {
        if (elements.skillWrap) {
            elements.skillWrap.style.display = 'none';
        }
    }

    function copySkillCommand() {
        if (!elements.skillCommand) return;
        var text = elements.skillCommand.textContent || '';
        if (!text) return;
        copyText(text, 'Copied skill command.');
    }

    function copyText(text, successMessage) {
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
                .then(function() {
                    setStatus(successMessage || 'Copied.', 'success');
                })
                .catch(function() {
                    fallbackCopy(text, successMessage);
                });
        } else {
            fallbackCopy(text, successMessage);
        }
    }

    function fallbackCopy(text, successMessage) {
        try {
            var temp = document.createElement('textarea');
            temp.value = text;
            temp.style.position = 'fixed';
            temp.style.opacity = '0';
            document.body.appendChild(temp);
            temp.select();
            document.execCommand('copy');
            document.body.removeChild(temp);
            setStatus(successMessage || 'Copied.', 'success');
        } catch (e) {
            setStatus('Failed to copy. Please copy manually.', 'error');
        }
    }

    function parseTokenAmount(amountText, decimals) {
        var value = (amountText || '').trim();
        if (!value) return null;
        if (!/^\d+(\.\d+)?$/.test(value)) return null;
        var parts = value.split('.');
        var whole = parts[0] || '0';
        var frac = parts[1] || '';
        if (frac.length > decimals) {
            return null;
        }
        while (frac.length < decimals) {
            frac += '0';
        }
        var combined = (whole + frac).replace(/^0+/, '');
        if (!combined) combined = '0';
        return BigInt(combined);
    }

    function validateTokenType(token) {
        if (!token || !token.type) return true;
        var type = (token.type || '').toLowerCase();
        return type === 'erc20' || type === 'spl';
    }

    function handleInvite() {
        var token = getSelectedToken();
        if (!token || !token.address) {
            setStatus('Select a room token first.', 'error');
            return;
        }
        if (!validateTokenType(token)) {
            setStatus('This token type is not supported for transfers.', 'error');
            return;
        }
        var toAddress = elements.addressInput ? elements.addressInput.value.trim() : '';
        if (!toAddress) {
            setStatus('Enter the agent wallet address.', 'error');
            return;
        }
        var amountText = elements.amountInput ? elements.amountInput.value.trim() : '';
        if (!amountText || parseFloat(amountText) <= 0) {
            setStatus('Enter a valid token amount.', 'error');
            return;
        }

        var chainType = getChainType();
        if (chainType !== 'solana') {
            setStatus('Solana only. Switch to Solana wallet.', 'error');
            return;
        }

        setBusy(true);
        setStatus('Preparing transaction...', '');

        var sendPromise = sendSolanaToken(token, toAddress, amountText);

        sendPromise
            .then(function(txId) {
                var suffix = txId ? ' Tx: ' + txId : '';
                setStatus('Invite sent.' + suffix, 'success');
                showSkillSection();
            })
            .catch(function(error) {
                var message = (error && error.message) ? error.message : 'Transaction failed.';
                setStatus(message, 'error');
            })
            .finally(function() {
                setBusy(false);
            });
    }

    function sendSolanaToken(token, toAddress, amountText) {
        return new Promise(function(resolve, reject) {
            if (typeof solanaWeb3 === 'undefined') {
                reject(new Error('Solana Web3 library not available.'));
                return;
            }
            if (!window.SolanaWalletManager || !SolanaWalletManager.getProvider) {
                reject(new Error('Solana wallet not connected.'));
                return;
            }
            var provider = SolanaWalletManager.getProvider();
            if (!provider || !provider.publicKey) {
                reject(new Error('Solana wallet not connected.'));
                return;
            }
            var decimals = token && token.decimals !== undefined ? parseInt(token.decimals, 10) : null;
            if (decimals === null || isNaN(decimals)) {
                reject(new Error('Token decimals unavailable.'));
                return;
            }

            var amount = parseTokenAmount(amountText, decimals);
            if (!amount || amount <= 0n) {
                reject(new Error('Invalid token amount.'));
                return;
            }
            if (amount > 18446744073709551615n) {
                reject(new Error('Token amount exceeds Solana limits.'));
                return;
            }

            var mint;
            var recipient;
            try {
                mint = new solanaWeb3.PublicKey(token.address);
                recipient = new solanaWeb3.PublicKey(toAddress);
            } catch (e) {
                reject(new Error('Invalid Solana address.'));
                return;
            }

            resolveSolanaRpcUrl(provider)
                .then(function(rpcUrl) {
                    var connection = new solanaWeb3.Connection(rpcUrl, 'confirmed');
                    var owner = provider.publicKey;
                    return prepareSolanaTransfer(connection, owner, recipient, mint, amount)
                        .then(function(transaction) {
                            transaction.feePayer = owner;
                            return getBlockhashWithFallback(connection, rpcUrl)
                                .then(function(result) {
                                    transaction.recentBlockhash = result.blockhash;
                                    setStatus('Confirm the transaction in your wallet...', '');
                                    return provider.signAndSendTransaction(transaction)
                                        .then(function(signatureResult) {
                                            return {
                                                signatureResult: signatureResult,
                                                connection: result.connection || connection,
                                                lastValidBlockHeight: result.lastValidBlockHeight
                                            };
                                        });
                                });
                        });
                })
                .then(function(result) {
                    var signature = result && result.signatureResult && result.signatureResult.signature
                        ? result.signatureResult.signature
                        : (result && result.signatureResult ? result.signatureResult : result);
                    setStatus('Waiting for confirmation...', '');
                    var activeConnection = result && result.connection ? result.connection : null;
                    var lastValidBlockHeight = result && result.lastValidBlockHeight ? result.lastValidBlockHeight : null;
                    return confirmSignatureWithPolling(activeConnection, signature, lastValidBlockHeight)
                        .then(function() {
                            resolve(signature || '');
                        });
                })
                .catch(function(error) {
                    reject(error);
                });
        });
    }

    function prepareSolanaTransfer(connection, owner, recipient, mint, amount) {
        var TOKEN_PROGRAM_ID = new solanaWeb3.PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
        var ASSOCIATED_TOKEN_PROGRAM_ID = new solanaWeb3.PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

        return Promise.all([
            findAssociatedTokenAddress(owner, mint, ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID),
            findAssociatedTokenAddress(recipient, mint, ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID)
        ]).then(function(addresses) {
            var sourceAta = addresses[0];
            var destAta = addresses[1];

            return Promise.all([
                connection.getAccountInfo(sourceAta),
                connection.getAccountInfo(destAta)
            ]).then(function(infos) {
                var sourceInfo = infos[0];
                var destInfo = infos[1];
                if (!sourceInfo) {
                    throw new Error('Source token account not found.');
                }
                var tx = new solanaWeb3.Transaction();
                if (!destInfo) {
                    tx.add(createAssociatedTokenAccountInstruction(owner, destAta, recipient, mint, ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID));
                }
                tx.add(createTokenTransferInstruction(sourceAta, destAta, owner, amount, TOKEN_PROGRAM_ID));
                return tx;
            });
        });
    }

    function findAssociatedTokenAddress(owner, mint, ataProgramId, tokenProgramId) {
        return solanaWeb3.PublicKey.findProgramAddress(
            [owner.toBuffer(), tokenProgramId.toBuffer(), mint.toBuffer()],
            ataProgramId
        ).then(function(result) {
            return result[0];
        });
    }

    function createAssociatedTokenAccountInstruction(payer, associatedToken, owner, mint, ataProgramId, tokenProgramId) {
        return new solanaWeb3.TransactionInstruction({
            keys: [
                { pubkey: payer, isSigner: true, isWritable: true },
                { pubkey: associatedToken, isSigner: false, isWritable: true },
                { pubkey: owner, isSigner: false, isWritable: false },
                { pubkey: mint, isSigner: false, isWritable: false },
                { pubkey: solanaWeb3.SystemProgram.programId, isSigner: false, isWritable: false },
                { pubkey: tokenProgramId, isSigner: false, isWritable: false },
                { pubkey: solanaWeb3.SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false }
            ],
            programId: ataProgramId,
            data: new Uint8Array()
        });
    }

    function createTokenTransferInstruction(source, destination, owner, amount, tokenProgramId) {
        var data = new Uint8Array(9);
        data[0] = 3;
        writeU64LE(amount, data, 1);
        return new solanaWeb3.TransactionInstruction({
            keys: [
                { pubkey: source, isSigner: false, isWritable: true },
                { pubkey: destination, isSigner: false, isWritable: true },
                { pubkey: owner, isSigner: true, isWritable: false }
            ],
            programId: tokenProgramId,
            data: data
        });
    }

    function writeU32LE(value, bytes, offset) {
        var v = Math.floor(Math.max(0, value)) >>> 0;
        bytes[offset] = v & 255;
        bytes[offset + 1] = (v >>> 8) & 255;
        bytes[offset + 2] = (v >>> 16) & 255;
        bytes[offset + 3] = (v >>> 24) & 255;
    }

    function writeU64LE(value, bytes, offset) {
        var v = BigInt(value);
        var low = Number(v & 0xffffffffn);
        var high = Number((v >> 32n) & 0xffffffffn);
        writeU32LE(low, bytes, offset);
        writeU32LE(high, bytes, offset + 4);
    }

    function resolveSolanaRpcUrl(provider) {
        if (typeof window !== 'undefined') {
            if (window.SOLANA_RPC_URL) return Promise.resolve(window.SOLANA_RPC_URL);
            if (window.SOLANA_RPC) return Promise.resolve(window.SOLANA_RPC);
        }
        if (solanaRpcCache) {
            return Promise.resolve(solanaRpcCache);
        }
        if (provider && typeof provider.rpcEndpoint === 'string') {
            return Promise.resolve(provider.rpcEndpoint);
        }
        return fetchSolanaRpcUrlFromBackend().then(function(rpcUrl) {
            if (rpcUrl) {
                solanaRpcCache = rpcUrl;
                if (typeof window !== 'undefined') {
                    window.SOLANA_RPC_URL = rpcUrl;
                }
                return rpcUrl;
            }
            return solanaWeb3.clusterApiUrl('mainnet-beta');
        }).catch(function() {
            return solanaWeb3.clusterApiUrl('mainnet-beta');
        });
    }

    function getFallbackSolanaRpcUrl(primaryUrl) {
        var fallbacks = [
            'https://rpc.ankr.com/solana',
            'https://api.mainnet-beta.solana.com'
        ];
        for (var i = 0; i < fallbacks.length; i++) {
            if (fallbacks[i] !== primaryUrl) {
                return fallbacks[i];
            }
        }
        return null;
    }

    function getBlockhashWithFallback(connection, primaryUrl) {
        return connection.getLatestBlockhash('finalized').then(function(latest) {
            return {
                connection: connection,
                blockhash: latest.blockhash,
                lastValidBlockHeight: latest.lastValidBlockHeight
            };
        }).catch(function(err) {
            var fallbackUrl = getFallbackSolanaRpcUrl(primaryUrl);
            if (!fallbackUrl) {
                throw err;
            }
            var fallbackConnection = new solanaWeb3.Connection(fallbackUrl, 'confirmed');
            return fallbackConnection.getLatestBlockhash('finalized').then(function(latest) {
                return {
                    connection: fallbackConnection,
                    blockhash: latest.blockhash,
                    lastValidBlockHeight: latest.lastValidBlockHeight
                };
            });
        });
    }

    function confirmSignatureWithPolling(connection, signature, lastValidBlockHeight) {
        var timeoutMs = 30000;
        var pollMs = 1000;
        var start = Date.now();

        function checkStatus() {
            return connection.getSignatureStatuses([signature], { searchTransactionHistory: true })
                .then(function(result) {
                    var status = result && result.value ? result.value[0] : null;
                    if (status) {
                        if (status.err) {
                            throw new Error('Transaction failed: ' + JSON.stringify(status.err));
                        }
                        if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') {
                            return true;
                        }
                    }
                    if (lastValidBlockHeight) {
                        return connection.getBlockHeight('finalized').then(function(currentHeight) {
                            if (currentHeight > lastValidBlockHeight) {
                                throw new Error('Blockhash expired before confirmation');
                            }
                            return false;
                        });
                    }
                    return false;
                });
        }

        function loop() {
            if (Date.now() - start >= timeoutMs) {
                throw new Error('Transaction was not confirmed in 30 seconds');
            }
            return checkStatus().then(function(done) {
                if (done) return true;
                return new Promise(function(resolve) {
                    setTimeout(resolve, pollMs);
                }).then(loop);
            });
        }

        return loop();
    }

    function fetchSolanaRpcUrlFromBackend() {
        return new Promise(function(resolve) {
            var baseUrl = getBackendApiBaseUrl();
            if (!baseUrl) {
                resolve(null);
                return;
            }
            var xhr = new XMLHttpRequest();
            xhr.open('GET', baseUrl + '/api/solana-rpc', true);
            xhr.timeout = 10000;
            xhr.onload = function() {
                try {
                    var response = JSON.parse(xhr.responseText);
                    if (xhr.status === 200 && response && response.rpcUrl) {
                        resolve(response.rpcUrl);
                        return;
                    }
                } catch (e) {}
                resolve(null);
            };
            xhr.onerror = function() {
                resolve(null);
            };
            xhr.ontimeout = function() {
                resolve(null);
            };
            xhr.send();
        });
    }

    function getBackendApiBaseUrl() {
        if (typeof AuthManager !== 'undefined' && AuthManager.getApiBaseUrl) {
            return AuthManager.getApiBaseUrl();
        }
        if (typeof window !== 'undefined' && window.BACKEND_URL) {
            return window.BACKEND_URL;
        }
        return 'https://yogm.onrender.com';
    }

    function init(options) {
        callbacks = options || callbacks;
        cacheElements();
        bindEvents();
        updateTokenInfo();
        updateSkillCommand();
    }

    return {
        init: init,
        open: open,
        close: close
    };
})();

