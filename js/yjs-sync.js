/**
 * MESHROOM - Canvas Sync Module
 * Real-time canvas synchronization using CRDT-like approach over WebRTC
 *
 * Note: This is a simplified sync implementation that works without external dependencies.
 * For production use with complex CRDT requirements, consider using Yjs with a bundler.
 */

var CanvasSync = (function() {
    'use strict';

    // State
var canvasState = {};
var objectVersions = {};
var localClientId = null;
var syncListeners = [];
var pendingUpdates = [];
var syncInterval = null;
var SYNC_DEBOUNCE_MS = 50;
var CANVAS_STORAGE_KEY = 'ark_canvas_state';
var currentStorageKey = CANVAS_STORAGE_KEY;
var isInitialized = false;

    function getRoomStorageKey(baseKey) {
        var selectedToken = null;
        if (typeof WebRTCManager !== 'undefined' && WebRTCManager.getSelectedToken) {
            selectedToken = WebRTCManager.getSelectedToken();
        } else if (typeof AuthManager !== 'undefined' && AuthManager.getSelectedToken) {
            selectedToken = AuthManager.getSelectedToken();
        }

        if (!selectedToken || !selectedToken.address) {
            return baseKey + ':global';
        }

        var chainType = (typeof AuthManager !== 'undefined' && AuthManager.getChainType) ? AuthManager.getChainType() : 'evm';
        var network = (typeof AuthManager !== 'undefined' && AuthManager.getNetwork) ? AuthManager.getNetwork() : '';
        var address = selectedToken.address;
        if (chainType !== 'solana') {
            address = address.toLowerCase();
        }

        return baseKey + ':' + chainType + ':' + network + ':' + address;
    }

    function clearCanvasView() {
        if (!CanvasManager || typeof CanvasManager.getCanvas !== 'function') return;
        var canvas = CanvasManager.getCanvas();
        if (!canvas || typeof canvas.clear !== 'function') return;
        canvas.clear();
        canvas.renderAll();
    }

    /**
     * Initialize sync system
     */
    function initialize(clientId) {
        if (isInitialized) {
            cleanup();
        }

        currentStorageKey = getRoomStorageKey(CANVAS_STORAGE_KEY);
        var baseId = clientId || 'client';
        var tabId = getOrCreateTabId();
        localClientId = baseId + '-' + tabId;

        // Set local client ID in canvas manager for tracking object ownership
        CanvasManager.setLocalClientId(localClientId);

        loadPersistedCanvasState();

        // Listen to canvas changes
        CanvasManager.addListener(handleCanvasEvent);

        // Listen to WebRTC messages
        WebRTCManager.addListener(handleRTCEvent);

        // Start sync interval for batching updates
        syncInterval = setInterval(processPendingUpdates, SYNC_DEBOUNCE_MS);

        isInitialized = true;
        return localClientId;
    }

    /**
     * Handle canvas events
     */
    function handleCanvasEvent(event, data) {
        if (event === 'objectChange') {
            queueUpdate(data);
        } else if (event === 'canvasCleared') {
            broadcastClear(data);
        }
    }

    /**
     * Handle WebRTC events
     */
    function handleRTCEvent(event, data) {
        if (event === 'canvasUpdate') {
            applyRemoteUpdate(data.data);
        } else if (event === 'peerConnected') {
            // Send full state to new peer
            sendFullStateToPeer(data.address);
        } else if (event === 'channelOpen' && data.channel === 'canvas') {
            sendFullStateToPeer(data.address);
        }
    }

    /**
     * Queue an update for batching
     */
    function queueUpdate(changeData) {
        var objectId = changeData.objectId;
        var version = getNextVersion(objectId);

        var update = {
            type: 'canvas-update',
            action: changeData.action,
            objectId: objectId,
            object: changeData.object,
            version: version,
            clientId: localClientId,
            timestamp: Date.now()
        };

        // Store in local state
        if (changeData.action === 'removed') {
            delete canvasState[objectId];
            delete objectVersions[objectId];
        } else {
            canvasState[objectId] = changeData.object;
            objectVersions[objectId] = version;
        }

        pendingUpdates.push(update);
        persistCanvasState();
    }

    /**
     * Process and broadcast pending updates
     */
    function processPendingUpdates() {
        if (pendingUpdates.length === 0) return;

        var updates = pendingUpdates.splice(0);

        // Batch multiple updates into single message
        var batchMessage = {
            type: 'canvas-batch',
            updates: updates,
            clientId: localClientId
        };

        WebRTCManager.sendCanvasUpdate(batchMessage);
    }

    /**
     * Apply remote update from peer
     */
    function applyRemoteUpdate(data) {
        if (data.clientId === localClientId) return;

        if (data.type === 'canvas-batch') {
            data.updates.forEach(function(update) {
                applySingleUpdate(update);
            });
        } else if (data.type === 'canvas-update') {
            applySingleUpdate(data);
        } else if (data.type === 'canvas-clear') {
            handleRemoteClear(data);
        } else if (data.type === 'canvas-full-state') {
            handleFullState(data);
        }
    }

    /**
     * Apply a single update
     */
    function applySingleUpdate(update) {
        var objectId = update.objectId;
        var localVersion = objectVersions[objectId] || 0;

        // CRDT conflict resolution: higher version wins, tie-breaker by clientId
        if (update.version > localVersion ||
            (update.version === localVersion && update.clientId > localClientId)) {

            if (update.action === 'removed') {
                delete canvasState[objectId];
                delete objectVersions[objectId];
            } else {
                canvasState[objectId] = update.object;
                objectVersions[objectId] = update.version;
            }

            // Apply to canvas
            CanvasManager.applyRemoteChange(update);

            notifyListeners('updateApplied', update);
            persistCanvasState();
        }
    }

    /**
     * Handle remote canvas clear
     */
    function handleRemoteClear(data) {
        if (data.timestamp > (lastClearTimestamp || 0)) {
            // Remove only objects created by the user who initiated the clear
            var clientIdToRemove = data.clientId;

            // Update local state to remove those objects
            Object.keys(canvasState).forEach(function(objectId) {
                var obj = canvasState[objectId];
                if (obj.clientId === clientIdToRemove) {
                    delete canvasState[objectId];
                    delete objectVersions[objectId];
                }
            });

            lastClearTimestamp = data.timestamp;
            CanvasManager.clearCanvas(clientIdToRemove);
            notifyListeners('cleared', data);
            persistCanvasState();
        }
    }

    var lastClearTimestamp = 0;

    /**
     * Broadcast canvas clear - removes only current user's objects from sync state
     */
    function broadcastClear(data) {
        var timestamp = Date.now();
        lastClearTimestamp = timestamp;

        // Use the clientId from data if provided, otherwise use localClientId
        var clientIdToClear = (data && data.clientId) ? data.clientId : localClientId;

        // Remove only objects created by the specified user
        Object.keys(canvasState).forEach(function(objectId) {
            var obj = canvasState[objectId];
            if (!obj.clientId) {
                // Objects without clientId belong to local user (old data)
                if (clientIdToClear === localClientId) {
                    delete canvasState[objectId];
                    delete objectVersions[objectId];
                }
            } else if (obj.clientId === clientIdToClear) {
                // Remove objects owned by the user who is clearing
                delete canvasState[objectId];
                delete objectVersions[objectId];
            }
        });

        WebRTCManager.sendCanvasUpdate({
            type: 'canvas-clear',
            clientId: clientIdToClear,
            timestamp: timestamp
        });
        persistCanvasState();
    }

    /**
     * Send full canvas state to a specific peer
     */
    function sendFullStateToPeer(peerAddress) {
        var stateMessage = {
            type: 'canvas-full-state',
            state: canvasState,
            versions: objectVersions,
            clientId: localClientId,
            timestamp: Date.now()
        };

        WebRTCManager.sendCanvasUpdate(stateMessage);
    }

    /**
     * Handle receiving full state from peer
     */
    function handleFullState(data) {
        if (!data.state) return;

        Object.keys(data.state).forEach(function(objectId) {
            var remoteVersion = data.versions[objectId] || 1;
            var localVersion = objectVersions[objectId] || 0;

            if (remoteVersion > localVersion) {
                canvasState[objectId] = data.state[objectId];
                objectVersions[objectId] = remoteVersion;

                CanvasManager.applyRemoteChange({
                    action: 'modified',
                    objectId: objectId,
                    object: data.state[objectId]
                });
            }
        });

        notifyListeners('stateSync', { objects: Object.keys(canvasState).length });
        persistCanvasState();
    }

    /**
     * Persist canvas snapshot to local storage
     */
    function persistCanvasState() {
        try {
            var canvasJson = CanvasManager.getCanvasState();
            var payload = {
                canvasJson: canvasJson,
                versions: objectVersions,
                lastClearTimestamp: lastClearTimestamp
            };
            localStorage.setItem(currentStorageKey || CANVAS_STORAGE_KEY, JSON.stringify(payload));
        } catch (e) {}
    }

    /**
     * Load stored canvas snapshot and apply to canvas
     */
    function loadPersistedCanvasState() {
        try {
            var storedText = localStorage.getItem(currentStorageKey || CANVAS_STORAGE_KEY);
            canvasState = {};
            objectVersions = {};
            lastClearTimestamp = 0;
            if (!storedText) {
                clearCanvasView();
                return;
            }
            var payload = JSON.parse(storedText);
            objectVersions = payload.versions || {};
            lastClearTimestamp = payload.lastClearTimestamp || 0;
            canvasState = {};
            if (payload.canvasJson) {
                CanvasManager.loadCanvasState(payload.canvasJson);
                var parsed = JSON.parse(payload.canvasJson);
                if (parsed && Array.isArray(parsed.objects)) {
                    canvasState = {};
                    parsed.objects.forEach(function(obj) {
                        if (obj && obj.id) {
                            canvasState[obj.id] = obj;
                        }
                    });
                }
            } else {
                clearCanvasView();
            }
        } catch (e) {
            canvasState = {};
            objectVersions = {};
            lastClearTimestamp = 0;
            clearCanvasView();
        }
    }

    /**
     * Get next version number for an object
     */
    function getNextVersion(objectId) {
        var currentVersion = objectVersions[objectId] || 0;
        return currentVersion + 1;
    }

    /**
     * Get or create a per-tab client id
     */
    function getOrCreateTabId() {
        try {
            var stored = sessionStorage.getItem('ark_canvas_tab_id');
            if (stored) {
                return stored;
            }
            var generated = generateClientId();
            sessionStorage.setItem('ark_canvas_tab_id', generated);
            return generated;
        } catch (e) {
            return generateClientId();
        }
    }

    /**
     * Generate unique client ID
     */
    function generateClientId() {
        return 'client-' + Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 6);
    }

    /**
     * Request state sync from peers
     */
    function requestSync() {
        WebRTCManager.sendCanvasUpdate({
            type: 'sync-request',
            clientId: localClientId
        });
    }

    /**
     * Get current sync state
     */
    function getState() {
        return {
            objects: Object.keys(canvasState).length,
            clientId: localClientId
        };
    }

    /**
     * Add event listener
     */
    function addListener(callback) {
        if (typeof callback === 'function') {
            syncListeners.push(callback);
        }
    }

    /**
     * Remove event listener
     */
    function removeListener(callback) {
        var index = syncListeners.indexOf(callback);
        if (index > -1) {
            syncListeners.splice(index, 1);
        }
    }

    /**
     * Notify listeners
     */
    function notifyListeners(event, data) {
        syncListeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('Sync listener error:', e);
            }
        });
    }

    /**
     * Cleanup on disconnect
     */
    function cleanup() {
        if (syncInterval) {
            clearInterval(syncInterval);
            syncInterval = null;
        }
        try {
            CanvasManager.removeListener(handleCanvasEvent);
        } catch (e) {}
        try {
            WebRTCManager.removeListener(handleRTCEvent);
        } catch (e) {}
        canvasState = {};
        objectVersions = {};
        pendingUpdates = [];
        localClientId = null;
        currentStorageKey = CANVAS_STORAGE_KEY;
        isInitialized = false;
    }

    // Public API
    return {
        initialize: initialize,
        requestSync: requestSync,
        getState: getState,
        cleanup: cleanup,
        addListener: addListener,
        removeListener: removeListener
    };
})();
