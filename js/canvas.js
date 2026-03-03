/**
 * MESHROOM - Canvas Module
 * Fabric.js based reasoning board with collaborative editing
 */

var CanvasManager = (function() {
    'use strict';

    // Configuration
    var CANVAS_WIDTH = 4000;
    var CANVAS_HEIGHT = 3000;
    var DEFAULT_STROKE_COLOR = '#d4af37';
    var DEFAULT_FILL_COLOR = 'transparent';
    var DEFAULT_TEXT_COLOR = '#e8e8e8';
    var GRID_SIZE = 40;

    // Theme colors
    var COLORS = {
        green: '#1a5a1a',
        gold: '#d4af37',
        red: '#8b1a1a',
        text: '#e8e8e8',
        textMuted: '#a0a0a0',
        background: '#141414'
    };

    // State
    var canvas = null;
    var gridCanvas = null;
    var gridCtx = null;
    var currentTool = 'select';
    var currentColor = DEFAULT_STROKE_COLOR;
    var currentStrokeWidth = 2;
    var zoomLevel = 1;
    var isPanning = false;
    var lastPanPosition = { x: 0, y: 0 };
    var canvasListeners = [];
    var activeTodoEdit = null;
    var suppressObjectSync = false;
    var localClientId = null;

    // Undo/Redo history
    var history = [];
    var historyStep = -1;
    var clipboard = null;
    var MAX_HISTORY_STEPS = 50;

    /**
     * Initialize the canvas
     */
    function initialize(canvasElementId) {
        var container = document.querySelector('.canvas-container');
        if (!container) {
            console.error('Canvas container not found');
            return null;
        }

        var containerWidth = container.offsetWidth;
        var containerHeight = container.offsetHeight;

        // If container is hidden (width/height = 0), use default minimum sizes
        if (containerWidth === 0) containerWidth = 800;
        if (containerHeight === 0) containerHeight = 600;

        console.log('Initializing canvas with dimensions:', containerWidth, 'x', containerHeight);

        // Initialize grid canvas
        gridCanvas = document.getElementById('grid-canvas');
        if (gridCanvas) {
            gridCanvas.width = containerWidth;
            gridCanvas.height = containerHeight;
            gridCtx = gridCanvas.getContext('2d');
        }

        canvas = new fabric.Canvas(canvasElementId, {
            width: containerWidth,
            height: containerHeight,
            backgroundColor: 'transparent',
            selection: true,
            preserveObjectStacking: true
        });

        // Set virtual canvas size
        canvas.setWidth(containerWidth);
        canvas.setHeight(containerHeight);

        // Setup event handlers
        setupEventHandlers();

        // Setup resize handler
        window.addEventListener('resize', handleResize);

        // Draw initial grid
        drawGrid();

        return canvas;
    }

    /**
     * Draw grid on the grid canvas
     */
    function drawGrid() {
        if (!gridCtx || !gridCanvas) return;

        var width = gridCanvas.width;
        var height = gridCanvas.height;
        var vpt = canvas ? canvas.viewportTransform : [1, 0, 0, 1, 0, 0];
        var zoom = zoomLevel;
        var gridSize = GRID_SIZE * zoom;

        // Ensure minimum grid size to prevent infinite loops
        if (gridSize < 5) gridSize = 5;

        // Clear canvas
        gridCtx.clearRect(0, 0, width, height);

        // Calculate offset - handle negative offsets
        var offsetX = ((vpt[4] % gridSize) + gridSize) % gridSize;
        var offsetY = ((vpt[5] % gridSize) + gridSize) % gridSize;

        // Draw grid lines
        gridCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        gridCtx.lineWidth = 1;

        // Vertical lines
        gridCtx.beginPath();
        for (var x = offsetX; x < width; x += gridSize) {
            gridCtx.moveTo(Math.floor(x) + 0.5, 0);
            gridCtx.lineTo(Math.floor(x) + 0.5, height);
        }
        // Horizontal lines
        for (var y = offsetY; y < height; y += gridSize) {
            gridCtx.moveTo(0, Math.floor(y) + 0.5);
            gridCtx.lineTo(width, Math.floor(y) + 0.5);
        }
        gridCtx.stroke();
    }

    /**
     * Setup canvas event handlers
     */
    function setupEventHandlers() {
        // Mouse down
        canvas.on('mouse:down', function(opt) {
            var e = opt.e;

            // Right-click context menu
            if (e.button === 2) {
                e.preventDefault();
                if (opt.target && currentTool === 'select') {
                    canvas.setActiveObject(opt.target);
                    canvas.renderAll();
                    showContextMenu(e, e.clientX, e.clientY);
                }
                return;
            }

            // Close any active todo edit on canvas click (but not on the edit input itself)
            if (activeTodoEdit && e.target && !e.target.classList.contains('todo-edit-input')) {
                closeTodoEdit(true);
            }

            // Deselect objects when clicking on empty space
            if (!opt.target && currentTool === 'select') {
                canvas.discardActiveObject();
                canvas.requestRenderAll();
            }

            // Middle mouse button for panning
            if (e.button === 1 || (e.altKey && e.button === 0)) {
                isPanning = true;
                lastPanPosition = { x: e.clientX, y: e.clientY };
                canvas.selection = false;
                return;
            }

            if (currentTool === 'text') {
                addText(opt);
            } else if (currentTool === 'rect') {
                addRectangle(opt);
            } else if (currentTool === 'todolist') {
                addTodoList(opt);
            }
        });

        // Mouse move
        canvas.on('mouse:move', function(opt) {
            var e = opt.e;

            if (isPanning) {
                var deltaX = e.clientX - lastPanPosition.x;
                var deltaY = e.clientY - lastPanPosition.y;

                var vpt = canvas.viewportTransform;
                vpt[4] += deltaX;
                vpt[5] += deltaY;

                canvas.requestRenderAll();
                updateGridBackground(zoomLevel);
                lastPanPosition = { x: e.clientX, y: e.clientY };
                return;
            }
        });

        // Mouse up
        canvas.on('mouse:up', function(opt) {
            if (isPanning) {
                isPanning = false;
                canvas.selection = currentTool === 'select';
                return;
            }
        });

        // Object modified
        canvas.on('object:modified', function(opt) {
            notifyObjectChange('modified', opt.target);
            if (!suppressObjectSync) {
                saveHistory();
            }
        });

        // Object added
        canvas.on('object:added', function(opt) {
            if (suppressObjectSync) return;
            if (opt.target && !opt.target._syncedFromRemote) {
                if (opt.target.type === 'path') {
                    return;
                }
                notifyObjectChange('added', opt.target);
                saveHistory();
            }
        });

        // Object removed
        canvas.on('object:removed', function(opt) {
            if (suppressObjectSync) return;
            if (opt.target && !opt.target._syncedFromRemote) {
                notifyObjectChange('removed', opt.target);
                saveHistory();
            }
        });

        // Path created (for pencil tool)
        canvas.on('path:created', function(opt) {
            if (opt.path) {
                opt.path.set('id', generateObjectId());
                opt.path.set('clientId', localClientId);
                notifyObjectChange('added', opt.path);
                saveHistory();
            }
        });

        // Mouse wheel for zoom
        canvas.on('mouse:wheel', function(opt) {
            var delta = opt.e.deltaY;
            var zoom = canvas.getZoom();
            zoom *= 0.999 ** delta;

            if (zoom > 3) zoom = 3;
            if (zoom < 0.2) zoom = 0.2;

            canvas.zoomToPoint({ x: opt.e.offsetX, y: opt.e.offsetY }, zoom);
            zoomLevel = zoom;
            updateGridBackground(zoom);

            opt.e.preventDefault();
            opt.e.stopPropagation();
        });
    }

    /**
     * Update grid background based on zoom level
     */
    function updateGridBackground(zoom) {
        drawGrid();
    }

    /**
     * Handle window resize
     */
    function handleResize() {
        var container = document.querySelector('.canvas-container');
        if (container && canvas) {
            var width = container.offsetWidth;
            var height = container.offsetHeight;
            canvas.setWidth(width);
            canvas.setHeight(height);
            canvas.renderAll();

            // Resize grid canvas
            if (gridCanvas) {
                gridCanvas.width = width;
                gridCanvas.height = height;
                drawGrid();
            }
        }
    }

    /**
     * Resize canvas and grid when the panel becomes visible
     */
    function resizeCanvas() {
        handleResize();
    }

    /**
     * Ensure all text objects are above other objects
     */
    function ensureTextAbove() {
        var objects = canvas.getObjects();
        var textObjects = [];
        var nonTextObjects = [];

        // Separate text and non-text objects
        for (var i = 0; i < objects.length; i++) {
            if (objects[i].isTextObject) {
                textObjects.push(objects[i]);
            } else {
                nonTextObjects.push(objects[i]);
            }
        }

        // If we have both types, reorder them
        if (textObjects.length > 0 && nonTextObjects.length > 0) {
            // Clear canvas objects
            canvas._objects = [];

            // Add non-text objects first, then text objects on top
            nonTextObjects.forEach(function(obj) {
                canvas._objects.push(obj);
            });
            textObjects.forEach(function(obj) {
                canvas._objects.push(obj);
            });

            canvas.renderAll();
        }
    }

    /**
     * Add text object
     */
    function addText(opt) {
        var pointer = canvas.getPointer(opt.e);

        var text = new fabric.IText('Enter text...', {
            left: pointer.x,
            top: pointer.y,
            fontFamily: 'Inter, sans-serif',
            fontSize: 18,
            fill: DEFAULT_TEXT_COLOR,
            id: generateObjectId(),
            clientId: localClientId,
            editable: true,
            isTextObject: true
        });

        canvas.add(text);
        ensureTextAbove();
        canvas.setActiveObject(text);
        text.enterEditing();
        text.selectAll();

        // Reset tool after adding
        setTool('select');
    }

    /**
     * Add rectangle (square)
     */
    function addRectangle(opt) {
        var pointer = canvas.getPointer(opt.e);

        var rect = new fabric.Rect({
            left: pointer.x,
            top: pointer.y,
            width: 150,
            height: 150,
            fill: 'transparent',
            stroke: currentColor,
            strokeWidth: currentStrokeWidth,
            rx: 4,
            ry: 4,
            id: generateObjectId(),
            clientId: localClientId
        });

        canvas.add(rect);
        ensureTextAbove();
        canvas.setActiveObject(rect);

        // Reset tool after adding
        setTool('select');
    }

    /**
     * Add todo list
     */
    function addTodoList(opt) {
        var pointer = canvas.getPointer(opt.e);
        var todoId = generateObjectId();

        // Default todo items
        var defaultItems = [
            { text: 'Task 1', completed: false },
            { text: 'Task 2', completed: false },
            { text: 'Task 3', completed: false }
        ];

        // Create the todo list group
        var todoList = createTodoListObject(pointer.x, pointer.y, todoId, 'Todo List', defaultItems);

        canvas.add(todoList);
        ensureTextAbove();
        canvas.setActiveObject(todoList);

        // Reset tool after adding
        setTool('select');
    }

    /**
     * Wrap text to fit within a given width
     */
    function wrapText(text, maxWidth, font) {
        if (!text) return [''];

        var tempCanvas = document.createElement('canvas');
        var ctx = tempCanvas.getContext('2d');
        ctx.font = font;

        var words = text.split(' ');
        var lines = [];
        var currentLine = '';

        for (var i = 0; i < words.length; i++) {
            var word = words[i];

            // Check if single word is too long - break it by characters
            if (ctx.measureText(word).width > maxWidth) {
                // First push current line if exists
                if (currentLine) {
                    lines.push(currentLine);
                    currentLine = '';
                }
                // Break long word by characters
                var chars = word.split('');
                var charLine = '';
                for (var j = 0; j < chars.length; j++) {
                    var testCharLine = charLine + chars[j];
                    if (ctx.measureText(testCharLine).width > maxWidth && charLine) {
                        lines.push(charLine);
                        charLine = chars[j];
                    } else {
                        charLine = testCharLine;
                    }
                }
                currentLine = charLine;
            } else {
                var testLine = currentLine ? currentLine + ' ' + word : word;
                if (ctx.measureText(testLine).width > maxWidth && currentLine) {
                    lines.push(currentLine);
                    currentLine = word;
                } else {
                    currentLine = testLine;
                }
            }
        }
        if (currentLine) {
            lines.push(currentLine);
        }

        return lines.length > 0 ? lines : [''];
    }

    /**
     * Create a todo list fabric object
     */
    function createTodoListObject(x, y, id, title, items) {
        var padding = 12;
        var lineHeight = 16;
        var itemPaddingY = 6;
        var titleHeight = 32;
        var checkboxSize = 14;
        var width = 220;
        var textAreaWidth = width - padding * 2 - checkboxSize - 15;

        // Calculate wrapped lines for each item
        var itemsWithLines = items.map(function(item) {
            var lines = wrapText(item.text, textAreaWidth, '400 12px Inter, sans-serif');
            return {
                text: item.text,
                completed: item.completed,
                lines: lines,
                height: Math.max(28, lines.length * lineHeight + itemPaddingY * 2)
            };
        });

        // Calculate total height
        var itemsTotalHeight = itemsWithLines.reduce(function(sum, item) {
            return sum + item.height;
        }, 0);
        var addButtonHeight = 28;
        var totalHeight = titleHeight + itemsTotalHeight + addButtonHeight + padding * 2;

        var groupObjects = [];

        // Background
        var background = new fabric.Rect({
            left: 0,
            top: 0,
            width: width,
            height: totalHeight,
            fill: '#141414',
            stroke: 'rgba(255, 255, 255, 0.1)',
            strokeWidth: 1,
            rx: 8,
            ry: 8
        });
        groupObjects.push(background);

        // Title background
        var titleBg = new fabric.Rect({
            left: 0,
            top: 0,
            width: width,
            height: titleHeight,
            fill: '#1a1a1a',
            rx: 8,
            ry: 8
        });
        groupObjects.push(titleBg);

        // Title bottom cover (to make bottom corners square)
        var titleCover = new fabric.Rect({
            left: 0,
            top: titleHeight - 8,
            width: width,
            height: 10,
            fill: '#1a1a1a'
        });
        groupObjects.push(titleCover);

        // Title text
        var titleText = new fabric.Text(title, {
            left: padding,
            top: 8,
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            fontWeight: '600',
            fill: '#d4af37'
        });
        groupObjects.push(titleText);

        // Divider line
        var divider = new fabric.Line([0, titleHeight, width, titleHeight], {
            stroke: 'rgba(255, 255, 255, 0.06)',
            strokeWidth: 1
        });
        groupObjects.push(divider);

        // Todo items
        var currentY = titleHeight + padding;
        itemsWithLines.forEach(function(item, index) {
            var itemY = currentY;
            var itemHeight = item.height;

            // Item background
            var itemBg = new fabric.Rect({
                left: padding / 2,
                top: itemY,
                width: width - padding,
                height: itemHeight - 4,
                fill: item.completed ? 'rgba(26, 90, 26, 0.2)' : '#1a1a1a',
                rx: 4,
                ry: 4
            });
            itemBg.itemIndex = index;
            groupObjects.push(itemBg);

            // Checkbox (vertically centered in item)
            var checkboxY = itemY + (itemHeight - 4) / 2 - checkboxSize / 2;
            var checkbox = new fabric.Rect({
                left: padding,
                top: checkboxY,
                width: checkboxSize,
                height: checkboxSize,
                fill: item.completed ? '#2d7a2d' : 'transparent',
                stroke: item.completed ? '#3d9a3d' : 'rgba(255, 255, 255, 0.2)',
                strokeWidth: 2,
                rx: 3,
                ry: 3
            });
            checkbox.itemIndex = index;
            checkbox.isCheckbox = true;
            groupObjects.push(checkbox);

            // Checkmark (if completed)
            if (item.completed) {
                var checkmark = new fabric.Text('\u2713', {
                    left: padding + 2,
                    top: checkboxY - 2,
                    fontFamily: 'sans-serif',
                    fontSize: 12,
                    fill: '#e8e8e8'
                });
                checkmark.itemIndex = index;
                groupObjects.push(checkmark);
            }

            // Item text (wrapped lines)
            var textY = itemY + itemPaddingY;
            item.lines.forEach(function(line, lineIndex) {
                var lineText = new fabric.Text(line, {
                    left: padding + checkboxSize + 10,
                    top: textY + lineIndex * lineHeight,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    fill: item.completed ? '#6a6a6a' : '#e8e8e8',
                    linethrough: item.completed
                });
                lineText.itemIndex = index;
                groupObjects.push(lineText);
            });

            currentY += itemHeight;
        });

        // Add new item button
        var addY = currentY;
        var addBg = new fabric.Rect({
            left: padding / 2,
            top: addY,
            width: width - padding,
            height: addButtonHeight - 4,
            fill: 'transparent',
            stroke: 'rgba(255, 255, 255, 0.1)',
            strokeWidth: 1,
            strokeDashArray: [4, 4],
            rx: 4,
            ry: 4
        });
        addBg.isAddButton = true;
        groupObjects.push(addBg);

        var addText = new fabric.Text('+ Add new item', {
            left: padding + 8,
            top: addY + 6,
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fill: '#6a6a6a'
        });
        addText.isAddButton = true;
        groupObjects.push(addText);

        // Create group - disable transformation controls
        var group = new fabric.Group(groupObjects, {
            left: x,
            top: y,
            id: id,
            clientId: localClientId,
            todoData: {
                title: title,
                items: items
            },
            subTargetCheck: true,
            hasControls: false,
            hasBorders: true,
            lockScalingX: true,
            lockScalingY: true,
            lockRotation: true
        });

        // Attach event handlers
        attachTodoEventHandlers(group);

        return group;
    }

    /**
     * Get which area of todo list was clicked
     */
    function getTodoClickArea(todoGroup, e) {
        var pointer = canvas.getPointer(e.e);
        var matrix = todoGroup.calcTransformMatrix();
        var invMatrix = fabric.util.invertTransform(matrix);
        var localPointer = fabric.util.transformPoint({ x: pointer.x, y: pointer.y }, invMatrix);

        var todoData = todoGroup.todoData;
        if (!todoData) return { area: 'none', index: -1 };

        var titleHeight = 32;
        var padding = 12;
        var checkboxSize = 14;
        var width = 220;
        var lineHeight = 16;
        var itemPaddingY = 6;
        var textAreaWidth = width - padding * 2 - checkboxSize - 15;

        // Check if clicked on title area
        if (localPointer.y >= -todoGroup.height / 2 && localPointer.y < -todoGroup.height / 2 + titleHeight) {
            return { area: 'title', index: -1 };
        }

        // Calculate item positions with dynamic heights
        var currentY = titleHeight + padding - todoGroup.height / 2;
        for (var i = 0; i < todoData.items.length; i++) {
            var lines = wrapText(todoData.items[i].text, textAreaWidth, '400 12px Inter, sans-serif');
            var itemHeight = Math.max(28, lines.length * lineHeight + itemPaddingY * 2);

            if (localPointer.y >= currentY && localPointer.y < currentY + itemHeight) {
                var checkboxX = padding - width / 2;
                var isCheckbox = localPointer.x >= checkboxX && localPointer.x < checkboxX + checkboxSize + 10;
                return { area: 'item', index: i, isCheckbox: isCheckbox };
            }
            currentY += itemHeight;
        }

        // Check if clicked on add button area
        var addButtonHeight = 28;
        if (localPointer.y >= currentY && localPointer.y <= currentY + addButtonHeight) {
            return { area: 'add', index: -1 };
        }

        return { area: 'none', index: -1 };
    }

    /**
     * Handle todo list single click interaction
     */
    function handleTodoClick(todoGroup, clickInfo) {
        var todoData = todoGroup.todoData;
        if (!todoData) return;

        if (clickInfo.area === 'add') {
            // Add new item with inline editing
            todoData.items.push({ text: '', completed: false });
            rebuildTodoList(todoGroup, function(newGroup) {
                setTimeout(function() {
                    startTodoEdit(newGroup, 'item', todoData.items.length - 1, null);
                }, 50);
            });
        } else if (clickInfo.area === 'item') {
            if (clickInfo.isCheckbox) {
                // Toggle completion
                todoData.items[clickInfo.index].completed = !todoData.items[clickInfo.index].completed;
                rebuildTodoList(todoGroup);
            }
            // For non-checkbox area, do nothing on single click (use double-click to edit)
        }
    }

    /**
     * Start inline editing for todo list
     */
    function startTodoEdit(todoGroup, type, index, event) {
        // Remove any existing edit input
        closeTodoEdit(false);

        var container = document.querySelector('.canvas-container');
        if (!container) return;

        var todoData = todoGroup.todoData;
        var padding = 12;
        var titleHeight = 32;
        var checkboxSize = 14;
        var width = 220;
        var lineHeight = 16;
        var itemPaddingY = 6;
        var textAreaWidth = width - padding * 2 - checkboxSize - 15;

        // Calculate position in screen space (account for zoom + pan)
        var zoom = canvas.getZoom();
        var bounds = todoGroup.getBoundingRect(true, true);
        var vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
        var topLeft = new fabric.Point(bounds.left, bounds.top);
        var transformedTopLeft = fabric.util.transformPoint(topLeft, vpt);
        var canvasRect = canvas.upperCanvasEl.getBoundingClientRect();
        var containerRect = container.getBoundingClientRect();
        var offsetX = canvasRect.left - containerRect.left;
        var offsetY = canvasRect.top - containerRect.top;
        var groupLeft = transformedTopLeft.x + offsetX;
        var groupTop = transformedTopLeft.y + offsetY;
        var groupWidth = bounds.width * zoom;

        var inputLeft, inputTop, inputWidth, inputValue, fontSize, fontColor;

        if (type === 'title') {
            inputLeft = groupLeft + (padding * zoom);
            inputTop = groupTop + (6 * zoom);
            inputWidth = groupWidth - (padding * 2 * zoom);
            inputValue = todoData.title;
            fontSize = 14 * zoom;
            fontColor = '#d4af37';
        } else {
            // Calculate Y position based on previous items' heights
            var itemY = titleHeight + padding;
            for (var i = 0; i < index; i++) {
                var lines = wrapText(todoData.items[i].text, textAreaWidth, '400 12px Inter, sans-serif');
                itemY += Math.max(28, lines.length * lineHeight + itemPaddingY * 2);
            }

            inputLeft = groupLeft + ((padding + checkboxSize + 10) * zoom);
            inputTop = groupTop + (itemY + itemPaddingY) * zoom;
            inputWidth = textAreaWidth * zoom;
            inputValue = todoData.items[index].text;
            fontSize = 12 * zoom;
            fontColor = todoData.items[index].completed ? '#6a6a6a' : '#e8e8e8';
        }

        // Create input element
        var input = document.createElement('input');
        input.type = 'text';
        input.value = inputValue;
        input.className = 'todo-edit-input';
        input.style.cssText = 'position: absolute; ' +
            'left: ' + inputLeft + 'px; ' +
            'top: ' + inputTop + 'px; ' +
            'width: ' + inputWidth + 'px; ' +
            'height: ' + (fontSize * 1.8) + 'px; ' +
            'font-family: Inter, sans-serif; ' +
            'font-size: ' + fontSize + 'px; ' +
            'color: ' + fontColor + '; ' +
            'background: #1a1a1a; ' +
            'border: 1px solid #d4af37; ' +
            'border-radius: 4px; ' +
            'padding: 2px 6px; ' +
            'outline: none; ' +
            'z-index: 1000;';

        container.appendChild(input);
        input.focus();
        input.select();

        // Store edit state
        activeTodoEdit = {
            input: input,
            todoGroup: todoGroup,
            type: type,
            index: index
        };

        // Handle input events
        input.addEventListener('blur', function() {
            closeTodoEdit(true);
        });

        input.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                closeTodoEdit(true);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeTodoEdit(false);
            }
        });
    }

    /**
     * Close todo edit and save changes
     */
    function closeTodoEdit(save) {
        if (!activeTodoEdit) return;

        var input = activeTodoEdit.input;
        var todoGroup = activeTodoEdit.todoGroup;
        var type = activeTodoEdit.type;
        var index = activeTodoEdit.index;
        var newValue = input.value.trim();

        // Remove input
        if (input.parentNode) {
            input.parentNode.removeChild(input);
        }

        if (save && todoGroup && todoGroup.todoData) {
            var todoData = todoGroup.todoData;

            if (type === 'title') {
                if (newValue) {
                    todoData.title = newValue;
                    rebuildTodoList(todoGroup);
                }
            } else {
                if (newValue) {
                    todoData.items[index].text = newValue;
                    rebuildTodoList(todoGroup);
                } else {
                    // Remove empty item
                    todoData.items.splice(index, 1);
                    rebuildTodoList(todoGroup);
                }
            }
        } else if (!save && todoGroup && todoGroup.todoData) {
            // If cancelled and item was newly added with empty text, remove it
            var todoData = todoGroup.todoData;
            if (type === 'item' && todoData.items[index] && !todoData.items[index].text) {
                todoData.items.splice(index, 1);
                rebuildTodoList(todoGroup);
            }
        }

        activeTodoEdit = null;
    }

    /**
     * Rebuild todo list after changes
     */
    function rebuildTodoList(oldGroup, callback) {
        var todoData = oldGroup.todoData;
        var id = oldGroup.id;
        var left = oldGroup.left;
        var top = oldGroup.top;

        // Remove old group
        suppressObjectSync = true;
        var newGroup;
        try {
            canvas.remove(oldGroup);

            // Create new group with updated data
            newGroup = createTodoListObject(left, top, id, todoData.title, todoData.items);
            newGroup.todoData = todoData;

            canvas.add(newGroup);
            canvas.setActiveObject(newGroup);
            canvas.renderAll();
        } finally {
            suppressObjectSync = false;
        }

        // Notify change for sync
        notifyObjectChange('modified', newGroup);

        // Call callback if provided
        if (typeof callback === 'function') {
            callback(newGroup);
        }
    }

    /**
     * Update todo item completion status (for sync)
     */
    function updateTodoItem(todoId, itemIndex, completed) {
        var objects = canvas.getObjects();
        for (var i = 0; i < objects.length; i++) {
            if (objects[i].id === todoId && objects[i].todoData) {
                var todoGroup = objects[i];
                if (todoGroup.todoData.items[itemIndex]) {
                    todoGroup.todoData.items[itemIndex].completed = completed;
                    rebuildTodoList(todoGroup);
                }
                break;
            }
        }
    }

    /**
     * Add image to canvas
     */
    function addImage(imageData, options) {
        options = options || {};

        fabric.Image.fromURL(imageData, function(img) {
            var maxWidth = 400;
            var maxHeight = 300;

            if (img.width > maxWidth) {
                var scale = maxWidth / img.width;
                img.scale(scale);
            }

            if (img.getScaledHeight() > maxHeight) {
                var scaleHeight = maxHeight / img.getScaledHeight();
                img.scale(img.scaleX * scaleHeight);
            }

            img.set({
                left: options.left || canvas.width / 2 - img.getScaledWidth() / 2,
                top: options.top || canvas.height / 2 - img.getScaledHeight() / 2,
                id: options.id || generateObjectId(),
                clientId: localClientId
            });

            canvas.add(img);
            ensureTextAbove();
            canvas.renderAll();
        });
    }

    /**
     * Add table to canvas
     */
    function addTable(rows, cols, options) {
        options = options || {};
        rows = rows || 3;
        cols = cols || 3;

        var cellWidth = 100;
        var cellHeight = 40;
        var tableWidth = cols * cellWidth;
        var tableHeight = rows * cellHeight;
        var startX = options.left || (canvas.width - tableWidth) / 2;
        var startY = options.top || (canvas.height - tableHeight) / 2;

        var tableGroup = [];

        // Create cells
        for (var row = 0; row < rows; row++) {
            for (var col = 0; col < cols; col++) {
                var cell = new fabric.Rect({
                    left: startX + col * cellWidth,
                    top: startY + row * cellHeight,
                    width: cellWidth,
                    height: cellHeight,
                    fill: 'transparent',
                    stroke: COLORS.gold,
                    strokeWidth: 1
                });
                tableGroup.push(cell);
            }
        }

        // Group all cells
        var table = new fabric.Group(tableGroup, {
            id: generateObjectId(),
            clientId: localClientId
        });

        canvas.add(table);
        ensureTextAbove();
        canvas.renderAll();
    }

    /**
     * Set current tool
     */
    function setTool(tool) {
        currentTool = tool;

        if (tool === 'pencil') {
            canvas.isDrawingMode = true;
            canvas.freeDrawingBrush = new fabric.PencilBrush(canvas);
            canvas.freeDrawingBrush.color = currentColor;
            canvas.freeDrawingBrush.width = currentStrokeWidth;
            canvas.selection = false;
            canvas.defaultCursor = 'crosshair';
        } else {
            canvas.isDrawingMode = false;
            canvas.selection = tool === 'select';

            if (tool === 'select') {
                canvas.defaultCursor = 'default';
            } else {
                canvas.defaultCursor = 'crosshair';
            }
        }

        notifyListeners('toolChanged', { tool: tool });
    }

    /**
     * Set stroke color
     */
    function setColor(color) {
        currentColor = color;

        // Update pencil brush if in drawing mode
        if (canvas.isDrawingMode && canvas.freeDrawingBrush) {
            canvas.freeDrawingBrush.color = color;
        }

        // Update selected object if any
        var activeObject = canvas.getActiveObject();
        if (activeObject) {
            activeObject.set('stroke', color);
            if (activeObject.type === 'i-text' || activeObject.type === 'text') {
                activeObject.set('fill', color);
            }
            canvas.renderAll();
            notifyObjectChange('modified', activeObject);
        }
    }

    /**
     * Set stroke width
     */
    function setStrokeWidth(width) {
        currentStrokeWidth = parseInt(width, 10);

        // Update pencil brush if in drawing mode
        if (canvas.isDrawingMode && canvas.freeDrawingBrush) {
            canvas.freeDrawingBrush.width = currentStrokeWidth;
        }

        // Update selected object if any
        var activeObject = canvas.getActiveObject();
        if (activeObject && activeObject.stroke) {
            activeObject.set('strokeWidth', currentStrokeWidth);
            canvas.renderAll();
            notifyObjectChange('modified', activeObject);
        }
    }

    /**
     * Zoom in
     */
    function zoomIn() {
        var newZoom = zoomLevel * 1.2;
        if (newZoom > 3) newZoom = 3;
        canvas.setZoom(newZoom);
        zoomLevel = newZoom;
        updateGridBackground(newZoom);
    }

    /**
     * Zoom out
     */
    function zoomOut() {
        var newZoom = zoomLevel / 1.2;
        if (newZoom < 0.2) newZoom = 0.2;
        canvas.setZoom(newZoom);
        zoomLevel = newZoom;
        updateGridBackground(newZoom);
    }

    /**
     * Reset zoom and pan
     */
    function resetView() {
        canvas.setZoom(1);
        canvas.viewportTransform = [1, 0, 0, 1, 0, 0];
        zoomLevel = 1;
        updateGridBackground(1);
        canvas.renderAll();
    }

    /**
     * Clear canvas - removes only objects created by specified user or current user if not specified
     */
    function clearCanvas(clientIdToClear) {
        var objectsToRemove = [];
        var targetClientId = clientIdToClear || localClientId;

        // Find all objects that belong to the specified user
        canvas.forEachObject(function(obj) {
            // If no clientId, only remove if clearing current user's objects
            // If has clientId, remove only if it matches the target user
            if (!obj.clientId) {
                if (!clientIdToClear) {
                    // Only current user can clear objects without clientId
                    objectsToRemove.push(obj);
                }
            } else if (obj.clientId === targetClientId) {
                // Remove objects owned by the target user
                objectsToRemove.push(obj);
            }
        });

        // Remove the objects
        objectsToRemove.forEach(function(obj) {
            canvas.remove(obj);
        });

        canvas.discardActiveObject();
        canvas.renderAll();
        notifyListeners('canvasCleared', { clientId: targetClientId });
    }

    /**
     * Delete selected objects
     */
    function deleteSelected() {
        var activeObjects = canvas.getActiveObjects();
        if (activeObjects.length) {
            activeObjects.forEach(function(obj) {
                canvas.remove(obj);
            });
            canvas.discardActiveObject();
            canvas.renderAll();
        }
    }

    /**
     * Get canvas state for syncing
     */
    function getCanvasState() {
        return JSON.stringify(canvas.toJSON(['id', 'todoData', 'clientId']));
    }

    /**
     * Attach event handlers to a todo list group
     */
    function attachTodoEventHandlers(group) {
        group.hoverCursor = 'default';

        group.on('mousedown', function(e) {
            var clickInfo = getTodoClickArea(group, e);
            group._lastClickInfo = clickInfo;
            group._wasMoved = false;

            if (clickInfo.area === 'title') {
                group.lockMovementX = false;
                group.lockMovementY = false;
                group.hoverCursor = 'move';
            } else {
                group.lockMovementX = true;
                group.lockMovementY = true;
            }
        });

        group.on('moving', function() {
            group._wasMoved = true;
        });

        group.on('mouseup', function(e) {
            var clickInfo = group._lastClickInfo || getTodoClickArea(group, e);
            var wasMoved = !!group._wasMoved;

            if (!wasMoved) {
                if (clickInfo.area === 'title') {
                    startTodoEdit(group, 'title', -1, e.e);
                } else if (clickInfo.area === 'item') {
                    if (clickInfo.isCheckbox) {
                        handleTodoClick(group, clickInfo);
                    } else {
                        startTodoEdit(group, 'item', clickInfo.index, e.e);
                    }
                } else {
                    handleTodoClick(group, clickInfo);
                }
            }

            group.lockMovementX = false;
            group.lockMovementY = false;
        });

        group.on('mousedblclick', function(e) {
            e.e.preventDefault();
        });
    }

    /**
     * Load canvas state from JSON
     */
    function loadCanvasState(jsonState) {
        var jsonData = typeof jsonState === 'string' ? JSON.parse(jsonState) : jsonState;

        canvas.loadFromJSON(jsonState, function() {
            canvas.getObjects().forEach(function(obj, idx) {
                obj._syncedFromRemote = true;
                // Restore todo list event handlers
                if (obj.todoData) {
                    attachTodoEventHandlers(obj);
                }
                // Restore clientId from original JSON data
                if (jsonData.objects && jsonData.objects[idx] && jsonData.objects[idx].clientId) {
                    obj.clientId = jsonData.objects[idx].clientId;
                }
            });
            canvas.renderAll();
        });
    }

    /**
     * Apply remote object change
     */
    function applyRemoteChange(changeData) {
        switch (changeData.action) {
            case 'added':
                addRemoteObject(changeData.object);
                break;
            case 'modified':
                updateRemoteObject(changeData.object);
                break;
            case 'removed':
                removeRemoteObject(changeData.objectId);
                break;
        }
    }

    /**
     * Add object from remote peer
     */
    function addRemoteObject(objectData) {
        fabric.util.enlivenObjects([objectData], function(objects) {
            objects.forEach(function(obj) {
                obj._syncedFromRemote = true;
                // Restore todo list event handlers
                if (obj.todoData || objectData.todoData) {
                    obj.todoData = objectData.todoData;
                    attachTodoEventHandlers(obj);
                }
                // Restore isTextObject flag
                if (objectData.isTextObject) {
                    obj.isTextObject = true;
                }
                // Restore clientId from remote
                if (objectData.clientId) {
                    obj.clientId = objectData.clientId;
                }
                canvas.add(obj);
            });
            ensureTextAbove();
            canvas.renderAll();
        });
    }

    /**
     * Update object from remote peer
     */
    function updateRemoteObject(objectData) {
        var existingObj = findObjectById(objectData.id);
        if (existingObj) {
            // Handle todo list updates specially
            if (objectData.todoData && existingObj.todoData) {
                existingObj._syncedFromRemote = true;
                // Rebuild todo list with new data
                var left = typeof objectData.left === 'number' ? objectData.left : existingObj.left;
                var top = typeof objectData.top === 'number' ? objectData.top : existingObj.top;
                canvas.remove(existingObj);

                var newGroup = createTodoListObject(left, top, objectData.id, objectData.todoData.title, objectData.todoData.items);
                newGroup.todoData = objectData.todoData;
                if (objectData.clientId) {
                    newGroup.clientId = objectData.clientId;
                }
                newGroup._syncedFromRemote = true;
                canvas.add(newGroup);
                ensureTextAbove();
                canvas.renderAll();
            } else {
                existingObj._syncedFromRemote = true;
                existingObj.set(objectData);
                existingObj.setCoords();
                ensureTextAbove();
                canvas.renderAll();
            }
        } else {
            addRemoteObject(objectData);
        }
    }

    /**
     * Remove object from remote peer
     */
    function removeRemoteObject(objectId) {
        var obj = findObjectById(objectId);
        if (obj) {
            obj._syncedFromRemote = true;
            canvas.remove(obj);
            canvas.renderAll();
        }
    }

    /**
     * Find object by ID
     */
    function findObjectById(id) {
        var objects = canvas.getObjects();
        for (var i = 0; i < objects.length; i++) {
            if (objects[i].id === id) {
                return objects[i];
            }
        }
        return null;
    }

    /**
     * Generate unique object ID
     */
    function generateObjectId() {
        return 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 9);
    }

    /**
     * Notify about object change for syncing
     */
    function notifyObjectChange(action, object) {
        if (!object) return;

        var changeData = {
            action: action,
            objectId: object.id,
            object: object.toJSON(['id', 'todoData', 'clientId'])
        };

        // Add clientId to track object ownership
        if (localClientId) {
            changeData.object.clientId = localClientId;
        }

        // Include isTextObject flag if present
        if (object.isTextObject) {
            changeData.object.isTextObject = true;
        }

        notifyListeners('objectChange', changeData);
    }

    /**
     * Add event listener
     */
    function addListener(callback) {
        if (typeof callback === 'function') {
            canvasListeners.push(callback);
        }
    }

    /**
     * Remove event listener
     */
    function removeListener(callback) {
        var index = canvasListeners.indexOf(callback);
        if (index > -1) {
            canvasListeners.splice(index, 1);
        }
    }

    /**
     * Notify all listeners
     */
    function notifyListeners(event, data) {
        canvasListeners.forEach(function(callback) {
            try {
                callback(event, data);
            } catch (e) {
                console.error('Canvas listener error:', e);
            }
        });
    }

    /**
     * Get current tool
     */
    function getCurrentTool() {
        return currentTool;
    }

    /**
     * Get canvas instance
     */
    function getCanvas() {
        return canvas;
    }

    /**
     * Set local client ID for tracking object ownership
     */
    function setLocalClientId(clientId) {
        localClientId = clientId;
    }

    /**
     * Save canvas state to history
     */
    function saveHistory() {
        // Remove any states after current step if user makes changes after undo
        history = history.slice(0, historyStep + 1);

        // Save current canvas state
        var state = canvas.toJSON(['id', 'todoData', 'isTextObject', 'clientId']);
        history.push(state);

        // Limit history size
        if (history.length > MAX_HISTORY_STEPS) {
            history.shift();
        } else {
            historyStep++;
        }

        // Update undo/redo button states
        updateHistoryButtons();
    }

    /**
     * Undo last action
     */
    function undo() {
        if (historyStep > 0) {
            historyStep--;
            loadHistoryState(history[historyStep]);
        }
    }

    /**
     * Redo last undone action
     */
    function redo() {
        if (historyStep < history.length - 1) {
            historyStep++;
            loadHistoryState(history[historyStep]);
        }
    }

    /**
     * Load canvas state from history
     */
    function loadHistoryState(state) {
        suppressObjectSync = true;
        canvas.clear();
        canvas.loadFromJSON(state, function() {
            canvas.getObjects().forEach(function(obj) {
                if (obj.todoData) {
                    attachTodoEventHandlers(obj);
                }
            });
            canvas.renderAll();
            suppressObjectSync = false;
        });
    }

    /**
     * Copy selected object
     */
    function copy() {
        var activeObject = canvas.getActiveObject();
        if (!activeObject) return;

        // Clone the object with all its properties
        if (activeObject.type === 'group' && activeObject.todoData) {
            // Handle todo list specially
            clipboard = {
                type: 'todoList',
                data: JSON.stringify(activeObject.toJSON(['id', 'todoData', 'isTextObject'])),
                todoData: JSON.stringify(activeObject.todoData)
            };
        } else {
            clipboard = {
                type: 'object',
                data: JSON.stringify(activeObject.toJSON(['id', 'todoData', 'isTextObject']))
            };
        }
    }

    /**
     * Paste copied object
     */
    function paste() {
        if (!clipboard) return;

        suppressObjectSync = true;
        var offset = 20;

        if (clipboard.type === 'todoList') {
            var objectData = JSON.parse(clipboard.data);
            var todoData = JSON.parse(clipboard.todoData);

            fabric.util.enlivenObjects([objectData], function(objects) {
                objects.forEach(function(obj) {
                    var newId = generateObjectId();
                    obj.set({
                        left: obj.left + offset,
                        top: obj.top + offset,
                        id: newId
                    });
                    obj.todoData = todoData;
                    attachTodoEventHandlers(obj);
                    canvas.add(obj);
                });
                canvas.renderAll();
                suppressObjectSync = false;
                saveHistory();
            });
        } else {
            fabric.util.enlivenObjects([JSON.parse(clipboard.data)], function(objects) {
                objects.forEach(function(obj) {
                    var newId = generateObjectId();
                    obj.set({
                        left: obj.left + offset,
                        top: obj.top + offset,
                        id: newId
                    });
                    canvas.add(obj);
                });
                canvas.renderAll();
                suppressObjectSync = false;
                saveHistory();
            });
        }
    }

    /**
     * Duplicate selected object
     */
    function duplicate() {
        copy();
        paste();
    }

    /**
     * Show context menu
     */
    function showContextMenu(e, x, y) {
        var activeObject = canvas.getActiveObject();
        if (!activeObject) return;

        // Remove existing context menu if any
        var existingMenu = document.querySelector('.context-menu');
        if (existingMenu) {
            existingMenu.remove();
        }

        var menu = document.createElement('div');
        menu.className = 'context-menu';
        menu.style.position = 'absolute';
        menu.style.left = x + 'px';
        menu.style.top = y + 'px';
        menu.style.backgroundColor = '#1a1a1a';
        menu.style.border = '1px solid #d4af37';
        menu.style.borderRadius = '4px';
        menu.style.zIndex = '10000';
        menu.style.minWidth = '150px';
        menu.style.boxShadow = '0 4px 6px rgba(0, 0, 0, 0.3)';

        var duplicateBtn = document.createElement('div');
        duplicateBtn.textContent = 'Duplicate';
        duplicateBtn.style.padding = '10px 15px';
        duplicateBtn.style.cursor = 'pointer';
        duplicateBtn.style.color = '#e8e8e8';
        duplicateBtn.style.borderBottom = '1px solid #333';
        duplicateBtn.style.fontSize = '14px';
        duplicateBtn.addEventListener('mouseover', function() {
            this.style.backgroundColor = '#2a2a2a';
        });
        duplicateBtn.addEventListener('mouseout', function() {
            this.style.backgroundColor = 'transparent';
        });
        duplicateBtn.addEventListener('click', function() {
            duplicate();
            menu.remove();
        });

        var deleteBtn = document.createElement('div');
        deleteBtn.textContent = 'Delete';
        deleteBtn.style.padding = '10px 15px';
        deleteBtn.style.cursor = 'pointer';
        deleteBtn.style.color = '#e8e8e8';
        deleteBtn.style.fontSize = '14px';
        deleteBtn.addEventListener('mouseover', function() {
            this.style.backgroundColor = '#2a2a2a';
        });
        deleteBtn.addEventListener('mouseout', function() {
            this.style.backgroundColor = 'transparent';
        });
        deleteBtn.addEventListener('click', function() {
            canvas.remove(activeObject);
            canvas.renderAll();
            menu.remove();
            saveHistory();
        });

        menu.appendChild(duplicateBtn);
        menu.appendChild(deleteBtn);
        document.body.appendChild(menu);

        // Close menu when clicking elsewhere
        setTimeout(function() {
            document.addEventListener('click', closeContextMenu);
        }, 0);
    }

    /**
     * Close context menu
     */
    function closeContextMenu(e) {
        var menu = document.querySelector('.context-menu');
        if (menu && !menu.contains(e.target)) {
            menu.remove();
            document.removeEventListener('click', closeContextMenu);
        }
    }

    /**
     * Update undo/redo button states
     */
    function updateHistoryButtons() {
        var undoBtn = document.getElementById('undo-btn');
        var redoBtn = document.getElementById('redo-btn');

        if (undoBtn) {
            undoBtn.disabled = historyStep <= 0;
            undoBtn.style.opacity = historyStep <= 0 ? '0.5' : '1';
        }

        if (redoBtn) {
            redoBtn.disabled = historyStep >= history.length - 1;
            redoBtn.style.opacity = historyStep >= history.length - 1 ? '0.5' : '1';
        }
    }

    // Public API
    return {
        initialize: initialize,
        setTool: setTool,
        setColor: setColor,
        setStrokeWidth: setStrokeWidth,
        zoomIn: zoomIn,
        zoomOut: zoomOut,
        resetView: resetView,
        resizeCanvas: resizeCanvas,
        clearCanvas: clearCanvas,
        deleteSelected: deleteSelected,
        addImage: addImage,
        addTable: addTable,
        addTodoList: addTodoList,
        updateTodoItem: updateTodoItem,
        getCanvasState: getCanvasState,
        loadCanvasState: loadCanvasState,
        applyRemoteChange: applyRemoteChange,
        getCurrentTool: getCurrentTool,
        getCanvas: getCanvas,
        setLocalClientId: setLocalClientId,
        addListener: addListener,
        removeListener: removeListener,
        saveHistory: saveHistory,
        undo: undo,
        redo: redo,
        copy: copy,
        paste: paste,
        duplicate: duplicate,
        showContextMenu: showContextMenu
    };
})();
