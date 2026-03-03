/**
 * YOGM - AI Theme Creator
 * Self-contained module for generating, saving, applying and deleting custom AI themes.
 * Does not modify app.js — works independently.
 */

var ThemeCreator = (function() {
    'use strict';

    var STORAGE_KEY = 'ark_custom_themes';
    var THEME_STORAGE_KEY = 'ark_app_theme';
    var CUSTOM_PREFIX = 'custom:';

    var BUILT_IN_THEME_CLASSES = ['theme-windows', 'theme-fantasy', 'theme-console', 'theme-win96'];

    var CSS_VARIABLES = [
        '--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated',
        '--purple-deep', '--purple-medium', '--purple-light',
        '--rose-primary', '--rose-light', '--rose-dark',
        '--pink-deep', '--pink-medium', '--pink-light',
        '--text-primary', '--text-secondary', '--text-muted',
        '--border-subtle', '--border-medium',
        '--shadow-soft', '--shadow-strong',
        '--font-primary',
        '--radius-sm', '--radius-md', '--radius-lg', '--radius-xl'
    ];

    var isGenerating = false;

    // ─── Helpers ───

    function getBackendUrl() {
        if (typeof AuthManager !== 'undefined' && AuthManager.getApiBaseUrl) {
            return AuthManager.getApiBaseUrl();
        }
        if (typeof window !== 'undefined' && window.BACKEND_URL) {
            return window.BACKEND_URL;
        }
        return 'https://yogm.onrender.com';
    }

    function getSessionToken() {
        if (typeof AuthManager !== 'undefined' && AuthManager.getSessionToken) {
            return AuthManager.getSessionToken();
        }
        return '';
    }

    function getSavedThemes() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            return [];
        }
    }

    function saveThemes(themes) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(themes));
        } catch (e) {
            console.warn('Failed to save custom themes:', e);
        }
    }

    function getActiveThemeKey() {
        try {
            return localStorage.getItem(THEME_STORAGE_KEY) || 'default';
        } catch (e) {
            return 'default';
        }
    }

    function setActiveThemeKey(key) {
        try {
            localStorage.setItem(THEME_STORAGE_KEY, key);
        } catch (e) {
            console.warn('Failed to save theme preference:', e);
        }
    }

    // ─── Theme Application ───
    // Uses dynamic <style> + body.theme-custom class — same mechanism as built-in themes.

    function getOrCreateStyleElement() {
        var el = document.getElementById('tc-custom-theme-style');
        if (!el) {
            el = document.createElement('style');
            el.id = 'tc-custom-theme-style';
            document.head.appendChild(el);
        }
        return el;
    }

    function removeCustomTheme() {
        var el = document.getElementById('tc-custom-theme-style');
        if (el) el.remove();
        document.body.classList.remove('theme-custom');
    }

    function applyCustomTheme(variables) {
        // Remove built-in theme classes
        BUILT_IN_THEME_CLASSES.forEach(function(cls) {
            document.body.classList.remove(cls);
        });

        // Build CSS rule identical to how built-in themes are defined
        var css = 'body.theme-custom {\n';
        Object.keys(variables).forEach(function(key) {
            css += '    ' + key + ': ' + variables[key] + ';\n';
        });
        css += '}\n';

        // Inject <style> into <head>
        var styleEl = getOrCreateStyleElement();
        styleEl.textContent = css;

        // Add class to body — same as built-in themes
        document.body.classList.add('theme-custom');

        // Deselect built-in theme buttons
        var btns = document.querySelectorAll('.theme-toggle-btn:not(.theme-creator-btn)');
        btns.forEach(function(btn) {
            btn.classList.remove('is-active');
            btn.setAttribute('aria-pressed', 'false');
        });
    }

    function applyBuiltInThemeCleanup() {
        // When user clicks a built-in theme, remove custom theme completely
        removeCustomTheme();
    }

    function restoreCustomThemeOnLoad() {
        var key = getActiveThemeKey();
        if (key && key.indexOf(CUSTOM_PREFIX) === 0) {
            var themeName = key.slice(CUSTOM_PREFIX.length);
            var themes = getSavedThemes();
            for (var i = 0; i < themes.length; i++) {
                if (themes[i].name === themeName) {
                    applyCustomTheme(themes[i].variables);
                    return;
                }
            }
            // Theme not found in saved list — reset to default
            setActiveThemeKey('default');
        }
    }

    // ─── Modal HTML ───

    function createModal() {
        var modal = document.createElement('div');
        modal.id = 'theme-creator-modal';
        modal.className = 'modal';
        modal.innerHTML =
            '<div class="modal-content theme-creator-content">' +
                '<div class="tc-header">' +
                    '<div class="tc-header-bg"></div>' +
                    '<div class="tc-header-inner">' +
                        '<div class="tc-header-title">' +
                            '<svg class="tc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
                                '<path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z"/>' +
                            '</svg>' +
                            '<div>' +
                                '<h3>AI Theme Studio</h3>' +
                                '<span class="tc-subtitle">Describe any vibe — AI creates the palette</span>' +
                            '</div>' +
                        '</div>' +
                        '<button class="modal-close" id="close-theme-creator">' +
                            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
                        '</button>' +
                    '</div>' +
                '</div>' +
                '<div class="modal-body tc-body">' +
                    '<div class="tc-input-wrapper">' +
                        '<div class="tc-input-icon">' +
                            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>' +
                        '</div>' +
                        '<input type="text" id="theme-description-input" class="tc-input" placeholder="halloween, synthwave, deep ocean, cherry blossom..." maxlength="100" />' +
                        '<button type="button" id="generate-theme-btn" class="tc-generate-btn">' +
                            '<svg class="tc-generate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>' +
                            '<span>Generate</span>' +
                        '</button>' +
                    '</div>' +
                    '<div id="theme-creator-status" class="tc-status" style="display:none;">' +
                        '<div class="tc-status-spinner"></div>' +
                        '<span class="tc-status-text"></span>' +
                    '</div>' +
                    '<div class="tc-divider"><span>Your Themes</span></div>' +
                    '<div id="theme-creator-saved-list" class="tc-saved-list"></div>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modal);
        return modal;
    }

    // ─── Saved Themes List ───

    function renderSavedThemes() {
        var list = document.getElementById('theme-creator-saved-list');
        if (!list) return;

        var themes = getSavedThemes();
        var activeKey = getActiveThemeKey();

        if (themes.length === 0) {
            list.innerHTML =
                '<div class="tc-empty">' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" class="tc-empty-icon"><path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z"/></svg>' +
                    '<span>No custom themes yet</span>' +
                '</div>';
            return;
        }

        var html = '';
        themes.forEach(function(theme, index) {
            var isActive = activeKey === CUSTOM_PREFIX + theme.name;
            var v = theme.variables;
            // Build 5-swatch palette
            var swatches = [
                v['--bg-primary'] || '#000',
                v['--bg-secondary'] || '#111',
                v['--purple-medium'] || '#555',
                v['--rose-primary'] || '#888',
                v['--text-primary'] || '#fff'
            ];
            var swatchHtml = '';
            swatches.forEach(function(c) {
                swatchHtml += '<div class="tc-swatch" style="background:' + c + ';"></div>';
            });

            html +=
                '<div class="tc-theme-card' + (isActive ? ' is-active' : '') + '" data-index="' + index + '">' +
                    '<div class="tc-theme-palette">' + swatchHtml + '</div>' +
                    '<div class="tc-theme-info">' +
                        '<span class="tc-theme-name">' + escapeHtml(theme.name) + '</span>' +
                        (isActive ? '<span class="tc-theme-badge">Active</span>' : '') +
                    '</div>' +
                    '<div class="tc-theme-actions">' +
                        (isActive ? '' : '<button type="button" class="tc-btn-apply" data-index="' + index + '">Apply</button>') +
                        '<button type="button" class="tc-btn-regen" data-index="' + index + '" title="Regenerate">' +
                            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>' +
                        '</button>' +
                        '<button type="button" class="tc-btn-delete" data-index="' + index + '" title="Delete">' +
                            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>' +
                        '</button>' +
                    '</div>' +
                '</div>';
        });
        list.innerHTML = html;

        // Bind events
        list.querySelectorAll('.tc-btn-apply').forEach(function(btn) {
            btn.addEventListener('click', function(e) {
                e.stopPropagation();
                var idx = parseInt(this.getAttribute('data-index'), 10);
                applyThemeByIndex(idx);
            });
        });
        list.querySelectorAll('.tc-btn-regen').forEach(function(btn) {
            btn.addEventListener('click', function(e) {
                e.stopPropagation();
                var idx = parseInt(this.getAttribute('data-index'), 10);
                regenerateThemeByIndex(idx);
            });
        });
        list.querySelectorAll('.tc-btn-delete').forEach(function(btn) {
            btn.addEventListener('click', function(e) {
                e.stopPropagation();
                var idx = parseInt(this.getAttribute('data-index'), 10);
                deleteThemeByIndex(idx);
            });
        });
    }

    function escapeHtml(str) {
        var div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    function applyThemeByIndex(index) {
        var themes = getSavedThemes();
        if (index < 0 || index >= themes.length) return;

        var theme = themes[index];
        applyCustomTheme(theme.variables);
        setActiveThemeKey(CUSTOM_PREFIX + theme.name);
        renderSavedThemes();
    }

    function deleteThemeByIndex(index) {
        var themes = getSavedThemes();
        if (index < 0 || index >= themes.length) return;

        var deletedName = themes[index].name;
        themes.splice(index, 1);
        saveThemes(themes);

        // If deleted theme was active, reset to default
        var activeKey = getActiveThemeKey();
        if (activeKey === CUSTOM_PREFIX + deletedName) {
            removeCustomTheme();
            setActiveThemeKey('default');
            // Re-highlight default button
            var defaultBtn = document.querySelector('.theme-toggle-btn[data-theme="default"]');
            if (defaultBtn) {
                defaultBtn.classList.add('is-active');
                defaultBtn.setAttribute('aria-pressed', 'true');
            }
        }

        renderSavedThemes();
    }

    function regenerateThemeByIndex(index) {
        var themes = getSavedThemes();
        if (index < 0 || index >= themes.length) return;
        var themeName = themes[index].name;
        generateTheme(themeName);
    }

    // ─── API Call ───

    function generateTheme(description) {
        if (isGenerating) return;
        isGenerating = true;

        var statusEl = document.getElementById('theme-creator-status');
        var generateBtn = document.getElementById('generate-theme-btn');

        statusEl.className = 'tc-status loading';
        statusEl.querySelector('.tc-status-text').textContent = 'Generating your theme...';
        statusEl.querySelector('.tc-status-spinner').style.display = '';
        statusEl.style.display = 'flex';
        generateBtn.disabled = true;
        generateBtn.querySelector('span').textContent = '...';

        var token = getSessionToken();
        if (!token) {
            showStatus('Please connect your wallet first', 'error');
            resetGenerateBtn();
            return;
        }

        fetch(getBackendUrl() + '/api/ai/generate-theme', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + token
            },
            body: JSON.stringify({ description: description })
        })
        .then(function(response) {
            if (!response.ok) {
                return response.json().then(function(data) {
                    throw new Error(data.error || 'Generation failed');
                });
            }
            return response.json();
        })
        .then(function(data) {
            if (!data.theme || !data.theme.variables) {
                throw new Error('Invalid response from server');
            }

            // Save the theme
            var themes = getSavedThemes();

            // Check if theme with same name exists — replace it
            var existingIndex = -1;
            for (var i = 0; i < themes.length; i++) {
                if (themes[i].name.toLowerCase() === description.toLowerCase()) {
                    existingIndex = i;
                    break;
                }
            }

            var themeObj = { name: description, variables: data.theme.variables };

            if (existingIndex >= 0) {
                themes[existingIndex] = themeObj;
            } else {
                themes.push(themeObj);
            }

            saveThemes(themes);

            // Apply immediately
            applyCustomTheme(data.theme.variables);
            setActiveThemeKey(CUSTOM_PREFIX + description);

            showStatus('Theme "' + description + '" created!', 'success');
            renderSavedThemes();

            // Clear input
            var input = document.getElementById('theme-description-input');
            if (input) input.value = '';
        })
        .catch(function(error) {
            console.error('Theme generation error:', error);
            showStatus(error.message || 'Failed to generate theme', 'error');
        })
        .finally(function() {
            resetGenerateBtn();
        });
    }

    function showStatus(message, type) {
        var statusEl = document.getElementById('theme-creator-status');
        if (!statusEl) return;
        statusEl.querySelector('.tc-status-text').textContent = message;
        statusEl.querySelector('.tc-status-spinner').style.display = type === 'loading' ? '' : 'none';
        statusEl.className = 'tc-status ' + type;
        statusEl.style.display = 'flex';
        if (type === 'success') {
            setTimeout(function() {
                statusEl.style.display = 'none';
            }, 3000);
        }
    }

    function resetGenerateBtn() {
        isGenerating = false;
        var btn = document.getElementById('generate-theme-btn');
        if (btn) {
            btn.disabled = false;
            btn.querySelector('span').textContent = 'Generate';
        }
    }

    // ─── Event Binding ───

    function init() {
        var modal = createModal();

        // Open modal
        var openBtn = document.getElementById('open-theme-creator');
        if (openBtn) {
            openBtn.addEventListener('click', function(e) {
                e.stopPropagation();
                modal.classList.add('active');
                renderSavedThemes();
            });
        }

        // Close modal
        var closeBtn = document.getElementById('close-theme-creator');
        if (closeBtn) {
            closeBtn.addEventListener('click', function() {
                modal.classList.remove('active');
            });
        }

        // Close on backdrop click
        modal.addEventListener('click', function(e) {
            if (e.target === modal) {
                modal.classList.remove('active');
            }
        });

        // Generate button
        var generateBtn = document.getElementById('generate-theme-btn');
        var input = document.getElementById('theme-description-input');

        if (generateBtn) {
            generateBtn.addEventListener('click', function() {
                var desc = input ? input.value.trim() : '';
                if (!desc) return;
                generateTheme(desc);
            });
        }

        if (input) {
            input.addEventListener('keydown', function(e) {
                if (e.key === 'Enter') {
                    var desc = this.value.trim();
                    if (!desc) return;
                    generateTheme(desc);
                }
            });
        }

        // Hook into built-in theme buttons: when user picks a built-in theme, clear custom CSS vars
        document.querySelectorAll('.theme-toggle-btn:not(.theme-creator-btn)').forEach(function(btn) {
            btn.addEventListener('click', function() {
                applyBuiltInThemeCleanup();
            });
        });

        // Restore custom theme on load
        restoreCustomThemeOnLoad();
    }

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        applyBuiltInThemeCleanup: applyBuiltInThemeCleanup,
        restoreCustomThemeOnLoad: restoreCustomThemeOnLoad
    };
})();
