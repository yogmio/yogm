/**
 * MESHROOM - Main Application Controller
 * Orchestrates all modules and handles UI interactions
 */

var App = (function() {
    'use strict';

    // Configuration - Update these for your deployment
    var CONFIG = {
        BACKEND_URL: (typeof window !== 'undefined' && window.BACKEND_URL)
            ? window.BACKEND_URL
            : 'https://yogm.onrender.com',
        SIGNALING_URL: (typeof window !== 'undefined' && window.SIGNALING_URL)
            ? window.SIGNALING_URL
            : 'wss://yogm.onrender.com'
    };

    // DOM Elements
    var elements = {};

    // State
    var currentView = 'chat';
    var receivingFiles = {};
    var fileMessages = {};
    var isDisconnecting = false;
    var isFirstLogin = false;
    var isAppInitialized = false;
    var appInitPromise = null;
    var selectedNFTAvatar = null;
    var sessionAddress = null;
    var CHAT_HISTORY_KEY = 'ark_chat_history';
    var CHAT_HISTORY_LIMIT = 200;
    var chatHistory = [];
    var chatHistoryIndex = {};
    var FILE_HISTORY_KEY = 'ark_file_history';
    var FILE_HISTORY_LIMIT = 100;
    var FILE_DATA_URL_MAX_BYTES = 2 * 1024 * 1024;
    var fileHistory = [];
    var fileHistoryIndex = {};
    var STORAGE_KEYS = {
        address: 'ark_session_address',
        nickname: 'ark_user_nickname',
        statusIcon: 'ark_user_status_icon',
        chainType: 'ark_chain_type',
        network: 'ark_network',
        avatar: 'ark_user_avatar',
        language: 'ark_user_language',
        style: 'ark_user_style',
        styleTemperature: 'ark_style_temperature',
        aiEnabled: 'ark_ai_enabled',
        solanaWallet: 'ark_solana_wallet',
        theme: 'ark_app_theme',
        termsAccepted: 'ark_terms_accepted',
        mutedUsers: 'ark_muted_users'
    };
    var currentQuotedMessage = null;
    var lastPeersUpdateSync = 0; // Debounce peersUpdated sync to avoid spam
    var allTokens = []; // Store all tokens for filtering
    var currentSearchQuery = ''; // Current search query
    var tokenImageMetadataCache = {};
    var solanaNameCache = {}; // address -> sns name or null
    var headerAddressRequestSeq = 0;
    var selectedEvmNetworkKey = null;
    var tokenRoomCounts = {}; // Token address (lowercase) -> online count
    var gifSearchTimer = null;
    var gifSearchRequestId = 0;
    var remoteBots = {};
    var currentModalPeerAddress = null; // Store the address of the peer in the modal
    var profileNftOptions = [];
    var pendingReactions = {};
    var translationApiDisabled = false;
    var translationApiDisableReason = '';
    var TRANSLATION_TARGET_MODE_KEY = 'ark_translate_target_mode';
    var translationTargetMode = 'auto';
    var presenceSyncTimer = null;
    var STATUS_ICON_OPTIONS = [
        'alien', 'code', 'coffee', 'football', 'game', 'geenie', 'ghost',
        'headphones', 'icq', 'love', 'magic', 'moon', 'pizza', 'sun'
    ];
    var REACTION_PRESET = ['👍', '❤️', '😂', '😮', '🎉', '🔥'];
    var extraEmojis = [
        '😀','😁','😄','😅','🤣','😊','😍','😘','😎','🤔','🙌','👏',
        '💪','🙏','👀','🤝','🤗','🤩','🥳','😴','🤯','😭','😡','🤬',
        '😱','😬','😇','🤓','🫡','👑','💯','✅','❌','⚡','🌟','✨',
        '💥','🎯','🚀','🧠','🛠️','💡','🎨','📌','📣','📈','📉','📎',
        '🧩','🎵','🎮','🏆','🥇','⚽','🏀','🍕','☕','🍺','🍿','🎂',
        '🌈','🌙','☀️','🌊','🌴','🌸','🐱','🐶','🦊','🐼','🦄','🐙',
        '🔥','💚','🖤','💙','💜','🤍','💛','🧡','💔','❤️‍🔥','❤️‍🩹','💫',
        '👋','👌','✌️','🤘','🫶','🤞','🫠','😶‍🌫️','😵‍💫','🤖','👻','🪄',
        '🎉','🥂','🎁'
    ];
    var LANGUAGE_ALIASES = {
        'English': 'English',
        'Chinese': 'Chinese',
        '中文': 'Chinese',
        'дё­ж–‡': 'Chinese',
        'Spanish': 'Spanish',
        'Español': 'Spanish',
        'EspaГ±ol': 'Spanish',
        'Hindi': 'Hindi',
        'हिन्दी': 'Hindi',
        'а¤№а¤їа¤ЁаҐЌа¤¦аҐЂ': 'Hindi',
        'Arabic': 'Arabic',
        'العربية': 'Arabic',
        'Ш§Щ„Ш№Ш±ШЁЩЉШ©': 'Arabic',
        'Portuguese': 'Portuguese',
        'Português': 'Portuguese',
        'PortuguГЄs': 'Portuguese',
        'Russian': 'Russian',
        'Русский': 'Russian',
        'Р СѓСЃСЃРєРёР№': 'Russian',
        'Japanese': 'Japanese',
        '日本語': 'Japanese',
        'ж—Ґжњ¬иЄћ': 'Japanese',
        'French': 'French',
        'Français': 'French',
        'FranГ§ais': 'French',
        'German': 'German',
        'Deutsch': 'German'
    };
    
    var DEBUG_LOGS_ENABLED = false;
    try {
        DEBUG_LOGS_ENABLED = localStorage.getItem('ark_debug_logs') === '1';
    } catch (e) {}

    function debugLog() {
        if (!DEBUG_LOGS_ENABLED) return;
        console.log.apply(console, arguments);
    }
    var LANGUAGE_LEGACY_TARGETS = {
        Chinese: 'дё­ж–‡',
        Spanish: 'EspaГ±ol',
        Hindi: 'а¤№а¤їа¤ЁаҐЌа¤¦аҐЂ',
        Arabic: 'Ш§Щ„Ш№Ш±ШЁЩЉШ©',
        Portuguese: 'PortuguГЄs',
        Russian: 'Р СѓСЃСЃРєРёР№',
        Japanese: 'ж—Ґжњ¬иЄћ',
        French: 'FranГ§ais'
    };

    try {
        var storedTranslationTargetMode = localStorage.getItem(TRANSLATION_TARGET_MODE_KEY);
        if (storedTranslationTargetMode === 'legacy' || storedTranslationTargetMode === 'canonical') {
            translationTargetMode = storedTranslationTargetMode;
        }
    } catch (e) {}

    function setTranslationTargetMode(mode) {
        if (mode !== 'legacy' && mode !== 'canonical' && mode !== 'auto') return;
        translationTargetMode = mode;
        try {
            if (mode === 'auto') {
                localStorage.removeItem(TRANSLATION_TARGET_MODE_KEY);
            } else {
                localStorage.setItem(TRANSLATION_TARGET_MODE_KEY, mode);
            }
        } catch (e) {}
    }

    function normalizeLanguageName(language) {
        if (!language) return 'English';
        var raw = String(language).trim();
        if (!raw) return 'English';

        if (LANGUAGE_ALIASES[raw]) {
            return LANGUAGE_ALIASES[raw];
        }

        var lowerRaw = raw.toLowerCase();
        if (lowerRaw === 'english') return 'English';
        if (lowerRaw === 'chinese') return 'Chinese';
        if (lowerRaw === 'spanish') return 'Spanish';
        if (lowerRaw === 'hindi') return 'Hindi';
        if (lowerRaw === 'arabic') return 'Arabic';
        if (lowerRaw === 'portuguese') return 'Portuguese';
        if (lowerRaw === 'russian') return 'Russian';
        if (lowerRaw === 'japanese') return 'Japanese';
        if (lowerRaw === 'french') return 'French';
        if (lowerRaw === 'german') return 'German';

        return 'English';
    }
    

    function getRoomStorageKey(baseKey) {
        var selectedToken = WebRTCManager.getSelectedToken ? WebRTCManager.getSelectedToken() : AuthManager.getSelectedToken();
        if (!selectedToken || !selectedToken.address) {
            return baseKey + ':global';
        }

        var chainType = getActiveChainType();
        var network = AuthManager.getNetwork ? AuthManager.getNetwork() : '';
        var address = selectedToken.address;
        if (chainType !== 'solana') {
            address = address.toLowerCase();
        }

        return baseKey + ':' + chainType + ':' + network + ':' + address;
    }

    function clearLegacyHistoryIfNeeded() {
        var legacyKey = 'ark_history_migrated';
        try {
            if (localStorage.getItem(legacyKey)) {
                return;
            }
            localStorage.removeItem(CHAT_HISTORY_KEY);
            localStorage.removeItem(FILE_HISTORY_KEY);
            localStorage.setItem(legacyKey, '1');
        } catch (e) {}
    }

    function loadRoomHistory() {
        clearLegacyHistoryIfNeeded();
        clearMessages();
        loadChatHistory();
        loadFileHistory();
        renderCombinedHistory();
    }

    /**
     * Get muted users list
     */
    function getMutedUsers() {
        try {
            var muted = localStorage.getItem(STORAGE_KEYS.mutedUsers);
            return muted ? JSON.parse(muted) : [];
        } catch (e) {
            console.error('Error reading muted users:', e);
            return [];
        }
    }

    /**
     * Check if a user is muted
     */
    function isUserMuted(address) {
        var mutedUsers = getMutedUsers();
        // Normalize address for comparison (lowercase for EVM addresses)
        var normalizedAddress = address ? address.toLowerCase ? address.toLowerCase() : address : '';
        return mutedUsers.some(function(muteAddr) {
            var normalizedMute = muteAddr ? muteAddr.toLowerCase ? muteAddr.toLowerCase() : muteAddr : '';
            return normalizedMute === normalizedAddress;
        });
    }

    /**
     * Toggle mute for a user
     */
    function toggleUserMute(address) {
        if (!address) return false;

        try {
            var mutedUsers = getMutedUsers();
            var normalizedAddress = address.toLowerCase ? address.toLowerCase() : address;
            var index = mutedUsers.findIndex(function(muteAddr) {
                var normalizedMute = muteAddr ? muteAddr.toLowerCase ? muteAddr.toLowerCase() : muteAddr : '';
                return normalizedMute === normalizedAddress;
            });

            if (index > -1) {
                // User is muted, unmute them
                mutedUsers.splice(index, 1);
            } else {
                // User is not muted, mute them
                mutedUsers.push(address);
            }

            localStorage.setItem(STORAGE_KEYS.mutedUsers, JSON.stringify(mutedUsers));
            return index === -1; // Return true if muted, false if unmuted
        } catch (e) {
            console.error('Error toggling user mute:', e);
            return false;
        }
    }

    /**
     * Initialize the application
     */
    function initialize() {
        cacheElements();
        setupEventListeners();
        setupEvmNetworkDropdown();
        initializeTermsCheckbox();
        setupModuleListeners();
        initBotBuilderApp();
        initInviteAgentApp();

        // Set API base URL
        AuthManager.setApiBaseUrl(CONFIG.BACKEND_URL);

        // Check for stored configuration
        loadConfig();
        fetchIceServers();
        applyStoredTheme();
        loadRoomHistory();
        attemptAutoLogin();
    }

    /**
     * Cache DOM elements
     */
    function cacheElements() {
        elements = {
            // Screens
            loginScreen: document.getElementById('login-screen'),
            mainApp: document.getElementById('main-app'),

            // Login
            loginStatus: document.getElementById('login-status'),
            loginMethods: document.getElementById('login-methods'),
            tokenSelectionStatus: document.getElementById('token-selection-status'),
            loginEvmBtn: document.getElementById('login-evm-btn'),
            loginSolBtn: document.getElementById('login-sol-btn'),
            loginBackBtn: document.getElementById('login-back-btn'),
            noTokensBackBtn: document.getElementById('no-tokens-back-btn'),
            evmNetworkDropdown: document.getElementById('evm-network-dropdown'),
            evmNetworkList: document.getElementById('evm-network-list'),
            tokenBackBtn: document.getElementById('back-to-login-btn'),
            termsCheckbox: document.getElementById('terms-checkbox'),
            termsLink: document.getElementById('terms-link'),
            termsModal: document.getElementById('terms-modal'),
            closeTermsModal: document.getElementById('close-terms-modal'),

            // Header
            logoMain: document.querySelector('.ark-symbol'),
            logoSmall: document.querySelector('.ark-symbol-small'),
            mobilePeersToggle: document.getElementById('mobile-peers-toggle'),
            userAvatar: document.getElementById('user-avatar'),
            userAddress: document.getElementById('user-address'),
            roomLabel: document.getElementById('room-label'),
            peerCount: document.getElementById('peer-count'),
            disconnectBtn: document.getElementById('disconnect-btn'),
            connectionStatusTrigger: document.getElementById('connection-status-trigger'),
            connectionDot: document.getElementById('connection-dot'),
            connectionText: document.getElementById('connection-text'),
            statusIconMenu: document.getElementById('status-icon-menu'),

            // Sidebar
            sidebar: document.querySelector('.sidebar'),
            mobilePeersOverlay: document.getElementById('mobile-peers-overlay'),
            peersList: document.getElementById('peers-list'),

            // View Toggle
            toggleChat: document.getElementById('toggle-chat'),
            toggleCanvas: document.getElementById('toggle-canvas'),
            toggleSplit: document.getElementById('toggle-split'),

            // Chat
            chatPanel: document.getElementById('chat-panel'),
            messagesContainer: document.getElementById('messages-container'),
            messageInput: document.getElementById('message-input'),
            sendBtn: document.getElementById('send-message-btn'),
            attachFileBtn: document.getElementById('attach-file-btn'),
            gifPickerBtn: document.getElementById('gif-picker-btn'),
            fileInput: document.getElementById('file-input'),
            quotePreview: document.getElementById('quote-preview'),
            closeQuoteBtn: document.getElementById('close-quote-btn'),
            gifModal: document.getElementById('gif-modal'),
            closeGifModal: document.getElementById('close-gif-modal'),
            gifSearchInput: document.getElementById('gif-search-input'),
            gifSearchClear: document.getElementById('gif-search-clear'),
            gifResults: document.getElementById('gif-results'),
            gifEmpty: document.getElementById('gif-empty'),

            // Canvas
            canvasPanel: document.getElementById('canvas-panel'),
            colorPicker: document.getElementById('color-picker'),
            strokeWidth: document.getElementById('stroke-width'),
            undoBtn: document.getElementById('undo-btn'),
            redoBtn: document.getElementById('redo-btn'),
            zoomInBtn: document.getElementById('zoom-in-btn'),
            zoomOutBtn: document.getElementById('zoom-out-btn'),
            clearCanvasBtn: document.getElementById('clear-canvas-btn'),
            canvasImageInput: document.getElementById('canvas-image-input'),

            // File Modal
            fileModal: document.getElementById('file-modal'),
            closeFileModal: document.getElementById('close-file-modal'),
            fileTransferInfo: document.getElementById('file-transfer-info'),
            fileProgress: document.getElementById('file-progress'),
            fileStatus: document.getElementById('file-status'),
            imageViewerModal: document.getElementById('image-viewer-modal'),
            closeImageViewerModal: document.getElementById('close-image-viewer-modal'),
            imageViewerImage: document.getElementById('image-viewer-image'),

            // Profile Modal
            profileModal: document.getElementById('profile-modal'),
            closeProfileModal: document.getElementById('close-profile-modal'),
            profileAvatarPreview: document.getElementById('profile-avatar-preview'),
            uploadAvatarBtn: document.getElementById('upload-avatar-btn'),
            avatarFileInput: document.getElementById('avatar-file-input'),
            clearAvatarBtn: document.getElementById('clear-avatar-btn'),
            useNftAvatarBtn: document.getElementById('use-nft-avatar-btn'),
            profileNickname: document.getElementById('profile-nickname'),
            profileLanguage: document.getElementById('profile-language'),
            profileStyle: document.getElementById('profile-style'),
            profileAiEnabled: document.getElementById('profile-ai-enabled'),
            aiLanguageField: document.getElementById('ai-language-field'),
            aiStyleField: document.getElementById('ai-style-field'),
            aiTemperatureField: document.getElementById('ai-temperature-field'),
            temperatureToggleButtons: document.querySelectorAll('.temperature-toggle-btn'),
            themeToggleButtons: document.querySelectorAll('.theme-toggle-btn'),
            saveProfileBtn: document.getElementById('save-profile-btn'),

            // Peer Modal
            peerModal: document.getElementById('peer-modal'),
            closePeerModal: document.getElementById('close-peer-modal'),
            peerModalTitle: document.getElementById('peer-modal-title'),
            peerModalAvatar: document.getElementById('peer-modal-avatar'),
            peerModalName: document.getElementById('peer-modal-name'),
            peerModalAddressLabel: document.getElementById('peer-modal-address-label'),
            peerModalAddress: document.getElementById('peer-modal-address'),
            peerModalBalanceRow: document.getElementById('peer-modal-balance-row'),
            peerModalBalance: document.getElementById('peer-modal-balance'),
            peerModalMuteBtn: document.getElementById('peer-modal-mute-btn'),

            // BAS Apps Modal
            basAppsModal: document.getElementById('bas-apps-modal'),
            toggleBasApps: document.getElementById('toggle-bas-apps'),
            closeBasAppsModal: document.getElementById('close-bas-apps-modal'),

            // Manifesto Modal
            manifestoBtn: document.getElementById('manifesto-btn'),
            gitbookBtn: document.getElementById('gitbook-btn'),
            manifestoModal: document.getElementById('manifesto-modal'),
            gitbookModal: document.getElementById('gitbook-modal'),
            closeManifestoModal: document.getElementById('close-manifesto-modal'),
            closeGitbookModal: document.getElementById('close-gitbook-modal'),
            manifestoSlides: document.querySelector('#manifesto-modal .manifesto-slides'),
            gitbookSlides: document.getElementById('gitbook-slides'),
            gitbookToc: document.getElementById('gitbook-toc'),
            gitbookPosition: document.getElementById('gitbook-position'),
            manifestoPosition: document.getElementById('manifesto-position'),
            manifestoPrevBtn: document.getElementById('manifesto-prev-btn'),
            manifestoNextBtn: document.getElementById('manifesto-next-btn'),
            gitbookPrevBtn: document.getElementById('gitbook-prev-btn'),
            gitbookNextBtn: document.getElementById('gitbook-next-btn'),

            // Delete Messages Modal
            deleteAllMessagesBtn: document.getElementById('delete-all-messages-btn'),
            deleteMessagesModal: document.getElementById('delete-messages-modal'),
            closeDeleteMessagesModal: document.getElementById('close-delete-messages-modal'),
            deleteMessagesConfirmBtn: document.getElementById('delete-messages-confirm-btn'),
            deleteMessagesCancelBtn: document.getElementById('delete-messages-cancel-btn'),
            nftAvatarModal: document.getElementById('nft-avatar-modal'),
            closeNftAvatarModal: document.getElementById('close-nft-avatar-modal'),
            nftAvatarStatus: document.getElementById('nft-avatar-status'),
            nftAvatarList: document.getElementById('nft-avatar-list')
        };
    }

    function renderStatusIconMenu() {
        if (!elements.statusIconMenu) return;

        var activeIcon = getStoredStatusIcon();
        var html = '<div class="status-icon-menu-title">Status icon</div><div class="status-icon-grid">';
        html += '<button class="status-icon-option' + (!activeIcon ? ' is-active' : '') + '" data-status-icon="" type="button" title="Default">' +
            '<span class="status-icon-preview default-dot"></span></button>';

        STATUS_ICON_OPTIONS.forEach(function(iconName) {
            var isActive = activeIcon === iconName;
            html += '<button class="status-icon-option' + (isActive ? ' is-active' : '') + '" data-status-icon="' + iconName + '" type="button" title="' + iconName + '">' +
                '<span class="status-icon-preview" style="background-image:url(\'img/status/' + iconName + '.svg\');"></span>' +
                '</button>';
        });

        html += '</div>';
        elements.statusIconMenu.innerHTML = html;
    }

    function closeStatusIconMenu() {
        if (!elements.statusIconMenu || !elements.connectionStatusTrigger) return;
        elements.statusIconMenu.classList.remove('active');
        elements.statusIconMenu.setAttribute('aria-hidden', 'true');
        elements.connectionStatusTrigger.setAttribute('aria-expanded', 'false');
    }

    function toggleStatusIconMenu() {
        if (!elements.statusIconMenu || !elements.connectionStatusTrigger) return;
        var willOpen = !elements.statusIconMenu.classList.contains('active');
        if (willOpen) {
            renderStatusIconMenu();
            elements.statusIconMenu.classList.add('active');
            elements.statusIconMenu.setAttribute('aria-hidden', 'false');
            elements.connectionStatusTrigger.setAttribute('aria-expanded', 'true');
        } else {
            closeStatusIconMenu();
        }
    }

    function applyStatusIcon(iconName) {
        var normalizedIcon = normalizeStatusIconName(iconName);
        try {
            if (normalizedIcon) {
                localStorage.setItem(STORAGE_KEYS.statusIcon, normalizedIcon);
            } else {
                localStorage.removeItem(STORAGE_KEYS.statusIcon);
            }
        } catch (e) {}

        updateConnectionStatus(WebRTCManager.isConnected ? WebRTCManager.isConnected() : false);
        updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);

        if (typeof WebRTCManager.sendUserPreferences === 'function') {
            WebRTCManager.sendUserPreferences({
                language: getStoredLanguage(),
                aiEnabled: isAiEnabled(),
                statusIcon: normalizedIcon
            });
        }
        if (typeof WebRTCManager.sendPresence === 'function') {
            WebRTCManager.sendPresence(!document.hidden, normalizedIcon);
        }
        closeStatusIconMenu();
    }

    /**
     * Setup event listeners
     */
    function setupEventListeners() {
        // Login
        if (elements.loginEvmBtn) {
            elements.loginEvmBtn.addEventListener('click', function() {
                if (elements.loginEvmBtn.disabled) return;
                toggleEvmNetworkDropdown();
            });
        }
        if (elements.loginSolBtn) {
            elements.loginSolBtn.addEventListener('click', function() {
                startLoginFlow('solana');
            });
        }
        if (elements.loginBackBtn) {
            elements.loginBackBtn.addEventListener('click', hideLoginMethods);
        }
        if (elements.noTokensBackBtn) {
            elements.noTokensBackBtn.addEventListener('click', function() {
                goToLoginScreen();
            });
        }
        if (elements.tokenBackBtn) {
            elements.tokenBackBtn.addEventListener('click', function() {
                goToLoginScreen();
            });
        }

        document.addEventListener('click', function(event) {
            if (!elements.evmNetworkDropdown || !elements.loginEvmBtn) return;
            var wrapper = elements.loginEvmBtn.closest('.evm-login-wrapper');
            if (!wrapper || wrapper.contains(event.target)) return;
            closeEvmNetworkDropdown();
        });

        // Disconnect
        elements.disconnectBtn.addEventListener('click', handleDisconnect);

        // View Toggle
        elements.toggleChat.addEventListener('click', function() { setView('chat'); });
        elements.toggleCanvas.addEventListener('click', function() { setView('canvas'); });
        elements.toggleSplit.addEventListener('click', function() { setView('split'); });

        // Peers list
        elements.peersList.addEventListener('click', handlePeerClick);
        if (elements.mobilePeersToggle) {
            elements.mobilePeersToggle.addEventListener('click', function(e) {
                if (!isMobileViewport()) return;
                e.preventDefault();
                e.stopPropagation();
                toggleMobilePeersPanel();
            });
        }
        if (elements.mobilePeersOverlay) {
            elements.mobilePeersOverlay.addEventListener('click', closeMobilePeersPanel);
        }
        window.addEventListener('resize', function() {
            if (!isMobileViewport()) {
                closeMobilePeersPanel();
            }
        });

        // Chat
        elements.sendBtn.addEventListener('click', sendMessage);
        elements.messageInput.addEventListener('keydown', function(e) {
            var popup = document.getElementById('mention-popup');
            var isPopupVisible = popup && popup.style.display !== 'none';

            // Handle mention autocomplete navigation
            if (isPopupVisible) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (selectedMentionIndex < currentMentionMatches.length - 1) {
                        selectedMentionIndex++;
                        renderMentionList();
                    }
                    return;
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (selectedMentionIndex > 0) {
                        selectedMentionIndex--;
                        renderMentionList();
                    }
                    return;
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (selectedMentionIndex >= 0 && selectedMentionIndex < currentMentionMatches.length) {
                        insertMention(currentMentionMatches[selectedMentionIndex]);
                    }
                    return;
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closeMentionPopup();
                    return;
                }
            } else if (e.key === 'Escape') {
                // Close popup if pressed while typing
                closeMentionPopup();
                return;
            }

            // Handle normal message send
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });
        elements.messagesContainer.addEventListener('click', handleMessageDelete);
        elements.messagesContainer.addEventListener('click', handleReactionClick);
        elements.messagesContainer.addEventListener('click', handleImageFileOpen);
        elements.messagesContainer.addEventListener('mouseover', handleMessageOriginalHoverIn);
        elements.messagesContainer.addEventListener('mouseout', handleMessageOriginalHoverOut);

        // Auto-resize textarea
        elements.messageInput.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = Math.min(this.scrollHeight, 120) + 'px';
            handleMentionInput(this);
        });

        // Close quote button
        elements.closeQuoteBtn.addEventListener('click', clearQuote);

        // Message click for quoting (delegate to container)
        elements.messagesContainer.addEventListener('click', function(e) {
            var messageDiv = e.target.closest('.message');
            if (messageDiv &&
                !e.target.closest('.message-delete') &&
                !e.target.closest('.message-reaction-btn') &&
                !e.target.closest('.message-reaction-picker') &&
                !e.target.closest('.message-reaction-chip')) {
                var messageId = messageDiv.dataset.messageId;
                if (messageId) {
                    quoteMessage(messageId);
                }
            }
        });

        document.addEventListener('click', function(event) {
            if (event.target.closest('.message-reaction-picker') || event.target.closest('.message-reaction-btn')) {
                return;
            }
            closeAllReactionPickers();
        });

        // File attachment
        elements.attachFileBtn.addEventListener('click', function() {
            elements.fileInput.click();
        });

        elements.fileInput.addEventListener('change', handleFileSelect);

        if (elements.gifPickerBtn) {
            elements.gifPickerBtn.addEventListener('click', openGifModal);
        }
        if (elements.closeGifModal) {
            elements.closeGifModal.addEventListener('click', closeGifModal);
        }
        if (elements.gifModal) {
            elements.gifModal.addEventListener('click', function(e) {
                if (e.target === elements.gifModal) {
                    closeGifModal();
                }
            });
        }
        if (elements.gifSearchInput) {
            elements.gifSearchInput.addEventListener('input', handleGifSearchInput);
        }
        if (elements.gifSearchClear) {
            elements.gifSearchClear.addEventListener('click', function() {
                if (elements.gifSearchInput) {
                    elements.gifSearchInput.value = '';
                }
                updateGifSearchClear();
                fetchGifResults('');
            });
        }
        if (elements.gifResults) {
            elements.gifResults.addEventListener('click', handleGifResultClick);
        }

        // Canvas tools
        document.querySelectorAll('.tool-btn[data-tool]').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var tool = this.getAttribute('data-tool');
                setCanvasTool(tool);
            });
        });

        elements.colorPicker.addEventListener('input', function() {
            CanvasManager.setColor(this.value);
        });

        elements.strokeWidth.addEventListener('change', function() {
            CanvasManager.setStrokeWidth(this.value);
        });

        elements.undoBtn.addEventListener('click', function() {
            CanvasManager.undo();
        });

        elements.redoBtn.addEventListener('click', function() {
            CanvasManager.redo();
        });

        elements.zoomInBtn.addEventListener('click', function() {
            CanvasManager.zoomIn();
        });

        elements.zoomOutBtn.addEventListener('click', function() {
            CanvasManager.zoomOut();
        });

        elements.clearCanvasBtn.addEventListener('click', function() {
            if (confirm('Clear the reasoning board?')) {
                CanvasManager.clearCanvas();
            }
        });

        // Canvas image upload
        document.querySelector('.tool-btn[data-tool="image"]').addEventListener('click', function() {
            elements.canvasImageInput.click();
        });

        elements.canvasImageInput.addEventListener('change', handleCanvasImageSelect);

        // Profile Modal
        elements.userAvatar.addEventListener('click', openProfileModal);
        elements.closeProfileModal.addEventListener('click', closeProfileModal);
        elements.closePeerModal.addEventListener('click', closePeerModal);
        if (elements.closeImageViewerModal) {
            elements.closeImageViewerModal.addEventListener('click', closeImageViewerModal);
        }
        if (elements.imageViewerModal) {
            elements.imageViewerModal.addEventListener('click', function(e) {
                if (e.target && e.target.closest('#close-image-viewer-modal')) return;
                if (e.target && e.target.closest('#image-viewer-image')) return;
                closeImageViewerModal();
            });
        }

        // Delete Messages Modal
        if (elements.deleteAllMessagesBtn) {
            elements.deleteAllMessagesBtn.addEventListener('click', openDeleteMessagesModal);
        }
        if (elements.closeDeleteMessagesModal) {
            elements.closeDeleteMessagesModal.addEventListener('click', closeDeleteMessagesModal);
        }
        if (elements.deleteMessagesCancelBtn) {
            elements.deleteMessagesCancelBtn.addEventListener('click', closeDeleteMessagesModal);
        }
        if (elements.deleteMessagesConfirmBtn) {
            elements.deleteMessagesConfirmBtn.addEventListener('click', confirmDeleteAllMessages);
        }

        // Peer Modal Mute Button
        if (elements.peerModalMuteBtn) {
            elements.peerModalMuteBtn.addEventListener('click', function() {
                if (currentModalPeerAddress) {
                    var isMuted = toggleUserMute(currentModalPeerAddress);
                    if (isMuted) {
                        elements.peerModalMuteBtn.textContent = 'Unmute';
                        elements.peerModalMuteBtn.classList.add('muted');
                    } else {
                        elements.peerModalMuteBtn.textContent = 'Mute';
                        elements.peerModalMuteBtn.classList.remove('muted');
                    }
                    // Re-render messages to apply/remove muted user filtering
                    rerenderMessages();
                    // Refresh peers list to reflect mute state
                    updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
                }
            });
        }

        elements.uploadAvatarBtn.addEventListener('click', function() {
            elements.avatarFileInput.click();
        });
        elements.avatarFileInput.addEventListener('change', handleAvatarUpload);
        elements.clearAvatarBtn.addEventListener('click', clearSelectedAvatar);
        if (elements.useNftAvatarBtn) {
            elements.useNftAvatarBtn.addEventListener('click', openNftAvatarModal);
        }
        if (elements.closeNftAvatarModal) {
            elements.closeNftAvatarModal.addEventListener('click', closeNftAvatarModal);
        }
        if (elements.nftAvatarModal) {
            elements.nftAvatarModal.addEventListener('click', function(e) {
                if (e.target === elements.nftAvatarModal) {
                    closeNftAvatarModal();
                }
            });
        }
        if (elements.nftAvatarList) {
            elements.nftAvatarList.addEventListener('click', handleNftAvatarSelect);
        }
        elements.saveProfileBtn.addEventListener('click', saveProfile);

        // AI toggle listener
        elements.profileAiEnabled.addEventListener('change', function() {
            updateAiFieldsVisibility(this.checked);
        });

        elements.themeToggleButtons.forEach(function(button) {
            button.addEventListener('click', function() {
                var theme = this.getAttribute('data-theme');
                applyTheme(theme);
                saveThemePreference(theme);
                updateThemeToggleState(theme);
            });
        });

        elements.temperatureToggleButtons.forEach(function(button) {
            button.addEventListener('click', function() {
                var temperature = this.getAttribute('data-temperature');
                updateTemperatureToggleState(temperature);
            });
        });

        // Keyboard shortcuts
        document.addEventListener('keydown', handleKeyboardShortcuts);
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') {
                closeMobilePeersPanel();
            }
        });

        // Presence updates (active tab vs background)
        function broadcastPresence() {
            if (typeof WebRTCManager.sendPresence === 'function') {
                WebRTCManager.sendPresence(!document.hidden, getStoredStatusIcon());
            }
            updateConnectionStatus(WebRTCManager.isConnected ? WebRTCManager.isConnected() : false);
            updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
        }
        document.addEventListener('visibilitychange', broadcastPresence);
        window.addEventListener('focus', broadcastPresence);
        window.addEventListener('blur', broadcastPresence);

        if (!presenceSyncTimer) {
            presenceSyncTimer = setInterval(function() {
                broadcastPresence();
            }, 15000);
        }

        if (elements.connectionStatusTrigger) {
            elements.connectionStatusTrigger.addEventListener('click', function() {
                toggleStatusIconMenu();
            });
        }
        if (elements.statusIconMenu) {
            elements.statusIconMenu.addEventListener('click', function(e) {
                var option = e.target.closest('[data-status-icon]');
                if (!option) return;
                applyStatusIcon(option.getAttribute('data-status-icon') || '');
            });
        }
        document.addEventListener('click', function(event) {
            if (!elements.statusIconMenu || !elements.connectionStatusTrigger) return;
            if (event.target.closest('#connection-status-trigger') || event.target.closest('#status-icon-menu')) {
                return;
            }
            closeStatusIconMenu();
        });

        // BAS Apps Modal
        elements.toggleBasApps.addEventListener('click', openBasAppsModal);
        elements.closeBasAppsModal.addEventListener('click', closeBasAppsModal);

        // Terms Modal
        if (elements.termsLink) {
            elements.termsLink.addEventListener('click', function(e) {
                e.preventDefault();
                openTermsModal();
            });
        }
        if (elements.closeTermsModal) {
            elements.closeTermsModal.addEventListener('click', closeTermsModal);
        }
        if (elements.termsModal) {
            elements.termsModal.addEventListener('click', function(e) {
                if (e.target === elements.termsModal) {
                    closeTermsModal();
                }
            });
        }

        // Manifesto Modal
        if (elements.manifestoBtn) {
            elements.manifestoBtn.addEventListener('click', openManifestoModal);
        }
        if (elements.closeManifestoModal) {
            elements.closeManifestoModal.addEventListener('click', closeManifestoModal);
        }
        if (elements.manifestoModal) {
            elements.manifestoModal.addEventListener('click', function(e) {
                if (e.target === elements.manifestoModal) {
                    closeManifestoModal();
                }
            });

            // Touch swipe handling for mobile
            elements.manifestoModal.addEventListener('touchstart', function(e) {
                manifestoTouchStartX = e.changedTouches[0].screenX;
            }, false);

            elements.manifestoModal.addEventListener('touchend', function(e) {
                manifestoTouchEndX = e.changedTouches[0].screenX;
                handleManifestoSwipe();
            }, false);

            // Mouse wheel handling for desktop
            elements.manifestoModal.addEventListener('wheel', function(e) {
                if (!elements.manifestoSlides) return;
                var shouldNavigate = shouldHandleSlideWheelNavigation(
                    e,
                    elements.manifestoSlides,
                    currentManifestoSlide,
                    e.deltaY > 0,
                    '.manifesto-slide',
                    null
                );
                if (!shouldNavigate) return;
                e.preventDefault();

                if (e.deltaY > 0) {
                    nextManifestoSlide();
                } else {
                    prevManifestoSlide();
                }
            }, false);

            // Arrow button navigation
            if (elements.manifestoPrevBtn) {
                elements.manifestoPrevBtn.addEventListener('click', prevManifestoSlide);
            }
            if (elements.manifestoNextBtn) {
                elements.manifestoNextBtn.addEventListener('click', nextManifestoSlide);
            }

            window.addEventListener('resize', function() {
                if (!elements.manifestoModal.classList.contains('active')) return;

                clearTimeout(manifestoResizeDebounce);
                manifestoResizeDebounce = setTimeout(function() {
                    repaginateManifestoSlides();
                    updateManifestoSlidePosition();
                }, 120);
            });
        }

        // Gitbook Modal
        if (elements.gitbookBtn) {
            elements.gitbookBtn.addEventListener('click', openGitbookModal);
        }
        if (elements.closeGitbookModal) {
            elements.closeGitbookModal.addEventListener('click', closeGitbookModal);
        }
        if (elements.gitbookModal) {
            elements.gitbookModal.addEventListener('click', function(e) {
                if (e.target === elements.gitbookModal) {
                    closeGitbookModal();
                }
            });

            // For Gitbook: natural scrolling on touch (no swipe navigation)

            // For Gitbook: allow natural vertical scrolling (no mouse wheel navigation)
            // The slides container has overflow-y: auto so users can scroll naturally

            window.addEventListener('resize', function() {
                if (!elements.gitbookModal.classList.contains('active')) return;

                clearTimeout(gitbookResizeDebounce);
                gitbookResizeDebounce = setTimeout(function() {
                    renderGitbookSlides();
                    updateGitbookSlidePosition();
                }, 120);
            });
        }

        // Todo List tool
        document.querySelector('.tool-btn[data-tool="todolist"]').addEventListener('click', function() {
            setCanvasTool('todolist');
        });

        // Token Dropdown
        initializeTokenDropdown();
        renderStatusIconMenu();
    }

    /**
     * Setup module listeners
     */
    function setupModuleListeners() {
        // Wallet events
        WalletManager.addListener(handleWalletEvent);

        // Auth events
        AuthManager.addListener(handleAuthEvent);

        // WebRTC events
        WebRTCManager.addListener(handleRTCEvent);

        // Canvas events
        CanvasManager.addListener(handleCanvasEvent);
    }

    /**
     * Load configuration
     */
    function loadConfig() {
        if (typeof window !== 'undefined' && window.BACKEND_URL) {
            CONFIG.BACKEND_URL = window.BACKEND_URL;
            CONFIG.SIGNALING_URL = window.SIGNALING_URL || window.BACKEND_URL.replace('https', 'wss').replace('http', 'ws');
            AuthManager.setApiBaseUrl(CONFIG.BACKEND_URL);
        }

        // Check for URL parameters for backend config
        var params = new URLSearchParams(window.location.search);
        var backendUrl = params.get('backend');

        if (backendUrl) {
            CONFIG.BACKEND_URL = backendUrl;
            CONFIG.SIGNALING_URL = backendUrl.replace('https', 'wss').replace('http', 'ws');
            AuthManager.setApiBaseUrl(CONFIG.BACKEND_URL);
        }
    }

    function fetchIceServers() {
        if (!window.fetch || !WebRTCManager || typeof WebRTCManager.setIceServers !== 'function') {
            return;
        }
        var url = CONFIG.BACKEND_URL.replace(/\/$/, '') + '/api/ice-servers';
        fetch(url)
            .then(function(response) {
                if (!response.ok) {
                    throw new Error('Failed to load ICE servers');
                }
                return response.json();
            })
            .then(function(payload) {
                if (payload && Array.isArray(payload.iceServers) && payload.iceServers.length > 0) {
                    WebRTCManager.setIceServers(payload.iceServers);
                    debugLog('Loaded ICE servers (' + (payload.source || 'unknown') + ')');
                }
            })
            .catch(function(error) {
                console.warn('ICE servers not updated:', error.message || error);
            });
    }

    function applyStoredTheme() {
        var storedTheme = getStoredTheme();
        applyTheme(storedTheme);
    }

    function getStoredTheme() {
        return localStorage.getItem(STORAGE_KEYS.theme) || 'default';
    }

    function saveThemePreference(theme) {
        localStorage.setItem(STORAGE_KEYS.theme, theme);
    }

    function applyTheme(theme) {
        var normalizedTheme = theme || 'default';

        // Custom AI themes are handled by ThemeCreator — don't remove its class
        if (normalizedTheme.indexOf('custom:') === 0) {
            if (typeof ThemeCreator !== 'undefined' && ThemeCreator.restoreCustomThemeOnLoad) {
                ThemeCreator.restoreCustomThemeOnLoad();
            }
            return;
        }

        document.body.classList.remove('theme-windows', 'theme-fantasy', 'theme-console', 'theme-win96', 'theme-custom');
        if (normalizedTheme === 'windows') {
            document.body.classList.add('theme-windows');
        }
        if (normalizedTheme === 'fantasy') {
            document.body.classList.add('theme-fantasy');
        }
        if (normalizedTheme === 'console') {
            document.body.classList.add('theme-console');
        }
        if (normalizedTheme === 'win96') {
            document.body.classList.add('theme-win96');
        }
        updateThemeLogos(normalizedTheme);
    }

    function updateThemeLogos(theme) {
        var use8BitLogos = theme === 'win96' || theme === 'console' || theme === 'windows';
        if (elements.logoMain) {
            elements.logoMain.src = use8BitLogos ? '/img/logo_main_8bit.svg' : '/img/logo_main.svg';
        }
        if (elements.logoSmall) {
            elements.logoSmall.src = use8BitLogos ? '/img/logo_8bit.svg' : '/img/logo.svg';
        }
    }

    function updateThemeToggleState(theme) {
        elements.themeToggleButtons.forEach(function(button) {
            var isActive = button.getAttribute('data-theme') === theme;
            button.classList.toggle('is-active', isActive);
            button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    }

    function updateTemperatureToggleState(temperature) {
        elements.temperatureToggleButtons.forEach(function(button) {
            var isActive = button.getAttribute('data-temperature') === temperature;
            button.classList.toggle('is-active', isActive);
            button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    }

    function getSelectedTemperature() {
        var activeButton = document.querySelector('.temperature-toggle-btn.is-active');
        if (activeButton) {
            return activeButton.getAttribute('data-temperature');
        }
        return 'low';
    }

    /**
     * Handle "ENTER" button click
     */
    function showLoginMethods() {
        if (elements.loginMethods) {
            elements.loginMethods.style.display = 'flex';
        }
    }

    function hideLoginMethods() {
        if (elements.loginMethods) {
            elements.loginMethods.style.display = 'none';
        }
    }

    function disableLoginButtons(disabled) {
        if (elements.loginEvmBtn) elements.loginEvmBtn.disabled = disabled;
        if (elements.loginSolBtn) elements.loginSolBtn.disabled = disabled;
    }

    function showLoginButtons(show) {
        var networkSelection = document.querySelector('.network-selection');
        if (networkSelection) {
            networkSelection.style.display = show ? 'flex' : 'none';
        }
    }

    function startLoginFlow(chainType, options) {
        options = options || {};

        // Check if user has accepted terms
        if (!hasAcceptedTerms()) {
            setLoginStatus('Please accept the Terms of Use to continue', 'error');
            // Highlight the checkbox area briefly
            if (elements.termsCheckbox) {
                var termsAgreement = elements.termsCheckbox.closest('.terms-agreement');
                if (termsAgreement) {
                    termsAgreement.style.animation = 'none';
                    setTimeout(function() {
                        termsAgreement.style.animation = 'shake 0.5s';
                    }, 10);
                }
            }
            return;
        }

        hideLoginMethods();
        closeEvmNetworkDropdown();
        setLoginStatus('Connecting wallet...', 'pending');
        disableLoginButtons(true);

        if (chainType === 'solana') {
            var pickerPromise = (typeof WalletAdapter !== 'undefined' && WalletAdapter.pickSolanaWallet)
                ? WalletAdapter.pickSolanaWallet()
                : Promise.resolve(null);

            pickerPromise
                .then(function(selectedProvider) {
                    return SolanaWalletManager.connect(selectedProvider);
                })
                .then(function(result) {
                    // Store which Solana wallet was selected for session restore
                    var walletName = (typeof WalletAdapter !== 'undefined' && WalletAdapter.getLastSelectedName)
                        ? WalletAdapter.getLastSelectedName() : null;
                    if (walletName) {
                        try { localStorage.setItem(STORAGE_KEYS.solanaWallet, walletName); } catch (e) {}
                    }
                    AuthManager.setChainContext('solana', 'solana-mainnet');
                    setLoginStatus('Wallet connected. Signing in...', 'pending');
                    return AuthManager.authenticate(result.address, {
                        chainType: 'solana',
                        network: 'solana-mainnet',
                        signMessage: SolanaWalletManager.signMessage
                    });
                })
                .then(function(result) {
                    setLoginStatus('Authenticated! Discovering tokens...', 'success');
                    var storedNickname = localStorage.getItem(STORAGE_KEYS.nickname) || '';
                    storeSessionInfo(SolanaWalletManager.getAddress(), storedNickname, 'solana', 'solana-mainnet');
                    showTokenSelectionScreen(result.tokens, SolanaWalletManager.getAddress(), storedNickname);
                })
                .catch(function(error) {
                    if (error && error.message === 'Wallet selection cancelled') {
                        setLoginStatus('', '');
                        disableLoginButtons(false);
                        return;
                    }
                    console.error('Login error:', error);
                    setLoginStatus(error.message || 'Connection failed', 'error');
                    disableLoginButtons(false);
                });
            return;
        }

        var networkKey = options.network || getStoredEvmNetworkKey();
        if (!WalletManager.EVM_NETWORKS || !WalletManager.EVM_NETWORKS[networkKey]) {
            networkKey = 'eth-mainnet';
        }
        selectedEvmNetworkKey = networkKey;
        updateEvmNetworkSelection();
        WalletManager.connect(networkKey)
            .then(function(result) {
                AuthManager.setChainContext('evm', networkKey);
                setLoginStatus('Wallet connected. Signing in...', 'pending');
                return AuthManager.authenticate(result.address, {
                    chainType: 'evm',
                    network: networkKey,
                    signMessage: WalletManager.signMessage
                });
            })
            .then(function(result) {
                setLoginStatus('Authenticated! Discovering tokens...', 'success');
                var storedNickname = localStorage.getItem(STORAGE_KEYS.nickname) || '';
                storeSessionInfo(WalletManager.getAddress(), storedNickname, 'evm', networkKey);
                showTokenSelectionScreen(result.tokens, WalletManager.getAddress(), storedNickname);
            })
            .catch(function(error) {
                console.error('Login error:', error);
                setLoginStatus(error.message || 'Connection failed', 'error');
                disableLoginButtons(false);
            });
    }

    function setupEvmNetworkDropdown() {
        if (!elements.evmNetworkList || !WalletManager || !WalletManager.EVM_NETWORKS) return;
        selectedEvmNetworkKey = getStoredEvmNetworkKey();
        renderEvmNetworkList();
        updateEvmNetworkSelection();
    }

    function getStoredEvmNetworkKey() {
        try {
            var stored = localStorage.getItem(STORAGE_KEYS.network) || 'eth-mainnet';
            if (WalletManager.EVM_NETWORKS && WalletManager.EVM_NETWORKS[stored]) {
                return stored;
            }
        } catch (e) {}
        return 'eth-mainnet';
    }

    function getEvmNetworkKeys() {
        var keys = Object.keys(WalletManager.EVM_NETWORKS || {});
        var preferredOrder = [
            'eth-mainnet',
            'polygon-mainnet',
            'arb-mainnet',
            'opt-mainnet',
            'base-mainnet',
            'linea-mainnet',
            'soneium-mainnet'
        ];
        var ordered = preferredOrder.filter(function(key) {
            return keys.indexOf(key) > -1;
        });
        keys.forEach(function(key) {
            if (ordered.indexOf(key) === -1) {
                ordered.push(key);
            }
        });
        return ordered;
    }

    function renderEvmNetworkList() {
        elements.evmNetworkList.innerHTML = '';
        getEvmNetworkKeys().forEach(function(networkKey) {
            var config = WalletManager.EVM_NETWORKS[networkKey];
            if (!config) return;
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'evm-network-option';
            button.dataset.networkKey = networkKey;
            button.innerHTML = '<span>' + config.chainName + '</span><span class="network-badge">' + networkKey.replace('-mainnet', '') + '</span>';
            button.addEventListener('click', function() {
                selectedEvmNetworkKey = networkKey;
                updateEvmNetworkSelection();
                closeEvmNetworkDropdown();
                startLoginFlow('evm', { network: networkKey });
            });
            elements.evmNetworkList.appendChild(button);
        });
    }

    function updateEvmNetworkSelection() {
        if (!elements.evmNetworkList) return;
        Array.prototype.forEach.call(elements.evmNetworkList.querySelectorAll('.evm-network-option'), function(option) {
            var isActive = option.dataset.networkKey === selectedEvmNetworkKey;
            option.classList.toggle('is-active', isActive);
        });
    }

    function toggleEvmNetworkDropdown() {
        if (!elements.evmNetworkDropdown) return;
        if (elements.evmNetworkDropdown.classList.contains('is-open')) {
            closeEvmNetworkDropdown();
            return;
        }
        openEvmNetworkDropdown();
    }

    function openEvmNetworkDropdown() {
        if (!elements.evmNetworkDropdown) return;
        elements.evmNetworkDropdown.classList.add('is-open');
        elements.evmNetworkDropdown.setAttribute('aria-hidden', 'false');
    }

    function closeEvmNetworkDropdown() {
        if (!elements.evmNetworkDropdown) return;
        elements.evmNetworkDropdown.classList.remove('is-open');
        elements.evmNetworkDropdown.setAttribute('aria-hidden', 'true');
    }

    /**
     * Show token selection screen
     */
    function showTokenSelectionScreen(tokens, address, nickname) {
        var tokenSelectionScreen = document.getElementById('token-selection-screen');
        var tokensList = document.getElementById('tokens-list');
        var tokensContainer = document.getElementById('tokens-container');
        var noTokensMessage = document.getElementById('no-tokens-message');
        var discoveryError = document.getElementById('token-discovery-error');
        var tokenHeader = document.querySelector('.token-header');

        // Ensure stored theme is applied to token selection screen
        applyStoredTheme();

        // Hide login screen and main app using consistent methods
        elements.loginScreen.classList.remove('active');
        elements.mainApp.classList.remove('active');
        if (tokenSelectionScreen) {
            tokenSelectionScreen.classList.add('active');
        }

        // Also use style for visibility
        tokenSelectionScreen.style.display = 'flex';
        discoveryError.style.display = 'none';
        setTokenSelectionStatus('', '');

        if (!tokens || tokens.length === 0) {
            tokensContainer.style.display = 'none';
            noTokensMessage.style.display = 'block';
            if (tokenHeader) {
                tokenHeader.style.display = 'none';
            }

            // Update no tokens message with address and network info
            var chainType = localStorage.getItem('ark_chain_type') || 'evm';
            var network = localStorage.getItem('ark_network') || 'eth-mainnet';

            var noTokensAddressEl = document.getElementById('no-tokens-address');
            var noTokensNetworkEl = document.getElementById('no-tokens-network');

            if (noTokensAddressEl) {
                noTokensAddressEl.textContent = address;
            }

            if (noTokensNetworkEl) {
                var networkLabel = network;
                if (chainType === 'evm' && WalletManager && WalletManager.EVM_NETWORKS && WalletManager.EVM_NETWORKS[network]) {
                    networkLabel = WalletManager.EVM_NETWORKS[network].chainName || network;
                } else if (chainType === 'solana') {
                    networkLabel = 'Solana Mainnet';
                }
                noTokensNetworkEl.textContent = 'Network: ' + networkLabel;
            }

            if (elements.noTokensBackBtn) {
                elements.noTokensBackBtn.style.display = 'inline-flex';
            }
            return;
        }

        renderTokenList(tokens, tokensList, tokensContainer, noTokensMessage);

        tokensContainer.style.display = 'block';
        noTokensMessage.style.display = 'none';
        if (tokenHeader) {
            tokenHeader.style.display = 'block';
        }
        if (elements.noTokensBackBtn) {
            elements.noTokensBackBtn.style.display = 'none';
        }
        refreshTokenRoomCounts();

        // Add click handlers for token selection
        tokensList.onclick = function(e) {
            var tokenItem = e.target.closest('.token-item');
            if (tokenItem) {
                var tokenAddress = tokenItem.dataset.address;
                var selectedToken = tokens.find(function(t) {
                    return addressesEqual(t.address, tokenAddress);
                });

                if (selectedToken) {
                    debugLog('Selected token:', selectedToken);

                    // Set token in auth manager
                    AuthManager.selectToken(selectedToken.address);

                    // Set token in WebRTC manager
                    WebRTCManager.setSelectedToken(selectedToken);

                    // Save this room as last room for auto-reconnect
                    AuthManager.saveLastRoom(selectedToken);

                    // Hide token selection screen completely
                    tokenSelectionScreen.style.display = 'none';
                    if (tokenSelectionScreen.classList) {
                        tokenSelectionScreen.classList.remove('active');
                    }

                    updateRoomDetails(selectedToken);

                    debugLog('Initializing app after token selection...');
                    // Initialize app - this will show main screen when ready
                    initializeApp(address, nickname, true)
                        .catch(function(error) {
                            console.error('Failed to initialize app:', error);
                            // Show error and token selection again
                            tokenSelectionScreen.style.display = 'flex';
                            setTokenSelectionStatus(error && error.message ? error.message : 'Failed to initialize. Please select another token.', 'error');
                        });
                }
            }
        };

        // Refresh button
        document.getElementById('refresh-tokens-btn').onclick = function() {
            refreshTokenList(address, nickname);
        };

        // Search input handler
        var searchInput = document.getElementById('token-search');
        var clearSearchBtn = document.getElementById('clear-search-btn');

        if (searchInput) {
            searchInput.oninput = function(e) {
                currentSearchQuery = e.target.value;
                updateTokenListDisplay();

                // Show/hide clear button
                if (clearSearchBtn) {
                    if (searchInput.value.trim()) {
                        clearSearchBtn.style.display = 'flex';
                    } else {
                        clearSearchBtn.style.display = 'none';
                    }
                }
            };
            searchInput.value = '';
        }

        // Clear search button handler
        if (clearSearchBtn) {
            clearSearchBtn.onclick = function(e) {
                e.preventDefault();
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                    currentSearchQuery = '';
                    updateTokenListDisplay();
                    clearSearchBtn.style.display = 'none';
                }
            };
        }

        // Reset search query
        currentSearchQuery = '';
    }

    function formatTokenBalance(token) {
        var raw = token.formattedBalance || token.balance || '0';
        var numeric = parseFloat(raw);
        if (!Number.isFinite(numeric)) {
            return raw;
        }
        if (token.type && token.type !== 'erc20' && token.type !== 'spl') {
            return raw;
        }
        return numeric.toFixed(4);
    }

    function addressesEqual(a, b) {
        if (!a || !b) return false;
        return getAddressComparisonKey(a) === getAddressComparisonKey(b);
    }

    function getAddressComparisonKey(address) {
        if (!address) return '';
        if (getActiveChainType() === 'solana') {
            return address;
        }
        return address.toLowerCase();
    }

    function isAddressDerivedFallbackNickname(nickname, address) {
        var name = (nickname || '').trim();
        if (!name || !address) return false;

        if (address.indexOf('0x') === 0 && address.length >= 6) {
            return name === ('Ark-' + address.slice(2, 6));
        }
        if (address.length >= 4) {
            return name === ('Ark-' + address.slice(0, 4));
        }
        return false;
    }

    function getNicknameQualityScore(nickname, address) {
        var name = (nickname || '').trim();
        if (!name) return 0;
        if (name.toLowerCase() === 'unknown') return 0;
        if (address) {
            var shortAddress = WalletManager.formatAddressShort(address);
            if (name === shortAddress || name === address) return 1;
            if (isAddressDerivedFallbackNickname(name, address)) return 1;
        }
        return 2;
    }

    function dedupePeersByAddress(peers, myAddress) {
        var deduped = [];
        var byAddress = {};
        var myAddressKey = getAddressComparisonKey(myAddress);

        peers.forEach(function(peer) {
            if (!peer || !peer.address) return;

            var addressKey = getAddressComparisonKey(peer.address);
            if (!addressKey) return;
            if (myAddressKey && addressKey === myAddressKey) return;

            var existing = byAddress[addressKey];
            if (!existing) {
                byAddress[addressKey] = Object.assign({}, peer);
                deduped.push(byAddress[addressKey]);
                return;
            }

            if (peer.nickname) {
                var resolvedAddress = existing.address || peer.address;
                var existingScore = getNicknameQualityScore(existing.nickname, resolvedAddress);
                var candidateScore = getNicknameQualityScore(peer.nickname, resolvedAddress);
                if (!existing.nickname || existing.nickname === 'Unknown' || candidateScore > existingScore) {
                    existing.nickname = peer.nickname;
                }
            }
            if ((!existing.avatar || !existing.avatar.image) && peer.avatar && peer.avatar.image) {
                existing.avatar = peer.avatar;
            }
            if (!existing.statusIcon && peer.statusIcon) {
                existing.statusIcon = peer.statusIcon;
            }
            if (existing.active === false && peer.active !== false) {
                existing.active = peer.active;
            }
            if (existing.connected === false && peer.connected !== false) {
                existing.connected = peer.connected;
            }
        });

        return deduped;
    }

    function isBotAddress(address) {
        if (window.BotBuilderApp && typeof window.BotBuilderApp.isBotAddress === 'function') {
            return window.BotBuilderApp.isBotAddress(address);
        }
        return typeof address === 'string' && address.indexOf('bot:') === 0;
    }

    function resolvePeerAvatar(address) {
        if (!address || !WebRTCManager.getPeers) return null;
        var peers = WebRTCManager.getPeers();
        for (var i = 0; i < peers.length; i++) {
            if (addressesEqual(peers[i].address, address)) {
                return peers[i].avatar || null;
            }
        }
        return null;
    }

    function getTokenChainType(token) {
        if (AuthManager.getChainType() === 'solana') {
            return 'solana';
        }
        return 'evm';
    }

    function filterAndSearchTokens(tokens) {
        return tokens.filter(function(token) {
            if (token && token.isMainLobby) {
                return true;
            }

            // Apply search filter
            if (currentSearchQuery.trim()) {
                var query = currentSearchQuery.toLowerCase();
                var tokenSymbol = (token.symbol || '').toLowerCase();
                var tokenName = (token.name || '').toLowerCase();
                var tokenAddress = (token.address || '').toLowerCase();

                var matches = tokenSymbol.startsWith(query) ||
                             tokenName.toLowerCase().indexOf(query) !== -1 ||
                             tokenAddress.indexOf(query) !== -1;
                if (!matches) {
                    return false;
                }
            }

            return true;
        });
    }

    function sortTokensByChain(tokens) {
        // Sort by chain type first, then by balance
        return tokens.sort(function(a, b) {
            if (a && a.isMainLobby && !(b && b.isMainLobby)) {
                return -1;
            }
            if (b && b.isMainLobby && !(a && a.isMainLobby)) {
                return 1;
            }

            var chainA = getTokenChainType(a);
            var chainB = getTokenChainType(b);

            if (chainA !== chainB) {
                return chainA === 'evm' ? -1 : 1;
            }

            // Then sort by balance
            var balanceA = parseFloat(a.formattedBalance || a.balance || '0');
            var balanceB = parseFloat(b.formattedBalance || b.balance || '0');
            return balanceB - balanceA;
        });
    }

    function escapeHtml(value) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function shortenAddress(value, left, right) {
        var text = String(value || '');
        var leftLen = Number(left || 4);
        var rightLen = Number(right || 4);
        if (!text || text.length <= leftLen + rightLen + 3) {
            return text;
        }
        return text.slice(0, leftLen) + '...' + text.slice(-rightLen);
    }

    function buildTokenImageCandidates(imageUrl) {
        var source = String(imageUrl || '').trim();
        if (!source) return [];

        var candidates = [];
        var seen = {};
        function add(url) {
            var normalized = String(url || '').trim();
            if (!normalized || seen[normalized]) return;
            seen[normalized] = true;
            candidates.push(normalized);
        }

        add(source);

        var ipfsPath = '';
        if (source.indexOf('ipfs://') === 0) {
            ipfsPath = source.slice(7).replace(/^\/+/, '');
        } else {
            var ipfsMarker = '/ipfs/';
            var markerIndex = source.indexOf(ipfsMarker);
            if (markerIndex !== -1) {
                ipfsPath = source.slice(markerIndex + ipfsMarker.length).replace(/^\/+/, '');
            }
        }

        if (ipfsPath) {
            add('https://ipfs.io/ipfs/' + ipfsPath);
            add('https://dweb.link/ipfs/' + ipfsPath);
            add('https://cloudflare-ipfs.com/ipfs/' + ipfsPath);
            add('https://gateway.pinata.cloud/ipfs/' + ipfsPath);
        }

        // Final fallback: same candidates through backend image proxy
        var directCandidates = candidates.slice();
        var backendBase = (CONFIG && CONFIG.BACKEND_URL ? String(CONFIG.BACKEND_URL) : '').replace(/\/$/, '');
        if (backendBase) {
            for (var i = 0; i < directCandidates.length; i++) {
                var proxied = backendBase + '/api/image-proxy?url=' + encodeURIComponent(directCandidates[i]);
                add(proxied);
            }
        }

        return candidates;
    }

    function extractImageFromMetadataPayload(payload) {
        if (!payload || typeof payload !== 'object') return '';

        if (payload.image) return String(payload.image);
        if (payload.image_url) return String(payload.image_url);
        if (payload.content && payload.content.links && payload.content.links.image) {
            return String(payload.content.links.image);
        }
        if (payload.content && payload.content.metadata && payload.content.metadata.image) {
            return String(payload.content.metadata.image);
        }
        if (payload.metadata && payload.metadata.image) {
            return String(payload.metadata.image);
        }

        var fileLists = [];
        if (payload.properties && Array.isArray(payload.properties.files)) {
            fileLists.push(payload.properties.files);
        }
        if (payload.metadata && payload.metadata.properties && Array.isArray(payload.metadata.properties.files)) {
            fileLists.push(payload.metadata.properties.files);
        }
        if (payload.content && payload.content.metadata && payload.content.metadata.properties && Array.isArray(payload.content.metadata.properties.files)) {
            fileLists.push(payload.content.metadata.properties.files);
        }

        for (var i = 0; i < fileLists.length; i++) {
            var files = fileLists[i];
            for (var j = 0; j < files.length; j++) {
                var file = files[j];
                if (!file || typeof file !== 'object') continue;
                var uri = file.uri || file.cdn_uri || file.url || file.href;
                if (uri) return String(uri);
            }
        }

        return '';
    }

    function resolveImageFromMetadataUrl(url) {
        var source = String(url || '').trim();
        if (!source) return Promise.resolve('');

        if (tokenImageMetadataCache[source] !== undefined) {
            return Promise.resolve(tokenImageMetadataCache[source]);
        }

        if (!window.fetch) {
            tokenImageMetadataCache[source] = '';
            return Promise.resolve('');
        }

        return fetch(source, { method: 'GET', credentials: 'omit' })
            .then(function(response) {
                if (!response || !response.ok) {
                    return null;
                }
                return response.json().catch(function() { return null; });
            })
            .then(function(payload) {
                var extracted = extractImageFromMetadataPayload(payload);
                tokenImageMetadataCache[source] = extracted || '';
                return tokenImageMetadataCache[source];
            })
            .catch(function() {
                tokenImageMetadataCache[source] = '';
                return '';
            });
    }

    function setTokenAvatarFallback(img) {
        if (!img || !img.parentElement) return;
        img.style.display = 'none';
        img.parentElement.classList.add('token-avatar-fallback');
        img.parentElement.classList.add('token-dropdown-avatar-fallback');
    }

    function applyAvatarFallbackCandidates(img, candidates) {
        var list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
        if (list.length === 0) return false;

        img.dataset.fb1 = list[1] || '';
        img.dataset.fb2 = list[2] || '';
        img.dataset.fb3 = list[3] || '';
        img.style.display = '';
        img.src = list[0];
        return true;
    }

    function handleTokenAvatarImageError(img) {
        if (!img) return;

        var nextFallback = img.dataset.fb1 || '';
        if (nextFallback) {
            img.src = nextFallback;
            img.dataset.fb1 = img.dataset.fb2 || '';
            img.dataset.fb2 = img.dataset.fb3 || '';
            img.dataset.fb3 = '';
            return;
        }

        if (img.dataset.metaTried === '1') {
            setTokenAvatarFallback(img);
            return;
        }

        img.dataset.metaTried = '1';
        resolveImageFromMetadataUrl(img.src).then(function(metadataImage) {
            var candidates = buildTokenImageCandidates(metadataImage);
            if (applyAvatarFallbackCandidates(img, candidates)) {
                return;
            }
            setTokenAvatarFallback(img);
        });
    }

    function wireTokenAvatarImages(rootElement) {
        if (!rootElement) return;
        var images = rootElement.querySelectorAll('img[data-token-avatar="1"]');
        for (var i = 0; i < images.length; i++) {
            images[i].onerror = function() {
                handleTokenAvatarImageError(this);
            };
        }
    }

    function buildTokenAvatarMarkup(token, className) {
        var image = token && token.image ? String(token.image) : '';
        var baseClass = className || 'token-avatar';
        var fallbackText = (token && (token.symbol || token.name) ? String(token.symbol || token.name).slice(0, 1) : 'T').toUpperCase();

        var imageCandidates = buildTokenImageCandidates(image);
        if (imageCandidates.length > 0) {
            var primary = imageCandidates[0] || '';
            var fb1 = imageCandidates[1] || '';
            var fb2 = imageCandidates[2] || '';
            var fb3 = imageCandidates[3] || '';
            return '<span class="' + baseClass + '">' +
                   '  <img src="' + escapeHtml(primary) + '" data-token-avatar="1" data-fb1="' + escapeHtml(fb1) + '" data-fb2="' + escapeHtml(fb2) + '" data-fb3="' + escapeHtml(fb3) + '" alt="" loading="lazy">' +
                   '</span>';
        }

        return '<span class="' + baseClass + ' ' + baseClass + '-fallback">' + escapeHtml(fallbackText) + '</span>';
    }

    function renderTokenList(tokens, tokensList, tokensContainer, noTokensMessage) {
        allTokens = tokens;
        updateTokenListDisplay();
    }

    function fetchTokenRoomCounts() {
        return new Promise(function(resolve) {
            if (typeof AuthManager === 'undefined' || !AuthManager.getApiBaseUrl || !AuthManager.getSessionToken) {
                resolve({});
                return;
            }

            var sessionToken = AuthManager.getSessionToken();
            if (!sessionToken) {
                resolve({});
                return;
            }

            var xhr = new XMLHttpRequest();
            xhr.open('GET', AuthManager.getApiBaseUrl() + '/api/room-counts', true);
            xhr.setRequestHeader('Authorization', 'Bearer ' + sessionToken);

            xhr.onreadystatechange = function() {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200) {
                        try {
                            var response = JSON.parse(xhr.responseText);
                            resolve(response && response.counts ? response.counts : {});
                        } catch (e) {
                            resolve({});
                        }
                    } else {
                        resolve({});
                    }
                }
            };

            xhr.onerror = function() {
                resolve({});
            };

            xhr.send();
        });
    }

    function refreshTokenRoomCounts() {
        return fetchTokenRoomCounts().then(function(counts) {
            tokenRoomCounts = counts || {};
            updateTokenListDisplay();
        });
    }

    function updateTokenListDisplay() {
        var tokensList = document.getElementById('tokens-list');
        var tokensContainer = document.getElementById('tokens-container');
        var noTokensMessage = document.getElementById('no-tokens-message');

        function normalizeTokenRoomKey(address) {
            if (!address) return '';
            return address.indexOf('0x') === 0 ? address.toLowerCase() : address;
        }

        var filteredTokens = filterAndSearchTokens(allTokens);
        var sortedTokens = sortTokensByChain(filteredTokens);

        if (sortedTokens.length === 0) {
            tokensList.innerHTML = '<div class="no-results-message">No tokens found</div>';
            tokensContainer.style.display = 'block';
            noTokensMessage.style.display = 'none';
            return;
        }

        tokensList.innerHTML = sortedTokens.map(function(token) {
            var tokenType = token.type ? token.type.toUpperCase() : 'TOKEN';
            var tokenName = token.name || 'Token';
            var networkLabel = token.networkName || token.network || '';
            var roomKey = normalizeTokenRoomKey(token.address || '');
            var onlineCount = tokenRoomCounts[roomKey] || 0;
            var onlineIndicator = '';
            if (onlineCount > 0) {
                onlineIndicator = '    <span class="token-online">' +
                                 '      <span class="token-online-dot"></span>' +
                                 '      <span class="token-online-count">' + onlineCount + '</span>' +
                                 '      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
                                 '        <path d="M12 12c2.76 0 5-2.24 5-5S14.76 2 12 2 7 4.24 7 7s2.24 5 5 5zm0 2c-3.86 0-7 3.14-7 7 0 .55.45 1 1 1h12c.55 0 1-.45 1-1 0-3.86-3.14-7-7-7z"></path>' +
                                 '      </svg>' +
                                 '    </span>';
            }

            if (token && token.isMainLobby) {
                return '<div class="token-item token-item-main-lobby" data-address="' + token.address + '">' +
                       '  <div class="token-main-title-row">' +
                       '    <img src="/img/chains/sol.svg" alt="Solana" class="token-main-chain-icon">' +
                       '    <span class="token-main-title">MAIN LOBBY</span>' +
                       (onlineIndicator ? onlineIndicator : '') +
                       '  </div>' +
                       '</div>';
            }

            var badgeClass = 'token-badge token-badge-' + (token.type ? token.type.toLowerCase() : 'token');
            return '<div class="token-item" data-address="' + token.address + '">' +
                   '  <div class="token-row-header">' +
                   buildTokenAvatarMarkup(token, 'token-avatar') +
                   '    <span class="' + badgeClass + '">' + tokenType + '</span>' +
                   '    <h3 class="token-name">' + escapeHtml(tokenName) + '</h3>' +
                   onlineIndicator +
                   '  </div>' +
                   '  <p class="token-address">' + escapeHtml(token.address) + '</p>' +
                   '</div>';
        }).join('');

        wireTokenAvatarImages(tokensList);

        tokensContainer.style.display = 'block';
        noTokensMessage.style.display = 'none';
    }

    function refreshTokenList(address, nickname) {
        var tokenSelectionScreen = document.getElementById('token-selection-screen');
        var tokensList = document.getElementById('tokens-list');
        var tokensContainer = document.getElementById('tokens-container');
        var noTokensMessage = document.getElementById('no-tokens-message');
        var discoveryError = document.getElementById('token-discovery-error');
        var tokenHeader = document.querySelector('.token-header');

        discoveryError.style.display = 'none';
        tokensContainer.style.display = 'none';
        noTokensMessage.style.display = 'none';
        if (elements.noTokensBackBtn) {
            elements.noTokensBackBtn.style.display = 'none';
        }

        AuthManager.discoverTokens(address)
            .then(function(tokens) {
                if (!tokens || tokens.length === 0) {
                    tokensContainer.style.display = 'none';
                    noTokensMessage.style.display = 'block';
                    if (tokenHeader) {
                        tokenHeader.style.display = 'none';
                    }

                    // Update no tokens message with address and network info
                    var chainType = localStorage.getItem('ark_chain_type') || 'evm';
                    var network = localStorage.getItem('ark_network') || 'eth-mainnet';

                    var noTokensAddressEl = document.getElementById('no-tokens-address');
                    var noTokensNetworkEl = document.getElementById('no-tokens-network');

                    if (noTokensAddressEl) {
                        noTokensAddressEl.textContent = address;
                    }

                    if (noTokensNetworkEl) {
                        var networkLabel = network;
                        if (chainType === 'evm' && WalletManager && WalletManager.EVM_NETWORKS && WalletManager.EVM_NETWORKS[network]) {
                            networkLabel = WalletManager.EVM_NETWORKS[network].chainName || network;
                        } else if (chainType === 'solana') {
                            networkLabel = 'Solana Mainnet';
                        }
                        noTokensNetworkEl.textContent = 'Network: ' + networkLabel;
                    }

                    if (elements.noTokensBackBtn) {
                        elements.noTokensBackBtn.style.display = 'inline-flex';
                    }
                    return;
                }

                showTokenSelectionScreen(tokens, address, nickname);
                tokenSelectionScreen.style.display = 'flex';
                refreshTokenRoomCounts();
            })
            .catch(function(error) {
                discoveryError.style.display = 'block';
                discoveryError.querySelector('#discovery-error-message').textContent = error.message || 'Token discovery failed';
            });
    }

    function isMobileViewport() {
        return window.matchMedia('(max-width: 768px)').matches;
    }

    function openMobilePeersPanel() {
        if (!isMobileViewport()) return;
        if (elements.sidebar) {
            elements.sidebar.classList.add('mobile-open');
        }
        if (elements.mobilePeersOverlay) {
            elements.mobilePeersOverlay.classList.add('active');
            elements.mobilePeersOverlay.setAttribute('aria-hidden', 'false');
        }
    }

    function closeMobilePeersPanel() {
        if (elements.sidebar) {
            elements.sidebar.classList.remove('mobile-open');
        }
        if (elements.mobilePeersOverlay) {
            elements.mobilePeersOverlay.classList.remove('active');
            elements.mobilePeersOverlay.setAttribute('aria-hidden', 'true');
        }
    }

    function toggleMobilePeersPanel() {
        if (!isMobileViewport()) return;
        if (elements.sidebar && elements.sidebar.classList.contains('mobile-open')) {
            closeMobilePeersPanel();
        } else {
            openMobilePeersPanel();
        }
    }

    function updateRoomDetails(selectedToken) {
        if (!elements.roomLabel || !elements.peerCount) return;

        if (!selectedToken) {
            elements.roomLabel.textContent = 'Main Room';
            elements.peerCount.textContent = '0 peers';
            return;
        }

        var label = selectedToken.symbol || selectedToken.name || 'Token Room';
        elements.roomLabel.textContent = label;
        elements.peerCount.textContent = selectedToken.address || '';

        // Update token dropdown display
        updateTokenDropdownDisplay();
    }

    /**
     * Initialize token dropdown with available tokens
     */
    function initializeTokenDropdown() {
        var dropdownToggle = document.getElementById('token-dropdown-toggle');
        var dropdownMenu = document.getElementById('token-dropdown-menu');

        if (!dropdownToggle || !dropdownMenu) return;

        // Toggle dropdown visibility
        dropdownToggle.addEventListener('click', function(e) {
            e.stopPropagation();
            toggleTokenDropdown();
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', function(e) {
            if (!e.target.closest('.token-dropdown-wrapper')) {
                closeTokenDropdown();
            }
        });

        // Update dropdown content
        updateTokenDropdownDisplay();
    }

    /**
     * Toggle token dropdown visibility
     */
    function toggleTokenDropdown() {
        var dropdownToggle = document.getElementById('token-dropdown-toggle');
        var dropdownMenu = document.getElementById('token-dropdown-menu');

        if (!dropdownToggle || !dropdownMenu) return;

        var isOpen = dropdownMenu.style.display !== 'none';

        if (isOpen) {
            closeTokenDropdown();
        } else {
            dropdownMenu.style.display = 'block';
            dropdownToggle.classList.add('active');
        }
    }

    /**
     * Close token dropdown
     */
    function closeTokenDropdown() {
        var dropdownToggle = document.getElementById('token-dropdown-toggle');
        var dropdownMenu = document.getElementById('token-dropdown-menu');

        if (dropdownMenu) {
            dropdownMenu.style.display = 'none';
        }
        if (dropdownToggle) {
            dropdownToggle.classList.remove('active');
        }
    }

    /**
     * Update token dropdown list with available tokens
     */
    function updateTokenDropdownDisplay() {
        var dropdownList = document.getElementById('token-dropdown-list');
        if (!dropdownList) return;

        var availableTokens = AuthManager.getAvailableTokens();
        var selectedToken = WebRTCManager.getSelectedToken ? WebRTCManager.getSelectedToken() : AuthManager.getSelectedToken();

        if (!availableTokens || availableTokens.length === 0) {
            dropdownList.innerHTML = '<div class="token-dropdown-item" style="padding: 12px; color: var(--text-muted);">No tokens available</div>';
            return;
        }

        dropdownList.innerHTML = availableTokens.map(function(token) {
            var isActive = selectedToken && addressesEqual(selectedToken.address, token.address);
            var activeClass = isActive ? 'active' : '';
            var tokenName = token && token.isMainLobby ? 'MAIN LOBBY' : (token.symbol || token.name || 'Token');
            var tokenAddress = token && token.isMainLobby ? 'Native SOL' : (token.address || '');
            var avatarMarkup = token && token.isMainLobby
                ? '<span class="token-dropdown-avatar token-dropdown-avatar-sol"><img src="/img/chains/sol.svg" alt="Solana" loading="lazy"></span>'
                : buildTokenAvatarMarkup(token, 'token-dropdown-avatar');

            return '<div class="token-dropdown-item ' + activeClass + '" data-address="' + token.address + '">' +
                   '  <div class="token-dropdown-item-top">' +
                   avatarMarkup +
                   '    <div class="token-dropdown-item-name">' + escapeHtml(tokenName) + '</div>' +
                   '  </div>' +
                   '  <div class="token-dropdown-item-address">' + escapeHtml(tokenAddress) + '</div>' +
                   '</div>';
        }).join('');

        wireTokenAvatarImages(dropdownList);

        // Add click handlers for each token
        var items = dropdownList.querySelectorAll('.token-dropdown-item');
        items.forEach(function(item) {
            item.addEventListener('click', function() {
                var address = this.dataset.address;
                selectTokenFromDropdown(address);
            });
        });
    }

    /**
     * Select token from dropdown
     */
    function selectTokenFromDropdown(tokenAddress) {
        var availableTokens = AuthManager.getAvailableTokens();
        var selectedToken = availableTokens.find(function(t) {
            return addressesEqual(t.address, tokenAddress);
        });

        if (!selectedToken) return;

        // Check if this is the same token we're already connected to
        var currentToken = WebRTCManager.getSelectedToken ? WebRTCManager.getSelectedToken() : AuthManager.getSelectedToken();
        if (currentToken && addressesEqual(currentToken.address, selectedToken.address)) {
            closeTokenDropdown();
            return; // Already on this token, no need to switch
        }

        // Close dropdown
        closeTokenDropdown();

        if (typeof CanvasSync !== 'undefined' && CanvasSync && typeof CanvasSync.cleanup === 'function') {
            try { CanvasSync.cleanup(); } catch (e) { console.error('CanvasSync cleanup error:', e); }
        }

        // Disconnect from current room
        WebRTCManager.disconnect();

        // Select token in auth manager
        AuthManager.selectToken(selectedToken.address);

        // Update WebRTC manager with new token
        WebRTCManager.setSelectedToken(selectedToken);

        // Save as last room
        AuthManager.saveLastRoom(selectedToken);

        // Update UI
        updateRoomDetails(selectedToken);

        // Reconnect to new token room
        var nickname = getStoredNickname ? getStoredNickname() : '';
        WebRTCManager.initialize(CONFIG.SIGNALING_URL, AuthManager.getSessionToken(), sessionAddress, nickname)
            .then(function() {
                debugLog('Successfully switched to token:', selectedToken.name);
                if (typeof CanvasSync !== 'undefined' && CanvasSync && typeof CanvasSync.initialize === 'function') {
                    try {
                        var addressForCanvas = sessionAddress || getCurrentAddress();
                        CanvasSync.initialize(addressForCanvas);
                    } catch (e) {
                        console.error('CanvasSync reinitialize error:', e);
                    }
                }
                // Reload room history for new token room
                loadRoomHistory();
                // Scroll to latest message in new room
                setTimeout(function() {
                    scrollMessagesToBottom();
                }, 100);
            })
            .catch(function(error) {
                console.error('Failed to switch token:', error);
                setLoginStatus('Failed to switch token. Please try again.', 'error');
            });
    }

    function formatAddressForDisplay(address) {
        if (!address) return '';
        if (getActiveChainType() === 'solana') {
            return SolanaWalletManager.formatAddress(address);
        }
        return WalletManager.formatAddress(address);
    }

    function resolveSolanaDisplayName(address) {
        return new Promise(function(resolve) {
            var walletAddress = String(address || '');
            if (!walletAddress) {
                resolve(null);
                return;
            }

            if (Object.prototype.hasOwnProperty.call(solanaNameCache, walletAddress)) {
                resolve(solanaNameCache[walletAddress]);
                return;
            }

            if (!window.fetch) {
                solanaNameCache[walletAddress] = null;
                resolve(null);
                return;
            }

            var backendBase = (CONFIG && CONFIG.BACKEND_URL ? String(CONFIG.BACKEND_URL) : '').replace(/\/$/, '');
            if (!backendBase) {
                solanaNameCache[walletAddress] = null;
                resolve(null);
                return;
            }

            fetch(backendBase + '/api/resolve-sns-name', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ address: walletAddress })
            })
                .then(function(response) {
                    if (!response.ok) return null;
                    return response.json();
                })
                .then(function(payload) {
                    var name = payload && typeof payload.name === 'string' ? payload.name.trim() : '';
                    var resolved = name || null;
                    solanaNameCache[walletAddress] = resolved;
                    resolve(resolved);
                })
                .catch(function() {
                    solanaNameCache[walletAddress] = null;
                    resolve(null);
                });
        });
    }

    function getSolanaNameFromWalletTokens() {
        if (!AuthManager || typeof AuthManager.getAvailableTokens !== 'function') {
            return null;
        }

        var tokens = AuthManager.getAvailableTokens();
        if (!Array.isArray(tokens) || tokens.length === 0) {
            return null;
        }

        for (var i = 0; i < tokens.length; i++) {
            var token = tokens[i] || {};
            var rawName = String(token.name || '').trim();
            var rawSymbol = String(token.symbol || '').trim();
            var lowerName = rawName.toLowerCase();
            var lowerSymbol = rawSymbol.toLowerCase();

            if (lowerName && lowerName.endsWith('.sol')) {
                return rawName;
            }
            if (lowerSymbol === '.sol' && rawName) {
                return rawName + '.sol';
            }
            if (lowerSymbol && lowerSymbol.endsWith('.sol') && rawSymbol.length > 4) {
                return rawSymbol;
            }
        }

        return null;
    }

    function updateHeaderAddressDisplay(address) {
        if (!elements.userAddress) return;

        elements.userAddress.textContent = formatAddressForDisplay(address);

        if (!address || getActiveChainType() !== 'solana') {
            return;
        }

        var tokenDerivedName = getSolanaNameFromWalletTokens();
        if (tokenDerivedName) {
            elements.userAddress.textContent = tokenDerivedName;
            return;
        }

        var requestSeq = ++headerAddressRequestSeq;
        resolveSolanaDisplayName(address)
            .then(function(name) {
                if (!name) return;
                if (requestSeq !== headerAddressRequestSeq) return;
                if (!elements.userAddress) return;
                if (getCurrentAddress() !== address) return;
                elements.userAddress.textContent = name;
            });
    }

    /**
     * Initialize app after successful auth
     */
    function initializeApp(address, nickname, showProfile) {
        if (appInitPromise) {
            return appInitPromise;
        }

        sessionAddress = address;

        // Update UI
        updateHeaderAddressDisplay(address);
        var selectedToken = WebRTCManager.getSelectedToken ? WebRTCManager.getSelectedToken() : AuthManager.getSelectedToken();
        if (selectedToken) {
            updateRoomDetails(selectedToken);
        }

        // Update avatar (NFT or gradient)
        updateHeaderAvatar();

        loadRoomHistory();

        // Initialize canvas before showing screen (with size fallback)
        CanvasManager.initialize('reasoning-canvas');

        // Connect to signaling server
        var effectiveNickname = getStoredNickname();
        if (!effectiveNickname && nickname) {
            effectiveNickname = nickname;
        }

        appInitPromise = WebRTCManager.initialize(CONFIG.SIGNALING_URL, AuthManager.getSessionToken(), address, effectiveNickname)
            .then(function() {
                // Initialize canvas sync
                CanvasSync.initialize(address);

                // Show main app (after WebRTC is ready)
                debugLog('About to show main screen...');
                setTokenSelectionStatus('', '');
                showScreen('main');

                // Also ensure main app is visible via display
                elements.mainApp.style.display = '';

                isAppInitialized = true;
                debugLog('Main screen shown, app initialized');

                // Initialize peers list with self
                updatePeersList([]);

                broadcastAvatarToPeers();

                // Ensure avatar and chat history sync happens after channels have time to open
                // This is especially important on reload when existing peers are present
                // Multiple attempts with increasing delays ensure delivery
                var syncAttempts = 0;
                var syncTimers = [];

                function attemptSyncWithRetry() {
                    var peers = WebRTCManager.getPeers ? WebRTCManager.getPeers() : [];
                    if (peers.length > 0) {
                        debugLog('Sync attempt ' + (syncAttempts + 1) + ': ' + peers.length + ' peers found - data will be sent via channelOpen');
                    }

                    syncAttempts++;
                    if (syncAttempts < 2) {
                        // Try one more time after 1 second if no peers found yet
                        var timer = setTimeout(attemptSyncWithRetry, 1000);
                        syncTimers.push(timer);
                    }
                }

                attemptSyncWithRetry();

                // Scroll to latest message after app initialization
                setTimeout(function() {
                    scrollMessagesToBottom();
                }, 300);

                // Show profile modal for first login
                if (showProfile) {
                    showProfileModalAfterLogin();
                }
            })
            .catch(function(error) {
                console.error('Failed to initialize WebRTC:', error);
                isAppInitialized = false;
                // Keep user on token selection if room join was rejected (e.g. Main Lobby with 0 SOL).
                if (error && error.code === 'JOIN_REJECTED') {
                    try { WebRTCManager.disconnect(); } catch (e) { console.error('WebRTC disconnect error:', e); }
                    var tokenSelectionScreen = document.getElementById('token-selection-screen');
                    if (tokenSelectionScreen) {
                        tokenSelectionScreen.style.display = 'flex';
                        if (tokenSelectionScreen.classList) {
                            tokenSelectionScreen.classList.add('active');
                        }
                    }
                    setTokenSelectionStatus(error.message || 'Unable to join selected room.', 'error');
                    throw error;
                }

                // Other initialization failures: full disconnect to login.
                setLoginStatus(error && error.message ? error.message : 'Failed to connect to chat room.', 'error');
                handleDisconnect();
                throw error;
            })
            .finally(function() {
                appInitPromise = null;
            });

        return appInitPromise;
    }

    function goToLoginScreen() {
        handleDisconnect();
    }

    /**
     * Handle disconnect
     */
    function handleDisconnect() {
        // Prevent recursive calls
        if (isDisconnecting) return;
        isDisconnecting = true;
        headerAddressRequestSeq += 1;

        // Cleanup with error handling to ensure screen always switches
        if (typeof CanvasSync !== 'undefined' && CanvasSync && typeof CanvasSync.cleanup === 'function') {
            try { CanvasSync.cleanup(); } catch (e) { console.error('CanvasSync cleanup error:', e); }
        }
        try { WebRTCManager.disconnect(); } catch (e) { console.error('WebRTC disconnect error:', e); }
        try { AuthManager.clearSession(); } catch (e) { console.error('Auth clearSession error:', e); }
        try { AuthManager.clearLastRoom(); } catch (e) { console.error('Clear last room error:', e); }
        try { WalletManager.disconnect(); } catch (e) { console.error('Wallet disconnect error:', e); }
        try { SolanaWalletManager.disconnect(); } catch (e) { console.error('Solana disconnect error:', e); }
        try { clearStoredSessionInfo(); } catch (e) { console.error('Clear storage error:', e); }

        // Always switch to login screen
        showScreen('login');
        elements.loginScreen.style.display = '';
        var tokenSelectionScreen = document.getElementById('token-selection-screen');
        if (tokenSelectionScreen) {
            tokenSelectionScreen.style.display = 'none';
        }
        disableLoginButtons(false);
        showLoginButtons(true);
        setLoginStatus('', '');
        hideLoginMethods();
        clearMessages();

        // Clear peers list
        elements.peersList.innerHTML = '';
        elements.peerCount.textContent = '0 peers';
        if (elements.roomLabel) {
            elements.roomLabel.textContent = 'Main Room';
        }
        sessionAddress = null;
        isAppInitialized = false;

        // Reapply stored theme to login screen UI elements
        applyStoredTheme();

        // Reset flag after a short delay
        setTimeout(function() {
            isDisconnecting = false;
        }, 100);
    }

    /**
     * Set login status message
     */
    function setLoginStatus(message, type) {
        elements.loginStatus.textContent = message;
        elements.loginStatus.className = 'login-status ' + (type || '');
    }

    function setTokenSelectionStatus(message, type) {
        if (!elements.tokenSelectionStatus) return;

        if (!message) {
            elements.tokenSelectionStatus.textContent = '';
            elements.tokenSelectionStatus.className = 'token-selection-status';
            elements.tokenSelectionStatus.style.display = 'none';
            return;
        }

        elements.tokenSelectionStatus.textContent = message;
        elements.tokenSelectionStatus.className = 'token-selection-status ' + (type || 'error');
        elements.tokenSelectionStatus.style.display = 'block';
    }

    /**
     * Show screen
     */
    function showScreen(screen) {
        debugLog('Switching screen to:', screen);
        var tokenSelectionScreen = document.getElementById('token-selection-screen');

        // Hide all screens first
        elements.loginScreen.classList.remove('active');
        elements.mainApp.classList.remove('active');
        elements.loginScreen.style.display = 'none';
        elements.mainApp.style.display = 'none';
        if (tokenSelectionScreen) {
            tokenSelectionScreen.style.display = 'none';
            if (tokenSelectionScreen.classList) {
                tokenSelectionScreen.classList.remove('active');
            }
        }

        // Show requested screen
        if (screen === 'login') {
            debugLog('Showing login screen');
            elements.loginScreen.classList.add('active');
            elements.loginScreen.style.display = '';
        } else if (screen === 'main') {
            debugLog('Showing main app');
            elements.mainApp.classList.add('active');
            elements.mainApp.style.display = '';
        }
    }

    /**
     * Set view mode
     */
    function setView(view) {
        currentView = view;

        // Update toggle buttons
        elements.toggleChat.classList.remove('active');
        elements.toggleCanvas.classList.remove('active');
        elements.toggleSplit.classList.remove('active');

        if (view === 'chat') {
            elements.toggleChat.classList.add('active');
        } else if (view === 'canvas') {
            elements.toggleCanvas.classList.add('active');
        } else if (view === 'split') {
            elements.toggleSplit.classList.add('active');
        }

        // Update panels
        var contentArea = document.querySelector('.content-area');
        contentArea.classList.remove('split-view');

        elements.chatPanel.classList.remove('active');
        elements.canvasPanel.classList.remove('active');

        if (view === 'chat') {
            elements.chatPanel.classList.add('active');
        } else if (view === 'canvas') {
            elements.canvasPanel.classList.add('active');
        } else if (view === 'split') {
            contentArea.classList.add('split-view');
            elements.chatPanel.classList.add('active');
            elements.canvasPanel.classList.add('active');
        }

        // Resize canvas if needed
        if (view === 'canvas' || view === 'split') {
            setTimeout(function() {
                if (typeof CanvasManager.resizeCanvas === 'function') {
                    CanvasManager.resizeCanvas();
                }
            }, 100);
        }
    }

    /**
     * Set canvas tool
     */
    function setCanvasTool(tool) {
        setActiveToolButton(tool);

        CanvasManager.setTool(tool);
    }

    /**
     * Update active tool button without changing canvas tool
     */
    function setActiveToolButton(tool) {
        document.querySelectorAll('.tool-btn[data-tool]').forEach(function(btn) {
            btn.classList.remove('active');
        });

        var activeBtn = document.querySelector('.tool-btn[data-tool="' + tool + '"]');
        if (activeBtn) {
            activeBtn.classList.add('active');
        }
    }

    /**
     * Get stored language preference
     */
    function getStoredLanguage() {
        try {
            var stored = localStorage.getItem(STORAGE_KEYS.language) || 'English';
            var normalized = normalizeLanguageName(stored);
            if (normalized !== stored) {
                localStorage.setItem(STORAGE_KEYS.language, normalized);
            }
            return normalized;
        } catch (e) {
            return 'English';
        }
    }

    /**
     * Get stored style preference
     */
    function getStoredStyle() {
        try {
            return localStorage.getItem(STORAGE_KEYS.style) || '';
        } catch (e) {
            return '';
        }
    }

    function getStoredStyleTemperature() {
        try {
            return localStorage.getItem(STORAGE_KEYS.styleTemperature) || 'low';
        } catch (e) {
            return 'low';
        }
    }

    function buildStylePrompt(style, temperature) {
        if (!style) {
            return '';
        }

        var normalizedTemperature = temperature || 'low';
        var temperatureGuidance = {
            low: 'Use minimal stylization. If the input is a single word, respond with no more than 3 words.',
            med: 'Use moderate stylization with slightly richer phrasing, while staying fairly concise.',
            high: 'Use rich stylization with more expressive wording and include emojis.'
        };

        return [
            'Style: ' + style + '.',
            temperatureGuidance[normalizedTemperature] || temperatureGuidance.low,
            'Translate only and preserve the original meaning.',
            'If the input is a question, keep it a question and do not answer it.',
            'Do not add new information.'
        ].join(' ');
    }

    /**
     * Check if AI translation is enabled
     */
    function isAiEnabled() {
        try {
            return localStorage.getItem(STORAGE_KEYS.aiEnabled) === 'true';
        } catch (e) {
            return false;
        }
    }

    function normalizeStatusIconName(iconName) {
        if (!iconName || typeof iconName !== 'string') return '';
        return STATUS_ICON_OPTIONS.indexOf(iconName) !== -1 ? iconName : '';
    }

    function getStoredStatusIcon() {
        try {
            return normalizeStatusIconName(localStorage.getItem(STORAGE_KEYS.statusIcon) || '');
        } catch (e) {
            return '';
        }
    }

    function getStatusColorByActive(active) {
        return active === false ? '#ffd700' : '#00ff6c';
    }

    function applyStatusIconStyles(element, iconName, color) {
        if (!element) return;
        var normalizedIcon = normalizeStatusIconName(iconName);
        var resolvedColor = color || '#00ff6c';
        var supportsMask = (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' &&
            (CSS.supports('mask-image', 'url("")') || CSS.supports('-webkit-mask-image', 'url("")')));

        element.classList.remove('has-icon');
        element.style.removeProperty('--status-color');
        element.style.removeProperty('background');
        element.style.removeProperty('backgroundColor');
        element.style.removeProperty('backgroundImage');
        element.style.removeProperty('-webkit-mask-image');
        element.style.removeProperty('mask-image');
        element.style.removeProperty('-webkit-mask-repeat');
        element.style.removeProperty('mask-repeat');
        element.style.removeProperty('-webkit-mask-position');
        element.style.removeProperty('mask-position');
        element.style.removeProperty('-webkit-mask-size');
        element.style.removeProperty('mask-size');

        if (!normalizedIcon) {
            element.style.background = resolvedColor;
            return;
        }

        var iconUrl = 'url("img/status/' + normalizedIcon + '.svg")';
        if (!supportsMask) {
            // Fallback: keep colored dot behavior if mask is unavailable.
            element.style.background = resolvedColor;
            return;
        }

        element.classList.add('has-icon');
        element.style.setProperty('--status-color', resolvedColor);
        element.style.backgroundColor = resolvedColor;
        element.style.backgroundImage = 'none';
        element.style.webkitMaskImage = iconUrl;
        element.style.maskImage = iconUrl;
        element.style.webkitMaskRepeat = 'no-repeat';
        element.style.maskRepeat = 'no-repeat';
        element.style.webkitMaskPosition = 'center';
        element.style.maskPosition = 'center';
        element.style.webkitMaskSize = 'contain';
        element.style.maskSize = 'contain';
    }

    /**
     * Call backend translation API
     */
    function protectMentions(text) {
        if (!text || typeof text !== 'string') {
            return { text: text || '', mentions: [] };
        }
        var mentions = [];
        var protectedText = text.replace(/(^|\\s)(@[a-zA-Z0-9_-]{1,32})/g, function(match, lead, mention) {
            var token = '__MENTION_' + mentions.length + '__';
            mentions.push(mention);
            return lead + token;
        });
        return { text: protectedText, mentions: mentions };
    }

    function restoreMentions(text, mentions) {
        if (!text || !mentions || mentions.length === 0) {
            return text;
        }
        return text.replace(/__MENTION_(\\d+)__/g, function(match, idx) {
            var index = parseInt(idx, 10);
            return typeof mentions[index] !== 'undefined' ? mentions[index] : match;
        });
    }

    function splitByMentions(text) {
        if (!text || typeof text !== 'string') {
            return [];
        }
        var parts = [];
        var regex = /@[a-zA-Z0-9_-]{1,32}/g;
        var lastIndex = 0;
        var match;
        while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                parts.push({ text: text.slice(lastIndex, match.index), translate: true });
            }
            parts.push({ text: match[0], translate: false });
            lastIndex = match.index + match[0].length;
        }
        if (lastIndex < text.length) {
            parts.push({ text: text.slice(lastIndex), translate: true });
        }
        return parts;
    }

    async function translatePreservingMentions(text, targetLanguage, style, styleTemperature) {
        var parts = splitByMentions(text);
        if (parts.length === 0) {
            return text || '';
        }

        var hasTranslatable = parts.some(function(part) {
            return part.translate && part.text.trim().length > 0;
        });
        if (!hasTranslatable) {
            return text;
        }

        var translatedParts = await Promise.all(parts.map(function(part) {
            if (!part.translate) {
                return Promise.resolve(part.text);
            }
            if (part.text.trim().length === 0) {
                return Promise.resolve(part.text);
            }
            return translateMessage(part.text, targetLanguage, style, styleTemperature)
                .then(function(translated) {
                    return translated || part.text;
                })
                .catch(function() {
                    return part.text;
                });
        }));

        var rebuilt = '';
        translatedParts.forEach(function(segment, index) {
            var isMention = parts[index] && !parts[index].translate;
            var prev = rebuilt;
            var nextIsText = parts[index + 1] && parts[index + 1].translate;
            if (isMention && prev.length > 0 && !/\s$/.test(prev)) {
                rebuilt += ' ';
            }
            rebuilt += segment;
            if (isMention && nextIsText && segment.length > 0 && !/\s$/.test(segment)) {
                rebuilt += ' ';
            }
        });
        return rebuilt;
    }

    async function translateMessage(text, targetLanguage, style, styleTemperature) {
        if (translationApiDisabled) {
            return text || '';
        }

        var normalizedTargetLanguage = normalizeLanguageName(targetLanguage);
        var mentionState = protectMentions(text);
        if (!mentionState.text || !mentionState.text.trim()) {
            return text || '';
        }

        var sessionToken = AuthManager.getSessionToken ? AuthManager.getSessionToken() : '';
        if (!sessionToken) {
            return text || '';
        }

        async function requestTranslation(target) {
            return fetch(CONFIG.BACKEND_URL + '/api/ai/translate', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + sessionToken
                },
                body: JSON.stringify({
                    text: mentionState.text,
                    targetLanguage: target,
                    style: style || null,
                    styleTemperature: styleTemperature
                })
            });
        }

        try {
            var legacyTarget = LANGUAGE_LEGACY_TARGETS[normalizedTargetLanguage] || '';
            var primaryTarget = normalizedTargetLanguage;
            var secondaryTarget = legacyTarget;

            if (translationTargetMode === 'legacy' && legacyTarget) {
                primaryTarget = legacyTarget;
                secondaryTarget = normalizedTargetLanguage;
            } else if (translationTargetMode === 'canonical') {
                primaryTarget = normalizedTargetLanguage;
                secondaryTarget = legacyTarget;
            }

            var response = await requestTranslation(primaryTarget);

            // Backward compatibility: old backend still validates legacy mojibake labels.
            if (!response.ok && response.status === 400) {
                if (secondaryTarget && secondaryTarget !== primaryTarget) {
                    var retryResponse = await requestTranslation(secondaryTarget);
                    if (retryResponse.ok) {
                        translationApiDisabled = false;
                        translationApiDisableReason = '';
                        if (secondaryTarget === legacyTarget) {
                            setTranslationTargetMode('legacy');
                        } else {
                            setTranslationTargetMode('canonical');
                        }
                        var retryData = await retryResponse.json();
                        return restoreMentions(retryData.translatedText, mentionState.mentions);
                    }
                    response = retryResponse;
                }
            }

            if (!response.ok) {
                var errorPayload = null;
                try {
                    errorPayload = await response.json();
                } catch (e) {}
                var errorMessage = (errorPayload && errorPayload.error) ? errorPayload.error : ('HTTP ' + response.status);

                if (response.status === 400) {
                    translationApiDisabled = true;
                    translationApiDisableReason = errorMessage;
                    console.warn('Translation temporarily disabled due to API 400:', errorMessage);
                    return text || '';
                }

                throw new Error('Translation failed: ' + response.status + ' - ' + errorMessage);
            }

            var data = await response.json();
            translationApiDisabled = false;
            translationApiDisableReason = '';
            if (primaryTarget === legacyTarget && legacyTarget) {
                setTranslationTargetMode('legacy');
            } else {
                setTranslationTargetMode('canonical');
            }
            return restoreMentions(data.translatedText, mentionState.mentions);
        } catch (error) {
            if (!translationApiDisabled) {
                console.error('Translation API error:', error);
            }
            return text || '';
        }
    }

    /**
     * Send translated messages to each peer based on their language
     */
    async function sendEnglishMessage(originalMessage, meta) {
        var englishText = originalMessage;
        var style = null;
        var styleTemperature = 'low';

        try {
            if (isAiEnabled()) {
                style = getStoredStyle();
                styleTemperature = getStoredStyleTemperature();
            }
            var stylePrompt = buildStylePrompt(style, styleTemperature);
            var translated = await translatePreservingMentions(originalMessage, 'English', stylePrompt, styleTemperature);
            if (translated) {
                englishText = translated;
            }
        } catch (e) {}

        var metaForSend = Object.assign({}, meta, {
            // Keep sender's real source text so recipients can reveal it on hover.
            originalMessage: originalMessage,
            translatedLanguage: 'English',
            localMessage: originalMessage,
            style: style,
            styleTemperature: styleTemperature
        });

        if (typeof WebRTCManager.sendChatMessage === 'function') {
            WebRTCManager.sendChatMessage(englishText, metaForSend);
        }

        displayOwnMessage(originalMessage, meta);
    }

    /**
     * Display own message in chat
     */
    function displayOwnMessage(message, meta) {
        var notifyData = {
            id: meta.id,
            from: WebRTCManager.getLocalAddress ? WebRTCManager.getLocalAddress() : sessionAddress,
            nickname: getStoredNickname(),
            message: message,
            timestamp: Date.now(),
            avatar: NFTAvatarManager.getSelectedAvatar(),
            own: true
        };

        if (meta.quotedMessage) {
            notifyData.quotedMessage = meta.quotedMessage;
        }
        if (meta.gifUrl) {
            notifyData.gifUrl = meta.gifUrl;
            if (meta.gifTitle) {
                notifyData.gifTitle = meta.gifTitle;
            }
        }

        addChatMessage(notifyData);
    }

    function openGifModal() {
        if (!elements.gifModal) return;
        elements.gifModal.classList.add('active');
        if (elements.gifSearchInput) {
            elements.gifSearchInput.value = '';
        }
        updateGifSearchClear();
        fetchGifResults('');
    }

    function closeGifModal() {
        if (!elements.gifModal) return;
        elements.gifModal.classList.remove('active');
    }

    function updateGifSearchClear() {
        if (!elements.gifSearchClear || !elements.gifSearchInput) return;
        elements.gifSearchClear.style.display = elements.gifSearchInput.value.trim() ? 'flex' : 'none';
    }

    function handleGifSearchInput() {
        updateGifSearchClear();
        if (gifSearchTimer) {
            clearTimeout(gifSearchTimer);
        }
        var query = elements.gifSearchInput ? elements.gifSearchInput.value.trim() : '';
        gifSearchTimer = setTimeout(function() {
            fetchGifResults(query);
        }, 300);
    }

    function handleGifResultClick(e) {
        var tile = e.target.closest('.gif-tile');
        if (!tile) return;
        var gifUrl = tile.getAttribute('data-gif-url');
        var gifTitle = tile.getAttribute('data-gif-title');
        sendGifMessage(gifUrl, gifTitle);
    }

    function fetchGifResults(query) {
        if (!elements.gifResults || !elements.gifEmpty) return;
        var requestId = ++gifSearchRequestId;
        var limit = 24;
        var endpoint = query ? '/api/giphy/search' : '/api/giphy/trending';
        var url = CONFIG.BACKEND_URL + endpoint + '?limit=' + limit;
        if (query) {
            url += '&q=' + encodeURIComponent(query);
        }

        elements.gifResults.innerHTML = '';
        elements.gifEmpty.style.display = 'none';

        fetch(url)
            .then(function(response) {
                if (!response.ok) {
                    throw new Error('GIF request failed');
                }
                return response.json();
            })
            .then(function(payload) {
                if (requestId !== gifSearchRequestId) return;
                renderGifResults(payload.gifs || []);
            })
            .catch(function() {
                if (requestId !== gifSearchRequestId) return;
                renderGifResults([]);
            });
    }

    function renderGifResults(gifs) {
        if (!elements.gifResults || !elements.gifEmpty) return;
        elements.gifResults.innerHTML = '';

        if (!gifs.length) {
            elements.gifEmpty.style.display = 'block';
            return;
        }

        elements.gifEmpty.style.display = 'none';
        gifs.forEach(function(gif) {
            if (!gif || !gif.url) return;
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gif-tile';
            btn.setAttribute('data-gif-url', gif.url);
            btn.setAttribute('data-gif-title', gif.title || 'GIF');
            btn.setAttribute('title', gif.title || 'GIF');

            var img = document.createElement('img');
            img.src = gif.url;
            img.alt = gif.title || 'GIF';
            img.loading = 'lazy';
            btn.appendChild(img);

            elements.gifResults.appendChild(btn);
        });
    }

    function sendGifMessage(gifUrl, gifTitle) {
        if (!gifUrl) return;

        var messageId = generateMessageId();
        var meta = { id: messageId, gifUrl: gifUrl, gifTitle: gifTitle || 'GIF' };

        if (currentQuotedMessage) {
            meta.quotedMessage = currentQuotedMessage;
        }

        clearQuote();
        closeGifModal();

        WebRTCManager.sendChatMessage('', meta);
    }

    /**
     * Handle mention autocomplete
     */
    var currentMentionStartPos = -1;
    var selectedMentionIndex = -1;
    var currentMentionMatches = [];

    function handleMentionInput(textarea) {
        var text = textarea.value;
        var cursorPos = textarea.selectionStart;

        // Find the last @ symbol before cursor
        var lastAtIndex = text.lastIndexOf('@', cursorPos - 1);

        if (lastAtIndex === -1 || lastAtIndex === cursorPos - 1) {
            closeMentionPopup();
            return;
        }

        // Get text between @ and cursor
        var mentionText = text.substring(lastAtIndex + 1, cursorPos).trim();

        // Check if we should show mention autocomplete
        // Trigger when: @a, @ab, @abc, etc. (at least 1 char after @)
        if (mentionText.length >= 1 && /^[a-zA-Z0-9_-]*$/.test(mentionText)) {
            currentMentionStartPos = lastAtIndex;
            updateMentionList(mentionText);
        } else {
            closeMentionPopup();
        }
    }

    function updateMentionList(searchText) {
        var peers = WebRTCManager.getPeers ? WebRTCManager.getPeers() : [];
        var lowerSearchText = searchText.toLowerCase();
        var allItems = [];

        // Add regular peers
        peers.forEach(function(peer) {
            var name = (peer.nickname || '').toLowerCase();
            if (name.length > 0 && name.startsWith(lowerSearchText)) {
                allItems.push(peer);
            }
        });

        // Add local bots
        if (window.BotBuilderApp && typeof window.BotBuilderApp.getBots === 'function') {
            var localBots = window.BotBuilderApp.getBots();
            localBots.forEach(function(bot) {
                var name = (bot.name || '').toLowerCase();
                if (name.length > 0 && name.startsWith(lowerSearchText)) {
                    allItems.push({
                        address: 'bot:' + (bot.id || ''),
                        nickname: bot.name,
                        connected: true,
                        isBot: true,
                        ownerAddress: bot.ownerAddress,
                        avatar: bot.avatar
                    });
                }
            });
        }

        // Add remote bots
        Object.keys(remoteBots).forEach(function(botId) {
            var bot = remoteBots[botId];
            if (!bot) return;
            var name = (bot.name || '').toLowerCase();
            if (name.length > 0 && name.startsWith(lowerSearchText)) {
                allItems.push({
                    address: 'bot:' + (bot.id || botId),
                    nickname: bot.name,
                    connected: true,
                    isBot: true,
                    ownerAddress: bot.ownerAddress || '',
                    avatar: bot.avatar
                });
            }
        });

        currentMentionMatches = allItems;
        selectedMentionIndex = 0;
        renderMentionList();
    }

    function renderMentionList() {
        var mentionList = document.getElementById('mention-list');
        if (!mentionList) return;

        mentionList.innerHTML = '';

        if (currentMentionMatches.length === 0) {
            closeMentionPopup();
            return;
        }

        currentMentionMatches.forEach(function(peer, index) {
            var li = document.createElement('li');
            li.className = 'mention-item' + (index === selectedMentionIndex ? ' selected' : '');

            // Get avatar URL (handle both string format and object format)
            var avatarUrl = null;
            if (peer.avatar) {
                if (typeof peer.avatar === 'string') {
                    avatarUrl = peer.avatar;
                } else if (typeof peer.avatar === 'object' && peer.avatar.image) {
                    avatarUrl = peer.avatar.image;
                }
            }

            var avatarContent;
            if (avatarUrl) {
                avatarContent = '<img src="' + avatarUrl + '" alt="">';
            } else {
                avatarContent = '<span>' + getAvatarInitial(peer.nickname) + '</span>';
            }

            li.innerHTML = '<div class="mention-item-avatar">' + avatarContent + '</div>' +
                          '<div class="mention-item-name">' + peer.nickname + '</div>';

            li.addEventListener('click', function() {
                insertMention(peer);
            });

            mentionList.appendChild(li);
        });

        // Show popup only if there are matches
        showMentionPopup();
    }

    function getAvatarInitial(name) {
        if (!name) return '?';
        return name.charAt(0).toUpperCase();
    }

    function showMentionPopup() {
        var popup = document.getElementById('mention-popup');
        if (popup) {
            popup.style.display = 'block';
        }
    }

    function closeMentionPopup() {
        var popup = document.getElementById('mention-popup');
        if (popup) {
            popup.style.display = 'none';
        }
        currentMentionStartPos = -1;
        selectedMentionIndex = -1;
        currentMentionMatches = [];
    }

    function insertMention(peer) {
        var textarea = elements.messageInput;
        var text = textarea.value;
        var cursorPos = textarea.selectionStart;

        // Find @ position
        var atIndex = text.lastIndexOf('@', cursorPos - 1);
        if (atIndex === -1) return;

        // Replace text from @ to cursor with @nickname
        var beforeMention = text.substring(0, atIndex);
        var afterMention = text.substring(cursorPos);
        var newText = beforeMention + '@' + peer.nickname + ' ' + afterMention;

        textarea.value = newText;
        var newPos = atIndex + peer.nickname.length + 2; // +2 for @ and space
        textarea.selectionStart = newPos;
        textarea.selectionEnd = newPos;

        // Trigger input event to update height
        var event = new Event('input', { bubbles: true });
        textarea.dispatchEvent(event);

        closeMentionPopup();
        textarea.focus();
    }

    /**
     * Send chat message
     */
    function sendMessage() {
        var message = elements.messageInput.value.trim();
        if (!message) return;

        var messageId = generateMessageId();
        var meta = { id: messageId };

        if (currentQuotedMessage) {
            meta.quotedMessage = currentQuotedMessage;
        }

        // Clear input immediately for better UX
        elements.messageInput.value = '';
        elements.messageInput.style.height = 'auto';
        clearQuote();

        // Always send English to peers; recipients translate locally if needed
        sendEnglishMessage(message, meta);
    }

    /**
     * Quote a message by ID
     */
    function quoteMessage(messageId) {
        var message = chatHistory.find(function(msg) { return msg.id === messageId; });
        if (!message) return;

        currentQuotedMessage = {
            id: message.id,
            from: message.from,
            nickname: message.nickname,
            message: message.message || '',
            gifUrl: message.gifUrl || null,
            gifTitle: message.gifTitle || null
        };

        // Show quote preview
        elements.quotePreview.style.display = 'flex';
        elements.quotePreview.querySelector('.quote-preview-user').textContent = message.nickname || WalletManager.formatAddressShort(message.from);
        var previewText = message.message || (message.gifUrl ? '[GIF]' : '');
        elements.quotePreview.querySelector('.quote-preview-text').textContent = previewText;

        // Focus on input
        elements.messageInput.focus();
    }

    /**
     * Clear current quote
     */
    function clearQuote() {
        currentQuotedMessage = null;
        elements.quotePreview.style.display = 'none';
    }

    function normalizeReactionAddress(address) {
        if (!address) return '';
        if (getActiveChainType() === 'solana') {
            return address;
        }
        return address.toLowerCase();
    }

    function normalizeReactionEmoji(input) {
        var trimmed = (input || '').trim();
        if (!trimmed) return '';
        var compact = trimmed.replace(/\s+/g, '');
        if (!compact || compact.length > 8) return '';
        if (/[\p{L}\p{N}]/u.test(compact)) return '';
        var emojiPattern = /(\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F)/u;
        if (!emojiPattern.test(compact)) return '';
        return compact;
    }

    function normalizeReactions(reactions) {
        if (!reactions || typeof reactions !== 'object') return {};
        var normalized = {};
        Object.keys(reactions).forEach(function(emoji) {
            var cleanEmoji = normalizeReactionEmoji(emoji);
            if (!cleanEmoji) return;
            var users = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
            var unique = [];
            users.forEach(function(address) {
                var normalizedAddress = normalizeReactionAddress(address);
                if (!normalizedAddress) return;
                if (!unique.some(function(existing) { return addressesEqual(existing, normalizedAddress); })) {
                    unique.push(normalizedAddress);
                }
            });
            if (unique.length) {
                normalized[cleanEmoji] = unique;
            }
        });
        return normalized;
    }

    function findMessageInHistory(messageId) {
        for (var i = 0; i < chatHistory.length; i++) {
            if (chatHistory[i].id === messageId) {
                return chatHistory[i];
            }
        }
        return null;
    }

    function hasReacted(message, emoji, address) {
        if (!message || !emoji || !address || !message.reactions) return false;
        var users = message.reactions[emoji] || [];
        return users.some(function(existing) { return addressesEqual(existing, address); });
    }

    function queuePendingReaction(messageId, emoji, reactor, action) {
        if (!messageId) return;
        if (!pendingReactions[messageId]) {
            pendingReactions[messageId] = [];
        }
        pendingReactions[messageId].push({
            emoji: emoji,
            from: reactor,
            action: action
        });
    }

    function applyPendingReactions(message) {
        if (!message || !message.id) return;
        var pending = pendingReactions[message.id];
        if (!pending || !pending.length) return;
        pending.forEach(function(update) {
            applyReactionUpdate(message.id, update.emoji, update.from, update.action, { skipPersist: true, skipRender: true });
        });
        delete pendingReactions[message.id];
    }

    function applyReactionUpdate(messageId, emoji, reactor, action, options) {
        options = options || {};
        var normalizedEmoji = normalizeReactionEmoji(emoji);
        var normalizedReactor = normalizeReactionAddress(reactor || '');
        if (!normalizedEmoji || !normalizedReactor) return;

        var message = findMessageInHistory(messageId);
        if (!message) {
            queuePendingReaction(messageId, normalizedEmoji, normalizedReactor, action);
            return;
        }
        if (!message.reactions) {
            message.reactions = {};
        }

        var users = message.reactions[normalizedEmoji] || [];
        var hasUser = users.some(function(existing) { return addressesEqual(existing, normalizedReactor); });

        if (action === 'remove') {
            if (hasUser) {
                users = users.filter(function(existing) { return !addressesEqual(existing, normalizedReactor); });
            }
        } else {
            if (!hasUser) {
                users.push(normalizedReactor);
            }
        }

        if (users.length) {
            message.reactions[normalizedEmoji] = users;
        } else {
            delete message.reactions[normalizedEmoji];
        }

        if (!options.skipPersist) {
            persistChatHistory();
        }
        if (!options.skipRender) {
            updateMessageReactions(messageId);
        }
    }

    function toggleReactionForMessage(messageId, emoji) {
        var message = findMessageInHistory(messageId);
        if (!message) return;
        var normalizedEmoji = normalizeReactionEmoji(emoji);
        if (!normalizedEmoji) return;
        var currentAddress = normalizeReactionAddress(getCurrentAddress());
        if (!currentAddress) return;

        var action = hasReacted(message, normalizedEmoji, currentAddress) ? 'remove' : 'add';
        applyReactionUpdate(messageId, normalizedEmoji, currentAddress, action);
        if (typeof WebRTCManager.sendChatReaction === 'function') {
            WebRTCManager.sendChatReaction(messageId, normalizedEmoji, action);
        }
    }

    function closeAllReactionPickers() {
        if (!elements.messagesContainer) return;
        var pickers = elements.messagesContainer.querySelectorAll('.message-reaction-picker.is-open');
        pickers.forEach(function(picker) {
            picker.classList.remove('is-open');
        });
    }

    function openReactionPicker(messageDiv) {
        if (!messageDiv) return;
        closeAllReactionPickers();
        var picker = messageDiv.querySelector('.message-reaction-picker');
        if (picker) {
            picker.classList.add('is-open');
            var extra = picker.querySelector('.message-reaction-extra');
            if (extra) {
                extra.classList.remove('is-open');
                extra.setAttribute('aria-hidden', 'true');
            }
        }
    }

    function handleReactionClick(e) {
        var target = e.target;
        var messageDiv = target.closest('.message');
        if (!messageDiv) return;
        var messageId = messageDiv.dataset.messageId;
        if (!messageId) return;

        var reactionBtn = target.closest('.message-reaction-btn');
        if (reactionBtn) {
            e.preventDefault();
            e.stopImmediatePropagation();
            openReactionPicker(messageDiv);
            return;
        }

        var reactionOption = target.closest('.message-reaction-option');
        if (reactionOption) {
            e.preventDefault();
            e.stopImmediatePropagation();
            toggleReactionForMessage(messageId, reactionOption.getAttribute('data-emoji'));
            closeAllReactionPickers();
            return;
        }

        var reactionMore = target.closest('.message-reaction-more');
        if (reactionMore) {
            e.preventDefault();
            e.stopImmediatePropagation();
            var picker = messageDiv.querySelector('.message-reaction-picker');
            if (picker) {
                var extra = picker.querySelector('.message-reaction-extra');
                if (extra) {
                    extra.classList.toggle('is-open');
                    extra.setAttribute('aria-hidden', extra.classList.contains('is-open') ? 'false' : 'true');
                }
            }
            return;
        }

        var reactionChip = target.closest('.message-reaction-chip');
        if (reactionChip) {
            e.preventDefault();
            e.stopImmediatePropagation();
            toggleReactionForMessage(messageId, reactionChip.getAttribute('data-emoji'));
        }
    }

    function buildReactionPicker(messageId) {
        var picker = document.createElement('div');
        picker.className = 'message-reaction-picker';
        picker.dataset.messageId = messageId;

        var options = document.createElement('div');
        options.className = 'message-reaction-options';

        REACTION_PRESET.forEach(function(emoji) {
            var optionBtn = document.createElement('button');
            optionBtn.type = 'button';
            optionBtn.className = 'message-reaction-option';
            optionBtn.setAttribute('data-emoji', emoji);
            optionBtn.textContent = emoji;
            options.appendChild(optionBtn);
        });

        var moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'message-reaction-more';
        moreBtn.textContent = '...';
        options.appendChild(moreBtn);

        var extra = document.createElement('div');
        extra.className = 'message-reaction-extra';
        extra.setAttribute('aria-hidden', 'true');
        var extraList = document.createElement('div');
        extraList.className = 'message-reaction-extra-list';

        
        extraEmojis.forEach(function(emoji) {
            var extraBtn = document.createElement('button');
            extraBtn.type = 'button';
            extraBtn.className = 'message-reaction-option';
            extraBtn.setAttribute('data-emoji', emoji);
            extraBtn.textContent = emoji;
            extraList.appendChild(extraBtn);
        });
        extra.appendChild(extraList);

        picker.appendChild(options);
        picker.appendChild(extra);
        return picker;
    }

    function renderMessageReactions(message, content) {
        if (!message || !content) return;
        var existing = content.querySelector('.message-reactions');
        if (existing) {
            existing.remove();
        }
        var reactions = message.reactions || {};
        var emojis = Object.keys(reactions);
        if (!emojis.length) return;

        var actions = content.querySelector('.message-actions') || content;
        var currentAddress = normalizeReactionAddress(getCurrentAddress());
        var reactionsRow = document.createElement('div');
        reactionsRow.className = 'message-reactions';

        emojis.forEach(function(emoji) {
            var users = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
            if (!users.length) return;
            var chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'message-reaction-chip';
            chip.setAttribute('data-emoji', emoji);
            if (currentAddress && hasReacted(message, emoji, currentAddress)) {
                chip.classList.add('reacted');
            }
            chip.textContent = emoji + ' ' + users.length;
            reactionsRow.appendChild(chip);
        });

        if (reactionsRow.childNodes.length) {
            actions.appendChild(reactionsRow);
        }
    }

    function updateMessageReactions(messageId) {
        var message = findMessageInHistory(messageId);
        var messageNode = findMessageNode(messageId);
        if (!message || !messageNode) return;
        var content = messageNode.querySelector('.message-content');
        if (!content) return;
        renderMessageReactions(message, content);
    }

    /**
     * Add message to chat (persisted + rendered)
     */
    function addChatMessage(data) {
        var message = normalizeChatMessage(data);
        if (!storeChatMessage(message)) {
            return;
        }
        if (shouldDeferMessageRender(message)) {
            applyLocalTranslation(message);
            return;
        }
        renderChatMessage(message);
        applyLocalTranslation(message);
    }

    function getViewerTranslationLanguage() {
        return isAiEnabled() ? getStoredLanguage() : 'English';
    }

    function hasTranslatedForTarget(message, targetLanguage) {
        if (!message || !targetLanguage) return false;
        if (message.translatedMessage) {
            if (message.translatedFor === targetLanguage) return true;
            if (message.translatedLanguage === targetLanguage) return true;
        }
        return false;
    }

    function shouldDeferMessageRender(message) {
        if (!message || message.own) return false;
        if (message.gifUrl && !message.message && !message.originalMessage) {
            return false;
        }
        if (!isAiEnabled() || translationApiDisabled) {
            return false;
        }
        var targetLanguage = getViewerTranslationLanguage();
        if (!targetLanguage || targetLanguage === 'English') {
            return false;
        }
        return !hasTranslatedForTarget(message, targetLanguage);
    }

    function findMessageNode(messageId) {
        if (!messageId || !elements.messagesContainer) return null;
        return elements.messagesContainer.querySelector('[data-message-id="' + messageId + '"]');
    }

    function applyLocalTranslation(message) {
        if (!message || message.own || !isAiEnabled()) {
            return;
        }

        var targetLanguage = getViewerTranslationLanguage();
        if (!targetLanguage || targetLanguage === 'English' || translationApiDisabled) {
            return;
        }
        var shouldTranslateMain = !hasTranslatedForTarget(message, targetLanguage);

        var senderStyle = message.style || '';
        var senderStyleTemperature = message.styleTemperature || 'low';
        var stylePrompt = buildStylePrompt(senderStyle, senderStyleTemperature);

        if (shouldTranslateMain) {
            var sourceText = message.originalMessage || message.message || '';
            if (sourceText) {
                translatePreservingMentions(sourceText, targetLanguage, stylePrompt, senderStyleTemperature)
                    .then(function(translated) {
                        if (!translated) return;
                        message.translatedMessage = translated;
                        message.translatedFor = targetLanguage;
                        if (findMessageNode(message.id)) {
                            updateMessageTranslation(message.id, translated, null);
                        } else {
                            renderChatMessage(message);
                        }
                    })
                    .catch(function() {});
            }
        }

        if (message.quotedMessage && message.quotedMessage.message) {
            if (message.quotedMessage.translatedFor === targetLanguage && message.quotedMessage.translatedMessage) {
                return;
            }
            translatePreservingMentions(message.quotedMessage.message, targetLanguage, stylePrompt, senderStyleTemperature)
                .then(function(translatedQuote) {
                    if (!translatedQuote) return;
                    message.quotedMessage.translatedMessage = translatedQuote;
                    message.quotedMessage.translatedFor = targetLanguage;
                    updateMessageTranslation(message.id, null, translatedQuote);
                })
                .catch(function() {});
        }
    }

    function updateMessageTranslation(messageId, translatedText, translatedQuoteText) {
        if (!messageId || !elements.messagesContainer) return;
        var messageNode = findMessageNode(messageId);
        if (!messageNode) return;
        var shouldScroll = isUserNearBottom();

        if (translatedText) {
            var textNode = messageNode.querySelector('.message-text');
            if (textNode) {
                textNode.textContent = translatedText;
                var translatedMessage = findMessageInHistory(messageId);
                applyOriginalMessageTooltip(textNode, translatedMessage, translatedText);
            }
        }

        if (translatedQuoteText) {
            var quoteNode = messageNode.querySelector('.message-quote-text');
            if (quoteNode) {
                quoteNode.textContent = translatedQuoteText;
            }
        }
        if (shouldScroll) {
            requestAnimationFrame(scrollMessagesToBottom);
        }
    }

    function handleMessageOriginalHoverIn(e) {
        var textNode = e.target.closest('.message-text.has-original-hover');
        if (!textNode || !elements.messagesContainer.contains(textNode)) return;

        var original = textNode.getAttribute('data-original-message') || '';
        if (!original) return;
        if (textNode.getAttribute('data-showing-original') === '1') return;

        textNode.textContent = original;
        textNode.setAttribute('data-showing-original', '1');
    }

    function handleMessageOriginalHoverOut(e) {
        var textNode = e.target.closest('.message-text.has-original-hover');
        if (!textNode || !elements.messagesContainer.contains(textNode)) return;

        var toElement = e.relatedTarget;
        if (toElement && textNode.contains(toElement)) return;
        if (textNode.getAttribute('data-showing-original') !== '1') return;

        var translated = textNode.getAttribute('data-translated-message') || '';
        textNode.textContent = translated;
        textNode.removeAttribute('data-showing-original');
    }

    function applyOriginalMessageTooltip(textNode, message, displayText) {
        if (!textNode || !message || message.own) return;
        var shownText = (displayText || '').trim();
        var originalText = (message.originalMessage || message.message || '').trim();
        var translatedText = (message.translatedMessage || '').trim();

        var isShowingTranslatedText = !!(shownText && translatedText && shownText === translatedText);
        var shouldShowOriginal = isShowingTranslatedText && originalText && originalText !== shownText;

        if (shouldShowOriginal) {
            textNode.classList.add('has-original-hover');
            textNode.setAttribute('data-original-message', originalText);
            textNode.setAttribute('data-translated-message', shownText);
        } else {
            textNode.classList.remove('has-original-hover');
            textNode.removeAttribute('data-original-message');
            textNode.removeAttribute('data-translated-message');
            textNode.removeAttribute('data-showing-original');
        }
    }

    /**
     * Render single chat message in the DOM
     */
    function renderChatMessage(message) {
        // Skip rendering messages from muted users
        if (!message.own && isUserMuted(message.from)) {
            return;
        }

        // Ensure 'own' flag is correct based on current address
        if (!message.own) {
            var currentAddress = getCurrentAddress();
            if (currentAddress && message.from) {
                message.own = addressesEqual(message.from, currentAddress);
            }
        }
        if (shouldDeferMessageRender(message)) {
            applyLocalTranslation(message);
            return;
        }

        var messageDiv = document.createElement('div');
        messageDiv.className = 'message' + (message.own ? ' own' : '');

        var avatar = document.createElement('div');
        avatar.className = 'message-avatar';
        var gradient = WalletManager.generateAvatarGradient(message.from);

        if (message.avatar && message.avatar.image) {
            avatar.style.background = 'none';
            var avatarImg = document.createElement('img');
            avatarImg.src = message.avatar.image;
            avatarImg.alt = (message.nickname || 'Avatar') + ' avatar';
            avatarImg.onerror = function() {
                if (this.parentElement) {
                    this.parentElement.removeChild(this);
                    avatar.style.background = gradient;
                }
            };
            avatar.appendChild(avatarImg);
        } else {
            avatar.style.background = gradient;
        }

        var content = document.createElement('div');
        content.className = 'message-content';

        var header = document.createElement('div');
        header.className = 'message-header';

        var sender = document.createElement('span');
        sender.className = 'message-sender';
        sender.textContent = message.nickname || WalletManager.formatAddressShort(message.from);
        if (message.bot) {
            var botBadge = document.createElement('span');
            botBadge.className = 'message-bot-badge';
            botBadge.textContent = 'bot';
            sender.appendChild(botBadge);
        }

        var time = document.createElement('span');
        time.className = 'message-time';
        time.textContent = formatTime(message.timestamp);

        header.appendChild(sender);
        header.appendChild(time);

        if (message.own) {
            var deleteBtn = document.createElement('button');
            deleteBtn.className = 'message-delete';
            deleteBtn.setAttribute('title', 'Delete message');
            deleteBtn.innerHTML = getDeleteIconSvg();
            header.appendChild(deleteBtn);
        }

        var body = document.createElement('div');
        body.className = 'message-body';

        // Add quoted message if exists
        if (message.quotedMessage) {
            var quote = document.createElement('div');
            quote.className = 'message-quote';

            var quoteUser = document.createElement('div');
            quoteUser.className = 'message-quote-user';
            quoteUser.textContent = message.quotedMessage.nickname || WalletManager.formatAddressShort(message.quotedMessage.from);

            var quoteText = document.createElement('div');
            quoteText.className = 'message-quote-text';
            var quoteDisplay = message.quotedMessage.message || (message.quotedMessage.gifUrl ? '[GIF]' : '');
            if (!message.own && isAiEnabled() && !translationApiDisabled) {
                var targetLanguage = getViewerTranslationLanguage();
                if (message.quotedMessage.translatedMessage &&
                    (message.quotedMessage.translatedFor === targetLanguage || message.quotedMessage.translatedLanguage === targetLanguage)) {
                    quoteDisplay = message.quotedMessage.translatedMessage;
                }
            }
            quoteText.textContent = quoteDisplay;

            quote.appendChild(quoteUser);
            quote.appendChild(quoteText);
            body.appendChild(quote);
        }

        if (message.gifUrl) {
            var gifImg = document.createElement('img');
            gifImg.className = 'message-gif';
            gifImg.src = message.gifUrl;
            gifImg.alt = message.gifTitle || 'GIF';
            gifImg.loading = 'lazy';
            gifImg.addEventListener('load', scrollMessagesToBottom);
            gifImg.addEventListener('error', scrollMessagesToBottom);
            body.appendChild(gifImg);
        }

        // Add main message text
        if (message.message) {
            var textDiv = document.createElement('div');
            textDiv.className = 'message-text';
            var displayText = message.message;
            if (!message.own && isAiEnabled() && !translationApiDisabled) {
                var targetLanguage = getViewerTranslationLanguage();
                if (message.translatedMessage &&
                    (message.translatedFor === targetLanguage || message.translatedLanguage === targetLanguage)) {
                    displayText = message.translatedMessage;
                }
            }
            textDiv.textContent = displayText;
            applyOriginalMessageTooltip(textDiv, message, displayText);
            body.appendChild(textDiv);
        }

        content.appendChild(header);
        content.appendChild(body);

        var actions = document.createElement('div');
        actions.className = 'message-actions';

        var reactionBtn = document.createElement('button');
        reactionBtn.className = 'message-reaction-btn';
        reactionBtn.setAttribute('title', 'React with emoji');
        reactionBtn.textContent = '😊';
        actions.appendChild(reactionBtn);

        content.appendChild(actions);
        renderMessageReactions(message, content);

        messageDiv.appendChild(avatar);
        messageDiv.appendChild(content);
        if (message.id) {
            messageDiv.appendChild(buildReactionPicker(message.id));
        }

        if (message.id) {
            messageDiv.dataset.messageId = message.id;
        }

        elements.messagesContainer.appendChild(messageDiv);
        scrollMessagesToBottom();
    }

    /**
     * Normalize incoming message data
     */
    function normalizeChatMessage(data) {
        var botData = data.bot || null;
        var fromAddress = data.from || '';
        var nickname = data.nickname || '';
        var currentAddress = getCurrentAddress();
        var avatar = data.avatar || resolvePeerAvatar(fromAddress);

        if (botData && botData.id) {
            fromAddress = 'bot:' + botData.id;
            nickname = botData.name || nickname;
            avatar = botData.avatar ? { image: botData.avatar } : avatar;
        }

        var translatedLanguage = data.translatedLanguage || '';
        var translatedMessage = data.translatedMessage || '';
        if (translatedLanguage && data.message && !translatedMessage) {
            translatedMessage = data.message;
        }

        var ownMessage = (data.own === true) || !!(currentAddress && fromAddress && addressesEqual(fromAddress, currentAddress));

        return {
            id: data.id || generateMessageId(),
            from: fromAddress,
            nickname: nickname,
            message: data.message || '',
            originalMessage: data.originalMessage || '',
            translatedLanguage: translatedLanguage,
            translatedMessage: translatedMessage,
            timestamp: data.timestamp || Date.now(),
            own: ownMessage,
            avatar: avatar,
            reactions: normalizeReactions(data.reactions),
            quotedMessage: data.quotedMessage || null,
            gifUrl: data.gifUrl || null,
            gifTitle: data.gifTitle || null,
            bot: botData
        };
    }

    /**
     * Store chat message locally (deduplicated)
     */
    function storeChatMessage(message) {
        if (!message.id) {
            message.id = generateMessageId();
        }

        if (chatHistoryIndex[message.id]) {
            return false;
        }

        if (chatHistory.length >= CHAT_HISTORY_LIMIT) {
            var removed = chatHistory.shift();
            if (removed && removed.id) {
                delete chatHistoryIndex[removed.id];
                removeRenderedChatNodeById(removed.id);
            }
        }

        chatHistory.push(message);
        chatHistoryIndex[message.id] = true;
        applyPendingReactions(message);
        persistChatHistory();

        return true;
    }

    /**
     * Remove chat message from DOM/history and optionally broadcast deletion
     */
    function removeChatMessageById(messageId, broadcast) {
        if (!messageId) return;

        var selector = '[data-message-id="' + messageId + '"]';
        var messageNode = elements.messagesContainer.querySelector(selector);
        if (messageNode) {
            messageNode.remove();
        }

        var removed = false;
        for (var i = 0; i < chatHistory.length; i++) {
            if (chatHistory[i].id === messageId) {
                chatHistory.splice(i, 1);
                removed = true;
                break;
            }
        }

        if (removed && chatHistoryIndex[messageId]) {
            delete chatHistoryIndex[messageId];
            persistChatHistory();
        }

        if (broadcast && typeof WebRTCManager.sendChatDelete === 'function') {
            WebRTCManager.sendChatDelete(messageId);
        }
    }

    function removeRenderedChatNodeById(messageId) {
        if (!messageId || !elements.messagesContainer) return;
        var nodes = elements.messagesContainer.querySelectorAll('.message[data-message-id]');
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i] && nodes[i].dataset && nodes[i].dataset.messageId === messageId) {
                nodes[i].remove();
                return;
            }
        }
    }

    function removeRenderedFileNodeById(fileId) {
        if (!fileId || !elements.messagesContainer) return;
        var nodes = elements.messagesContainer.querySelectorAll('.message[data-file-id]');
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i] && nodes[i].dataset && nodes[i].dataset.fileId === fileId) {
                nodes[i].remove();
                return;
            }
        }
    }

    /**
     * Remove file message from DOM and optionally broadcast deletion
     */
    function removeFileMessageById(fileId, broadcast) {
        if (!fileId) return;

        var selector = '[data-file-id="' + fileId + '"]';
        var messageNode = elements.messagesContainer.querySelector(selector);
        if (messageNode) {
            messageNode.remove();
        }

        if (fileMessages[fileId] && fileMessages[fileId].url && fileMessages[fileId].revoke) {
            try {
                URL.revokeObjectURL(fileMessages[fileId].url);
            } catch (e) {}
        }

        delete fileMessages[fileId];

        for (var i = 0; i < fileHistory.length; i++) {
            if (fileHistory[i].fileId === fileId) {
                fileHistory.splice(i, 1);
                break;
            }
        }
        if (fileHistoryIndex[fileId]) {
            delete fileHistoryIndex[fileId];
        }
        persistFileHistory();

        if (broadcast && typeof WebRTCManager.sendFileDelete === 'function') {
            WebRTCManager.sendFileDelete(fileId);
        }
    }

    /**
     * Persist chat history array to local storage
     */
    function persistChatHistory() {
        try {
            var storageKey = getRoomStorageKey(CHAT_HISTORY_KEY);
            localStorage.setItem(storageKey, JSON.stringify(chatHistory));
        } catch (e) {}
    }

    /**
     * Load persisted chat history and render messages
     */
    function loadChatHistory() {
        try {
            var storageKey = getRoomStorageKey(CHAT_HISTORY_KEY);
            var stored = localStorage.getItem(storageKey);
            chatHistory = stored ? JSON.parse(stored) : [];
        } catch (e) {
            chatHistory = [];
        }

        if (!Array.isArray(chatHistory)) {
            chatHistory = [];
        }
        if (chatHistory.length > CHAT_HISTORY_LIMIT) {
            chatHistory = chatHistory.slice(-CHAT_HISTORY_LIMIT);
            persistChatHistory();
        }

        chatHistory = chatHistory.map(function(message) {
            if (message && !message.id) {
                message.id = generateMessageId();
            }
            if (message) {
                message.reactions = normalizeReactions(message.reactions);
            }
            return message;
        });

        chatHistoryIndex = {};
        chatHistory.forEach(function(message) {
            if (message && message.id) {
                chatHistoryIndex[message.id] = true;
            }
        });
    }

    /**
     * Persist file history
     */
    function persistFileHistory() {
        try {
            var storageKey = getRoomStorageKey(FILE_HISTORY_KEY);
            localStorage.setItem(storageKey, JSON.stringify(fileHistory));
        } catch (e) {}
    }

    /**
     * Load persisted file history
     */
    function loadFileHistory() {
        try {
            var storageKey = getRoomStorageKey(FILE_HISTORY_KEY);
            var stored = localStorage.getItem(storageKey);
            fileHistory = stored ? JSON.parse(stored) : [];
        } catch (e) {
            fileHistory = [];
        }

        if (!Array.isArray(fileHistory)) {
            fileHistory = [];
        }
        if (fileHistory.length > FILE_HISTORY_LIMIT) {
            fileHistory = fileHistory.slice(-FILE_HISTORY_LIMIT);
            persistFileHistory();
        }

        fileHistory = fileHistory.map(function(entry) {
            if (entry && !entry.fileId) {
                entry.fileId = generateMessageId();
            }
            return entry;
        });

        fileHistoryIndex = {};
        fileHistory.forEach(function(entry) {
            if (entry && entry.fileId) {
                fileHistoryIndex[entry.fileId] = true;
            }
        });
    }

    /**
     * Render chat + file history in a single timeline
     */
    function renderCombinedHistory() {
        elements.messagesContainer.innerHTML = '';

        var combined = [];
        chatHistory.forEach(function(message) {
            combined.push({ type: 'chat', timestamp: message.timestamp || 0, data: message });
        });
        fileHistory.forEach(function(fileEntry) {
            if (fileEntry && fileEntry.dataUrl) {
                combined.push({ type: 'file', timestamp: fileEntry.timestamp || 0, data: fileEntry });
            }
        });

        combined.sort(function(a, b) {
            return (a.timestamp || 0) - (b.timestamp || 0);
        });

        combined.forEach(function(entry) {
            if (entry.type === 'chat') {
                renderChatMessage(entry.data);
            } else if (entry.type === 'file') {
                addFileMessage({
                    fileId: entry.data.fileId,
                    fileName: entry.data.fileName,
                    fileSize: entry.data.fileSize,
                    fileType: entry.data.fileType,
                    downloadUrl: entry.data.dataUrl,
                    dataUrl: entry.data.dataUrl,
                    from: entry.data.from,
                    nickname: entry.data.nickname,
                    own: entry.data.own,
                    avatar: entry.data.avatar,
                    timestamp: entry.data.timestamp
                }, { skipPersist: true });
            }
        });

        // Scroll to the latest message after rendering history
        // Multiple attempts with increasing delays to ensure scroll works
        scrollMessagesToBottom();
        if (window.requestAnimationFrame) {
            requestAnimationFrame(function() {
                scrollMessagesToBottom();
            });
        }
        setTimeout(function() {
            scrollMessagesToBottom();
        }, 50);
        setTimeout(function() {
            scrollMessagesToBottom();
        }, 200);
    }

    /**
     * Re-render all messages (used when muting/unmuting users)
     */
    function rerenderMessages() {
        renderCombinedHistory();
    }

    /**
     * Generate a simple unique message ID
     */
    function generateMessageId() {
        return 'msg-' + Date.now() + '-' + Math.random().toString(36).substr(2, 8);
    }

    /**
     * Add system message
     */
    function addSystemMessage(message) {
        var messageDiv = document.createElement('div');
        messageDiv.className = 'system-message';

        var content = document.createElement('span');
        content.className = 'system-message-content';
        content.textContent = message;

        messageDiv.appendChild(content);
        elements.messagesContainer.appendChild(messageDiv);
        scrollMessagesToBottom();
    }

    /**
     * Scroll chat to show the newest message with bottom padding.
     */
    function scrollMessagesToBottom() {
        if (!elements.messagesContainer) return;

        // Scroll with offset to prevent message being right at the edge
        // Add 50px of padding at the bottom for better readability
        var scrollHeight = elements.messagesContainer.scrollHeight;
        var containerHeight = elements.messagesContainer.clientHeight;
        var targetScroll = Math.max(0, scrollHeight - containerHeight + 50);

        elements.messagesContainer.scrollTop = targetScroll;
    }

    function isUserNearBottom() {
        if (!elements.messagesContainer) return false;
        var threshold = 80;
        var distanceFromBottom = elements.messagesContainer.scrollHeight - elements.messagesContainer.scrollTop - elements.messagesContainer.clientHeight;
        return distanceFromBottom < threshold;
    }

    /**
     * Clear messages
     */
    function clearMessages() {
        elements.messagesContainer.innerHTML = '';
        Object.keys(fileMessages).forEach(function(fileId) {
            if (fileMessages[fileId] && fileMessages[fileId].url && fileMessages[fileId].revoke) {
                try {
                    URL.revokeObjectURL(fileMessages[fileId].url);
                } catch (e) {}
            }
        });
        fileMessages = {};
    }

    /**
     * Handle file selection
     */
    function handleFileSelect(e) {
        var files = e.target.files;
        if (!files || files.length === 0) return;

        Array.from(files).forEach(function(file) {
            var fileId = WebRTCManager.sendFile(file);
            if (fileId) {
                var localUrl = URL.createObjectURL(file);
                addFileMessage({
                    fileId: fileId,
                    fileName: file.name,
                    fileSize: file.size,
                    fileType: file.type,
                    downloadUrl: localUrl,
                    from: getCurrentAddress(),
                    nickname: getStoredNickname(),
                    own: true,
                    avatar: NFTAvatarManager.getSelectedAvatar(),
                    timestamp: Date.now()
                });
                persistFileBlob(fileId, file);
            }
        });

        e.target.value = '';
    }

    /**
     * Handle canvas image selection
     */
    function handleCanvasImageSelect(e) {
        var file = e.target.files[0];
        if (!file) return;

        var reader = new FileReader();
        reader.onload = function(event) {
            CanvasManager.addImage(event.target.result);
        };
        reader.readAsDataURL(file);
        e.target.value = '';
    }

    /**
     * Handle avatar image upload
     */
    function handleAvatarUpload(e) {
        var file = e.target.files[0];
        if (!file) return;
        if (!file.type || file.type.indexOf('image/') !== 0) {
            e.target.value = '';
            return;
        }

        resizeAvatarImage(file, function(resizedDataUrl) {
            if (!resizedDataUrl) return;

            var avatarData = {
                name: file.name || 'Uploaded Avatar',
                image: resizedDataUrl,
                source: 'upload'
            };

            selectedNFTAvatar = avatarData;
            NFTAvatarManager.setSelectedAvatar(avatarData);

            updateProfileAvatarPreview();
            updateHeaderAvatar();

            broadcastAvatarToPeers();
        });
        e.target.value = '';
    }

    function resizeAvatarImage(file, callback) {
        var reader = new FileReader();
        reader.onload = function(event) {
            var img = new Image();
            img.onload = function() {
                var maxSize = 256;
                var width = img.width || 1;
                var height = img.height || 1;
                var scale = Math.min(1, maxSize / Math.max(width, height));
                var targetWidth = Math.max(1, Math.round(width * scale));
                var targetHeight = Math.max(1, Math.round(height * scale));

                var canvas = document.createElement('canvas');
                canvas.width = targetWidth;
                canvas.height = targetHeight;
                var ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

                var dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                callback(dataUrl);
            };
            img.onerror = function() {
                callback(event.target.result || null);
            };
            img.src = event.target.result;
        };
        reader.onerror = function() {
            callback(null);
        };
        reader.readAsDataURL(file);
    }

    function buildBotPrompt(bot) {
        var prompt = [
            'You are ' + (bot.name || 'a chatbot') + ', a local chatbot in a P2P chat room.',
            'Reply to the user message with a helpful response.',
            'Keep replies concise and friendly.',
            'Respond in English.',
            'Write like a real person, not AI: avoid excessive punctuation, markdown formatting, asterisks (*), dashes (--), and formal patterns.',
            'Be casual and natural in your responses.'
        ];
        if (bot.style) {
            prompt.push('Tone: ' + bot.style + '.');
        }
        if (bot.behavior) {
            prompt.push('Behavior: ' + bot.behavior + '.');
        }
        if (bot.maxChars && bot.maxChars > 0) {
            prompt.push('Keep your response under ' + bot.maxChars + ' characters (including spaces).');
            prompt.push('End with complete sentences only; rewrite shorter instead of trailing off.');
            prompt.push('Do not mention the character limit.');
        }
        return prompt.join(' ');
    }

    function enforceBotReplyLimit(bot, replyText, temperature) {
        if (!replyText || !bot || !bot.maxChars || bot.maxChars <= 0) {
            return Promise.resolve(replyText);
        }
        var limit = bot.maxChars;
        if (replyText.length <= limit) {
            return Promise.resolve(replyText);
        }
        var shortenPrompt = [
            'Rewrite the text to be at most ' + limit + ' characters (including spaces).',
            'Keep complete sentences and end cleanly.',
            'Preserve meaning; remove less important details.',
            'Do not add new information.',
            'Do not mention the limit.'
        ].join(' ');
        return translateMessage(replyText, 'English', shortenPrompt, temperature)
            .then(function(shortened) {
                return shortened || replyText;
            })
            .then(function(shortened) {
                if (shortened.length <= limit) {
                    return shortened;
                }
                var strictPrompt = [
                    'Rewrite the text to be at most ' + limit + ' characters.',
                    'Use complete sentences only and shorten aggressively if needed.',
                    'Preserve meaning and do not add new information.',
                    'Do not mention the limit.'
                ].join(' ');
                return translateMessage(shortened, 'English', strictPrompt, temperature)
                    .then(function(secondPass) {
                        return secondPass || shortened;
                    })
                    .catch(function() {
                        return shortened;
                    });
            })
            .catch(function() {
                return replyText;
            });
    }

    function requestBotReply(bot, message) {
        if (!message || !message.message) {
            return Promise.resolve(null);
        }
        var prompt = buildBotPrompt(bot);
        // Use bot's temperature if defined, otherwise fall back to user's style temperature
        var temperature = (bot.temperature !== undefined && bot.temperature !== null) ? bot.temperature : getStoredStyleTemperature();
        return translateMessage(message.message, 'English', prompt, temperature)
            .then(function(replyText) {
                if (!replyText) return null;
                return enforceBotReplyLimit(bot, replyText, temperature);
            });
    }

    function displayBotMessage(bot, replyText, messageId, translatedText, quotedMessage) {
        if (!replyText) return;
        var botId = bot.id || ('bot-' + Date.now());
        var msgObj = {
            id: messageId,
            message: translatedText || replyText,
            timestamp: Date.now(),
            bot: {
                id: botId,
                name: bot.name || 'Bot',
                avatar: bot.avatar || '',
                ownerAddress: bot.ownerAddress || getCurrentAddress() || ''
            }
        };

        // Add quoted message if provided
        if (quotedMessage) {
            msgObj.quotedMessage = {
                message: quotedMessage.message || '',
                nickname: quotedMessage.nickname || '',
                from: quotedMessage.from || ''
            };
        }

        addChatMessage(msgObj);
    }

    async function sendBotTranslatedMessages(bot, replyText, quotedMessage) {
        if (!replyText) return;
        // Reply length is enforced before this stage to avoid truncating sentences.
        var botId = bot.id || ('bot-' + Date.now());
        var ownerAddress = bot.ownerAddress || getCurrentAddress() || '';
        var meta = {
            id: 'bot-msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
            bot: {
                id: botId,
                name: bot.name || 'Bot',
                avatar: bot.avatar || '',
                ownerAddress: ownerAddress
            }
        };

        // Add quoted message if provided
        if (quotedMessage) {
            meta.quotedMessage = {
                message: quotedMessage.message || '',
                nickname: quotedMessage.nickname || '',
                from: quotedMessage.from || ''
            };
        }

        var baseReply = replyText;
        try {
            var normalizedEnglish = await translatePreservingMentions(replyText, 'English', null, getStoredStyleTemperature());
            if (normalizedEnglish) {
                baseReply = normalizedEnglish;
            }
        } catch (e) {}

        var peers = WebRTCManager.getPeers ? WebRTCManager.getPeers() : [];
        var languageGroups = {};
        peers.forEach(function(peer) {
            var lang = (peer.aiEnabled === false) ? 'English' : (peer.language || 'English');
            if (!languageGroups[lang]) {
                languageGroups[lang] = [];
            }
            languageGroups[lang].push(peer.peerId);
        });

        if (typeof WebRTCManager.sendChatMessage === 'function') {
            var localLang = getViewerTranslationLanguage();
            var localDisplay = baseReply;
            if (localLang !== 'English') {
                try {
                    var translatedLocal = await translatePreservingMentions(baseReply, localLang, null, getStoredStyleTemperature());
                    if (translatedLocal) {
                        localDisplay = translatedLocal;
                    }
                } catch (e) {}
            }
            var metaForSend = Object.assign({}, meta, {
                originalMessage: baseReply,
                translatedLanguage: 'English',
                localMessage: localDisplay
            });
            WebRTCManager.sendChatMessage(baseReply, metaForSend);
        }

        displayBotMessage(bot, baseReply, meta.id, localDisplay, quotedMessage);
    }

    function addBotReplyMessage(bot, replyText, quotedMessage) {
        if (!replyText) return;
        sendBotTranslatedMessages(bot, replyText, quotedMessage);
    }

    function initBotBuilderApp() {
        if (!window.BotBuilderApp || typeof window.BotBuilderApp.init !== 'function') {
            return;
        }
        window.BotBuilderApp.init({
            resizeAvatarImage: resizeAvatarImage,
            onBotsUpdated: function() {
                updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
            },
            requestReply: requestBotReply,
            onBotReply: addBotReplyMessage,
            getCurrentAddress: getCurrentAddress,
            getOwnerAddress: getCurrentAddress,
            addressesEqual: addressesEqual,
            getChainType: function() {
                return AuthManager.getChainType ? AuthManager.getChainType() : 'evm';
            },
            getNetwork: function() {
                return AuthManager.getNetwork ? AuthManager.getNetwork() : 'eth-mainnet';
            },
            getNativeSymbol: function() {
                var chainType = AuthManager.getChainType ? AuthManager.getChainType() : 'evm';
                if (chainType === 'solana') {
                    return 'SOL';
                }
                if (window.WalletManager && WalletManager.EVM_NETWORKS) {
                    var networkKey = AuthManager.getNetwork ? AuthManager.getNetwork() : 'eth-mainnet';
                    var config = WalletManager.EVM_NETWORKS[networkKey];
                    if (config && config.nativeCurrency && config.nativeCurrency.symbol) {
                        return config.nativeCurrency.symbol;
                    }
                }
                return 'ETH';
            },
            getRecentMessages: function(limit) {
                // Return last N messages for context analysis
                var msgs = document.querySelectorAll('.message:not(.system-message)');
                var result = [];
                var count = Math.min(limit || 5, msgs.length);
                for (var i = Math.max(0, msgs.length - count); i < msgs.length; i++) {
                    var msg = msgs[i];
                    var body = msg.querySelector('.message-body');
                    var sender = msg.querySelector('.message-sender');
                    if (body && sender) {
                        var text = body.textContent || '';
                        // Extract just the message text without quote if present
                        var quote = msg.querySelector('.message-quote');
                        if (quote) {
                            text = text.replace(quote.textContent, '').trim();
                        }
                        if (text) {
                            result.push({
                                message: text,
                                nickname: sender.textContent.replace('bot', '').trim()
                            });
                        }
                    }
                }
                return result;
            },
            broadcastBotRegistry: function() {
                if (typeof window.BotBuilderApp.getBots === 'function' && WebRTCManager.broadcastBotRegistry) {
                    var bots = window.BotBuilderApp.getBots();
                    WebRTCManager.broadcastBotRegistry(bots);
                }
            },
            onOpen: function() {
                if (elements.basAppsModal && elements.basAppsModal.classList.contains('active')) {
                    closeBasAppsModal();
                }
            }
        });
    }

    function initInviteAgentApp() {
        if (!window.InviteAgentApp || typeof window.InviteAgentApp.init !== 'function') {
            return;
        }
        window.InviteAgentApp.init({
            getSelectedToken: function() {
                return WebRTCManager.getSelectedToken ? WebRTCManager.getSelectedToken() : AuthManager.getSelectedToken();
            },
            getChainType: function() {
                return AuthManager.getChainType ? AuthManager.getChainType() : 'evm';
            },
            onOpen: function() {
                if (elements.basAppsModal && elements.basAppsModal.classList.contains('active')) {
                    closeBasAppsModal();
                }
            }
        });
    }

    function handleBotResponses(message) {
        if (window.BotBuilderApp && typeof window.BotBuilderApp.handleIncomingMessage === 'function') {
            window.BotBuilderApp.handleIncomingMessage(message);
        }
    }

    function updateRemoteBotRegistry(message, peers) {
        if (!message || !message.bot || !message.bot.id) {
            return;
        }
        var botId = message.bot.id;
        var myAddress = getCurrentAddress();
        var botOwnerAddress = message.bot.ownerAddress || message.from || '';
        if (botOwnerAddress && myAddress && addressesEqual(botOwnerAddress, myAddress)) {
            return;
        }
        remoteBots[botId] = {
            id: botId,
            name: message.bot.name || message.nickname || 'Bot',
            avatar: message.bot.avatar || '',
            ownerAddress: botOwnerAddress,
            temperature: message.bot.temperature || 0.7,
            responseDelay: message.bot.responseDelay || 1000,
            rentExpiresAt: message.bot.rentExpiresAt || 0
        };

        if (Array.isArray(peers)) {
            pruneRemoteBots(peers);
        }
    }

    function pruneRemoteBots(peers) {
        var knownAddresses = {};
        var myAddress = getCurrentAddress();
        if (myAddress) {
            knownAddresses[myAddress] = true;
        }
        peers.forEach(function(peer) {
            if (peer && peer.address) {
                knownAddresses[peer.address] = true;
            }
        });
        Object.keys(remoteBots).forEach(function(botId) {
            var ownerAddress = remoteBots[botId].ownerAddress;
            if (ownerAddress && !knownAddresses[ownerAddress]) {
                delete remoteBots[botId];
            }
        });
    }

    /**
     * Update peers list UI
     */
    function updatePeersList(peers) {
        elements.peersList.innerHTML = '';
        pruneRemoteBots(peers);

        // Add self first
        var myAddress = getCurrentAddress();
        var uniquePeers = dedupePeersByAddress(peers, myAddress);
        if (myAddress) {
            var myNickname = getStoredNickname();
            addPeerToList({
                address: myAddress,
                nickname: myNickname,
                connected: true,
                active: !document.hidden,
                statusIcon: getStoredStatusIcon(),
                isSelf: true,
                avatar: NFTAvatarManager.getSelectedAvatar()
            });
        }

        // Add regular peers (users) second
        uniquePeers.forEach(function(peer) {
            addPeerToList(peer);
        });

        // Collect all bots
        var botCount = 0;
        var allBots = [];
        if (myAddress && window.BotBuilderApp && typeof window.BotBuilderApp.getBots === 'function') {
            var bots = window.BotBuilderApp.getBots();
            bots.forEach(function(bot) {
                // Only show bots with active rent
                var now = Date.now();
                var rentExpiresAt = bot && bot.rentExpiresAt ? bot.rentExpiresAt : 0;
                if (rentExpiresAt > now) {
                    botCount += 1;
                    allBots.push({
                        address: 'bot:' + (bot.id || ''),
                        nickname: bot.name,
                        connected: true,
                        isBot: true,
                        ownerAddress: bot.ownerAddress || myAddress,
                        avatar: bot.avatar ? { image: bot.avatar } : null
                    });
                }
            });
        }

        Object.keys(remoteBots).forEach(function(botId) {
            var bot = remoteBots[botId];
            if (!bot) return;
            if (myAddress && bot.ownerAddress && addressesEqual(bot.ownerAddress, myAddress)) {
                return;
            }
            // Only show remote bots with active rent
            var now = Date.now();
            var rentExpiresAt = bot && bot.rentExpiresAt ? bot.rentExpiresAt : 0;
            if (rentExpiresAt > now) {
                botCount += 1;
                allBots.push({
                    address: 'bot:' + (bot.id || botId),
                    nickname: bot.name,
                    connected: true,
                    isBot: true,
                    ownerAddress: bot.ownerAddress || '',
                    avatar: bot.avatar ? { image: bot.avatar } : null
                });
            }
        });

        // Add bots at the end (no separators)
        allBots.forEach(function(bot) {
            addPeerToList(bot);
        });

        var selectedToken = WebRTCManager.getSelectedToken ? WebRTCManager.getSelectedToken() : null;
        if (!selectedToken || !selectedToken.address) {
            var totalCount = uniquePeers.length + (myAddress ? 1 : 0) + botCount;
            elements.peerCount.textContent = totalCount + ' peer' + (totalCount !== 1 ? 's' : '');
        }
    }

    /**
     * Add a peer to the peers list UI
     */
    function addPeerToList(peer) {
        var li = document.createElement('li');
        li.className = 'peer-item' + (peer.isSelf ? ' self' : '') + (peer.isBot ? ' bot' : '');

        var avatar = document.createElement('div');
        avatar.className = 'peer-avatar';
        var defaultGradient = WalletManager.generateAvatarGradient(peer.address);

        if (peer.avatar && peer.avatar.image) {
            avatar.style.background = 'none';
            var avatarImg = document.createElement('img');
            avatarImg.src = peer.avatar.image;
            avatarImg.alt = (peer.nickname || 'Peer') + ' avatar';
            avatarImg.onerror = function() {
                avatar.removeChild(this);
                avatar.style.background = defaultGradient;
            };
            avatar.appendChild(avatarImg);
        } else {
            avatar.style.background = defaultGradient;
        }

        var name = document.createElement('span');
        name.className = 'peer-name';
        var nameText = document.createElement('span');
        nameText.className = 'peer-name-text';
        var displayName = peer.nickname || WalletManager.formatAddressShort(peer.address);
        var listName = peer.isSelf ? displayName + ' (you)' : displayName;
        var modalName = peer.isSelf ? displayName + ' (you)' : displayName;
        if (peer.isBot) {
            modalName = displayName + ' (bot)';
        }
        if (peer.isBot) {
            listName = displayName;
        }
        nameText.textContent = listName;
        name.appendChild(nameText);
        if (isUserMuted(peer.address)) {
            var muteIcon = document.createElement('img');
            muteIcon.className = 'peer-mute-icon';
            muteIcon.src = 'img/icons/mute.svg';
            muteIcon.alt = 'Muted';
            name.appendChild(muteIcon);
        }
        if (peer.isBot) {
            var badge = document.createElement('span');
            badge.className = 'peer-bot-badge';
            badge.textContent = 'bot';
            name.appendChild(badge);
        }

        var status = document.createElement('span');
        status.className = 'peer-status';
        var statusColor = getStatusColorByActive(peer.active);
        var statusIcon = normalizeStatusIconName(peer.statusIcon);
        applyStatusIconStyles(status, !peer.isBot ? statusIcon : '', statusColor);

        li.appendChild(avatar);
        li.appendChild(name);
        li.appendChild(status);
        li.dataset.peerName = modalName;
        li.dataset.peerAddress = peer.address || '';
        li.dataset.peerAvatar = peer.avatar && peer.avatar.image ? peer.avatar.image : '';
        if (peer.isBot) {
            li.dataset.peerIsBot = 'true';
            li.dataset.peerOwnerAddress = peer.ownerAddress || '';
        }
        elements.peersList.appendChild(li);
    }

    /**
     * Handle wallet events
     */
    function handleWalletEvent(event, data) {
        switch (event) {
            case 'connected':
                if (data && data.address) {
                    sessionAddress = data.address;
                    updateHeaderAddressDisplay(data.address);
                    updateHeaderAvatar();
                    updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
                }
                break;
            case 'disconnected':
                handleDisconnect();
                break;
            case 'accountChanged':
                handleDisconnect();
                addSystemMessage('Account changed. Please reconnect.');
                break;
            case 'wrongNetwork':
                addSystemMessage('Please switch to Ethereum Mainnet');
                break;
        }
    }

    /**
     * Handle auth events
     */
    function handleAuthEvent(event, data) {
        switch (event) {
            case 'sessionEnded':
            case 'sessionInvalid':
                handleDisconnect();
                setLoginStatus('Session expired. Please reconnect.', 'error');
                break;
            case 'tokenBalanceZero':
                handleDisconnect();
                setLoginStatus('Token balance is zero. Access revoked.', 'error');
                break;
        }
    }

    /**
     * Handle WebRTC events
     */
    function handleRTCEvent(event, data) {
        switch (event) {
            case 'signalConnected':
                updateConnectionStatus(true);
                break;
            case 'signalDisconnected':
                updateConnectionStatus(false);
                break;
            case 'channelOpen':
                if (data.channel === 'messages') {
                    // Send data with staggered delays to avoid buffer overflow
                    // CRITICAL: Channel needs time to stabilize before receiving large payloads
                    // Start with initial delay to prevent "Failure to send data" errors
                    var delay = 300; // Initial delay for channel to stabilize

                    // Send own avatar first (needed before chat history)
                    setTimeout(function() {
                        sendAvatarToPeer(data.peerId);
                    }, delay);

                    // Send nickname after avatar
                    delay += 50;
                    setTimeout(function() {
                        sendNicknameToPeer(data.peerId);
                    }, delay);

                    // Send presence after nickname
                    delay += 50;
                    if (typeof WebRTCManager.sendPresence === 'function') {
                        setTimeout(function() {
                            WebRTCManager.sendPresence(!document.hidden, getStoredStatusIcon());
                        }, delay);
                    }

                    // Send avatars of all OTHER peers BEFORE chat history
                    // This is critical: new peer needs avatars loaded before rendering chat history
                    delay += 50;
                    var otherPeersCount = 0;
                    if (typeof WebRTCManager.sendAvatarUpdateToPeer === 'function') {
                        var peers = WebRTCManager.getPeers ? WebRTCManager.getPeers() : [];
                        var otherPeers = peers.filter(function(peer) {
                            return peer.peerId !== data.peerId && peer.avatar;
                        });
                        otherPeersCount = otherPeers.length;

                        otherPeers.forEach(function(peer, index) {
                            setTimeout(function() {
                                WebRTCManager.sendAvatarUpdateToPeer(data.peerId, {
                                    address: peer.address,
                                    avatar: peer.avatar
                                });
                            }, delay + (index * 30));
                        });
                    }

                    // Send chat history AFTER avatars are sent
                    delay += (otherPeersCount * 30) + 50;
                    setTimeout(function() {
                        sendChatHistoryToPeer(data.peerId);
                    }, delay);

                    // Send language preference
                    delay += 200;
                    if (typeof WebRTCManager.sendUserPreferencesToPeer === 'function') {
                        setTimeout(function() {
                            WebRTCManager.sendUserPreferencesToPeer(data.peerId, {
                                language: getStoredLanguage(),
                                aiEnabled: isAiEnabled(),
                                statusIcon: getStoredStatusIcon()
                            });
                        }, delay);
                    }

                    // Send bot registry last (both local and remote bots)
                    delay += 50;
                    if (typeof WebRTCManager.sendBotRegistryToPeer === 'function' && window.BotBuilderApp && typeof window.BotBuilderApp.getBots === 'function') {
                        setTimeout(function() {
                            var bots = window.BotBuilderApp.getBots();
                            WebRTCManager.sendBotRegistryToPeer(data.peerId, bots);

                            // Also send remote bots from other peers so new peer sees all active bots
                            // BUT filter out bots owned by the connecting peer (to avoid duplicates)
                            if (typeof WebRTCManager.sendRemoteBotsToPeer === 'function') {
                                WebRTCManager.sendRemoteBotsToPeer(data.peerId, remoteBots, getCurrentAddress());
                            }
                        }, delay);
                    }
                }
                break;
            case 'peersUpdated':
                updatePeersList(data.peers);
                // Fallback sync: handle rare cases where channelOpen sync is missed or out of order
                schedulePeerSync(data.peers);
                break;
            case 'requestSync':
                // A peer is requesting sync (usually after reload)
                // Fallback sync for reload edge cases
                schedulePeerSync(data.peers);
                debugLog('Peer requesting sync - scheduling fallback sync');
                break;
            case 'peerJoined':
                addSystemMessage((data.nickname || WalletManager.formatAddressShort(data.address)) + ' entered the room');
                // Don't send data here - wait for channelOpen event which handles it with proper staggering
                break;
            case 'peerLeft':
                addSystemMessage((data.nickname || WalletManager.formatAddressShort(data.address) || 'A peer') + ' left the room');
                break;
            case 'chatMessage':
                updateRemoteBotRegistry(data, WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
                addChatMessage(data);
                handleBotResponses(data);
                break;
            case 'chatHistory':
                if (Array.isArray(data.history)) {
                    data.history.forEach(function(entry) {
                        if (entry) {
                            updateRemoteBotRegistry(entry, WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
                            addChatMessage(entry);
                        }
                    });
                }
                break;
            case 'chatDelete':
                removeChatMessageById(data.id, false);
                break;
            case 'chatReaction':
                applyReactionUpdate(data.id, data.emoji, data.reactor || data.from, data.action || 'add');
                break;
            case 'fileOffer':
                handleFileOffer(data);
                break;
            case 'fileChunk':
                handleFileChunk(data);
                break;
            case 'fileComplete':
                handleFileComplete(data);
                break;
            case 'fileSendProgress':
                updateFileSendProgress(data);
                break;
            case 'fileSent':
                // Hide progress bar after file is completely sent
                updateFileProgress(data.fileId, 0);
                break;
            case 'fileDelete':
                removeFileMessageById(data.fileId, false);
                break;
            case 'avatarUpdated':
                updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
                break;
            case 'botRegistryUpdate':
                // Update remote bots registry with received bots from peer
                var ownerAddress = data.from || data.ownerAddress || '';
                var myAddress = getCurrentAddress();
                var isRemoteSync = data.sourceAddress === 'remote-sync';

                // For direct owner updates, replace that owner's set.
                // For remote-sync updates, merge only (do not wipe sender-owned bots).
                if (!isRemoteSync) {
                    Object.keys(remoteBots).forEach(function(botId) {
                        if (remoteBots[botId].ownerAddress === ownerAddress) {
                            delete remoteBots[botId];
                        }
                    });
                }

                // Then add new bots from the update
                if (Array.isArray(data.bots)) {
                    data.bots.forEach(function(bot) {
                        if (bot && bot.id) {
                            if (myAddress && bot.ownerAddress && addressesEqual(bot.ownerAddress, myAddress)) {
                                return;
                            }
                            remoteBots[bot.id] = {
                                id: bot.id,
                                name: bot.name || 'Bot',
                                avatar: bot.avatar || '',
                                ownerAddress: bot.ownerAddress || ownerAddress || '',
                                temperature: bot.temperature || 0.7,
                                responseDelay: bot.responseDelay || 1000,
                                rentExpiresAt: bot.rentExpiresAt || 0
                            };
                        }
                    });
                }
                if (myAddress) {
                    Object.keys(remoteBots).forEach(function(botId) {
                        if (remoteBots[botId] && remoteBots[botId].ownerAddress && addressesEqual(remoteBots[botId].ownerAddress, myAddress)) {
                            delete remoteBots[botId];
                        }
                    });
                }
                // Update peers list to reflect new remote bots
                updatePeersList(WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
                break;
            case 'kicked':
                debugLog('Kicked from room:', data.reason);

                // If kicked because no longer own token, clear it and show token selection
                if (data.reason && data.reason.indexOf('no longer own') !== -1) {
                    AuthManager.clearLastRoom();
                    debugLog('Cleared invalid token from storage');

                    // Disconnect gracefully
                    try { WebRTCManager.disconnect(); } catch (e) {}

                    // Show token selection screen instead of error
                    if (sessionAddress) {
                        debugLog('Showing token selection after token validation failed');
                        AuthManager.discoverTokens(sessionAddress)
                            .then(function(tokens) {
                                showTokenSelectionScreen(tokens, sessionAddress, getStoredNickname());
                                setLoginStatus('Token no longer valid. Please select another token.', 'warning');
                            })
                            .catch(function(error) {
                                console.error('Failed to discover tokens:', error);
                                setLoginStatus('Token invalid. Please reconnect.', 'error');
                            });
                    } else {
                        handleDisconnect();
                        setLoginStatus('Token no longer valid. Please reconnect.', 'error');
                    }
                } else {
                    handleDisconnect();
                    setLoginStatus('Disconnected: ' + data.reason, 'error');
                }
                break;
        }
    }

    /**
     * Handle canvas events
     */
    function handleCanvasEvent(event, data) {
        if (event === 'toolChanged') {
            if (data && data.tool) {
                setActiveToolButton(data.tool);
            }
        }
    }

    /**
     * Update connection status UI
     */
    function updateConnectionStatus(connected) {
        if (!elements.connectionDot || !elements.connectionText) return;

        var dot = elements.connectionDot;
        var statusIcon = getStoredStatusIcon();
        var statusColor = getStatusColorByActive(!document.hidden);

        dot.className = 'status-dot';

        if (connected) {
            elements.connectionText.textContent = 'Connected';
            applyStatusIconStyles(dot, statusIcon, statusColor);
            if (!statusIcon) dot.classList.add('connected');
            return;
        }

        dot.classList.add('disconnected');
        applyStatusIconStyles(dot, '', '#ff4444');
        elements.connectionText.textContent = 'Disconnected';
    }

    /**
     * Handle incoming file offer
     */
    function handleFileOffer(data) {
        receivingFiles[data.fileId] = {
            fileName: data.fileName,
            fileSize: data.fileSize,
            fileType: data.fileType,
            from: data.from || '',
            nickname: data.nickname || '',
            avatar: data.avatar || null,
            chunks: [],
            totalChunks: 0
        };
    }

    /**
     * Handle incoming file chunk
     */
    function handleFileChunk(data) {
        var fileData = receivingFiles[data.fileId];
        if (!fileData) return;

        fileData.chunks[data.index] = data.chunk;
        fileData.totalChunks = data.total;

        var progress = ((Object.keys(fileData.chunks).length / data.total) * 100);

        // Show placeholder message with progress if first chunk
        if (Object.keys(fileData.chunks).length === 1) {
            addFileMessage({
                fileId: data.fileId,
                fileName: fileData.fileName,
                fileSize: fileData.fileSize,
                fileType: fileData.fileType,
                downloadUrl: 'javascript:void(0)',
                from: fileData.from,
                nickname: fileData.nickname,
                own: false,
                avatar: fileData.avatar,
                timestamp: Date.now()
            }, { skipPersist: true, skipImage: true });
        }

        updateFileProgress(data.fileId, progress);
    }

    /**
     * Handle file transfer complete
     */
    function handleFileComplete(data) {
        var fileData = receivingFiles[data.fileId];
        if (!fileData) return;

        // Reassemble file
        var chunks = [];
        for (var i = 0; i < fileData.totalChunks; i++) {
            if (fileData.chunks[i]) {
                chunks.push(WebRTCManager.base64ToArrayBuffer(fileData.chunks[i]));
            }
        }

        var blob = new Blob(chunks, { type: fileData.fileType || 'application/octet-stream' });
        var url = URL.createObjectURL(blob);

        // Hide progress bar
        updateFileProgress(data.fileId, 0);

        // Update existing placeholder with real download URL
        var existingFileMsg = fileMessages[data.fileId];
        if (existingFileMsg && existingFileMsg.messageDiv) {
            var fileLink = existingFileMsg.messageDiv.querySelector('.message-file');
            if (fileLink) {
                fileLink.href = url;

                // Check if this is an image and update/create preview
                var isImage = isImageFile(fileData.fileType, fileData.fileName);
                if (isImage) {
                    fileLink.removeAttribute('download');
                } else {
                    fileLink.download = fileData.fileName;
                }
                if (isImage) {
                    var img = fileLink.querySelector('img');
                    if (img) {
                        // Image already exists, just update src
                        img.src = url;
                    } else {
                        // Need to replace file icon with image preview
                        var oldIcon = fileLink.querySelector('.file-icon');
                        if (oldIcon) {
                            oldIcon.remove();
                        }

                        // Add image-file class
                        fileLink.classList.add('image-file');

                        // Create preview div and image
                        var preview = document.createElement('div');
                        preview.className = 'file-preview';
                        var newImg = document.createElement('img');
                        newImg.className = 'file-preview-image';
                        newImg.src = url;
                        newImg.alt = fileData.fileName;
                        preview.appendChild(newImg);

                        // Insert preview at the beginning (before file-info)
                        var fileInfo = fileLink.querySelector('.file-info');
                        if (fileInfo) {
                            fileLink.insertBefore(preview, fileInfo);
                        } else {
                            fileLink.insertBefore(preview, fileLink.firstChild);
                        }
                    }
                }
            }
            existingFileMsg.url = url;
            existingFileMsg.revoke = true;
        } else {
            // Fallback: create new message if placeholder doesn't exist
            addFileMessage({
                fileId: data.fileId,
                fileName: fileData.fileName,
                fileSize: fileData.fileSize,
                fileType: fileData.fileType,
                downloadUrl: url,
                from: fileData.from,
                nickname: fileData.nickname,
                own: fileData.from === getCurrentAddress(),
                avatar: fileData.avatar,
                timestamp: Date.now()
            });
        }

        persistFileBlob(data.fileId, blob);

        delete receivingFiles[data.fileId];
    }

    /**
     * Update file progress inline
     */
    function updateFileProgress(fileId, progress) {
        var fileData = fileMessages[fileId];
        if (!fileData || !fileData.progressContainer) return;

        if (progress > 0) {
            fileData.progressContainer.style.display = 'block';
            fileData.progressBar.style.width = progress + '%';
        } else {
            fileData.progressContainer.style.display = 'none';
        }
    }

    function updateFileSendProgress(data) {
        updateFileProgress(data.fileId, data.progress);
    }

    /**
     * Store file message locally (deduplicated)
     */
    function storeFileMessage(fileEntry) {
        if (!fileEntry || !fileEntry.fileId) {
            return false;
        }

        if (fileHistoryIndex[fileEntry.fileId]) {
            return false;
        }

        if (fileHistory.length >= FILE_HISTORY_LIMIT) {
            var removed = fileHistory.shift();
            if (removed && removed.fileId) {
                delete fileHistoryIndex[removed.fileId];
                removeRenderedFileNodeById(removed.fileId);
                if (fileMessages[removed.fileId] && fileMessages[removed.fileId].url && fileMessages[removed.fileId].revoke) {
                    try {
                        URL.revokeObjectURL(fileMessages[removed.fileId].url);
                    } catch (e) {}
                }
                delete fileMessages[removed.fileId];
            }
        }

        fileHistory.push(fileEntry);
        fileHistoryIndex[fileEntry.fileId] = true;
        persistFileHistory();

        return true;
    }

    /**
     * Update stored file entry with data URL
     */
    function updateFileMessageDataUrl(fileId, dataUrl) {
        if (!fileId || !dataUrl) return;

        for (var i = 0; i < fileHistory.length; i++) {
            if (fileHistory[i].fileId === fileId) {
                fileHistory[i].dataUrl = dataUrl;
                persistFileHistory();
                return;
            }
        }
    }

    /**
     * Persist a blob to localStorage as data URL
     */
    function persistFileBlob(fileId, blob) {
        if (!fileId || !blob) return;
        if (blob.size && blob.size > FILE_DATA_URL_MAX_BYTES) return;

        var reader = new FileReader();
        reader.onload = function(event) {
            var dataUrl = event.target && event.target.result ? event.target.result : null;
            if (!dataUrl) return;
            if (typeof dataUrl === 'string' && dataUrl.length > FILE_DATA_URL_MAX_BYTES * 2) {
                return;
            }
            updateFileMessageDataUrl(fileId, dataUrl);
        };
        reader.readAsDataURL(blob);
    }

    /**
     * Add file message to chat
     */
    function addFileMessage(fileData, options) {
        options = options || {};
        if (!fileData) return;

        var fileId = fileData.fileId || generateMessageId();
        if (fileMessages[fileId]) return;

        var fileName = fileData.fileName || 'file';
        var fileSizeLabel = typeof fileData.fileSize === 'number' ? formatFileSize(fileData.fileSize) : (fileData.fileSize || '');
        var isImage = isImageFile(fileData.fileType, fileName);
        var fromAddress = fileData.from || getCurrentAddress() || '';
        var nickname = fileData.nickname || (fromAddress ? WalletManager.formatAddressShort(fromAddress) : '');
        var timestamp = fileData.timestamp || Date.now();
        var avatarData = fileData.avatar || resolvePeerAvatar(fromAddress);
        var downloadUrl = fileData.downloadUrl || fileData.dataUrl;
        if (!downloadUrl) return;

        var messageDiv = document.createElement('div');
        messageDiv.className = 'message' + (fileData.own ? ' own' : '');
        messageDiv.dataset.fileId = fileId;

        var avatar = document.createElement('div');
        avatar.className = 'message-avatar';
        var gradient = WalletManager.generateAvatarGradient(fromAddress);

        if (avatarData && avatarData.image) {
            avatar.style.background = 'none';
            var avatarImg = document.createElement('img');
            avatarImg.src = avatarData.image;
            avatarImg.alt = (nickname || 'Avatar') + ' avatar';
            avatarImg.onerror = function() {
                if (this.parentElement) {
                    this.parentElement.removeChild(this);
                    avatar.style.background = gradient;
                }
            };
            avatar.appendChild(avatarImg);
        } else {
            avatar.style.background = gradient;
        }

        var content = document.createElement('div');
        content.className = 'message-content';

        var header = document.createElement('div');
        header.className = 'message-header';

        var sender = document.createElement('span');
        sender.className = 'message-sender';
        sender.textContent = nickname || WalletManager.formatAddressShort(fromAddress);

        var time = document.createElement('span');
        time.className = 'message-time';
        time.textContent = formatTime(timestamp);

        header.appendChild(sender);
        header.appendChild(time);

        if (fileData.own) {
            var deleteBtn = document.createElement('button');
            deleteBtn.className = 'message-delete';
            deleteBtn.setAttribute('title', 'Delete file');
            deleteBtn.innerHTML = getDeleteIconSvg();
            header.appendChild(deleteBtn);
        }

        var body = document.createElement('div');
        body.className = 'message-body file-body';

        var fileLink = document.createElement('a');
        fileLink.className = 'message-file' + (isImage && !options.skipImage ? ' image-file' : '');
        fileLink.href = downloadUrl;
        if (isImage && !options.skipImage) {
            fileLink.removeAttribute('download');
        } else {
            fileLink.download = fileName;
        }

        if (isImage && !options.skipImage) {
            var preview = document.createElement('div');
            preview.className = 'file-preview';
            var img = document.createElement('img');
            img.className = 'file-preview-image';
            img.src = downloadUrl;
            img.alt = fileName;
            img.addEventListener('load', scrollMessagesToBottom);
            img.addEventListener('error', scrollMessagesToBottom);
            preview.appendChild(img);
            fileLink.appendChild(preview);
        } else {
            var icon = document.createElement('div');
            icon.className = 'file-icon';
            icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13,2 13,9 20,9"/></svg>';
            fileLink.appendChild(icon);
        }

        var info = document.createElement('div');
        info.className = 'file-info';

        var name = document.createElement('div');
        name.className = 'file-name';
        name.textContent = fileName;

        var size = document.createElement('div');
        size.className = 'file-size';
        size.textContent = fileSizeLabel;

        info.appendChild(name);
        if (fileSizeLabel) {
            info.appendChild(size);
        }

        fileLink.appendChild(info);
        body.appendChild(fileLink);

        // Add inline progress bar
        var progressContainer = document.createElement('div');
        progressContainer.className = 'file-progress-container';
        progressContainer.style.display = 'none';
        var progressBar = document.createElement('div');
        progressBar.className = 'file-progress-bar';
        progressBar.style.width = '0%';
        progressContainer.appendChild(progressBar);
        body.appendChild(progressContainer);

        content.appendChild(header);
        content.appendChild(body);
        messageDiv.appendChild(avatar);
        messageDiv.appendChild(content);

        elements.messagesContainer.appendChild(messageDiv);
        scrollMessagesToBottom();

        fileMessages[fileId] = {
            url: downloadUrl,
            revoke: downloadUrl.indexOf('blob:') === 0,
            messageDiv: messageDiv,
            progressContainer: progressContainer,
            progressBar: progressBar
        };

        if (!options.skipPersist) {
            storeFileMessage({
                fileId: fileId,
                fileName: fileName,
                fileSize: typeof fileData.fileSize === 'number' ? fileData.fileSize : null,
                fileType: fileData.fileType || '',
                from: fromAddress,
                nickname: fileData.nickname || '',
                own: !!fileData.own,
                avatar: avatarData || null,
                timestamp: timestamp,
                dataUrl: fileData.dataUrl || (downloadUrl.indexOf('data:') === 0 ? downloadUrl : null)
            });
        }
    }

    /**
     * Show file transfer modal
     */
    function showFileModal(info, progress) {
        elements.fileTransferInfo.textContent = info;
        elements.fileProgress.style.width = progress + '%';
        elements.fileStatus.textContent = Math.round(progress) + '%';
        elements.fileModal.classList.add('active');
    }

    /**
     * Update file modal
     */
    function updateFileModal(info, progress) {
        elements.fileTransferInfo.textContent = info;
        elements.fileProgress.style.width = progress + '%';
        elements.fileStatus.textContent = Math.round(progress) + '%';
    }

    /**
     * Close file modal
     */
    function closeFileModal() {
        elements.fileModal.classList.remove('active');
    }

    /**
     * Open image viewer modal
     */
    function openImageViewerModal(src) {
        if (!elements.imageViewerModal || !elements.imageViewerImage) {
            return;
        }

        elements.imageViewerImage.src = src;
        elements.imageViewerImage.alt = 'Preview image';
        elements.imageViewerModal.classList.add('active');
    }

    /**
     * Close image viewer modal
     */
    function closeImageViewerModal() {
        if (!elements.imageViewerModal || !elements.imageViewerImage) {
            return;
        }

        elements.imageViewerModal.classList.remove('active');
        elements.imageViewerImage.removeAttribute('src');
    }

    /**
     * Open profile modal
     */
    function openProfileModal() {
        // Load current values
        var storedNickname = localStorage.getItem(STORAGE_KEYS.nickname) || '';
        elements.profileNickname.value = storedNickname;

        // Load AI settings
        var storedLanguage = getStoredLanguage();
        var storedStyle = localStorage.getItem(STORAGE_KEYS.style) || '';
        var storedStyleTemperature = getStoredStyleTemperature();
        var aiEnabled = localStorage.getItem(STORAGE_KEYS.aiEnabled) === 'true';
        var storedTheme = getStoredTheme();

        elements.profileLanguage.value = storedLanguage;
        elements.profileStyle.value = storedStyle;
        elements.profileAiEnabled.checked = aiEnabled;
        updateThemeToggleState(storedTheme);
        updateTemperatureToggleState(storedStyleTemperature);

        // Update AI fields visibility
        updateAiFieldsVisibility(aiEnabled);

        // Update avatar preview
        updateProfileAvatarPreview();

        elements.profileModal.classList.add('active');
    }

    /**
     * Update AI fields visibility based on toggle
     */
    function updateAiFieldsVisibility(enabled) {
        if (enabled) {
            elements.aiLanguageField.classList.remove('hidden');
            elements.aiStyleField.classList.remove('hidden');
            elements.aiTemperatureField.classList.remove('hidden');
        } else {
            elements.aiLanguageField.classList.add('hidden');
            elements.aiStyleField.classList.add('hidden');
            elements.aiTemperatureField.classList.add('hidden');
        }
    }

    /**
     * Close profile modal
     */
    function closeProfileModal() {
        elements.profileModal.classList.remove('active');
    }

    function closeNftAvatarModal() {
        if (elements.nftAvatarModal) {
            elements.nftAvatarModal.classList.remove('active');
        }
    }

    function openNftAvatarModal() {
        if (!elements.nftAvatarModal || !elements.nftAvatarList || !elements.nftAvatarStatus) {
            return;
        }

        elements.nftAvatarModal.classList.add('active');
        elements.nftAvatarStatus.textContent = 'Loading NFTs from wallet...';
        elements.nftAvatarList.innerHTML = '';

        var address = getCurrentAddress();
        if (!address) {
            elements.nftAvatarStatus.textContent = 'Wallet is not connected.';
            return;
        }

        AuthManager.discoverTokens(address)
            .then(function(tokens) {
                var nftTokens = (tokens || []).filter(function(token) {
                    if (!token || token.isMainLobby) return false;
                    return !!token.image;
                });

                profileNftOptions = nftTokens;
                renderNftAvatarOptions();
            })
            .catch(function(error) {
                profileNftOptions = [];
                elements.nftAvatarStatus.textContent = (error && error.message) ? error.message : 'Failed to load NFTs';
            });
    }

    function renderNftAvatarOptions() {
        if (!elements.nftAvatarList || !elements.nftAvatarStatus) return;

        if (!profileNftOptions.length) {
            elements.nftAvatarList.innerHTML = '<div class="nft-avatar-empty">No NFTs found in this wallet.</div>';
            elements.nftAvatarStatus.textContent = 'No NFTs available for avatar selection.';
            return;
        }

        elements.nftAvatarStatus.textContent = 'Select an avatar from your wallet.';
        elements.nftAvatarList.innerHTML = profileNftOptions.map(function(token) {
            var tokenName = token.name || token.symbol || shortenAddress(token.address, 6, 6);
            var imageMarkup = token.image
                ? '<img src="' + escapeHtml(token.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
                : '<span class="nft-avatar-option-fallback">NFT</span>';

            return '<button type="button" class="nft-avatar-option" data-address="' + escapeHtml(token.address) + '">' +
                   '  <span class="nft-avatar-option-image">' + imageMarkup + '</span>' +
                   '  <span class="nft-avatar-option-name">' + escapeHtml(tokenName) + '</span>' +
                   '  <span class="nft-avatar-option-address">' + escapeHtml(shortenAddress(token.address, 4, 4)) + '</span>' +
                   '</button>';
        }).join('');
    }

    function handleNftAvatarSelect(e) {
        var item = e.target ? e.target.closest('.nft-avatar-option') : null;
        if (!item) return;

        var mint = item.dataset.address;
        if (!mint) return;

        var token = profileNftOptions.find(function(option) {
            return option && option.address === mint;
        });
        if (!token) return;

        var avatarData = {
            name: token.name || token.symbol || 'NFT Avatar',
            image: token.image || null,
            source: 'nft',
            address: token.address
        };

        if (!avatarData.image) {
            if (elements.nftAvatarStatus) {
                elements.nftAvatarStatus.textContent = 'This NFT has no preview image.';
            }
            return;
        }

        selectedNFTAvatar = avatarData;
        NFTAvatarManager.setSelectedAvatar(avatarData);

        updateProfileAvatarPreview();
        updateHeaderAvatar();
        broadcastAvatarToPeers();
        closeNftAvatarModal();
    }

    /**
     * Open delete messages confirmation modal
     */
    function openDeleteMessagesModal() {
        if (elements.deleteMessagesModal) {
            elements.deleteMessagesModal.classList.add('active');
        }
    }

    /**
     * Close delete messages modal
     */
    function closeDeleteMessagesModal() {
        if (elements.deleteMessagesModal) {
            elements.deleteMessagesModal.classList.remove('active');
        }
    }

    /**
     * Delete all own messages
     */
    function confirmDeleteAllMessages() {
        var currentAddress = WebRTCManager.getLocalAddress ? WebRTCManager.getLocalAddress() : sessionAddress;
        if (!currentAddress) {
            closeDeleteMessagesModal();
            return;
        }

        // Get all own messages to delete
        var messagesToRemove = chatHistory.filter(function(msg) {
            return msg.own === true || (msg.from && addressesEqual(msg.from, currentAddress));
        });

        // Delete each message with broadcast=true so all users receive the deletion
        messagesToRemove.forEach(function(msg) {
            removeChatMessageById(msg.id, true);
        });

        closeDeleteMessagesModal();
    }

    /**
     * Handle peer list click
     */
    function handlePeerClick(e) {
        var target = e.target;
        var item = target ? target.closest('.peer-item') : null;
        if (!item || !elements.peersList.contains(item)) {
            return;
        }

        var name = item.dataset.peerName || '';
        var address = item.dataset.peerAddress || '';
        var isBot = item.dataset.peerIsBot === 'true';
        var ownerAddress = item.dataset.peerOwnerAddress || '';
        var avatarUrl = item.dataset.peerAvatar || '';
        closeMobilePeersPanel();
        openPeerModal(name, address, ownerAddress, isBot, avatarUrl);
    }

    /**
     * Open peer wallet modal
     */
    function openPeerModal(name, address, ownerAddress, isBot, avatarUrl) {
        currentModalPeerAddress = address;

        // Update modal title
        if (elements.peerModalTitle) {
            elements.peerModalTitle.textContent = isBot ? 'Bot Info' : 'User Info';
        }

        if (elements.peerModalAvatar) {
            var fallbackAddress = address || ownerAddress || name || 'peer';
            var defaultGradient = WalletManager.generateAvatarGradient(fallbackAddress);
            elements.peerModalAvatar.innerHTML = '';
            elements.peerModalAvatar.style.background = defaultGradient;

            if (avatarUrl) {
                var avatarImg = document.createElement('img');
                avatarImg.src = avatarUrl;
                avatarImg.alt = (name || 'User') + ' avatar';
                avatarImg.onerror = function() {
                    if (this.parentElement) {
                        this.parentElement.style.background = defaultGradient;
                        this.remove();
                    }
                };
                elements.peerModalAvatar.style.background = 'none';
                elements.peerModalAvatar.appendChild(avatarImg);
            }
        }

        elements.peerModalName.textContent = name || 'Unknown user';

        // Update address label and value
        if (elements.peerModalAddressLabel) {
            elements.peerModalAddressLabel.textContent = isBot ? 'Owner' : 'Address';
        }

        if (isBot) {
            elements.peerModalAddress.textContent = ownerAddress || 'Owner address unavailable';
        } else {
            elements.peerModalAddress.textContent = address || '';
        }

        // Handle Token Balance row visibility
        if (elements.peerModalBalanceRow) {
            if (isBot) {
                elements.peerModalBalanceRow.style.display = 'none';
            } else {
                elements.peerModalBalanceRow.style.display = 'flex';
                elements.peerModalBalance.textContent = 'Loading...';
            }
        }

        // Update mute button
        if (elements.peerModalMuteBtn) {
            var isMuted = isUserMuted(address);
            if (isMuted) {
                elements.peerModalMuteBtn.textContent = 'Unmute';
                elements.peerModalMuteBtn.classList.add('muted');
            } else {
                elements.peerModalMuteBtn.textContent = 'Mute';
                elements.peerModalMuteBtn.classList.remove('muted');
            }
        }

        elements.peerModal.classList.add('active');

        if (isBot) {
            return;
        }

        // Get current selected token
        var selectedToken = AuthManager.getSelectedToken();
        if (!selectedToken || !selectedToken.address) {
            elements.peerModalBalance.textContent = 'N/A';
            return;
        }

        // Fetch token balance for this user
        if (typeof TokenDiscovery !== 'undefined' && address) {
            TokenDiscovery.verifyTokenOwnership(selectedToken.address, address)
                .then(function(result) {
                    if (result && result.formattedBalance !== undefined) {
                        var symbol = result.symbol || selectedToken.symbol || '';
                        elements.peerModalBalance.textContent = result.formattedBalance + (symbol ? ' ' + symbol : '');
                    } else {
                        elements.peerModalBalance.textContent = '0';
                    }
                })
                .catch(function(error) {
                    console.error('Error fetching token balance:', error);
                    elements.peerModalBalance.textContent = 'Error';
                });
        } else {
            elements.peerModalBalance.textContent = 'N/A';
        }
    }

    /**
     * Close peer wallet modal
     */
    function closePeerModal() {
        elements.peerModal.classList.remove('active');
    }

    /**
     * Open BAS Apps modal
     */
    function openBasAppsModal() {
        elements.basAppsModal.classList.add('active');
    }

    /**
     * Close BAS Apps modal
     */
    function closeBasAppsModal() {
        elements.basAppsModal.classList.remove('active');
    }

    /**
     * Open Ganja Farmer modal
     */
    /**
     * Open Terms of Use modal
     */
    function openTermsModal() {
        elements.termsModal.classList.add('active');
    }

    /**
     * Close Terms of Use modal
     */
    function closeTermsModal() {
        elements.termsModal.classList.remove('active');
    }

    /**
     * Manifesto Modal State
     */
    var currentManifestoSlide = 0;
    var totalManifestoSlides = 0;
    var manifestoTouchStartX = 0;
    var manifestoTouchEndX = 0;
    var manifestoSourceContent = null;
    var manifestoResizeDebounce = null;

    /**
     * Read manifesto title + paragraphs from current markup once.
     */
    function captureManifestoSourceContent() {
        if (!elements.manifestoSlides) return null;

        var titleEl = elements.manifestoSlides.querySelector('.manifesto-title') ||
            elements.manifestoSlides.querySelector('h2');
        var title = titleEl ? titleEl.textContent.trim() : '';

        var paragraphNodes = elements.manifestoSlides.querySelectorAll('.manifesto-slide-content p');
        var paragraphs = [];
        paragraphNodes.forEach(function(p) {
            var text = p.textContent.trim();
            if (text) {
                paragraphs.push(text);
            }
        });

        if (!paragraphs.length) return null;
        return {
            title: title,
            paragraphs: paragraphs
        };
    }

    /**
     * Rebuild manifesto slides so each slide is filled based on current container height.
     */
    function repaginateManifestoSlides() {
        if (!elements.manifestoSlides) return;

        if (!manifestoSourceContent) {
            manifestoSourceContent = captureManifestoSourceContent();
        }
        if (!manifestoSourceContent || !manifestoSourceContent.paragraphs.length) return;

        var manifestoContainer = elements.manifestoSlides.closest('.manifesto-container');
        if (!manifestoContainer || manifestoContainer.clientHeight <= 0) return;

        var maxSlideHeight = manifestoContainer.clientHeight;

        // Hidden measurement slide with the same classes to measure real rendered height.
        var measureSlide = document.createElement('div');
        measureSlide.className = 'manifesto-slide';
        measureSlide.style.position = 'absolute';
        measureSlide.style.visibility = 'hidden';
        measureSlide.style.pointerEvents = 'none';
        measureSlide.style.left = '0';
        measureSlide.style.top = '0';
        measureSlide.style.width = manifestoContainer.clientWidth + 'px';
        measureSlide.style.minWidth = manifestoContainer.clientWidth + 'px';
        measureSlide.style.height = 'auto';
        measureSlide.style.overflow = 'visible';

        var measureContent = document.createElement('div');
        measureContent.className = 'manifesto-slide-content';
        measureSlide.appendChild(measureContent);
        manifestoContainer.appendChild(measureSlide);

        var slideChunks = [];
        var currentChunk = [];

        function resetMeasureContent(includeTitle) {
            measureContent.innerHTML = '';
            if (includeTitle && manifestoSourceContent.title) {
                var h2 = document.createElement('h2');
                h2.className = 'manifesto-title';
                h2.textContent = manifestoSourceContent.title;
                measureContent.appendChild(h2);
            }
        }

        resetMeasureContent(true);

        manifestoSourceContent.paragraphs.forEach(function(paragraphText) {
            var p = document.createElement('p');
            p.textContent = paragraphText;
            measureContent.appendChild(p);

            if (measureSlide.scrollHeight > maxSlideHeight && currentChunk.length > 0) {
                // Move paragraph to next slide if it no longer fits.
                measureContent.removeChild(p);
                slideChunks.push(currentChunk);
                currentChunk = [paragraphText];

                resetMeasureContent(false);
                var carryP = document.createElement('p');
                carryP.textContent = paragraphText;
                measureContent.appendChild(carryP);
            } else {
                currentChunk.push(paragraphText);
            }
        });

        if (currentChunk.length > 0) {
            slideChunks.push(currentChunk);
        }

        manifestoContainer.removeChild(measureSlide);

        var fragment = document.createDocumentFragment();
        slideChunks.forEach(function(chunk, index) {
            var slide = document.createElement('div');
            slide.className = 'manifesto-slide';

            var content = document.createElement('div');
            content.className = 'manifesto-slide-content';

            if (index === 0 && manifestoSourceContent.title) {
                var titleNode = document.createElement('h2');
                titleNode.className = 'manifesto-title';
                titleNode.textContent = manifestoSourceContent.title;
                content.appendChild(titleNode);
            }

            chunk.forEach(function(paragraphText) {
                var paragraph = document.createElement('p');
                paragraph.textContent = paragraphText;
                content.appendChild(paragraph);
            });

            slide.appendChild(content);
            fragment.appendChild(slide);
        });

        elements.manifestoSlides.innerHTML = '';
        elements.manifestoSlides.appendChild(fragment);

        totalManifestoSlides = slideChunks.length;
        if (currentManifestoSlide > totalManifestoSlides - 1) {
            currentManifestoSlide = Math.max(0, totalManifestoSlides - 1);
        }
    }

    /**
     * Open Manifesto Modal
     */
    function openManifestoModal() {
        if (elements.manifestoModal) {
            elements.manifestoModal.classList.add('active');
            currentManifestoSlide = 0;
            requestAnimationFrame(function() {
                if (elements.manifestoSlides) {
                    repaginateManifestoSlides();
                    totalManifestoSlides = elements.manifestoSlides.querySelectorAll('.manifesto-slide').length;
                }
                updateManifestoSlidePosition();
            });
        }
    }

    /**
     * Close Manifesto Modal
     */
    function closeManifestoModal() {
        if (elements.manifestoModal) {
            elements.manifestoModal.classList.remove('active');
        }
    }

    /**
     * Navigate to next manifesto slide
     */
    function nextManifestoSlide() {
        if (currentManifestoSlide < totalManifestoSlides - 1) {
            currentManifestoSlide++;
            updateManifestoSlidePosition();
        }
    }

    /**
     * Navigate to previous manifesto slide
     */
    function prevManifestoSlide() {
        if (currentManifestoSlide > 0) {
            currentManifestoSlide--;
            updateManifestoSlidePosition();
        }
    }

    /**
     * Update manifesto slide position
     */
    function updateManifestoSlidePosition() {
        if (elements.manifestoSlides) {
            var translateX = -currentManifestoSlide * 100;
            elements.manifestoSlides.style.transform = 'translateX(' + translateX + '%)';
            restartManifestoTextAnimations();
            if (elements.manifestoPosition && totalManifestoSlides) {
                elements.manifestoPosition.textContent = String(currentManifestoSlide + 1) + ' / ' + String(totalManifestoSlides);
            }
        }
    }

    /**
     * Decide if wheel should switch slide or scroll inside current slide content.
     */
    function shouldHandleSlideWheelNavigation(e, slidesContainer, currentSlideIndex, isWheelDown, slideSelector, skipSelector) {
        if (!slidesContainer || !e) return true;
        if (skipSelector && e.target && typeof e.target.closest === 'function' && e.target.closest(skipSelector)) {
            return false;
        }

        var currentSlide = null;
        if (e.target && typeof e.target.closest === 'function') {
            currentSlide = e.target.closest(slideSelector || '.manifesto-slide');
        }

        if (!currentSlide) {
            var slides = slidesContainer.querySelectorAll(slideSelector || '.manifesto-slide');
            currentSlide = slides[currentSlideIndex];
        }

        if (!currentSlide) {
            e.preventDefault();
            return true;
        }

        var overflow = currentSlide.scrollHeight - currentSlide.clientHeight;
        var canScrollInside = overflow > 2;
        if (!canScrollInside) {
            e.preventDefault();
            return true;
        }

        var atTop = currentSlide.scrollTop <= 1;
        var atBottom = currentSlide.scrollTop + currentSlide.clientHeight >= currentSlide.scrollHeight - 1;

        if (isWheelDown && !atBottom) {
            e.preventDefault();
            currentSlide.scrollTop += e.deltaY;
            return false;
        }
        if (!isWheelDown && !atTop) {
            e.preventDefault();
            currentSlide.scrollTop += e.deltaY;
            return false;
        }

        e.preventDefault();
        return true;
    }

    /**
     * Restart text animations for current slide
     */
    function restartManifestoTextAnimations() {
        if (!elements.manifestoSlides) return;
        var manifestoSlides = elements.manifestoSlides.querySelectorAll('.manifesto-slide');
        var currentSlide = manifestoSlides[currentManifestoSlide];
        if (!currentSlide) return;

        var animatedElements = currentSlide.querySelectorAll('h2, p');
        animatedElements.forEach(function(el) {
            // Remove animation
            el.style.animation = 'none';
            // Trigger reflow to restart animation
            void el.offsetWidth;
            // Add animation back
            if (el.tagName === 'H2') {
                el.style.animation = 'slideInDown 0.6s ease-out';
            } else if (el.tagName === 'P') {
                el.style.animation = 'slideInUp 0.7s ease-out 0.2s both';
            }
        });
    }

    /**
     * Handle manifesto swipe on mobile
     */
    function handleManifestoSwipe() {
        var swipeThreshold = 50;
        var diff = manifestoTouchStartX - manifestoTouchEndX;

        if (Math.abs(diff) > swipeThreshold) {
            if (diff > 0) {
                // Swiped left - next slide
                nextManifestoSlide();
            } else {
                // Swiped right - previous slide
                prevManifestoSlide();
            }
        }
    }

    /**
     * Gitbook Modal State
     */
    var currentGitbookSlide = 0;
    var totalGitbookSlides = 0;
    var gitbookTouchStartX = 0;
    var gitbookTouchEndX = 0;
    var gitbookSourceContent = null;
    var gitbookResizeDebounce = null;
    var gitbookContentLoaded = false;

    function isGitbookDividerLine(line) {
        var trimmed = (line || '').trim();
        return trimmed === '\u2E3B' || trimmed === '⸻' || trimmed === '---';
    }

    function parseGitbookSection(lines, fallbackTitle) {
        var cleaned = lines.filter(function(line) {
            return (line || '').trim().length > 0;
        });

        if (!cleaned.length) return null;

        var title = cleaned[0].trim() || fallbackTitle;
        var bodyLines = cleaned.slice(1);
        var blocks = [];
        var paragraphLines = [];
        var currentList = null;

        function flushParagraph() {
            if (!paragraphLines.length) return;
            blocks.push({
                type: 'p',
                text: paragraphLines.join(' ').replace(/\s+/g, ' ').trim()
            });
            paragraphLines = [];
        }

        function flushList() {
            if (!currentList || !currentList.items.length) {
                currentList = null;
                return;
            }
            blocks.push(currentList);
            currentList = null;
        }

        bodyLines.forEach(function(line) {
            var trimmed = (line || '').trim();
            if (!trimmed) {
                flushParagraph();
                flushList();
                return;
            }

            var orderedMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
            var bulletMatch = trimmed.match(/^[�*-]\s+(.+)$/);

            if (orderedMatch || bulletMatch) {
                flushParagraph();
                var listType = orderedMatch ? 'ol' : 'ul';
                var listText = orderedMatch ? orderedMatch[2] : bulletMatch[1];

                if (!currentList || currentList.type !== listType) {
                    flushList();
                    currentList = { type: listType, items: [] };
                }

                currentList.items.push(listText.replace(/\s+/g, ' ').trim());
                return;
            }

            flushList();
            paragraphLines.push(trimmed);
        });

        flushParagraph();
        flushList();

        return {
            title: title,
            blocks: blocks
        };
    }

    function parseGitbookText(rawText) {
        var normalized = (rawText || '').replace(/\r\n/g, '\n');
        var lines = normalized.split('\n');
        var chunks = [];
        var currentChunk = [];

        lines.forEach(function(line) {
            if (isGitbookDividerLine(line)) {
                chunks.push(currentChunk);
                currentChunk = [];
                return;
            }
            currentChunk.push(line);
        });
        chunks.push(currentChunk);

        var firstChunkLines = (chunks[0] || []).map(function(line) { return (line || '').trim(); }).filter(Boolean);
        var bookTitle = firstChunkLines[0] || 'YOGM Gitbook';
        var sections = [];

        if (firstChunkLines.length > 1) {
            var introSection = parseGitbookSection(firstChunkLines.slice(1), 'Introduction');
            if (introSection) sections.push(introSection);
        }

        chunks.slice(1).forEach(function(chunkLines, idx) {
            var section = parseGitbookSection(chunkLines, 'Section ' + String(idx + 1));
            if (section) sections.push(section);
        });

        return {
            title: bookTitle,
            sections: sections
        };
    }

    function setGitbookFallbackContent() {
        gitbookSourceContent = {
            title: 'YOGM Gitbook',
            sections: [{
                title: 'Error',
                blocks: [{
                    type: 'p',
                    text: 'Unable to load Gitbook content from js/gitbook-content.js.'
                }]
            }]
        };
    }

    function ensureGitbookContentLoaded() {
        if (gitbookContentLoaded) {
            return Promise.resolve();
        }

        return new Promise(function(resolve) {
            try {
                var raw = typeof window !== 'undefined' ? window.YOGM_GITBOOK_RAW : '';
                var parsed = parseGitbookText(raw || '');
                if (!parsed.sections.length) {
                    throw new Error('Empty gitbook-content.js');
                }
                gitbookSourceContent = parsed;
            } catch (err) {
                console.error('Failed to load gitbook content:', err);
                setGitbookFallbackContent();
            } finally {
                gitbookContentLoaded = true;
                resolve();
            }
        });
    }

    function renderGitbookToc() {
        if (!elements.gitbookToc || !gitbookSourceContent || !gitbookSourceContent.sections) return;

        elements.gitbookToc.innerHTML = '';
        var fragment = document.createDocumentFragment();

        gitbookSourceContent.sections.forEach(function(section, index) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'gitbook-toc-item';
            button.textContent = section.title || ('Section ' + String(index + 1));
            button.dataset.sectionIndex = String(index);
            button.addEventListener('click', function() {
                currentGitbookSlide = index;
                updateGitbookSlidePosition();
            });
            fragment.appendChild(button);
        });

        elements.gitbookToc.appendChild(fragment);
    }

    function renderGitbookSlides() {
        if (!elements.gitbookSlides) return;
        if (!gitbookSourceContent || !gitbookSourceContent.sections.length) {
            return;
        }

        var fragment = document.createDocumentFragment();
        gitbookSourceContent.sections.forEach(function(section, index) {
            var slide = document.createElement('div');
            slide.className = 'manifesto-slide gitbook-slide';
            slide.dataset.sectionIndex = String(index);

            var content = document.createElement('div');
            content.className = 'manifesto-slide-content gitbook-slide-content';

            if (index === 0) {
                var bookTitleNode = document.createElement('h2');
                bookTitleNode.className = 'manifesto-title';
                bookTitleNode.textContent = gitbookSourceContent.title;
                content.appendChild(bookTitleNode);
            }

            var sectionTitle = document.createElement('h2');
            sectionTitle.className = 'gitbook-section-title';
            sectionTitle.textContent = section.title;
            content.appendChild(sectionTitle);

            section.blocks.forEach(function(block) {
                if (block.type === 'p') {
                    var paragraph = document.createElement('p');
                    paragraph.textContent = block.text;
                    content.appendChild(paragraph);
                    return;
                }

                if (block.type === 'ul' || block.type === 'ol') {
                    var listNode = document.createElement(block.type);
                    block.items.forEach(function(itemText) {
                        var li = document.createElement('li');
                        li.textContent = itemText;
                        listNode.appendChild(li);
                    });
                    content.appendChild(listNode);
                }
            });

            slide.appendChild(content);
            fragment.appendChild(slide);
        });

        elements.gitbookSlides.innerHTML = '';
        elements.gitbookSlides.appendChild(fragment);

        totalGitbookSlides = gitbookSourceContent.sections.length;
        if (currentGitbookSlide > totalGitbookSlides - 1) {
            currentGitbookSlide = Math.max(0, totalGitbookSlides - 1);
        }
    }

    function openGitbookModal() {
        if (!elements.gitbookModal) return;

        elements.gitbookModal.classList.add('active');
        currentGitbookSlide = 0;

        ensureGitbookContentLoaded().then(function() {
            requestAnimationFrame(function() {
                renderGitbookToc();
                renderGitbookSlides();
                totalGitbookSlides = elements.gitbookSlides ? elements.gitbookSlides.querySelectorAll('.gitbook-slide').length : 0;
                setupGitbookScrollListener();
                updateGitbookSlidePosition();
            });
        });
    }

    function closeGitbookModal() {
        if (elements.gitbookModal) {
            elements.gitbookModal.classList.remove('active');
        }
    }

    function nextGitbookSlide() {
        if (currentGitbookSlide < totalGitbookSlides - 1) {
            currentGitbookSlide++;
            updateGitbookSlidePosition();
        }
    }

    function prevGitbookSlide() {
        if (currentGitbookSlide > 0) {
            currentGitbookSlide--;
            updateGitbookSlidePosition();
        }
    }

    function updateGitbookSlidePosition() {
        if (elements.gitbookSlides) {
            // For Gitbook: use natural vertical scrolling instead of transform
            var slides = elements.gitbookSlides.querySelectorAll('.gitbook-slide');
            if (slides[currentGitbookSlide]) {
                slides[currentGitbookSlide].scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
            restartGitbookTextAnimations();
            updateGitbookTocState();
            updateGitbookPositionLabel();
        }
    }

    function updateGitbookTocState() {
        if (!elements.gitbookToc) return;
        var items = elements.gitbookToc.querySelectorAll('.gitbook-toc-item');
        items.forEach(function(item, idx) {
            item.classList.toggle('active', idx === currentGitbookSlide);
        });

        // Auto-scroll to active item in TOC
        var activeItem = items[currentGitbookSlide];
        if (activeItem) {
            activeItem.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest'
            });
        }
    }

    function updateGitbookPositionLabel() {
        if (!elements.gitbookPosition) return;
        if (!totalGitbookSlides) {
            elements.gitbookPosition.textContent = 'Section 0 / 0';
            return;
        }
        elements.gitbookPosition.textContent = 'Section ' + String(currentGitbookSlide + 1) + ' / ' + String(totalGitbookSlides);
    }

    function detectGitbookScrollPosition() {
        if (!elements.gitbookSlides) return;

        var viewport = elements.gitbookSlides.parentElement;
        if (!viewport) return;

        var slides = elements.gitbookSlides.querySelectorAll('.gitbook-slide');
        var viewportRect = viewport.getBoundingClientRect();
        var viewportCenter = viewportRect.top + viewportRect.height / 2;

        var closestSlide = 0;
        var closestDistance = Infinity;

        slides.forEach(function(slide, index) {
            var slideRect = slide.getBoundingClientRect();
            var slideCenter = slideRect.top + slideRect.height / 2;
            var distance = Math.abs(viewportCenter - slideCenter);

            if (distance < closestDistance) {
                closestDistance = distance;
                closestSlide = index;
            }
        });

        if (closestSlide !== currentGitbookSlide) {
            currentGitbookSlide = closestSlide;
            updateGitbookTocState();
            updateGitbookPositionLabel();
        }
    }

    function setupGitbookScrollListener() {
        if (!elements.gitbookSlides) return;

        var viewport = elements.gitbookSlides.parentElement;
        if (!viewport) return;

        // Remove old listener if exists
        if (viewport._gitbookScrollListener) {
            viewport.removeEventListener('scroll', viewport._gitbookScrollListener);
        }

        // Add new scroll listener with debounce
        var scrollTimer = null;
        var scrollListener = function() {
            if (scrollTimer) clearTimeout(scrollTimer);
            scrollTimer = setTimeout(function() {
                detectGitbookScrollPosition();
            }, 50);
        };

        viewport._gitbookScrollListener = scrollListener;
        viewport.addEventListener('scroll', scrollListener);
    }

    function restartGitbookTextAnimations() {
        if (!elements.gitbookSlides) return;
        var slides = elements.gitbookSlides.querySelectorAll('.gitbook-slide');
        var currentSlide = slides[currentGitbookSlide];
        if (!currentSlide) return;

        var animatedElements = currentSlide.querySelectorAll('h2, p, li');
        animatedElements.forEach(function(el) {
            el.style.animation = 'none';
            void el.offsetWidth;
            if (el.tagName === 'H2') {
                el.style.animation = 'slideInDown 0.6s ease-out';
            } else if (el.tagName === 'P' || el.tagName === 'LI') {
                el.style.animation = 'slideInUp 0.7s ease-out 0.2s both';
            }
        });
    }

    function handleGitbookSwipe() {
        var swipeThreshold = 50;
        var diff = gitbookTouchStartX - gitbookTouchEndX;

        if (Math.abs(diff) > swipeThreshold) {
            if (diff > 0) {
                nextGitbookSlide();
            } else {
                prevGitbookSlide();
            }
        }
    }

    /**
     * Check if user has accepted terms
     */
    function hasAcceptedTerms() {
        // If checkbox is hidden (already accepted previously), check localStorage
        var termsAgreement = document.getElementById('terms-agreement');
        if (termsAgreement && termsAgreement.style.display === 'none') {
            return loadTermsAcceptance();
        }
        // Otherwise check checkbox state
        return elements.termsCheckbox && elements.termsCheckbox.checked;
    }

    /**
     * Save terms acceptance to localStorage
     */
    function saveTermsAcceptance(accepted) {
        try {
            localStorage.setItem(STORAGE_KEYS.termsAccepted, accepted ? 'true' : 'false');
        } catch (e) {
            console.error('Failed to save terms acceptance:', e);
        }
    }

    /**
     * Load terms acceptance from localStorage
     */
    function loadTermsAcceptance() {
        try {
            return localStorage.getItem(STORAGE_KEYS.termsAccepted) === 'true';
        } catch (e) {
            console.error('Failed to load terms acceptance:', e);
            return false;
        }
    }

    /**
     * Initialize terms checkbox state
     */
    function initializeTermsCheckbox() {
        if (!elements.termsCheckbox) return;

        // Load saved acceptance state
        var accepted = loadTermsAcceptance();

        // Hide entire terms agreement block if already accepted
        var termsAgreement = document.getElementById('terms-agreement');
        if (accepted && termsAgreement) {
            termsAgreement.style.display = 'none';
        }

        elements.termsCheckbox.checked = accepted;

        // Add change listener to save state and hide block
        elements.termsCheckbox.addEventListener('change', function() {
            saveTermsAcceptance(this.checked);
            if (this.checked) {
                // Clear error message if it was shown
                if (elements.loginStatus) {
                    setLoginStatus('', '');
                }
                // Hide terms agreement block
                if (termsAgreement) {
                    termsAgreement.style.display = 'none';
                }
            }
        });
    }

    /**
     * Update profile avatar preview
     */
    function updateProfileAvatarPreview() {
        var address = getCurrentAddress();
        var avatar = NFTAvatarManager.getSelectedAvatar();

        if (avatar && avatar.image) {
            elements.profileAvatarPreview.innerHTML = '<img src="' + avatar.image + '" alt="Avatar">';
        } else {
            elements.profileAvatarPreview.innerHTML = '';
            elements.profileAvatarPreview.style.background = WalletManager.generateAvatarGradient(address);
        }
    }

    /**
     * Clear selected avatar
     */
    function clearSelectedAvatar() {
        NFTAvatarManager.clearSelectedAvatar();
        selectedNFTAvatar = null;

        // Update preview
        updateProfileAvatarPreview();

        // Update header avatar
        updateHeaderAvatar();

        broadcastAvatarToPeers();
    }

    /**
     * Save profile
     */
    function saveProfile() {
        var nickname = elements.profileNickname.value.trim();

        // Save nickname
        if (nickname) {
            localStorage.setItem(STORAGE_KEYS.nickname, nickname);
        } else {
            localStorage.removeItem(STORAGE_KEYS.nickname);
        }

        // Save AI settings
        var language = normalizeLanguageName(elements.profileLanguage.value);
        var style = elements.profileStyle.value.trim();
        var styleTemperature = getSelectedTemperature();
        var aiEnabled = elements.profileAiEnabled.checked;

        localStorage.setItem(STORAGE_KEYS.language, language);
        if (style) {
            localStorage.setItem(STORAGE_KEYS.style, style);
        } else {
            localStorage.removeItem(STORAGE_KEYS.style);
        }
        localStorage.setItem(STORAGE_KEYS.styleTemperature, styleTemperature);
        localStorage.setItem(STORAGE_KEYS.aiEnabled, aiEnabled ? 'true' : 'false');

        // Update header avatar
        updateHeaderAvatar();

        // Update peers list to reflect new nickname
        WebRTCManager.updateNickname(nickname);
        broadcastAvatarToPeers();

        // Broadcast language + AI preference to peers
        if (typeof WebRTCManager.sendUserPreferences === 'function') {
            WebRTCManager.sendUserPreferences({
                language: language,
                aiEnabled: isAiEnabled(),
                statusIcon: getStoredStatusIcon()
            });
        }

        // Close modal
        closeProfileModal();

        // Refresh peers list
        var peers = WebRTCManager.getPeers ? WebRTCManager.getPeers() : [];
        peers.forEach(function(peer) {
            if (peer && peer.peerId) {
                sendNicknameToPeer(peer.peerId);
            }
        });
        updatePeersList(peers);
    }

    /**
     * Update header avatar with NFT or gradient
     */
    function updateHeaderAvatar() {
        var address = getCurrentAddress();
        NFTAvatarManager.updateAvatarDisplay(elements.userAvatar, address);
    }

    /**
     * Broadcast current avatar state to peers
     */
    function broadcastAvatarToPeers() {
        if (typeof WebRTCManager.sendAvatarUpdate !== 'function') return;
        var avatar = NFTAvatarManager.getSelectedAvatar();
        WebRTCManager.sendAvatarUpdate(avatar);
    }

    /**
     * Send current avatar to a specific peer (with retry if channel not ready)
     */
    function sendAvatarToPeer(peerId) {
        if (!peerId || typeof WebRTCManager.sendAvatarUpdateToPeer !== 'function') return;
        var avatar = NFTAvatarManager.getSelectedAvatar();
        try {
            WebRTCManager.sendAvatarUpdateToPeer(peerId, avatar);
        } catch (e) {
            // If send fails, try again after a short delay
            console.warn('Failed to send avatar to peer, retrying...', e);
            setTimeout(function() {
                try {
                    var retryAvatar = NFTAvatarManager.getSelectedAvatar();
                    WebRTCManager.sendAvatarUpdateToPeer(peerId, retryAvatar);
                } catch (retryErr) {
                    console.warn('Avatar send retry failed:', retryErr);
                }
            }, 200);
        }
    }

    /**
     * Send current nickname to a specific peer
     */
    function sendNicknameToPeer(peerId) {
        if (!peerId || typeof WebRTCManager.sendNicknameUpdateToPeer !== 'function') return;
        var nickname = getStoredNickname();
        try {
            WebRTCManager.sendNicknameUpdateToPeer(peerId, nickname);
        } catch (e) {
            console.warn('Failed to send nickname to peer, retrying...', e);
            setTimeout(function() {
                try {
                    var retryNickname = getStoredNickname();
                    WebRTCManager.sendNicknameUpdateToPeer(peerId, retryNickname);
                } catch (retryErr) {
                    console.warn('Nickname send retry failed:', retryErr);
                }
            }, 200);
        }
    }

    /**
     * Debounced fallback sync for nickname/avatar (covers missed channelOpen sync)
     */
    function schedulePeerSync(peers) {
        var now = Date.now();
        if (now - lastPeersUpdateSync < 1500) {
            return;
        }
        lastPeersUpdateSync = now;
        setTimeout(function() {
            var list = peers && peers.length
                ? peers
                : (WebRTCManager.getPeers ? WebRTCManager.getPeers() : []);
            syncPeerAvatars(list);
            syncBotRegistryWithPeers(list);
        }, 300);
    }

    function syncBotRegistryWithPeers(peers) {
        if (!peers || !Array.isArray(peers) || !peers.length) return;
        peers.forEach(function(peer) {
            if (!peer || !peer.peerId) return;
            try {
                if (typeof WebRTCManager.sendBotRegistryToPeer === 'function' &&
                    window.BotBuilderApp && typeof window.BotBuilderApp.getBots === 'function') {
                    WebRTCManager.sendBotRegistryToPeer(peer.peerId, window.BotBuilderApp.getBots());
                }
                if (typeof WebRTCManager.sendRemoteBotsToPeer === 'function') {
                    WebRTCManager.sendRemoteBotsToPeer(peer.peerId, remoteBots, getCurrentAddress());
                }
            } catch (e) {}
        });
    }

    /**
     * Synchronize peer avatars and nicknames when peers list is updated
     * This ensures avatars and nicknames are synced both on initial connect and after reload
     */
    function syncPeerAvatars(peers) {
        if (!peers || !Array.isArray(peers)) return;

        debugLog('Syncing avatars and nicknames with ' + peers.length + ' peer(s)');

        var ourAvatar = NFTAvatarManager.getSelectedAvatar();
        var ourNickname = getStoredNickname();
        debugLog('Our avatar:', ourAvatar ? 'Yes (' + (ourAvatar.name || 'unnamed') + ')' : 'None (will use gradient)');
        debugLog('Our nickname:', ourNickname || '(none)');

        // For each peer, send them our avatar and nickname
        peers.forEach(function(peer) {
            if (peer.peerId) {
                debugLog('Sending our avatar and nickname to peer ' + peer.peerId);
                sendAvatarToPeer(peer.peerId);
                sendNicknameToPeer(peer.peerId);
            }
        });
    }

    /**
     * Send avatars of all peers to a specific peer, or to all peers if no target specified
     */
    function sendAllPeerAvatarsToPeer(targetPeerId) {
        if (typeof WebRTCManager.sendAvatarUpdateToPeer !== 'function') return;

        var peers = WebRTCManager.getPeers ? WebRTCManager.getPeers() : [];

        if (peers.length === 0) {
            debugLog('No peers to sync avatars with');
            return;
        }

        // If targetPeerId is specified, send only to that peer
        if (targetPeerId) {
            var peersWithAvatars = 0;
            peers.forEach(function(peer) {
                if (peer.peerId !== targetPeerId && peer.avatar) {
                    try {
                        WebRTCManager.sendAvatarUpdateToPeer(targetPeerId, {
                            address: peer.address,
                            avatar: peer.avatar
                        });
                        peersWithAvatars++;
                    } catch (e) {
                        console.warn('Failed to send avatar to peer ' + targetPeerId + ':', e);
                    }
                }
            });
            if (peersWithAvatars > 0) {
                debugLog('Sent ' + peersWithAvatars + ' avatar(s) to peer ' + targetPeerId);
            }
        } else {
            // Send to all peers
            var totalSent = 0;
            peers.forEach(function(sourcePeer) {
                if (sourcePeer.peerId && sourcePeer.avatar) {
                    peers.forEach(function(targetPeer) {
                        if (targetPeer.peerId && targetPeer.peerId !== sourcePeer.peerId) {
                            try {
                                WebRTCManager.sendAvatarUpdateToPeer(targetPeer.peerId, {
                                    address: sourcePeer.address,
                                    avatar: sourcePeer.avatar
                                });
                                totalSent++;
                            } catch (e) {
                                console.warn('Failed to send avatar between peers:', e);
                            }
                        }
                    });
                }
            });
            if (totalSent > 0) {
                debugLog('Broadcast ' + totalSent + ' avatar update(s) across ' + peers.length + ' peer(s)');
            }
        }
    }

    /**
     * Send stored chat history to a peer when message channel opens (with retry)
     */
    function sendChatHistoryToPeer(peerId) {
        if (!peerId || !chatHistory.length || typeof WebRTCManager.sendChatHistory !== 'function') {
            return;
        }

        var historyToSend = chatHistory.slice(-CHAT_HISTORY_LIMIT).map(function(entry) {
            return {
                id: entry.id,
                from: entry.from || '',
                nickname: entry.nickname || '',
                message: entry.message || '',
                timestamp: entry.timestamp || Date.now(),
                quotedMessage: entry.quotedMessage || null,
                gifUrl: entry.gifUrl || null,
                gifTitle: entry.gifTitle || null,
                avatar: entry.avatar || null,  // Include avatar in history so new peer doesn't need to resolve it
                reactions: entry.reactions || null
            };
        });
        // Avoid oversize RTCDataChannel payloads by trimming until under a safe limit.
        var maxPayloadBytes = 48000;
        while (historyToSend.length > 1 && JSON.stringify(historyToSend).length > maxPayloadBytes) {
            historyToSend.shift();
        }
        try {
            WebRTCManager.sendChatHistory(peerId, historyToSend);
        } catch (e) {
            // If send fails, try again after a short delay
            console.warn('Failed to send chat history to peer, retrying...', e);
            setTimeout(function() {
                try {
                    WebRTCManager.sendChatHistory(peerId, historyToSend);
                } catch (retryErr) {
                    console.warn('Chat history send retry failed:', retryErr);
                }
            }, 200);
        }
    }

    /**
     * Show profile modal after first login
     */
    function showProfileModalAfterLogin() {
        isFirstLogin = true;
        setTimeout(function() {
            openProfileModal();
        }, 500);
    }

    /**
     * Handle keyboard shortcuts
     */
    function handleKeyboardShortcuts(e) {
        // Ctrl+C - Copy
        if ((e.ctrlKey || e.metaKey) && e.key === 'c' && currentView === 'canvas') {
            e.preventDefault();
            CanvasManager.copy();
        }

        // Ctrl+V - Paste
        if ((e.ctrlKey || e.metaKey) && e.key === 'v' && currentView === 'canvas') {
            e.preventDefault();
            CanvasManager.paste();
        }

        // Ctrl+Z - Undo
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && currentView === 'canvas') {
            e.preventDefault();
            CanvasManager.undo();
        }

        // Ctrl+Y - Redo
        if ((e.ctrlKey || e.metaKey) && e.key === 'y' && currentView === 'canvas') {
            e.preventDefault();
            CanvasManager.redo();
        }

        // Delete key for canvas
        if (e.key === 'Delete' && currentView !== 'chat') {
            CanvasManager.deleteSelected();
        }

        // Escape to deselect
        if (e.key === 'Escape') {
            var canvas = CanvasManager.getCanvas();
            if (canvas) {
                canvas.discardActiveObject();
                canvas.renderAll();
            }
        }
    }

    /**
     * Delete icon markup
     */
    function getDeleteIconSvg() {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    }

    /**
     * Handle delete message action
     */
    function handleMessageDelete(e) {
        var target = e.target;
        if (!target) {
            return;
        }
        var deleteBtn = target.closest('.message-delete');
        if (!deleteBtn) {
            return;
        }

        e.preventDefault();

        var message = deleteBtn.closest('.message');
        if (!message) return;

        var messageId = message.dataset.messageId;
        var fileId = message.dataset.fileId;

        if (messageId) {
            removeChatMessageById(messageId, true);
        } else if (fileId) {
            removeFileMessageById(fileId, true);
        }
    }

    /**
     * Open image files inside app (instead of download)
     */
    function handleImageFileOpen(e) {
        var imageLink = e.target ? e.target.closest('.message-file.image-file') : null;
        if (!imageLink) {
            return;
        }

        var imageUrl = imageLink.getAttribute('href');
        if (!imageUrl || imageUrl === 'javascript:void(0)') {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        openImageViewerModal(imageUrl);
    }

    /**
     * Format timestamp
     */
    function formatTime(timestamp) {
        var date = new Date(timestamp);
        var hours = date.getHours().toString().padStart(2, '0');
        var minutes = date.getMinutes().toString().padStart(2, '0');
        return hours + ':' + minutes;
    }

    /**
     * Format file size
     */
    function formatFileSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    /**
     * Determine if a file should render as an image preview
     */
    function isImageFile(fileType, fileName) {
        if (fileType && fileType.indexOf('image/') === 0) {
            return true;
        }

        var name = (fileName || '').toLowerCase();
        var ext = name.split('.').pop();
        return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].indexOf(ext) > -1;
    }

    /**
     * Attempt to restore a previous session
     */
    function attemptAutoLogin() {
        if (isAppInitialized || appInitPromise) {
            return;
        }

        var storedSession = getStoredSessionInfo();
        if (!storedSession || !storedSession.token || !storedSession.address) {
            debugLog('No stored session found');
            return;
        }

        debugLog('Attempting to restore session for:', storedSession.address);
        setLoginStatus('Restoring session...', 'pending');
        disableLoginButtons(true);
        showLoginButtons(false);
        AuthManager.setChainContext(storedSession.chainType, storedSession.network);
        AuthManager.restoreSession(storedSession.token);

        // Validate session token with backend (no wallet needed for this)
        AuthManager.validateSessionToken()
            .then(function(valid) {
                if (!valid) {
                    debugLog('Session token invalid');
                    setLoginStatus('Session expired. Please reconnect.', 'error');
                    return;
                }

                debugLog('Session token valid, discovering available tokens...');

                // Always discover current available tokens
                return AuthManager.discoverTokens(storedSession.address)
                    .then(function(tokens) {
                        debugLog('Found ' + tokens.length + ' tokens');

                        // Try to restore last room if it exists
                        var lastRoom = AuthManager.getLastRoom();
                        debugLog('Last room data:', lastRoom);

                        if (lastRoom && lastRoom.token && lastRoom.token.address) {
                            if (lastRoom.chainType && lastRoom.chainType !== storedSession.chainType) {
                                debugLog('Last room chain mismatch, skipping restore');
                                AuthManager.clearLastRoom();
                                return;
                            }
                            if (lastRoom.network && lastRoom.network !== storedSession.network) {
                                debugLog('Last room network mismatch, skipping restore');
                                AuthManager.clearLastRoom();
                                return;
                            }
                            // Check if last room token is still available
                            var lastRoomAvailable = tokens.some(function(t) {
                                return addressesEqual(t.address, lastRoom.token.address);
                            });

                            if (lastRoomAvailable) {
                                debugLog('Found last room in available tokens, restoring:', lastRoom.token.symbol || lastRoom.token.address);
                                try {
                                    // Find the full token object from current tokens
                                    var tokenToRestore = tokens.find(function(t) {
                                        return addressesEqual(t.address, lastRoom.token.address);
                                    });

                                    if (tokenToRestore) {
                                        WebRTCManager.setSelectedToken(tokenToRestore);
                                        debugLog('Successfully restored last room, initializing app...');

                                        return initializeApp(storedSession.address, storedSession.nickname, false)
                                            .then(function() {
                                                setLoginStatus('', '');
                                                debugLog('Session restored successfully');
                                            });
                                    }
                                } catch (e) {
                                    console.warn('Failed to restore last room:', e.message);
                                    // Fall through to token selection below
                                }
                            } else {
                                debugLog('Last room token no longer available, showing token selection');
                                AuthManager.clearLastRoom();
                            }
                        }

                        // Show token selection screen ONLY if app is not already initialized
                        debugLog('CHECK isAppInitialized:', isAppInitialized);
                        if (!isAppInitialized) {
                            debugLog('Showing token selection screen - app not initialized');
                            showTokenSelectionScreen(tokens, storedSession.address, storedSession.nickname);
                            setLoginStatus('', '');
                        } else {
                            debugLog('Skipping token selection - app already initialized');
                        }
                    });
            })
            .catch(function(error) {
                console.error('Session restore failed:', error);
                setLoginStatus('Session restore failed. Please reconnect.', 'error');
                disableLoginButtons(false);
                showLoginButtons(true);
            });

        // In background: try to reconnect wallet (doesn't block session restore)
        if (storedSession.chainType === 'solana') {
            var storedWalletName = null;
            try { storedWalletName = localStorage.getItem(STORAGE_KEYS.solanaWallet); } catch (e) {}

            var restorePromise;
            if (storedWalletName && typeof WalletAdapter !== 'undefined' && WalletAdapter.tryRestoreSolanaWallet) {
                // Restore the specific wallet the user originally chose
                restorePromise = WalletAdapter.tryRestoreSolanaWallet(storedWalletName)
                    .then(function(restoredProvider) {
                        if (restoredProvider) {
                            return SolanaWalletManager.connect(restoredProvider).then(function() { return true; });
                        }
                        // Fallback to generic restore if specific wallet not found
                        return SolanaWalletManager.tryRestoreConnection();
                    });
            } else {
                restorePromise = SolanaWalletManager.tryRestoreConnection();
            }

            restorePromise
                .then(function(connected) {
                    if (connected) {
                        debugLog('Solana wallet reconnected in background');
                    }
                })
                .catch(function(error) {
                    console.warn('Background Solana reconnection failed:', error);
                });
        } else {
            if (WalletManager.setActiveNetwork) {
                WalletManager.setActiveNetwork(storedSession.network);
            }
            WalletManager.tryRestoreConnection()
                .then(function(connected) {
                    if (connected) {
                        debugLog('Wallet reconnected in background');
                    }
                })
                .catch(function(error) {
                    console.warn('Background wallet reconnection failed:', error);
                });
        }
    }

    /**
     * Get stored nickname
     */
    function getStoredNickname() {
        try {
            return localStorage.getItem(STORAGE_KEYS.nickname) || '';
        } catch (e) {
            return '';
        }
    }

    /**
     * Store session info for reloads
     */
    function storeSessionInfo(address, nickname, chainType, network) {
        try {
            localStorage.setItem(STORAGE_KEYS.address, address);
            if (chainType) {
                localStorage.setItem(STORAGE_KEYS.chainType, chainType);
            }
            if (network) {
                localStorage.setItem(STORAGE_KEYS.network, network);
            }
            if (nickname) {
                localStorage.setItem(STORAGE_KEYS.nickname, nickname);
            } else {
                localStorage.removeItem(STORAGE_KEYS.nickname);
            }
        } catch (e) {}
    }

    /**
     * Clear stored session info
     */
    function clearStoredSessionInfo() {
        try {
            localStorage.removeItem(STORAGE_KEYS.address);
            localStorage.removeItem(STORAGE_KEYS.chainType);
            localStorage.removeItem(STORAGE_KEYS.network);
            localStorage.removeItem(STORAGE_KEYS.solanaWallet);
        } catch (e) {}
    }

    /**
     * Get stored session info
     */
    function getStoredSessionInfo() {
        try {
            return {
                token: localStorage.getItem('ark_session_token'),
                address: localStorage.getItem(STORAGE_KEYS.address),
                chainType: localStorage.getItem(STORAGE_KEYS.chainType) || 'evm',
                network: localStorage.getItem(STORAGE_KEYS.network) || 'eth-mainnet',
                nickname: localStorage.getItem(STORAGE_KEYS.nickname) || ''
            };
        } catch (e) {
            return null;
        }
    }

    /**
     * Get the best available address for UI rendering
     */
    function getActiveChainType() {
        if (AuthManager.getChainType) {
            return AuthManager.getChainType();
        }
        var stored = getStoredSessionInfo();
        return stored ? stored.chainType : 'evm';
    }

    function getCurrentAddress() {
        var stored = getStoredSessionInfo();
        if (getActiveChainType() === 'solana') {
            return SolanaWalletManager.getAddress() || sessionAddress || (stored ? stored.address : null);
        }
        return WalletManager.getAddress() || sessionAddress || (stored ? stored.address : null);
    }

    // Initialize on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

    // Public API
    return {
        setBackendUrl: function(url) {
            CONFIG.BACKEND_URL = url;
            CONFIG.SIGNALING_URL = url.replace('https', 'wss').replace('http', 'ws');
            if (typeof window !== 'undefined') {
                window.BACKEND_URL = CONFIG.BACKEND_URL;
                window.SIGNALING_URL = CONFIG.SIGNALING_URL;
                window.YOGM_RUNTIME_CONFIG = {
                    BACKEND_URL: CONFIG.BACKEND_URL,
                    SIGNALING_URL: CONFIG.SIGNALING_URL
                };
            }
            AuthManager.setApiBaseUrl(CONFIG.BACKEND_URL);
        }
    };
})();


