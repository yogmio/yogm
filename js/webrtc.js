/**
 * MESHROOM - WebRTC Module
 * Handles P2P connections, messaging, and file transfer via DataChannels
 */

var WebRTCManager = (function() {
    'use strict';

    // ICE Server configuration
    var ICE_SERVERS = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
    ];

    // Configuration
    var DATA_CHANNEL_CONFIG = {
        ordered: true,
        maxRetransmits: 3
    };

    var FILE_CHUNK_SIZE = 16384; // 16KB chunks for file transfer

    // State
    var signalSocket = null;
    var peers = {};
    var localAddress = null;
    var localNickname = null;
    var localPeerId = null;
    var roomId = null;  // Will be set to token address
    var rtcListeners = [];
    var isConnected = false;
    var currentToken = null;
    var messageQueue = {}; // Buffer for messages waiting for channel to open
    var MAX_QUEUE_SIZE = 50; // Prevent memory leak - max messages per peer
    var peerAvatarCache = {}; // Cache for peer avatars (address -> avatar)
    var peerNicknameCache = {}; // Cache for peer nicknames (address -> nickname)
    var AVATAR_STORAGE_KEY = 'meshroom_peer_avatars';
    var NICKNAME_STORAGE_KEY = 'meshroom_peer_nicknames';
    var STATUS_ICON_NAMES = {
        alien: true,
        code: true,
        coffee: true,
        football: true,
        game: true,
        geenie: true,
        ghost: true,
        headphones: true,
        icq: true,
        love: true,
        magic: true,
        moon: true,
        pizza: true,
        sun: true
    };
    var iceRestartAttempts = {};
    var pendingCandidates = {}; // peerId -> array of ICE candidates
    var initializeVersion = 0;
    var DEBUG_LOGS_ENABLED = false;
    try {
        DEBUG_LOGS_ENABLED = localStorage.getItem('ark_debug_logs') === '1';
    } catch (e) {}

    function debugLog() {
        if (!DEBUG_LOGS_ENABLED) return;
        console.log.apply(console, arguments);
    }

    function normalizeAddress(address) {
        if (!address) return '';
        if (typeof AuthManager !== 'undefined' && AuthManager.getChainType && AuthManager.getChainType() === 'solana') {
            return address;
        }
        if (address.indexOf('0x') === 0 && address.length === 42) {
            return address.toLowerCase();
        }
        return address;
    }

    function normalizeStatusIconName(iconName) {
        if (!iconName || typeof iconName !== 'string') return '';
        return STATUS_ICON_NAMES[iconName] ? iconName : '';
    }

    function normalizeCacheKeys(cache) {
        var normalized = {};
        Object.keys(cache || {}).forEach(function(address) {
            var normalizedAddress = normalizeAddress(address);
            if (!normalizedAddress) return;
            if (!normalized[normalizedAddress]) {
                normalized[normalizedAddress] = cache[address];
            }
        });
        return normalized;
    }

    function waitForIceGatheringComplete(pc, timeoutMs) {
        return new Promise(function(resolve) {
            if (!pc || pc.iceGatheringState === 'complete') {
                resolve();
                return;
            }
            var resolved = false;
            var timeout = setTimeout(function() {
                if (resolved) return;
                resolved = true;
                pc.removeEventListener('icegatheringstatechange', onStateChange);
                resolve();
            }, timeoutMs || 2000);

            function onStateChange() {
                if (pc.iceGatheringState === 'complete') {
                    if (resolved) return;
                    resolved = true;
                    clearTimeout(timeout);
                    pc.removeEventListener('icegatheringstatechange', onStateChange);
                    resolve();
                }
            }

            pc.addEventListener('icegatheringstatechange', onStateChange);
        });
    }

    function shouldInitiatePeer(peerId) {
        if (!localPeerId || !peerId) {
            return true;
        }
        return localPeerId < peerId;
    }

    function setIceServers(servers) {
        if (!Array.isArray(servers) || servers.length === 0) {
            return;
        }
        ICE_SERVERS = servers;
        debugLog('ICE servers updated:', ICE_SERVERS);
    }

    function getIceServers() {
        return ICE_SERVERS;
    }

    /**
     * Reset peer connections and message buffers (used before reconnect)
     */
    function resetPeerState() {
        Object.keys(peers).forEach(function(peerId) {
            closePeerConnection(peerId);
        });
        peers = {};
        messageQueue = {};
        localPeerId = null;
        isConnected = false;
        pendingCandidates = {};
    }

    /**
     * Set selected token (must call before initialize)
     */
    function setSelectedToken(token) {
        if (!token || !token.address) {
            throw new Error('Invalid token');
        }
        currentToken = token;
        var chainType = (typeof AuthManager !== 'undefined' && AuthManager.getChainType)
            ? AuthManager.getChainType()
            : 'evm';
        roomId = chainType === 'solana' ? token.address : token.address.toLowerCase();
    }

    /**
     * Get selected token
     */
    function getSelectedToken() {
        return currentToken;
    }

    /**
     * Initialize WebRTC manager with signaling server
     */
    function initialize(signalingUrl, sessionToken, address, nickname) {
        return new Promise(function(resolve, reject) {
            initializeVersion += 1;
            var initVersion = initializeVersion;
            var settled = false;
            if (!roomId) {
                reject(new Error('No token selected. Call setSelectedToken() first.'));
                return;
            }

            resetPeerState();
            if (signalSocket && signalSocket.readyState !== WebSocket.CLOSED) {
                try {
                    signalSocket.close(1000, 'Reinitializing');
                } catch (e) {}
            }
            signalSocket = null;

            localAddress = normalizeAddress(address);
            localNickname = nickname || null;

            // Load cached peer data before connecting
            loadPeerAvatars();
            loadPeerNicknames();

            // Connect to signaling server
            var wsUrl = signalingUrl.replace('http', 'ws') + '/signal?token=' + encodeURIComponent(sessionToken);
            signalSocket = new WebSocket(wsUrl);

            signalSocket.onopen = function() {
                if (initVersion !== initializeVersion) return;
                isConnected = true;
                notifyListeners('signalConnected', {});

                // Join the room (room is token address)
                sendSignal({
                    type: 'join',
                    room: roomId,
                    address: localAddress,
                    nickname: localNickname
                });
            };

            signalSocket.onmessage = function(event) {
                if (initVersion !== initializeVersion) return;
                try {
                    var message = JSON.parse(event.data);
                    if (message && message.type === 'error') {
                        var errorMessage = message.message || 'Failed to join room';
                        notifyListeners('joinError', { message: errorMessage });
                        if (!settled) {
                            settled = true;
                            var joinError = new Error(errorMessage);
                            joinError.code = 'JOIN_REJECTED';
                            reject(joinError);
                        }
                        if (signalSocket && signalSocket.readyState === WebSocket.OPEN) {
                            signalSocket.close(1000, 'Join rejected');
                        }
                        return;
                    }
                    handleSignalingMessage(message);
                    if (!settled && message && message.type === 'peers') {
                        settled = true;
                        resolve();
                    }
                } catch (e) {
                    console.error('Failed to parse signaling message:', e);
                }
            };

            signalSocket.onclose = function(event) {
                if (initVersion !== initializeVersion) return;
                if (event.code !== 1005) {
                    debugLog('Signaling socket closed:', event.code, event.reason || '');
                }
                if (!settled) {
                    settled = true;
                    reject(new Error(event.reason || 'Connection closed before room join'));
                }
                isConnected = false;
                notifyListeners('signalDisconnected', { code: event.code, reason: event.reason });
                resetPeerState();

                // Attempt reconnection after delay
                if (event.code !== 1000) {
                    setTimeout(function() {
                        if (AuthManager.isAuthenticated()) {
                            initialize(signalingUrl, AuthManager.getSessionToken(), localAddress, localNickname);
                        }
                    }, 5000);
                }
            };

            signalSocket.onerror = function(error) {
                if (initVersion !== initializeVersion) return;
                console.error('WebSocket error:', error);
                if (!settled) {
                    settled = true;
                    reject(new Error('Failed to connect to signaling server'));
                }
            };
        });
    }

    /**
     * Send message to signaling server
     */
    function sendSignal(message) {
        if (signalSocket && signalSocket.readyState === WebSocket.OPEN) {
            signalSocket.send(JSON.stringify(message));
        }
    }

    function relayToPeer(peerId, payload) {
        if (!peerId || !payload) return false;
        if (!signalSocket || signalSocket.readyState !== WebSocket.OPEN) return false;
        sendSignal({
            type: 'relay',
            to: peerId,
            payload: payload
        });
        return true;
    }

    /**
     * Handle incoming signaling messages
     */
    function handleSignalingMessage(message) {
        switch (message.type) {
            case 'peers':
                handlePeersList(message.peers, message.self);
                break;
            case 'peer-joined':
                handlePeerJoined(message.peer);
                break;
            case 'peer-left':
                handlePeerLeft(message.peerId);
                break;
            case 'offer':
                handleOffer(message);
                break;
            case 'answer':
                handleAnswer(message);
                break;
            case 'ice-candidate':
                handleIceCandidate(message);
                break;
            case 'relay':
                handleRelayMessage(message);
                break;
            case 'kicked':
                handleKicked(message.reason);
                break;
        }
    }

    function handleRelayMessage(message) {
        if (!message || !message.payload || !message.fromPeerId) return;
        var peerId = message.fromPeerId;
        if (!peers[peerId]) {
            // Keep metadata fresh even if WebRTC connection wasn't created/established yet
            peers[peerId] = {
                connection: null,
                address: normalizeAddress(message.address || ''),
                nickname: message.nickname || '',
                dataChannel: null,
                canvasChannel: null,
                connected: false,
                active: true,
                avatar: null,
                statusIcon: '',
                language: 'English',
                aiEnabled: false,
                initiator: false
            };
        } else {
            if (message.address) peers[peerId].address = normalizeAddress(message.address);
            if (message.nickname) peers[peerId].nickname = message.nickname;
        }
        if (isCanvasSyncPayload(message.payload)) {
            handleCanvasMessage(peerId, message.payload);
            return;
        }
        handleDataMessage(peerId, message.payload);
    }

    function isCanvasSyncPayload(payload) {
        if (!payload || typeof payload !== 'object') return false;
        return payload.type === 'canvas-batch' ||
            payload.type === 'canvas-update' ||
            payload.type === 'canvas-clear' ||
            payload.type === 'canvas-full-state' ||
            payload.type === 'sync-request';
    }

    /**
     * Handle list of existing peers in room
     */
    function handlePeersList(peersList, selfInfo) {
        if (selfInfo && selfInfo.peerId) {
            localPeerId = selfInfo.peerId;
        }

        peersList.forEach(function(peer) {
            if (peer.peerId && peer.peerId !== localPeerId) {
                var initiator = shouldInitiatePeer(peer.peerId);
                createPeerConnection(peer.peerId, peer.address, peer.nickname, initiator);
            }
        });

        // Request sync from all peers (will be answered when channels open)
        notifyListeners('peersUpdated', { peers: getPeersList() });
        notifyListeners('requestSync', { count: peersList.length });
    }

    /**
     * Handle new peer joining
     */
    function handlePeerJoined(peer) {
        debugLog('Peer joined: ' + peer.peerId + ' (' + peer.address + ')');
        if (peer.peerId && peer.peerId !== localPeerId && !peers[peer.peerId]) {
            var initiator = shouldInitiatePeer(peer.peerId);
            createPeerConnection(peer.peerId, peer.address, peer.nickname, initiator);
            notifyListeners('peerJoined', peer);
            notifyListeners('peersUpdated', { peers: getPeersList() });
        } else {
            console.warn('Peer join skipped: peerId=' + peer.peerId + ', localPeerId=' + localPeerId + ', already exists=' + (peers[peer.peerId] ? 'yes' : 'no'));
        }
    }

    /**
     * Handle peer leaving
     */
    function handlePeerLeft(peerId) {
        debugLog('Peer left: ' + peerId);
        if (peers[peerId]) {
            var address = peers[peerId].address || null;
            var nickname = peers[peerId].nickname || '';
            closePeerConnection(peerId);
            notifyListeners('peerLeft', { peerId: peerId, address: address, nickname: nickname });
            notifyListeners('peersUpdated', { peers: getPeersList() });
        } else {
            console.warn('Peer left but not found in peers object: ' + peerId);
        }
    }

    /**
     * Create RTCPeerConnection for a peer
     */
    function createPeerConnection(peerId, peerAddress, peerNickname, initiator) {
        debugLog('Creating peer connection: ' + peerId + ' (address=' + peerAddress + ', initiator=' + initiator + ')');
        var pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

        // Apply cached avatar and nickname if available
        var normalizedAddress = normalizeAddress(peerAddress);
        var cachedAvatar = normalizedAddress ? peerAvatarCache[normalizedAddress] : null;
        var cachedNickname = normalizedAddress ? peerNicknameCache[normalizedAddress] : null;

        peers[peerId] = {
            connection: pc,
            address: normalizedAddress || peerAddress,
            // Prefer live nickname from signaling over stale local cache.
            nickname: peerNickname || cachedNickname,
            dataChannel: null,
            canvasChannel: null,
            connected: false,
            active: true,
            avatar: cachedAvatar || null,
            statusIcon: '',
            language: 'English',
            aiEnabled: false,
            initiator: !!initiator
        };
        if (!pendingCandidates[peerId]) {
            pendingCandidates[peerId] = [];
        }

        // ICE candidate handling
        pc.onicecandidate = function(event) {
            if (event.candidate) {
                sendSignal({
                    type: 'ice-candidate',
                    to: peerId,
                    candidate: event.candidate
                });
            }
        };

        // Connection state changes
        pc.onconnectionstatechange = function() {
            var state = pc.connectionState;
            debugLog('Connection state changed for peer ' + peerId + ': ' + state);
            if (state === 'connected') {
                peers[peerId].connected = true;
                notifyListeners('peerConnected', { peerId: peerId, address: peerAddress, nickname: peerNickname });
            } else if (state === 'disconnected' || state === 'failed') {
                peers[peerId].connected = false;
                notifyListeners('peerDisconnected', { peerId: peerId, address: peerAddress });
            }
            notifyListeners('peersUpdated', { peers: getPeersList() });
        };

        pc.oniceconnectionstatechange = function() {
            var iceState = pc.iceConnectionState;
            debugLog('ICE connection state for peer ' + peerId + ': ' + iceState);
            if (iceState === 'failed') {
                attemptIceRestart(peerId);
            }
        };

        pc.onicegatheringstatechange = function() {
            debugLog('ICE gathering state for peer ' + peerId + ': ' + pc.iceGatheringState);
        };

        // DataChannel handling for receiving
        pc.ondatachannel = function(event) {
            var channel = event.channel;
            if (channel.label === 'messages') {
                setupMessageChannel(peerId, channel);
            } else if (channel.label === 'canvas') {
                setupCanvasChannel(peerId, channel);
            }
        };

        // If initiator, create data channels and offer
        if (initiator) {
            debugLog('Creating data channels for peer ' + peerId + ' (initiator)');
            // Create message channel
            var messageChannel = pc.createDataChannel('messages', DATA_CHANNEL_CONFIG);
            setupMessageChannel(peerId, messageChannel);

            // Create canvas sync channel
            var canvasChannel = pc.createDataChannel('canvas', DATA_CHANNEL_CONFIG);
            setupCanvasChannel(peerId, canvasChannel);

            // Create and send offer
            pc.createOffer()
                .then(function(offer) {
                    return pc.setLocalDescription(offer);
                })
                .then(function() {
                    return waitForIceGatheringComplete(pc, 2000).then(function() {
                        sendSignal({
                            type: 'offer',
                            to: peerId,
                            offer: pc.localDescription
                        });
                    });
                })
                .catch(function(error) {
                    console.error('Error creating offer:', error);
                });
        }
    }

    function attemptIceRestart(peerId) {
        var peer = peers[peerId];
        if (!peer || !peer.connection) return;
        if (!peer.initiator) {
            console.warn('ICE restart skipped for peer ' + peerId + ' (not initiator)');
            return;
        }
        if (peer.connection.signalingState !== 'stable') {
            console.warn('ICE restart skipped for peer ' + peerId + ' (signalingState=' + peer.connection.signalingState + ')');
            return;
        }
        var attempts = iceRestartAttempts[peerId] || 0;
        if (attempts >= 2) {
            console.warn('ICE restart attempts exceeded for peer ' + peerId);
            return;
        }
        iceRestartAttempts[peerId] = attempts + 1;
        debugLog('Attempting ICE restart for peer ' + peerId + ' (attempt ' + iceRestartAttempts[peerId] + ')');
        peer.connection.createOffer({ iceRestart: true })
            .then(function(offer) {
                return peer.connection.setLocalDescription(offer);
            })
            .then(function() {
                sendSignal({
                    type: 'offer',
                    to: peerId,
                    offer: peer.connection.localDescription
                });
            })
            .catch(function(error) {
                console.error('ICE restart failed for peer ' + peerId + ':', error);
            });
    }

    /**
     * Setup message data channel
     */
    function setupMessageChannel(peerId, channel) {
        debugLog('Setting up message channel for peer ' + peerId + ', current state: ' + channel.readyState);
        peers[peerId].dataChannel = channel;

        channel.onopen = function() {
            debugLog('MESSAGE CHANNEL OPENED for peer ' + peerId);

            if (peers[peerId]) {
                peers[peerId].connected = true;
            }

            // Send any buffered messages for this peer
            if (messageQueue[peerId] && messageQueue[peerId].length > 0) {
                debugLog('Flushing ' + messageQueue[peerId].length + ' buffered messages to peer ' + peerId);
                var flushed = 0;
                messageQueue[peerId].forEach(function(message) {
                    try {
                        channel.send(JSON.stringify(message));
                        flushed++;
                    } catch (e) {
                        console.error('Failed to send buffered message:', e);
                    }
                });
                debugLog('Flushed ' + flushed + '/' + messageQueue[peerId].length + ' messages');
                messageQueue[peerId] = [];
            } else {
                debugLog('No buffered messages for peer ' + peerId);
            }

            notifyListeners('channelOpen', {
                peerId: peerId,
                address: peers[peerId].address || null,
                channel: 'messages'
            });
            notifyListeners('peersUpdated', { peers: getPeersList() });
        };

        channel.onerror = function(error) {
            console.error('Message channel error for peer ' + peerId + ':', error);
        };

        channel.onclose = function() {
            debugLog('MESSAGE CHANNEL CLOSED for peer ' + peerId);
            var addr = peers[peerId] ? peers[peerId].address : null;
            if (peers[peerId]) {
                peers[peerId].connected = false;
                notifyListeners('peersUpdated', { peers: getPeersList() });
            }
            notifyListeners('channelClose', {
                peerId: peerId,
                address: addr,
                channel: 'messages'
            });
        };

        channel.onmessage = function(event) {
            try {
                var data = JSON.parse(event.data);
                debugLog('Received message from ' + peerId + ': ' + (data.type || 'unknown'));
                handleDataMessage(peerId, data);
            } catch (e) {
                console.error('Failed to parse data message:', e);
            }
        };
    }

    /**
     * Setup canvas sync data channel
     */
    function setupCanvasChannel(peerId, channel) {
        peers[peerId].canvasChannel = channel;

        channel.onopen = function() {
            notifyListeners('channelOpen', {
                peerId: peerId,
                address: peers[peerId].address || null,
                channel: 'canvas'
            });
        };

        channel.onclose = function() {
            var addr = peers[peerId] ? peers[peerId].address : null;
            notifyListeners('channelClose', {
                peerId: peerId,
                address: addr,
                channel: 'canvas'
            });
        };

        channel.onmessage = function(event) {
            try {
                var data = JSON.parse(event.data);
                handleCanvasMessage(peerId, data);
            } catch (e) {
                // Handle binary data for Yjs
                if (event.data instanceof ArrayBuffer) {
                    notifyListeners('canvasSync', { peerId: peerId, data: new Uint8Array(event.data) });
                }
            }
        };
    }

    /**
     * Handle incoming data message
     */
    function handleDataMessage(peerId, data) {
        var peer = peers[peerId];
        var peerAddress = peer ? peer.address : '';

        if (data.type === 'chat') {
            debugLog('Received chat message from peer ' + peerId + ': ' + (data.message || '').substring(0, 30));
        }

        switch (data.type) {
            case 'chat':
                  // Keep peers list in sync if a fresher nickname arrives in chat payload.
                  var nicknameChanged = false;
                  if (peer && data.nickname && !data.bot && peer.nickname !== data.nickname) {
                      peer.nickname = data.nickname;
                      nicknameChanged = true;
                  }
                  var chatData = {
                      id: data.id,
                      from: peerAddress,
                      nickname: data.nickname || (peer ? peer.nickname : ''),
                      message: data.message,
                      timestamp: data.timestamp,
                      avatar: data.avatar || null
                  };
                  if (data.originalMessage) {
                      chatData.originalMessage = data.originalMessage;
                  }
                  if (data.translatedLanguage) {
                      chatData.translatedLanguage = data.translatedLanguage;
                  }
                  if (data.bot) {
                      chatData.bot = data.bot;
                  }
                if (data.quotedMessage) {
                    chatData.quotedMessage = data.quotedMessage;
                }
                if (data.gifUrl) {
                    chatData.gifUrl = data.gifUrl;
                    if (data.gifTitle) {
                        chatData.gifTitle = data.gifTitle;
                    }
                }
                notifyListeners('chatMessage', chatData);
                if (nicknameChanged) {
                    notifyListeners('peersUpdated', { peers: getPeersList() });
                }
                break;
            case 'chat-history':
                notifyListeners('chatHistory', {
                    from: peerAddress,
                    history: data.history || []
                });
                break;
            case 'chat-delete':
                notifyListeners('chatDelete', {
                    from: peerAddress,
                    id: data.id
                });
                break;
            case 'chat-reaction':
                notifyListeners('chatReaction', {
                    from: peerAddress,
                    id: data.messageId || data.id,
                    emoji: data.emoji,
                    action: data.action || 'add',
                    reactor: data.reactor || peerAddress
                });
                break;
            case 'file-offer':
                // Update peer nickname and avatar if provided
                if (peer) {
                    if (data.nickname) {
                        peer.nickname = data.nickname;
                    }
                    if (data.avatar) {
                        peer.avatar = data.avatar;
                    }
                }
                notifyListeners('fileOffer', {
                    from: peerAddress,
                    fileId: data.fileId,
                    fileName: data.fileName,
                    fileSize: data.fileSize,
                    fileType: data.fileType,
                    nickname: data.nickname || (peer ? peer.nickname : ''),
                    avatar: data.avatar || (peer ? peer.avatar : null)
                });
                break;
            case 'file-accept':
                notifyListeners('fileAccepted', {
                    from: peerAddress,
                    fileId: data.fileId
                });
                break;
            case 'file-chunk':
                notifyListeners('fileChunk', {
                    from: peerAddress,
                    fileId: data.fileId,
                    chunk: data.chunk,
                    index: data.index,
                    total: data.total
                });
                break;
            case 'file-complete':
                notifyListeners('fileComplete', {
                    from: peerAddress,
                    fileId: data.fileId
                });
                break;
            case 'file-delete':
                notifyListeners('fileDelete', {
                    from: peerAddress,
                    fileId: data.fileId
                });
                break;
            case 'avatar-update':
                if (peer) {
                    // If avatar includes address info, update the correct peer
                    if (data.avatar && data.avatar.address) {
                        var targetAddress = normalizeAddress(data.avatar.address);
                        var updated = false;
                        // Find peer by address and update their avatar
                        Object.keys(peers).forEach(function(id) {
                            if (normalizeAddress(peers[id].address) === targetAddress) {
                                peers[id].avatar = data.avatar.avatar || data.avatar;
                                // Cache it
                                if (targetAddress) {
                                    peerAvatarCache[targetAddress] = peers[id].avatar;
                                }
                                updated = true;
                            }
                        });
                        if (!updated) {
                            peer.avatar = data.avatar.avatar || data.avatar;
                            if (peer.address) {
                                peerAvatarCache[normalizeAddress(peer.address)] = peer.avatar;
                            }
                        }
                    } else {
                        // Update current peer's avatar
                        peer.avatar = data.avatar || null;
                        // Cache it
                        if (peer.address) {
                            peerAvatarCache[normalizeAddress(peer.address)] = peer.avatar;
                        }
                    }
                    if (data.nickname) {
                        peer.nickname = data.nickname;
                        // Cache it
                        if (peer.address) {
                            peerNicknameCache[normalizeAddress(peer.address)] = data.nickname;
                        }
                    }
                }
                // Save to localStorage
                savePeerAvatars();
                savePeerNicknames();
                notifyListeners('avatarUpdated', {
                    address: peerAddress,
                    avatar: data.avatar || null
                });
                notifyListeners('peersUpdated', { peers: getPeersList() });
                break;
            case 'nicknameUpdate':
                if (data.nickname) {
                    var nicknameAddress = data.address ? normalizeAddress(data.address) : '';
                    var nicknameUpdated = false;
                    if (nicknameAddress) {
                        Object.keys(peers).forEach(function(id) {
                            if (normalizeAddress(peers[id].address) === nicknameAddress) {
                                peers[id].nickname = data.nickname;
                                peerNicknameCache[nicknameAddress] = data.nickname;
                                nicknameUpdated = true;
                            }
                        });
                    }
                    if (!nicknameUpdated) {
                        if (peer) {
                            peer.nickname = data.nickname;
                        }
                        if (peer && peer.address) {
                            peerNicknameCache[normalizeAddress(peer.address)] = data.nickname;
                        }
                    }
                    savePeerNicknames();
                    notifyListeners('peersUpdated', { peers: getPeersList() });
                }
                break;
            case 'user-preferences':
                if (peer) {
                    if (data.language) {
                        peer.language = data.language;
                    }
                    if (typeof data.aiEnabled === 'boolean') {
                        peer.aiEnabled = data.aiEnabled;
                    }
                    peer.statusIcon = normalizeStatusIconName(data.statusIcon || '');
                }
                notifyListeners('peersUpdated', { peers: getPeersList() });
                break;
            case 'presence':
                if (peer) {
                    peer.active = data && typeof data.active === 'boolean' ? data.active : true;
                    if (typeof data.statusIcon === 'string') {
                        peer.statusIcon = normalizeStatusIconName(data.statusIcon);
                    }
                }
                notifyListeners('peersUpdated', { peers: getPeersList() });
                break;
            case 'bot-registry-update':
                // Receive bot registry from a peer
                notifyListeners('botRegistryUpdate', {
                    from: peerAddress,
                    sourceAddress: data.address || '',
                    bots: data.bots || []
                });
                break;
        }
    }

    /**
     * Handle incoming canvas message
     */
    function handleCanvasMessage(peerId, data) {
        notifyListeners('canvasUpdate', {
            from: peers[peerId] ? peers[peerId].address : '',
            data: data
        });
    }

    /**
     * Handle WebRTC offer
     */
    function handleOffer(message) {
        var peerId = message.fromPeerId;
        if (!peerId) return;

        if (peers[peerId] && peers[peerId].connection && peers[peerId].connection.signalingState !== 'stable') {
            console.warn('Glare detected for peer ' + peerId + ' (signalingState=' + peers[peerId].connection.signalingState + '). Recreating as non-initiator.');
            closePeerConnection(peerId);
        }
        if (!peers[peerId]) {
            createPeerConnection(peerId, message.address || '', message.nickname || 'Unknown', false);
        }

        var pc = peers[peerId].connection;

        debugLog('Handling offer from', peerId);
        pc.setRemoteDescription(new RTCSessionDescription(message.offer))
            .then(function() {
                flushPendingCandidates(peerId);
                return pc.createAnswer();
            })
            .then(function(answer) {
                return pc.setLocalDescription(answer);
            })
            .then(function() {
                debugLog('Sending answer to', peerId);
                return waitForIceGatheringComplete(pc, 2000).then(function() {
                    sendSignal({
                        type: 'answer',
                        to: peerId,
                        answer: pc.localDescription
                    });
                });
            })
            .catch(function(error) {
                console.error('Error handling offer:', error);
            });
    }

    /**
     * Handle WebRTC answer
     */
    function handleAnswer(message) {
        var peerId = message.fromPeerId;

        if (peerId && peers[peerId]) {
            debugLog('Handling answer from', peerId);
            peers[peerId].connection
                .setRemoteDescription(new RTCSessionDescription(message.answer))
                .then(function() {
                    flushPendingCandidates(peerId);
                })
                .catch(function(error) {
                    console.error('Error setting remote description:', error);
                });
        }
    }

    /**
     * Handle ICE candidate
     */
    function handleIceCandidate(message) {
        var peerId = message.fromPeerId;

        if (!peerId) return;
        if (!pendingCandidates[peerId]) {
            pendingCandidates[peerId] = [];
        }

        if (!peers[peerId]) {
            // ICE candidate can arrive before peer/offer due to signaling race
            pendingCandidates[peerId].push(message.candidate);
            return;
        }

        var pc = peers[peerId].connection;
        if (pc.remoteDescription && pc.remoteDescription.type) {
            pc.addIceCandidate(new RTCIceCandidate(message.candidate))
                .catch(function(error) {
                    console.error('Error adding ICE candidate:', error);
                });
        } else {
            pendingCandidates[peerId].push(message.candidate);
        }
    }

    function flushPendingCandidates(peerId) {
        var pc = peers[peerId] ? peers[peerId].connection : null;
        if (!pc || !pc.remoteDescription || !pc.remoteDescription.type) return;
        var list = pendingCandidates[peerId] || [];
        if (!list.length) return;
        list.forEach(function(cand) {
            pc.addIceCandidate(new RTCIceCandidate(cand)).catch(function(err) {
                console.error('Error adding queued ICE candidate:', err);
            });
        });
        pendingCandidates[peerId] = [];
    }

    /**
     * Handle being kicked from room
     */
    function handleKicked(reason) {
        disconnect();
        notifyListeners('kicked', { reason: reason });
    }

    /**
     * Save peer avatars to localStorage
     */
    function savePeerAvatars() {
        try {
            var toSave = {};
            Object.keys(peers).forEach(function(peerId) {
                var peer = peers[peerId];
                if (peer.address && peer.avatar) {
                    toSave[normalizeAddress(peer.address)] = peer.avatar;
                }
            });
            // Also include cache
            Object.keys(peerAvatarCache).forEach(function(address) {
                toSave[normalizeAddress(address)] = peerAvatarCache[address];
            });
            if (Object.keys(toSave).length > 0) {
                localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(toSave));
            }
        } catch (e) {
            console.error('Failed to save peer avatars:', e);
        }
    }

    /**
     * Load peer avatars from localStorage
     */
    function loadPeerAvatars() {
        try {
            var stored = localStorage.getItem(AVATAR_STORAGE_KEY);
            if (stored) {
                peerAvatarCache = normalizeCacheKeys(JSON.parse(stored));
            }
        } catch (e) {
            console.error('Failed to load peer avatars:', e);
        }
    }

    /**
     * Save peer nicknames to localStorage
     */
    function savePeerNicknames() {
        try {
            var toSave = {};
            Object.keys(peers).forEach(function(peerId) {
                var peer = peers[peerId];
                if (peer.address && peer.nickname) {
                    toSave[normalizeAddress(peer.address)] = peer.nickname;
                }
            });
            // Also include cache
            Object.keys(peerNicknameCache).forEach(function(address) {
                toSave[normalizeAddress(address)] = peerNicknameCache[address];
            });
            if (Object.keys(toSave).length > 0) {
                localStorage.setItem(NICKNAME_STORAGE_KEY, JSON.stringify(toSave));
            }
        } catch (e) {
            console.error('Failed to save peer nicknames:', e);
        }
    }

    /**
     * Load peer nicknames from localStorage
     */
    function loadPeerNicknames() {
        try {
            var stored = localStorage.getItem(NICKNAME_STORAGE_KEY);
            if (stored) {
                peerNicknameCache = normalizeCacheKeys(JSON.parse(stored));
            }
        } catch (e) {
            console.error('Failed to load peer nicknames:', e);
        }
    }

    /**
     * Close peer connection
     */
    function closePeerConnection(peerId) {
        if (peers[peerId]) {
            debugLog('Closing peer connection: ' + peerId + ' (' + peers[peerId].address + ')');
            if (peers[peerId].dataChannel) {
                peers[peerId].dataChannel.close();
            }
            if (peers[peerId].canvasChannel) {
                peers[peerId].canvasChannel.close();
            }
            if (peers[peerId].connection && typeof peers[peerId].connection.close === 'function') {
                peers[peerId].connection.close();
            }
            delete peers[peerId];
        }
        // Clean up message queue for this peer
        if (messageQueue[peerId]) {
            var queueSize = messageQueue[peerId].length;
            console.warn('Deleting messageQueue for ' + peerId + ' with ' + queueSize + ' pending messages');
            delete messageQueue[peerId];
        }
        delete pendingCandidates[peerId];
    }

    /**
     * Send chat message to all peers
     */
      function sendChatMessage(message, meta) {
          var messageId = (meta && meta.id) ? meta.id : 'msg-' + Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 8);

          var data = {
              type: 'chat',
              id: messageId,
              message: message,
              timestamp: Date.now(),
              nickname: localNickname
          };
          if (meta && meta.originalMessage) {
              data.originalMessage = meta.originalMessage;
          }
          if (meta && meta.translatedLanguage) {
              data.translatedLanguage = meta.translatedLanguage;
          }

        if (meta && meta.bot) {
            data.bot = meta.bot;
            if (meta.bot.name) {
                data.nickname = meta.bot.name;
            }
            if (meta.bot.avatar) {
                data.avatar = meta.bot.avatar;
            }
        }

        // Include quoted message if present
        if (meta && meta.quotedMessage) {
            data.quotedMessage = meta.quotedMessage;
        }
        if (meta && meta.gifUrl) {
            data.gifUrl = meta.gifUrl;
            if (meta.gifTitle) {
                data.gifTitle = meta.gifTitle;
            }
        }
        if (meta && meta.gifUrl) {
            data.gifUrl = meta.gifUrl;
            if (meta.gifTitle) {
                data.gifTitle = meta.gifTitle;
            }
        }

        broadcastToAllPeers(data);

          var notifyData = {
              id: data.id,
              from: localAddress,
              nickname: localNickname,
              message: (meta && meta.localMessage) ? meta.localMessage : message,
              timestamp: data.timestamp,
              avatar: typeof NFTAvatarManager !== 'undefined' ? NFTAvatarManager.getSelectedAvatar() : null,
              own: true
          };
          if (meta && meta.originalMessage) {
              notifyData.originalMessage = meta.originalMessage;
          }
          if (meta && meta.translatedLanguage) {
              notifyData.translatedLanguage = meta.translatedLanguage;
          }

        if (data.bot) {
            notifyData.bot = data.bot;
            notifyData.nickname = data.nickname;
            notifyData.avatar = data.avatar || notifyData.avatar;
            notifyData.from = 'bot:' + (data.bot.id || '');
            notifyData.own = false;
        }

        if (data.quotedMessage) {
            notifyData.quotedMessage = data.quotedMessage;
        }
        if (data.gifUrl) {
            notifyData.gifUrl = data.gifUrl;
            if (data.gifTitle) {
                notifyData.gifTitle = data.gifTitle;
            }
        }

        notifyListeners('chatMessage', notifyData);
    }

    /**
     * Send chat message to a specific peer (with buffering)
     */
      function sendChatMessageToPeer(peerId, message, meta) {
          var peer = peers[peerId];
          if (!peer || !peer.dataChannel) {
              console.warn('No peer or dataChannel for', peerId);
              return;
          }

        var messageId = (meta && meta.id) ? meta.id : 'msg-' + Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 8);

          var data = {
              type: 'chat',
              id: messageId,
              message: message,
              timestamp: Date.now(),
              nickname: localNickname
          };
          if (meta && meta.originalMessage) {
              data.originalMessage = meta.originalMessage;
          }
          if (meta && meta.translatedLanguage) {
              data.translatedLanguage = meta.translatedLanguage;
          }

        if (meta && meta.bot) {
            data.bot = meta.bot;
            if (meta.bot.name) {
                data.nickname = meta.bot.name;
            }
            if (meta.bot.avatar) {
                data.avatar = meta.bot.avatar;
            }
        }

        if (meta && meta.quotedMessage) {
            data.quotedMessage = meta.quotedMessage;
        }

        var state = peer.dataChannel.readyState;

        if (state === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(data));
                debugLog('Chat message sent directly to peer ' + peerId);
            } catch (e) {
                console.error('Failed to send chat message to peer ' + peerId + ':', e);
                // Buffer if send fails
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                    debugLog('Chat message buffered for peer ' + peerId);
                }
            }
        } else {
            // Buffer message if channel not open yet
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(data);
                debugLog('Chat message buffered for peer ' + peerId + ' (channel state: ' + state + ')');
            }
        }

        // Notify local listeners (for bot responses and UI updates)
          var notifyData = {
              id: data.id,
              from: localAddress,
              nickname: localNickname,
              message: (meta && meta.localMessage) ? meta.localMessage : message,
              timestamp: data.timestamp,
              avatar: typeof NFTAvatarManager !== 'undefined' ? NFTAvatarManager.getSelectedAvatar() : null,
              own: true
          };
          if (meta && meta.originalMessage) {
              notifyData.originalMessage = meta.originalMessage;
          }
          if (meta && meta.translatedLanguage) {
              notifyData.translatedLanguage = meta.translatedLanguage;
          }

        if (data.bot) {
            notifyData.bot = data.bot;
            notifyData.nickname = data.nickname;
            notifyData.avatar = data.avatar || notifyData.avatar;
            notifyData.from = 'bot:' + (data.bot.id || '');
            notifyData.own = false;
        }

        if (data.quotedMessage) {
            notifyData.quotedMessage = data.quotedMessage;
        }

        notifyListeners('chatMessage', notifyData);
    }

    /**
     * Send user preferences (language) to all peers
     */
    function sendUserPreferences(preferences) {
        broadcastToAllPeers({
            type: 'user-preferences',
            language: preferences.language || 'English',
            aiEnabled: typeof preferences.aiEnabled === 'boolean' ? preferences.aiEnabled : true,
            statusIcon: normalizeStatusIconName(preferences.statusIcon || '')
        });
    }

    /**
     * Broadcast presence (active tab vs background)
     */
    function sendPresence(active, statusIcon) {
        broadcastToAllPeers({
            type: 'presence',
            active: !!active,
            address: localAddress || '',
            statusIcon: normalizeStatusIconName(statusIcon || '')
        });
    }

    /**
     * Send user preferences to a specific peer (with buffering)
     */
    function sendUserPreferencesToPeer(peerId, preferences) {
        var peer = peers[peerId];
        if (!peer) {
            return;
        }

         var data = {
             type: 'user-preferences',
            language: preferences.language || 'English',
            aiEnabled: typeof preferences.aiEnabled === 'boolean' ? preferences.aiEnabled : true,
            statusIcon: normalizeStatusIconName(preferences.statusIcon || '')
         };

        if (!peer.dataChannel) {
            relayToPeer(peerId, data);
            return;
        }

        var state = peer.dataChannel.readyState;

        if (state === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(data));
            } catch (e) {
                console.error('Failed to send preferences to peer ' + peerId + ':', e);
                // Buffer if send fails
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                }
            }
        } else {
            // Buffer if channel not open yet
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(data);
            }
            relayToPeer(peerId, data);
        }
    }

    /**
     * Notify peers about a reaction update on a chat message
     */
    function sendChatReaction(messageId, emoji, action) {
        if (!messageId || !emoji) return;
        broadcastToAllPeers({
            type: 'chat-reaction',
            messageId: messageId,
            emoji: emoji,
            action: action || 'add',
            reactor: localAddress || ''
        });
    }

    /**
     * Notify peers to delete a chat message
     */
    function sendChatDelete(messageId) {
        if (!messageId) return;

        broadcastToAllPeers({
            type: 'chat-delete',
            id: messageId
        });
    }

    /**
     * Notify peers to delete a file message
     */
    function sendFileDelete(fileId) {
        if (!fileId) return;

        broadcastToAllPeers({
            type: 'file-delete',
            fileId: fileId
        });
    }

    /**
     * Send avatar update to peers
     */
    function sendAvatarUpdate(avatar) {
        var payloadAvatar = avatar;
        if (!payloadAvatar || !payloadAvatar.address || !payloadAvatar.avatar) {
            payloadAvatar = {
                address: localAddress || '',
                avatar: avatar || null
            };
        }
        payloadAvatar.address = normalizeAddress(payloadAvatar.address);
        broadcastToAllPeers({
            type: 'avatar-update',
            avatar: payloadAvatar
        });
        // Cache our own avatar
        if (localAddress && avatar) {
            peerAvatarCache[normalizeAddress(localAddress)] = avatar;
            savePeerAvatars();
        }
    }

    /**
     * Send avatar update to a specific peer (with buffering)
     */
    function sendAvatarUpdateToPeer(peerId, avatar) {
        var peer = peers[peerId];
        if (!peer) {
            return;
        }

        var payloadAvatar = avatar;
        if (!payloadAvatar || !payloadAvatar.address || !payloadAvatar.avatar) {
            payloadAvatar = {
                address: localAddress || '',
                avatar: avatar || null
            };
        }
        payloadAvatar.address = normalizeAddress(payloadAvatar.address);

        var data = {
            type: 'avatar-update',
            avatar: payloadAvatar
        };

        if (!peer.dataChannel) {
            relayToPeer(peerId, data);
            return;
        }

        var state = peer.dataChannel.readyState;

        if (state === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(data));
                debugLog('Avatar update sent to peer ' + peerId);
            } catch (e) {
                console.error('Failed to send avatar to peer ' + peerId + ':', e);
                // Buffer if send fails
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                    debugLog('Avatar buffered for peer ' + peerId);
                }
            }
        } else {
            // Buffer message if channel not open yet
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(data);
                debugLog('Avatar buffered for peer ' + peerId + ' (channel state: ' + state + ')');
            }
            relayToPeer(peerId, data);
        }
    }

    /**
     * Send saved chat history to a single peer
     */
    function sendChatHistory(peerId, history) {
        var peer = peers[peerId];
        if (!peer || !peer.dataChannel) {
            return;
        }

        var data = {
            type: 'chat-history',
            history: history || []
        };

        var state = peer.dataChannel.readyState;

        if (state === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(data));
                debugLog('Chat history sent to peer ' + peerId + ' with ' + (history ? history.length : 0) + ' messages');
            } catch (e) {
                console.error('Failed to send chat history to peer ' + peerId + ':', e);
                // Buffer if send fails
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                    debugLog('Chat history buffered for peer ' + peerId);
                }
            }
        } else {
            // Buffer if channel not open yet
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(data);
                debugLog('Chat history buffered for peer ' + peerId + ' (channel state: ' + state + ')');
            }
        }
    }

    /**
     * Send canvas update to all peers
     */
    function sendCanvasUpdate(updateData) {
        var jsonData = JSON.stringify(updateData);

        Object.keys(peers).forEach(function(peerId) {
            var peer = peers[peerId];
            if (peer.canvasChannel && peer.canvasChannel.readyState === 'open') {
                try {
                    peer.canvasChannel.send(jsonData);
                } catch (e) {
                    relayToPeer(peerId, updateData);
                }
            } else {
                relayToPeer(peerId, updateData);
            }
        });
    }

    /**
     * Send Yjs sync data (binary) to all peers
     */
    function sendYjsUpdate(uint8Array) {
        Object.keys(peers).forEach(function(peerId) {
            var peer = peers[peerId];
            if (peer.canvasChannel && peer.canvasChannel.readyState === 'open') {
                peer.canvasChannel.send(uint8Array.buffer);
            }
        });
    }

    /**
     * Broadcast data to all peers with buffering for unavailable channels
     */
    function broadcastToAllPeers(data) {
        var jsonData = JSON.stringify(data);
        var sent = 0;
        var buffered = 0;
        var nochannels = 0;
        var totalPeers = Object.keys(peers).length;
        var undeliveredPeerIds = [];

        Object.keys(peers).forEach(function(peerId) {
            var peer = peers[peerId];
            if (!peer.dataChannel) {
                nochannels++;
                undeliveredPeerIds.push(peerId);
                return;
            }

            var state = peer.dataChannel.readyState;

            if (state === 'open') {
                try {
                    peer.dataChannel.send(jsonData);
                    sent++;
                } catch (e) {
                    console.error('Failed to send message to peer:', peerId, e);
                    // Buffer the message if send fails, but prevent memory leak
                    if (!messageQueue[peerId]) {
                        messageQueue[peerId] = [];
                    }
                    // Only buffer if queue hasn't exceeded max size
                    if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                        messageQueue[peerId].push(data);
                        buffered++;
                    } else {
                        console.warn('Message queue full for peer', peerId, '- discarding old messages');
                        // Remove oldest message and add new one
                        messageQueue[peerId].shift();
                        messageQueue[peerId].push(data);
                    }
                    undeliveredPeerIds.push(peerId);
                }
            } else if (state === 'connecting') {
                // Buffer message while channel is connecting, but prevent memory leak
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                    buffered++;
                    debugLog('Buffering ' + data.type + ' for ' + peerId + ' (channel connecting)');
                }
                undeliveredPeerIds.push(peerId);
            } else {
                console.warn('DataChannel for peer ' + peerId + ' is in state: ' + state);
                buffered++;
                undeliveredPeerIds.push(peerId);
            }
        });

        // Fallback via signaling relay for every peer that did not get direct DataChannel delivery.
        undeliveredPeerIds.forEach(function(peerId) {
            relayToPeer(peerId, data);
        });
        if (undeliveredPeerIds.length > 0) {
            debugLog(
                'Broadcast ' + data.type + ': direct=' + sent +
                ', relayed=' + undeliveredPeerIds.length +
                ', buffered=' + buffered +
                ', nochannels=' + nochannels +
                ', peers=' + totalPeers
            );
        }
    }

    /**
     * Send file to all peers
     */
    function sendFile(file) {
        var fileId = generateId();
        var reader = new FileReader();
        var avatar = typeof NFTAvatarManager !== 'undefined' ? NFTAvatarManager.getSelectedAvatar() : null;

        // Notify about file offer
        broadcastToAllPeers({
            type: 'file-offer',
            fileId: fileId,
            fileName: file.name,
            fileSize: file.size,
            fileType: file.type,
            nickname: localNickname,
            avatar: avatar
        });

        reader.onload = function(e) {
            var arrayBuffer = e.target.result;
            var chunks = [];
            var totalChunks = Math.ceil(arrayBuffer.byteLength / FILE_CHUNK_SIZE);

            // Split into chunks
            for (var i = 0; i < totalChunks; i++) {
                var start = i * FILE_CHUNK_SIZE;
                var end = Math.min(start + FILE_CHUNK_SIZE, arrayBuffer.byteLength);
                var chunk = arrayBuffer.slice(start, end);
                chunks.push(arrayBufferToBase64(chunk));
            }

            // Send chunks
            chunks.forEach(function(chunk, index) {
                setTimeout(function() {
                    broadcastToAllPeers({
                        type: 'file-chunk',
                        fileId: fileId,
                        chunk: chunk,
                        index: index,
                        total: totalChunks
                    });

                    var progress = ((index + 1) / totalChunks) * 100;
                    notifyListeners('fileSendProgress', {
                        fileId: fileId,
                        fileName: file.name,
                        progress: progress
                    });

                    if (index === totalChunks - 1) {
                        broadcastToAllPeers({
                            type: 'file-complete',
                            fileId: fileId
                        });
                        notifyListeners('fileSent', {
                            fileId: fileId,
                            fileName: file.name,
                            fileType: file.type,
                            fileSize: file.size
                        });
                    }
                }, index * 50); // Throttle sending
            });
        };

        reader.readAsArrayBuffer(file);
        return fileId;
    }

    /**
     * Get list of connected peers
     */
      function getPeersList() {
          return Object.keys(peers).map(function(peerId) {
              return {
                  peerId: peerId,
                  address: peers[peerId].address,
                  nickname: peers[peerId].nickname,
                  connected: peers[peerId].connected,
                  active: typeof peers[peerId].active === 'boolean' ? peers[peerId].active : true,
                  avatar: peers[peerId].avatar || null,
                  statusIcon: normalizeStatusIconName(peers[peerId].statusIcon || ''),
                  language: peers[peerId].language || 'English',
                  aiEnabled: (typeof peers[peerId].aiEnabled === 'boolean') ? peers[peerId].aiEnabled : false
              };
          });
      }

    /**
     * Get peer count
     */
    function getPeerCount() {
        return Object.keys(peers).filter(function(address) {
            return peers[address].connected;
        }).length;
    }

    /**
     * Check if connected to signaling server
     */
    function getIsConnected() {
        return isConnected;
    }

    /**
     * Disconnect from all peers and signaling server
     */
    function disconnect() {
        initializeVersion += 1;
        // Close all peer connections
        Object.keys(peers).forEach(function(address) {
            closePeerConnection(address);
        });

        // Close signaling socket
        if (signalSocket) {
            signalSocket.close(1000, 'User disconnected');
            signalSocket = null;
        }

        isConnected = false;
        peers = {};
        localPeerId = null;
    }

    /**
     * Add event listener
     */
    function addListener(callback) {
        if (typeof callback === 'function') {
            rtcListeners.push(callback);
        }
    }

    /**
     * Remove event listener
     */
    function removeListener(callback) {
        var index = rtcListeners.indexOf(callback);
        if (index > -1) {
            rtcListeners.splice(index, 1);
        }
    }

    /**
     * Notify all listeners
     */
    function notifyListeners(event, data) {
        rtcListeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('RTC listener error:', e);
            }
        });
    }

    /**
     * Generate unique ID
     */
    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    }

    /**
     * Convert ArrayBuffer to Base64
     */
    function arrayBufferToBase64(buffer) {
        var bytes = new Uint8Array(buffer);
        var binary = '';
        for (var i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    /**
     * Convert Base64 to ArrayBuffer
     */
    function base64ToArrayBuffer(base64) {
        var binary = atob(base64);
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes.buffer;
    }

    /**
     * Get local address
     */
    function getLocalAddress() {
        return localAddress;
    }

    /**
     * Get local nickname
     */
    function getLocalNickname() {
        return localNickname;
    }

    /**
     * Send nickname update to a specific peer (with buffering)
     */
    function sendNicknameUpdateToPeer(peerId, nickname) {
        var peer = peers[peerId];
        if (!peer) {
            return;
        }

        var message = {
            type: 'nicknameUpdate',
            nickname: nickname || null,
            address: localAddress || ''
        };

        if (!peer.dataChannel) {
            relayToPeer(peerId, message);
            return;
        }

        if (peer.dataChannel.readyState === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(message));
            } catch (e) {
                console.warn('Failed to send nickname to peer, buffering:', e);
                // Buffer the message
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(message);
                }
            }
        } else if (peer.dataChannel.readyState === 'connecting') {
            // Buffer while connecting
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(message);
            }
            relayToPeer(peerId, message);
        }
    }

    /**
     * Update local nickname and broadcast to peers
     */
    function updateNickname(newNickname) {
        localNickname = newNickname || null;

        // Keep signaling-side peer metadata in sync to avoid fallback nickname regressions.
        if (signalSocket && signalSocket.readyState === WebSocket.OPEN) {
            sendSignal({
                type: 'nickname-update',
                nickname: localNickname || ''
            });
        }

        // Broadcast nickname update to all peers
        broadcastToAllPeers({
            type: 'nicknameUpdate',
            nickname: localNickname,
            address: localAddress || ''
        });

        // Cache our own nickname
        if (localAddress && localNickname) {
            peerNicknameCache[normalizeAddress(localAddress)] = localNickname;
            savePeerNicknames();
        }

        // Update peers list
        notifyListeners('peersUpdated', { peers: getPeersList() });
    }

    /**
     * Send bot registry to a specific peer (with buffering)
     */
    function sendBotRegistryToPeer(peerId, bots) {
        var peer = peers[peerId];
        if (!peer) {
            return;
        }

        if (!Array.isArray(bots)) {
            bots = [];
        }

        var data = {
            type: 'bot-registry-update',
            bots: bots,
            address: localAddress || ''
        };

        if (!peer.dataChannel) {
            relayToPeer(peerId, data);
            return;
        }

        var state = peer.dataChannel.readyState;

        if (state === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(data));
                debugLog('Bot registry sent to peer ' + peerId);
            } catch (e) {
                console.error('Failed to send bot registry to peer ' + peerId + ':', e);
                // Buffer if send fails
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                    debugLog('Bot registry buffered for peer ' + peerId);
                }
            }
        } else {
            // Buffer message if channel not open yet
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(data);
                debugLog('Bot registry buffered for peer ' + peerId + ' (channel state: ' + state + ')');
            }
            relayToPeer(peerId, data);
        }
    }

    /**
     * Send remote bots from other peers to a specific peer
     * This ensures new peers see all active bots, not just local bots
     * myAddress - used to filter out bots owned by the peer itself (to avoid duplicates)
     */
    function sendRemoteBotsToPeer(peerId, remoteBots, myAddress) {
        var peer = peers[peerId];
        if (!peer) {
            return;
        }

        if (!remoteBots || typeof remoteBots !== 'object') {
            return; // No remote bots provided
        }

        // Convert remoteBots object to array, filtering out bots owned by the peer itself
        var remoteBotsList = [];
        Object.keys(remoteBots).forEach(function(botId) {
            if (remoteBots[botId] && remoteBots[botId].id) {
                // Don't send bots that belong to the peer itself (avoid duplicates with local bots)
                if (remoteBots[botId].ownerAddress && myAddress && remoteBots[botId].ownerAddress === myAddress) {
                    return; // Skip this bot, it belongs to the peer
                }
                remoteBotsList.push(remoteBots[botId]);
            }
        });

        if (remoteBotsList.length === 0) {
            return; // No remote bots to send
        }

        var data = {
            type: 'bot-registry-update',
            bots: remoteBotsList,
            address: 'remote-sync' // Mark as coming from peer sync, not direct owner
        };

        if (!peer.dataChannel) {
            relayToPeer(peerId, data);
            return;
        }

        var state = peer.dataChannel.readyState;

        if (state === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(data));
                debugLog('Remote bots sent to peer ' + peerId + ' (' + remoteBotsList.length + ' bots)');
            } catch (e) {
                console.error('Failed to send remote bots to peer ' + peerId + ':', e);
                // Buffer if send fails
                if (!messageQueue[peerId]) {
                    messageQueue[peerId] = [];
                }
                if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                    messageQueue[peerId].push(data);
                }
            }
        }
        else {
            if (!messageQueue[peerId]) {
                messageQueue[peerId] = [];
            }
            if (messageQueue[peerId].length < MAX_QUEUE_SIZE) {
                messageQueue[peerId].push(data);
            }
            relayToPeer(peerId, data);
        }
    }

    /**
     * Broadcast bot registry to all peers
     */
    function broadcastBotRegistry(bots) {
        if (!Array.isArray(bots)) {
            bots = [];
        }
        broadcastToAllPeers({
            type: 'bot-registry-update',
            bots: bots,
            address: localAddress || ''
        });
    }

    /**
     * Get peers array for external use
     */
    function getPeers() {
        return getPeersList();
    }

    // Public API
    return {
        initialize: initialize,
        disconnect: disconnect,
        sendChatMessage: sendChatMessage,
        sendChatMessageToPeer: sendChatMessageToPeer,
        sendUserPreferences: sendUserPreferences,
        sendUserPreferencesToPeer: sendUserPreferencesToPeer,
        sendPresence: sendPresence,
        sendCanvasUpdate: sendCanvasUpdate,
        sendYjsUpdate: sendYjsUpdate,
        sendFile: sendFile,
        sendAvatarUpdate: sendAvatarUpdate,
        sendAvatarUpdateToPeer: sendAvatarUpdateToPeer,
        sendNicknameUpdateToPeer: sendNicknameUpdateToPeer,
        sendChatReaction: sendChatReaction,
        sendChatDelete: sendChatDelete,
        sendFileDelete: sendFileDelete,
        sendChatHistory: sendChatHistory,
        broadcastBotRegistry: broadcastBotRegistry,
        sendBotRegistryToPeer: sendBotRegistryToPeer,
        sendRemoteBotsToPeer: sendRemoteBotsToPeer,
        getPeersList: getPeersList,
        getPeers: getPeers,
        getPeerCount: getPeerCount,
        isConnected: getIsConnected,
        getLocalAddress: getLocalAddress,
        getLocalNickname: getLocalNickname,
        updateNickname: updateNickname,
        addListener: addListener,
        removeListener: removeListener,
        base64ToArrayBuffer: base64ToArrayBuffer,
        setIceServers: setIceServers,
        getIceServers: getIceServers,
        setSelectedToken: setSelectedToken,
        getSelectedToken: getSelectedToken
    };
})();


