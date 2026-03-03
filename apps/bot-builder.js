/**
 * Bot Builder App
 * Manages local chatbot configuration stored on this device.
 */

var BotBuilderApp = (function() {
    'use strict';

    var STORAGE_KEY = 'ark_local_bots';
    var PAUSED_BOTS_STORAGE_KEY = 'ark_paused_bots';
    var RENT_PRICE_EVM = 0.00001;
    var RENT_PRICE_SOL = 0.0003;
    var RENT_RECEIVER_EVM = '0xaA01e4F453d5ae9903EebeABA803f3388D20d024';
    var RENT_RECEIVER_SOL = '4xgvfwv3TTt1SnavP5okbjBBsfRmoLpdeQKXguVdXheF';
    var bots = [];
    var draftAvatar = null;
    var lastReplyByBot = {};
    var pausedBots = {};
    var editingBotId = null;
    var elements = {};
    var messagesWithJoinedBot = {};  // Track messages that have had a bot join (prevent cascades)
    var JOIN_TIMEOUT = 60000; // Clear join tracking after 60 seconds
    var SMART_REPLY_COOLDOWN_MS = 45000; // Limit spontaneous Smart replies for more organic behavior
    var lastSmartReplyAtByBot = {};
    var rentRefreshTimer = null;
    var callbacks = {
        onBotsUpdated: function() {},
        onBotReply: function() {},
        requestReply: null,
        getCurrentAddress: null,
        getOwnerAddress: null,
        addressesEqual: null,
        onOpen: null,
        getChainType: null,
        getNetwork: null,
        getNativeSymbol: null
    };

    function cacheElements() {
        elements = {
            modal: document.getElementById('bot-builder-modal'),
            openBtn: document.getElementById('open-bot-builder-app'),
            closeBtn: document.getElementById('close-bot-builder-modal'),
            nameInput: document.getElementById('bot-name-input'),
            responseMode: document.getElementById('bot-response-mode'),
            styleInput: document.getElementById('bot-style-input'),
            behaviorInput: document.getElementById('bot-behavior-input'),
            temperatureInput: document.getElementById('bot-temperature-input'),
            responseDelayInput: document.getElementById('bot-response-delay-input'),
            maxCharsInput: document.getElementById('bot-max-chars-input'),
            avatarPreview: document.getElementById('bot-avatar-preview'),
            avatarInput: document.getElementById('bot-avatar-input'),
            avatarUploadBtn: document.getElementById('bot-avatar-upload-btn'),
            avatarClearBtn: document.getElementById('bot-avatar-clear-btn'),
            formStatus: document.getElementById('bot-form-status'),
            createBtn: document.getElementById('create-bot-btn'),
            botList: document.getElementById('bot-list'),
            botListEmpty: document.getElementById('bot-list-empty')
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
        if (elements.avatarUploadBtn) {
            elements.avatarUploadBtn.addEventListener('click', function() {
                elements.avatarInput.click();
            });
        }
        if (elements.avatarInput) {
            elements.avatarInput.addEventListener('change', handleAvatarUpload);
        }
        if (elements.avatarClearBtn) {
            elements.avatarClearBtn.addEventListener('click', clearAvatar);
        }
        if (elements.createBtn) {
            elements.createBtn.addEventListener('click', handleCreateBot);
        }
        if (elements.botList) {
            elements.botList.addEventListener('click', handleBotListAction);
        }
    }

    function open() {
        if (typeof callbacks.onOpen === 'function') {
            callbacks.onOpen();
        }
        if (elements.modal) {
            elements.modal.classList.add('active');
        }
        renderBotList();
        resetForm();
        startRentRefreshTimer();
    }

    function close() {
        if (elements.modal) {
            elements.modal.classList.remove('active');
        }
        stopRentRefreshTimer();
    }

    function updateFormStatus(message, type) {
        if (!elements.formStatus) return;
        elements.formStatus.textContent = message || '';
        elements.formStatus.className = 'bot-form-status' + (type ? ' ' + type : '');
    }

    function updateAvatarPreview() {
        if (!elements.avatarPreview) return;
        elements.avatarPreview.innerHTML = '';
        if (draftAvatar) {
            var img = document.createElement('img');
            img.src = draftAvatar;
            img.alt = 'Bot avatar preview';
            elements.avatarPreview.appendChild(img);
        } else {
            var label = document.createElement('span');
            label.textContent = 'Avatar';
            elements.avatarPreview.appendChild(label);
        }
    }

    function handleAvatarUpload(e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (callbacks.resizeAvatarImage) {
            callbacks.resizeAvatarImage(file, function(dataUrl) {
                draftAvatar = dataUrl;
                updateAvatarPreview();
            });
        }
        e.target.value = '';
    }

    function clearAvatar() {
        draftAvatar = null;
        updateAvatarPreview();
    }

    function resetForm(clearStatus) {
        if (elements.nameInput) {
            elements.nameInput.value = '';
        }
        if (elements.styleInput) {
            elements.styleInput.value = '';
        }
        if (elements.behaviorInput) {
            elements.behaviorInput.value = '';
        }
        if (elements.responseMode) {
            elements.responseMode.value = 'join';
        }
        if (elements.temperatureInput) {
            elements.temperatureInput.value = '0.7';
        }
        if (elements.responseDelayInput) {
            elements.responseDelayInput.value = '5';
        }
        if (elements.maxCharsInput) {
            elements.maxCharsInput.value = '128';
        }
        clearAvatar();
        if (clearStatus !== false) {
            updateFormStatus('', '');
        }
    }

    function startRentRefreshTimer() {
        stopRentRefreshTimer();
        rentRefreshTimer = setInterval(function() {
            if (elements.modal && elements.modal.classList.contains('active')) {
                renderBotList();
            }
        }, 30000);
    }

    function stopRentRefreshTimer() {
        if (rentRefreshTimer) {
            clearInterval(rentRefreshTimer);
            rentRefreshTimer = null;
        }
    }

    function readBots() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            var parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) {
                return parsed;
            }
        } catch (e) {}
        return [];
    }

    function persistBots(nextBots) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(nextBots || []));
        } catch (e) {}
    }

    function readPausedBots() {
        try {
            var raw = localStorage.getItem(PAUSED_BOTS_STORAGE_KEY);
            var parsed = raw ? JSON.parse(raw) : {};
            if (typeof parsed === 'object' && parsed !== null) {
                return parsed;
            }
        } catch (e) {}
        return {};
    }

    function persistPausedBots(pausedBotsObj) {
        try {
            localStorage.setItem(PAUSED_BOTS_STORAGE_KEY, JSON.stringify(pausedBotsObj || {}));
        } catch (e) {}
    }

    function refreshBots() {
        bots = readBots();
        var ownerAddress = typeof callbacks.getOwnerAddress === 'function' ? callbacks.getOwnerAddress() : '';
        var updated = false;
        bots.forEach(function(bot) {
            if (!bot.ownerAddress && ownerAddress) {
                bot.ownerAddress = ownerAddress;
                updated = true;
            }
            if (!bot.maxChars || bot.maxChars < 10 || bot.maxChars > 256) {
                bot.maxChars = 128;
                updated = true;
            }
            var normalizedMode = normalizeResponseMode(bot.responseMode);
            if (bot.responseMode !== normalizedMode) {
                bot.responseMode = normalizedMode;
                updated = true;
            }
        });
        if (updated) {
            persistBots(bots);
        }
        return bots;
    }

    function getBots() {
        return refreshBots().slice();
    }

    function normalizeResponseMode(mode) {
        if (mode === 'mentions') {
            return 'mentions';
        }
        return 'join';
    }

    function getChainType() {
        if (typeof callbacks.getChainType === 'function') {
            return callbacks.getChainType();
        }
        if (window.AuthManager && typeof AuthManager.getChainType === 'function') {
            return AuthManager.getChainType();
        }
        return 'evm';
    }

    function getNetwork() {
        if (typeof callbacks.getNetwork === 'function') {
            return callbacks.getNetwork();
        }
        if (window.AuthManager && typeof AuthManager.getNetwork === 'function') {
            return AuthManager.getNetwork();
        }
        return 'eth-mainnet';
    }

    function getNativeSymbol() {
        if (typeof callbacks.getNativeSymbol === 'function') {
            return callbacks.getNativeSymbol();
        }
        var chainType = getChainType();
        if (chainType === 'solana') {
            return 'SOL';
        }
        if (window.WalletManager && WalletManager.EVM_NETWORKS) {
            var network = getNetwork();
            var config = WalletManager.EVM_NETWORKS[network];
            if (config && config.nativeCurrency && config.nativeCurrency.symbol) {
                return config.nativeCurrency.symbol;
            }
        }
        return 'ETH';
    }

    function getRentPricePerHour(chainType) {
        return chainType === 'solana' ? RENT_PRICE_SOL : RENT_PRICE_EVM;
    }

    function formatRentAmount(amount) {
        if (amount === 0) return '0';
        var text = amount.toFixed(8);
        text = text.replace(/0+$/, '');
        text = text.replace(/\.$/, '');
        return text;
    }

    function formatRemainingTime(ms) {
        if (ms <= 0) return 'Expired';
        var totalSeconds = Math.floor(ms / 1000);
        var hours = Math.floor(totalSeconds / 3600);
        var minutes = Math.floor((totalSeconds % 3600) / 60);
        if (hours <= 0) {
            return minutes + 'm left';
        }
        return hours + 'h ' + minutes + 'm left';
    }

    function getRentStatus(bot) {
        var now = Date.now();
        var expiresAt = bot && bot.rentExpiresAt ? bot.rentExpiresAt : 0;
        if (!expiresAt) {
            return { status: 'none', remainingMs: 0, expiresAt: 0 };
        }
        if (expiresAt <= now) {
            return { status: 'expired', remainingMs: 0, expiresAt: expiresAt };
        }
        return { status: 'active', remainingMs: expiresAt - now, expiresAt: expiresAt };
    }

    function isRentActive(bot) {
        return getRentStatus(bot).status === 'active';
    }

    function getBotResponseLabel(mode) {
        switch (mode) {
            case 'mentions':
                return 'Replies when mentioned';
            case 'join':
                return 'Smart';
            default:
                return 'Smart';
        }
    }

    function renderBotList() {
        if (!elements.botList) return;
        refreshBots();
        elements.botList.innerHTML = '';
        if (elements.botListEmpty) {
            elements.botListEmpty.style.display = bots.length ? 'none' : 'block';
        }
        bots.forEach(function(bot) {
            var card = document.createElement('div');
            card.className = 'bot-card';

            var avatar = document.createElement('div');
            avatar.className = 'bot-card-avatar';
            if (bot.avatar) {
                var avatarImg = document.createElement('img');
                avatarImg.src = bot.avatar;
                avatarImg.alt = bot.name + ' avatar';
                avatar.appendChild(avatarImg);
            }

            var info = document.createElement('div');
            info.className = 'bot-card-info';

            var title = document.createElement('div');
            title.className = 'bot-card-title';

            var botNameSpan = document.createElement('span');
            botNameSpan.className = 'bot-card-name';
            var displayName = bot.name || 'Unnamed bot';
            if (displayName.length > 10) {
                displayName = displayName.substring(0, 10) + '...';
            }
            botNameSpan.textContent = displayName;
            botNameSpan.title = bot.name || 'Unnamed bot';
            title.appendChild(botNameSpan);

            var badge = document.createElement('span');
            badge.className = 'peer-bot-badge';
            badge.textContent = 'bot';
            title.appendChild(badge);

            var meta = document.createElement('div');
            meta.className = 'bot-card-meta';
            var lines = [];
            var rentStatus = getRentStatus(bot);
            if (rentStatus.status === 'active') {
                lines.push('Rent: ' + formatRemainingTime(rentStatus.remainingMs));
            } else if (rentStatus.status === 'expired') {
                lines.push('Rent: expired');
            } else {
                lines.push('Rent: not active');
            }
            meta.textContent = lines.join(' | ');

            var actionsDiv = document.createElement('div');
            actionsDiv.className = 'bot-card-actions';

            var pauseBtn = document.createElement('button');
            pauseBtn.className = 'bot-card-btn bot-pause-btn';
            pauseBtn.type = 'button';
            pauseBtn.textContent = pausedBots[bot.id] ? 'Resume' : 'Pause';
            pauseBtn.dataset.botId = bot.id;

            var editBtn = document.createElement('button');
            editBtn.className = 'bot-card-btn bot-edit-btn';
            editBtn.type = 'button';
            editBtn.textContent = 'Edit';
            editBtn.dataset.botId = bot.id;

            var deleteBtn = document.createElement('button');
            deleteBtn.className = 'bot-card-btn bot-card-delete';
            deleteBtn.type = 'button';
            deleteBtn.textContent = 'Remove';
            deleteBtn.dataset.botId = bot.id;

            actionsDiv.appendChild(pauseBtn);
            actionsDiv.appendChild(editBtn);
            actionsDiv.appendChild(deleteBtn);

            var rentControls = document.createElement('div');
            rentControls.className = 'bot-rent-controls';

            var rentInput = document.createElement('input');
            rentInput.className = 'bot-rent-hours';
            rentInput.type = 'number';
            rentInput.min = '1';
            rentInput.step = '1';
            rentInput.value = (bot.rentHours && bot.rentHours > 0) ? bot.rentHours : 1;
            rentInput.setAttribute('aria-label', 'Rent hours');

            var rentUnit = document.createElement('span');
            rentUnit.className = 'bot-rent-unit';
            rentUnit.textContent = 'hr';

            var rentPrice = document.createElement('span');
            rentPrice.className = 'bot-rent-price';
            var pricePerHour = getRentPricePerHour(getChainType());
            var rentAmount = pricePerHour * parseInt(rentInput.value || '1', 10);
            rentPrice.textContent = 'Price: ' + formatRentAmount(rentAmount) + ' ' + getNativeSymbol();

            var rentBtn = document.createElement('button');
            rentBtn.className = 'bot-card-btn bot-rent-btn';
            rentBtn.type = 'button';
            rentBtn.textContent = rentStatus.status === 'active' ? 'Extend' : 'Rent';
            rentBtn.dataset.botId = bot.id;

            if (rentStatus.status === 'expired' || rentStatus.status === 'none') {
                pauseBtn.disabled = true;
                pauseBtn.textContent = 'Paused';
                pauseBtn.title = 'Rent expired';
            } else {
                pauseBtn.disabled = false;
                pauseBtn.title = '';
            }

            rentInput.addEventListener('input', function() {
                var hours = parseInt(rentInput.value || '1', 10);
                if (isNaN(hours) || hours < 1) {
                    hours = 1;
                    rentInput.value = '1';
                }
                var amount = getRentPricePerHour(getChainType()) * hours;
                rentPrice.textContent = 'Price: ' + formatRentAmount(amount) + ' ' + getNativeSymbol();
            });

            rentControls.appendChild(rentInput);
            rentControls.appendChild(rentUnit);
            rentControls.appendChild(rentPrice);
            rentControls.appendChild(rentBtn);

            info.appendChild(title);
            info.appendChild(meta);
            info.appendChild(actionsDiv);
            info.appendChild(rentControls);

            card.appendChild(avatar);
            card.appendChild(info);

            elements.botList.appendChild(card);
        });
    }

    function handleCreateBot() {
        if (!elements.nameInput) return;
        var name = elements.nameInput.value.trim();
        if (!name) {
            updateFormStatus('Please enter a bot username.', 'error');
            return;
        }
        var existing = refreshBots();
        var lowerName = name.toLowerCase();

        // If editing, check name uniqueness excluding current bot
        var nameExists = existing.some(function(bot) {
            if (editingBotId && bot.id === editingBotId) {
                return false;
            }
            return (bot.name || '').toLowerCase() === lowerName;
        });
        if (nameExists) {
            updateFormStatus('A bot with that username already exists.', 'error');
            return;
        }

        var temperature = parseFloat(elements.temperatureInput ? elements.temperatureInput.value : '0.7');
        var responseDelay = parseInt(elements.responseDelayInput ? elements.responseDelayInput.value : '5', 10);
        var maxChars = parseInt(elements.maxCharsInput ? elements.maxCharsInput.value : '128', 10);

        // Validate delay (minimum 5 seconds)
        if (responseDelay < 5) {
            updateFormStatus('Response delay must be at least 5 seconds.', 'error');
            return;
        }

        // Validate maxChars (10-256 only)
        if (isNaN(maxChars) || maxChars < 10 || maxChars > 256) {
            updateFormStatus('Max characters must be between 10 and 256.', 'error');
            return;
        }

        if (editingBotId) {
            // Update existing bot
            var botIndex = existing.findIndex(function(bot) {
                return bot.id === editingBotId;
            });
            if (botIndex !== -1) {
                existing[botIndex].name = name;
                existing[botIndex].responseMode = normalizeResponseMode(elements.responseMode ? elements.responseMode.value : 'join');
                existing[botIndex].style = elements.styleInput ? elements.styleInput.value.trim() : '';
                existing[botIndex].behavior = elements.behaviorInput ? elements.behaviorInput.value.trim() : '';
                existing[botIndex].temperature = isNaN(temperature) ? 0.7 : Math.min(2, Math.max(0, temperature));
                existing[botIndex].responseDelay = isNaN(responseDelay) ? 5 : Math.max(5, Math.min(50, responseDelay));
                existing[botIndex].maxChars = isNaN(maxChars) ? 128 : Math.max(10, Math.min(256, maxChars));
                existing[botIndex].avatar = draftAvatar || '';
                updateFormStatus('Bot updated.', 'success');
            }
            editingBotId = null;
        } else {
            // Create new bot
            var bot = {
                id: 'bot-' + Date.now(),
                name: name,
                responseMode: normalizeResponseMode(elements.responseMode ? elements.responseMode.value : 'join'),
                style: elements.styleInput ? elements.styleInput.value.trim() : '',
                behavior: elements.behaviorInput ? elements.behaviorInput.value.trim() : '',
                temperature: isNaN(temperature) ? 0.7 : Math.min(2, Math.max(0, temperature)),
                responseDelay: isNaN(responseDelay) ? 5 : Math.max(5, Math.min(50, responseDelay)),
                maxChars: isNaN(maxChars) ? 128 : Math.max(10, Math.min(256, maxChars)),
                avatar: draftAvatar || '',
                ownerAddress: typeof callbacks.getOwnerAddress === 'function' ? callbacks.getOwnerAddress() : ''
            };
            existing.push(bot);
            updateFormStatus('Bot saved locally. Rent it to activate replies.', 'success');
        }

        persistBots(existing);
        renderBotList();
        resetForm(false);
        if (elements.createBtn) {
            elements.createBtn.textContent = 'Create bot';
        }
        callbacks.onBotsUpdated();

        // Broadcast bot registry update to all peers
        if (typeof callbacks.broadcastBotRegistry === 'function') {
            callbacks.broadcastBotRegistry();
        }
    }

    function handleBotListAction(e) {
        var deleteBtn = e.target.closest('.bot-card-delete');
        if (deleteBtn) {
            var botId = deleteBtn.dataset.botId;
            if (botId) {
                deleteBot(botId);
            }
            return;
        }

        var pauseBtn = e.target.closest('.bot-pause-btn');
        if (pauseBtn) {
            var botId = pauseBtn.dataset.botId;
            if (botId) {
                togglePauseBot(botId);
            }
            return;
        }

        var rentBtn = e.target.closest('.bot-rent-btn');
        if (rentBtn) {
            var rentBotId = rentBtn.dataset.botId;
            if (!rentBotId) return;
            var card = rentBtn.closest('.bot-card');
            var hoursInput = card ? card.querySelector('.bot-rent-hours') : null;
            var hours = parseInt(hoursInput ? hoursInput.value : '1', 10);
            if (isNaN(hours) || hours < 1) {
                hours = 1;
                if (hoursInput) {
                    hoursInput.value = '1';
                }
            }
            rentBtn.disabled = true;
            rentBtn.textContent = 'Processing...';
            rentBot(rentBotId, hours)
                .then(function() {
                    rentBtn.textContent = 'Extend';
                })
                .catch(function(error) {
                    console.error('Rent failed:', error);
                    updateFormStatus(error && error.message ? error.message : 'Rent failed.', 'error');
                    rentBtn.textContent = 'Rent';
                })
                .finally(function() {
                    rentBtn.disabled = false;
                    renderBotList();
                });
            return;
        }

        var editBtn = e.target.closest('.bot-edit-btn');
        if (editBtn) {
            var botId = editBtn.dataset.botId;
            if (botId) {
                editBot(botId);
            }
            return;
        }
    }

    function deleteBot(botId) {
        var current = refreshBots();
        var next = current.filter(function(bot) {
            return bot.id !== botId;
        });
        persistBots(next);
        delete pausedBots[botId];
        updateFormStatus('Bot removed.', 'success');
        renderBotList();
        callbacks.onBotsUpdated();

        // Broadcast bot registry update to all peers
        if (typeof callbacks.broadcastBotRegistry === 'function') {
            callbacks.broadcastBotRegistry();
        }
    }

    function togglePauseBot(botId) {
        if (pausedBots[botId]) {
            delete pausedBots[botId];
            updateFormStatus('Bot resumed.', 'success');
        } else {
            pausedBots[botId] = true;
            updateFormStatus('Bot paused.', 'success');
        }
        persistPausedBots(pausedBots);  // Save pause state to localStorage
        renderBotList();
    }

    function editBot(botId) {
        var current = refreshBots();
        var bot = current.find(function(b) {
            return b.id === botId;
        });
        if (!bot) return;

        editingBotId = botId;

        if (elements.nameInput) elements.nameInput.value = bot.name || '';
        if (elements.responseMode) elements.responseMode.value = normalizeResponseMode(bot.responseMode);
        if (elements.styleInput) elements.styleInput.value = bot.style || '';
        if (elements.behaviorInput) elements.behaviorInput.value = bot.behavior || '';
        if (elements.temperatureInput) elements.temperatureInput.value = bot.temperature || 0.7;
        if (elements.responseDelayInput) elements.responseDelayInput.value = bot.responseDelay || 5;
        if (elements.maxCharsInput) {
            elements.maxCharsInput.value = (bot.maxChars && bot.maxChars >= 10) ? bot.maxChars : 128;
        }

        if (bot.avatar) {
            draftAvatar = bot.avatar;
        } else {
            draftAvatar = null;
        }
        updateAvatarPreview();

        if (elements.createBtn) {
            elements.createBtn.textContent = 'Update bot';
        }
        updateFormStatus('', '');
    }

    function rentBot(botId, hours) {
        if (!botId) {
            return Promise.reject(new Error('Bot not found.'));
        }
        if (!hours || hours < 1) {
            return Promise.reject(new Error('Minimum rent is 1 hour.'));
        }
        var chainType = getChainType();
        if (chainType === 'solana') {
            return rentWithSolana(botId, hours);
        }
        return rentWithEvm(botId, hours);
    }

    function rentWithEvm(botId, hours) {
        if (!window.ethers) {
            return Promise.reject(new Error('EVM wallet not available.'));
        }
        if (!window.WalletManager || typeof WalletManager.getSigner !== 'function') {
            return Promise.reject(new Error('EVM wallet not connected.'));
        }
        var signer = WalletManager.getSigner();
        if (!signer) {
            return Promise.reject(new Error('Connect an EVM wallet to rent.'));
        }
        var amount = getRentPricePerHour('evm') * hours;
        var amountText = formatRentAmount(amount);
        var value = ethers.parseEther(amountText);
        updateFormStatus('Confirm the transaction in your wallet...', '');
        return signer.sendTransaction({
            to: RENT_RECEIVER_EVM,
            value: value
        }).then(function(tx) {
            updateFormStatus('Waiting for confirmation...', '');
            return tx.wait(1).then(function() {
                applyRent(botId, hours, amountText, tx.hash, 'evm', getNetwork());
                updateFormStatus('Rent active.', 'success');
                return tx.hash;
            });
        });
    }

    function rentWithSolana(botId, hours) {
        if (!window.solanaWeb3) {
            return Promise.reject(new Error('Solana Web3 not loaded.'));
        }
        var provider = (typeof SolanaWalletManager !== 'undefined' && SolanaWalletManager.getProvider)
            ? SolanaWalletManager.getProvider()
            : window.solana;
        if (!provider) {
            return Promise.reject(new Error('Solana wallet not connected.'));
        }
        if (!provider.publicKey) {
            return Promise.reject(new Error('Connect a Solana wallet to rent.'));
        }
        var amount = getRentPricePerHour('solana') * hours;
        var amountText = formatRentAmount(amount);
        var lamports = Math.round(amount * solanaWeb3.LAMPORTS_PER_SOL);
        updateFormStatus('Preparing Solana transaction...', '');
        return resolveSolanaRpcUrl(provider).then(function(rpcUrl) {
            var connection = new solanaWeb3.Connection(rpcUrl, 'confirmed');
            var transaction = new solanaWeb3.Transaction().add(
                buildSystemTransferInstruction(
                    provider.publicKey,
                    new solanaWeb3.PublicKey(RENT_RECEIVER_SOL),
                    lamports
                )
            );
            transaction.feePayer = provider.publicKey;
            updateFormStatus('Confirm the transaction in your wallet...', '');
            return getBlockhashWithFallback(connection, rpcUrl).then(function(result) {
                var activeConnection = result.connection || connection;
                transaction.recentBlockhash = result.blockhash;
                return provider.signAndSendTransaction(transaction).then(function(signatureResult) {
                    return {
                        signatureResult: signatureResult,
                        connection: activeConnection,
                        lastValidBlockHeight: result.lastValidBlockHeight
                    };
                });
            });
        })
            .then(function(result) {
                var signature = result && result.signatureResult && result.signatureResult.signature
                    ? result.signatureResult.signature
                    : (result && result.signatureResult ? result.signatureResult : result);
                updateFormStatus('Waiting for confirmation...', '');
                var activeConnection = result && result.connection ? result.connection : connection;
                var lastValidBlockHeight = result && result.lastValidBlockHeight ? result.lastValidBlockHeight : null;
                return confirmSignatureWithPolling(activeConnection, signature, lastValidBlockHeight)
                    .then(function() {
                        applyRent(botId, hours, amountText, signature, 'solana', 'solana-mainnet');
                        updateFormStatus('Rent active.', 'success');
                        return signature;
                    });
            });
    }

    function buildSystemTransferInstruction(fromPubkey, toPubkey, lamports) {
        var data = new Uint8Array(12);
        writeU32LE(2, data, 0); // SystemProgram.Transfer instruction index
        writeU64LE(lamports, data, 4);
        return new solanaWeb3.TransactionInstruction({
            keys: [
                { pubkey: fromPubkey, isSigner: true, isWritable: true },
                { pubkey: toPubkey, isSigner: false, isWritable: true }
            ],
            programId: solanaWeb3.SystemProgram.programId,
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
        var v = Math.floor(Math.max(0, value));
        var low = v >>> 0;
        var high = Math.floor(v / 4294967296) >>> 0;
        writeU32LE(low, bytes, offset);
        writeU32LE(high, bytes, offset + 4);
    }

    var solanaRpcCache = null;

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
        return new Promise(function(resolve, reject) {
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


    function applyRent(botId, hours, amountText, txHash, chainType, network) {
        var current = refreshBots();
        var now = Date.now();
        var index = current.findIndex(function(bot) {
            return bot.id === botId;
        });
        if (index === -1) return;
        var bot = current[index];
        var base = (bot.rentExpiresAt && bot.rentExpiresAt > now) ? bot.rentExpiresAt : now;
        bot.rentExpiresAt = base + (hours * 3600 * 1000);
        bot.rentHours = hours;
        bot.rentPrice = amountText;
        bot.rentChainType = chainType;
        bot.rentNetwork = network;
        bot.rentTxHash = txHash;
        bot.rentUpdatedAt = now;
        if (typeof callbacks.getOwnerAddress === 'function') {
            bot.rentOwner = callbacks.getOwnerAddress();
        }
        current[index] = bot;
        persistBots(current);
        refreshBots();
        renderBotList();
        if (typeof callbacks.onBotsUpdated === 'function') {
            callbacks.onBotsUpdated();
        }
        if (typeof callbacks.broadcastBotRegistry === 'function') {
            callbacks.broadcastBotRegistry();
        }
    }

    function isBotAddress(address) {
        return typeof address === 'string' && address.indexOf('bot:') === 0;
    }

    function messageTargetsBot(bot, message) {
        if (!message || !bot) return false;
        var text = (message.message || '').toLowerCase();
        var botName = (bot.name || '').toLowerCase();
        if (!text || !botName) return false;

        if (bot.responseMode === 'mentions') {
            var mentionPattern = new RegExp('(^|\\s)@?' + botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\b|\\s)', 'i');
            return mentionPattern.test(text);
        }
        return false;
    }

    function isSmartCooldownActive(botId) {
        if (!botId) return false;
        var lastReplyAt = lastSmartReplyAtByBot[botId] || 0;
        return (Date.now() - lastReplyAt) < SMART_REPLY_COOLDOWN_MS;
    }

    function analyzeRelevance(bot, message, recentMessages) {
        // Analyze conversation relevance and return confidence score (0.0 to 5.0+)
        // Higher score = more confident bot should respond

        if (!bot || !message) {
            return Promise.resolve(0);
        }

        var messageText = (message.message || '').toLowerCase();
        var botBehavior = (bot.behavior || '').toLowerCase();
        var botName = (bot.name || '').toLowerCase();

        // Extract key topics from recent conversation
        var conversationTopics = '';
        if (Array.isArray(recentMessages)) {
            recentMessages.forEach(function(msg) {
                conversationTopics += ' ' + (msg.message || '').toLowerCase();
            });
        }
        conversationTopics += ' ' + messageText;

        // Confidence scoring - start with baseline for conversation participation
        var confidenceScore = 1.0; // Baseline: bots can join any conversation

        // If message is a reply (has quotedMessage), strongly boost the score
        // Replies usually indicate questions or important discussions
        if (message.quotedMessage) {
            confidenceScore += 3; // Strong signal - this is a reply/discussion
        }

        // Check if bot name is mentioned anywhere in conversation
        if (conversationTopics.indexOf(botName) !== -1) {
            confidenceScore += 2; // Strong signal
        }

        // Check for keywords that match bot's behavior/interests
        if (botBehavior.length > 0) {
            var behaviorKeywords = botBehavior.split(/[\s,;.!?]+/).filter(function(word) {
                return word.length > 3; // Only meaningful keywords
            });

            behaviorKeywords.forEach(function(keyword) {
                if (conversationTopics.indexOf(keyword) !== -1) {
                    confidenceScore += 1;
                }
            });
        }

        // Natural language hints for relevance
        var relevanceHints = [
            'question', 'ask', 'help', 'can you', 'should i', 'what is',
            'how to', 'explain', 'advice', 'suggest', 'recommend', 'anyone', 'anyone know'
        ];

        relevanceHints.forEach(function(hint) {
            if (messageText.indexOf(hint) !== -1) {
                confidenceScore += 0.5;
            }
        });

        // Check if there's already a good answer in recent context
        // If previous message is long (>80 chars) it's probably a full answer
        if (Array.isArray(recentMessages) && recentMessages.length > 0) {
            var previousMessages = recentMessages.slice(-3); // Check last 3 messages
            var hasGoodAnswer = previousMessages.some(function(msg) {
                var msgText = (msg.message || '');
                // If there's a message longer than 80 chars, assume it's an answer
                return msgText.length > 80;
            });

            if (hasGoodAnswer) {
                confidenceScore *= 0.4; // Significantly reduce confidence if answer exists
            }
        }

        // Penalize very short messages
        if (messageText.split(/\s+/).length < 2) {
            confidenceScore *= 0.3;
        }

        // Return raw score (not boolean)
        // Will be used to determine probability of response
        return Promise.resolve(Math.max(0, confidenceScore));
    }

    function shouldIgnoreMessage(message) {
        if (!message || !message.message) {
            return true;
        }
        if (isBotAddress(message.from)) {
            return true;
        }
        return false;
    }

    function handleIncomingMessage(message) {
        if (shouldIgnoreMessage(message)) {
            return;
        }
        var currentBots = refreshBots();

        // Get recent messages for context analysis
        var getRecentMessages = typeof callbacks.getRecentMessages === 'function'
            ? callbacks.getRecentMessages(5)
            : [];

        // First pass: Handle bots that explicitly target this message (mentions)
        currentBots.forEach(function(bot) {
            if (pausedBots[bot.id]) {
                return;
            }
            if (!isRentActive(bot)) {
                return;
            }
            // Don't respond to own messages
            if (message.from === 'bot:' + bot.id || (message.bot && message.bot.id === bot.id)) {
                return;
            }
            if (!messageTargetsBot(bot, message)) {
                return;
            }
            if (lastReplyByBot[bot.id] === message.id) {
                return;
            }

            scheduleBotRequest(bot, message);
        });

        // Second pass: Handle bots that can spontaneously join if relevant
        // Only allow one bot to join per message (max)
        if (!messagesWithJoinedBot[message.id]) {
            var botsCanJoin = currentBots.filter(function(bot) {
                // Bot must have 'join' response mode and not be paused
                // and not have already responded to this message
                // and message must not be from this bot
                return bot.responseMode === 'join' && !pausedBots[bot.id] && isRentActive(bot) && lastReplyByBot[bot.id] !== message.id && message.from !== 'bot:' + bot.id && !(message.bot && message.bot.id === bot.id) && !isSmartCooldownActive(bot.id);
            });

            if (botsCanJoin.length > 0) {
                // Shuffle array to give each bot a random chance
                var shuffled = botsCanJoin.sort(function() {
                    return Math.random() - 0.5;
                });

                // Try first bot in shuffled list
                var botToTry = shuffled[0];

                analyzeRelevance(botToTry, message, getRecentMessages)
                    .then(function(confidenceScore) {
                        // Check again if another bot joined in the meantime
                        if (confidenceScore > 0 && !messagesWithJoinedBot[message.id]) {
                            // Determine response probability based on confidence score
                            var responseProbability;
                            if (confidenceScore < 0.5) {
                                responseProbability = 0; // Too low confidence
                            } else if (confidenceScore < 0.8) {
                                responseProbability = 0.2; // Low confidence: 20% chance
                            } else if (confidenceScore < 1.5) {
                                responseProbability = 0.6; // Medium confidence: 60% chance
                            } else {
                                responseProbability = 1.0; // High confidence: always respond
                            }

                            // Roll the dice
                            if (Math.random() < responseProbability) {
                                messagesWithJoinedBot[message.id] = botToTry.id;
                                lastSmartReplyAtByBot[botToTry.id] = Date.now();
                                scheduleBotRequest(botToTry, message);

                                // Clear after timeout to allow join attempts on similar messages later
                                setTimeout(function() {
                                    delete messagesWithJoinedBot[message.id];
                                }, JOIN_TIMEOUT);
                            }
                        }
                    })
                    .catch(function() {
                        // Silently fail, no spam
                    });
            }
        }
    }

    function scheduleBotRequest(bot, message) {
        if (lastReplyByBot[bot.id] === message.id) {
            return;
        }
        lastReplyByBot[bot.id] = message.id;
        if (typeof callbacks.requestReply !== 'function') {
            return;
        }

        var delay = bot.responseDelay || 5;
        var replyFn = function() {
            callbacks.requestReply(bot, message)
                .then(function(reply) {
                    if (!reply) return;
                    callbacks.onBotReply(bot, reply, message);
                })
                .catch(function(error) {
                    console.warn('Bot reply failed:', error);
                });
        };

        if (delay > 0) {
            setTimeout(replyFn, delay * 1000);
        } else {
            replyFn();
        }
    }

    function init(options) {
        callbacks = options || callbacks;
        cacheElements();
        bindEvents();
        refreshBots();
        pausedBots = readPausedBots();  // Load paused state from localStorage
        updateAvatarPreview();
        renderBotList();
    }

    return {
        init: init,
        open: open,
        close: close,
        getBots: getBots,
        isBotAddress: isBotAddress,
        handleIncomingMessage: handleIncomingMessage
    };
})();

