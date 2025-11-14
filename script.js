document.addEventListener('DOMContentLoaded', () => {

    // --- Global State ---
    let currentSheetId = null; // Tracks which sheet is open
    let currentZoom = 1.0; // NEW: Zoom level
    
    // --- NEW: Formula Pointing State ---
    let isFormulaEditing = false;
    let formulaTargetCell = null;

    // Define all your column headers here
    const HEADER_TITLES = [
        "Order No.",      // 0 (A)
        "Qty",            // 1 (B)
        "ETD",            // 2 (C)
        "ETA",            // 3 (D)
        "Factory Arrival",// 4 (E)
        "Rate rmb",       // 5 (F)
        "Amount rmb",     // 6 (G)
        "Freight",        // 7 (H)
        "Total Amount RMB",// 8 (I)
        "Container",      // 9 (J)
        "BL No.",         // 10 (K)
        "Status",         // 11 (L)
        "Advance $",      // 12 (M)
        "Payment $",      // 13 (N)
        "Payment $",      // 14 (O)
        "Payment $",      // 15 (P)
        "Balance $",      // 16 (Q)
        "",               // 17 (R)
        "",               // 18 (S)
        "Credit (Buy)",   // 19 (T)
        "Debit (Pay)",    // 20 (U)
        "Balance",        // 21 (V)
        "Actions"         // 22 (W) - NEW COLUMN
    ];
    
    // Column count is now based on your headers
    const COLS = HEADER_TITLES.length;

    // --- Formula Engine Globals ---
    let cellDataCache = {}; 
    let dependencyGraph = {};

    // --- DOM Element References ---
    const lobbyView = document.getElementById('lobby-view');
    const tableView = document.getElementById('table-view-container');
    const createSheetForm = document.getElementById('create-sheet-form');
    const newSheetNameInput = document.getElementById('new-sheet-name');
    const sheetList = document.getElementById('sheet-list');
    
    const coordHeader = document.getElementById('coord-header');
    const titleHeader = document.getElementById('title-header');
    
    const tableBody = document.querySelector('#sheet tbody');
    const addRowBtn = document.getElementById('addRow');
    const backToLobbyBtn = document.getElementById('back-to-lobby');
    const currentSheetName = document.getElementById('current-sheet-name');

    // NEW: Zoom elements
    const tableContainer = document.querySelector('.table-container');
    const zoomSlider = document.getElementById('zoom-slider');
    const zoomLevelDisplay = document.getElementById('zoom-level-display');

    // --- Initialization ---
    function init() {
        console.log("Initializing Formula Sheet...");
        renderHeaders();
        attachLobbyListeners();
        attachTableListeners();
        attachZoomListeners(); // NEW
        loadSheetList();
    }

    // --- View Switching ---
    function showLobby() {
        tableView.style.display = 'none';
        lobbyView.style.display = 'block';
        currentSheetId = null;
        tableBody.innerHTML = ''; 
        cellDataCache = {};
        dependencyGraph = {};
    }

    function showTable(sheetId, sheetName) {
        lobbyView.style.display = 'none';
        tableView.style.display = 'block';
        currentSheetId = sheetId;
        currentSheetName.textContent = sheetName;
        
        // Reset zoom when loading a new sheet
        currentZoom = 1.0;
        applyZoom();
        zoomSlider.value = 100; // Reset slider
        
        loadSheetData(sheetId);
    }

    // --- Lobby Logic (Unchanged) ---
    function attachLobbyListeners() {
        createSheetForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = newSheetNameInput.value.trim();
            if (!name) return;
            try {
                const response = await fetch('/api/sheets', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name })
                });
                if (!response.ok) throw new Error('Failed to create sheet.');
                const newSheet = await response.json();
                newSheetNameInput.value = '';
                loadSheetList(); 
                showTable(newSheet.sheet_id, newSheet.sheet_name); 
            } catch (error) {
                console.error(error);
                alert("Error: Could not create sheet.");
            }
        });

        sheetList.addEventListener('click', (e) => {
            const sheetItem = e.target.closest('.sheet-item');
            if (sheetItem) {
                const sheetId = sheetItem.dataset.sheetId;
                const sheetName = sheetItem.dataset.sheetName;
                showTable(sheetId, sheetName);
            }
        });
    }

    async function loadSheetList() {
        try {
            const response = await fetch('/api/sheets');
            if (!response.ok) throw new Error('Failed to fetch sheets.');
            const sheets = await response.json();
            sheetList.innerHTML = ''; 
            if (sheets.length === 0) {
                sheetList.innerHTML = '<p>No sheets found. Create one to get started!</p>';
                return;
            }
            sheets.forEach(sheet => {
                const item = document.createElement('div');
                item.className = 'sheet-item';
                item.textContent = sheet.sheet_name;
                item.dataset.sheetId = sheet.sheet_id;
                item.dataset.sheetName = sheet.sheet_name;
                sheetList.appendChild(item);
            });
        } catch (error) {
            console.error(error);
            sheetList.innerHTML = '<p>Error loading sheets.</p>';
        }
    }

    // --- Table Logic ---
    
    // --- UPDATED: 'attachTableListeners' to handle dropdown ---
    function attachTableListeners() {
        backToLobbyBtn.addEventListener('click', showLobby);

        // New rows are created as 'unlocked'
        addRowBtn.addEventListener('click', () => {
            const currentMainRowCount = tableBody.querySelectorAll('tr[data-sub-row-index="0"]').length;
            createMainRow(currentMainRowCount, false); // false = not locked
        });

        tableBody.addEventListener('keydown', (e) => {
            if (e.target.tagName !== 'TD') return;
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                moveFocusDown(e.target);
            }
        });
        
        // --- UPDATED: 'focusin' to handle select and row expand ---
        tableBody.addEventListener('focusin', (e) => {
            // Allow focus on TD or our new SELECT
            if (e.target.tagName !== 'TD' && e.target.tagName !== 'SELECT') return;

            const cell = e.target.closest('td'); // Get the parent TD
            if (!cell) return;

            // If we're focusing a normal TD, run the original logic
            if (e.target.tagName === 'TD') {
                const cellId = getCellId(cell).toUpperCase(); 
                if (cellDataCache[cellId]) {
                    cell.textContent = cellDataCache[cellId];
                }
            }
            // If we're focusing the SELECT, do nothing to its content
            
            // Add row expand class
            const mainRowIndex = cell.closest('tr').dataset.mainRowIndex;
            const rows = tableBody.querySelectorAll(`tr[data-main-row-index="${mainRowIndex}"]`);
            rows.forEach(row => {
                row.querySelectorAll('td').forEach(td => td.classList.add('row-expanded'));
            });
        });

        // --- UPDATED: 'focusout' to handle select and row expand ---
        tableBody.addEventListener('focusout', (e) => {
            // Allow focus out from TD or our new SELECT
            if (e.target.tagName !== 'TD' && e.target.tagName !== 'SELECT') return;

            const cell = e.target.closest('td');
            if (!cell) return;
            
            // Smart row expand removal
            const mainRowIndex = cell.closest('tr').dataset.mainRowIndex;
            const newFocusTarget = e.relatedTarget; // The element that will receive focus
            
            let isFocusStillInRow = false;
            if (newFocusTarget) {
                const newRow = newFocusTarget.closest('tr');
                if (newRow && newRow.dataset.mainRowIndex === mainRowIndex) {
                    isFocusStillInRow = true;
                }
            }

            // Only remove expand class if focus is leaving the row
            if (!isFocusStillInRow) {
                const rows = tableBody.querySelectorAll(`tr[data-main-row-index="${mainRowIndex}"]`);
                rows.forEach(row => {
                    row.querySelectorAll('td').forEach(td => td.classList.remove('row-expanded'));
                });
            }

            // Process and save logic
            if (e.target.tagName === 'TD') {
                // If it's a normal TD, process it
                processAndSaveCell(cell);
            }
            // If it's a SELECT, we *don't* process on focusout.
            // The 'change' listener on the select itself will handle saving.
            
            // Reset formula state
            isFormulaEditing = false;
            formulaTargetCell = null;
            cell.classList.remove('formula-editing');
            tableBody.classList.remove('formula-mode-active'); // Remove cursor
        });

        // --- UPDATED: 'dblclick' listener now adds indicators ---
        tableBody.addEventListener('dblclick', (e) => {
            if (e.target.tagName !== 'TD') return;
            
            const cell = e.target;
            const cellId = getCellId(cell).toUpperCase();
            const rawValue = cellDataCache[cellId] || cell.textContent;

            if (String(rawValue).startsWith('=')) {
                isFormulaEditing = true;
                formulaTargetCell = cell;
                
                // NEW: Add indicators
                cell.classList.add('formula-editing');
                tableBody.classList.add('formula-mode-active'); // Add cursor

                cell.focus();
                const range = document.createRange();
                const sel = window.getSelection();
                range.selectNodeContents(cell);
                range.collapse(false); 
                sel.removeAllRanges();
                sel.addRange(range);
            }
        });

        // --- UPDATED: 'input' listener now adds/removes indicators ---
        tableBody.addEventListener('input', (e) => {
            if (e.target.tagName !== 'TD') return;
            
            const text = e.target.textContent;
            
            if (text.startsWith('=')) {
                if (!isFormulaEditing) {
                    isFormulaEditing = true;
                    formulaTargetCell = e.target;
                
                    // NEW: Add indicators
                    e.target.classList.add('formula-editing');
                    tableBody.classList.add('formula-mode-active'); // Add cursor
                }
            } else {
                // If user backspaces and removes the '=', turn off mode
                if (isFormulaEditing) {
                    isFormulaEditing = false;
                    formulaTargetCell = null;
                    
                    // NEW: Remove indicators
                    e.target.classList.remove('formula-editing');
                    tableBody.classList.remove('formula-mode-active'); // Remove cursor
                }
            }
        });

        tableBody.addEventListener('mousedown', (e) => {
            if (e.target.closest('.lock-btn')) {
                return;
            }

            if (!isFormulaEditing || !formulaTargetCell) {
                return;
            }

            const clickedCell = e.target.closest('td');

            if (!clickedCell || clickedCell.classList.contains('actions-cell') || clickedCell === formulaTargetCell) {
                return;
            }

            e.preventDefault();
            
            const clickedCellId = getCellId(clickedCell).toUpperCase();

            document.execCommand('insertText', false, clickedCellId);
            
            formulaTargetCell.focus();
        });


        tableBody.addEventListener('click', (e) => {
            const lockButton = e.target.closest('.lock-btn');
            if (lockButton) {
                const mainRowIndex = lockButton.dataset.mainRowIndex;
                toggleRowLock(mainRowIndex);
            }
        });
    }

    // --- UPDATED: 'toggleRowLock' to disable the select dropdown ---
    function toggleRowLock(mainRowIndex) {
        const firstRow = tableBody.querySelector(`tr[data-main-row-index="${mainRowIndex}"][data-sub-row-index="0"]`);
        if (!firstRow) return;

        const isLocked = firstRow.dataset.locked === 'true';
        const newState = !isLocked; 

        const actionCell = firstRow.querySelector('.actions-cell');
        const button = actionCell ? actionCell.querySelector('.lock-btn') : null;

        // Loop through all 3 sub-rows to lock/unlock them
        for (let i = 0; i < 3; i++) {
            const row = tableBody.querySelector(`tr[data-main-row-index="${mainRowIndex}"][data-sub-row-index="${i}"]`);
            if (row) {
                row.dataset.locked = newState;
                row.classList.toggle('row-locked', newState);
                
                const cells = row.querySelectorAll('td');
                cells.forEach(cell => {
                    // NEW: Find dropdowns and disable them
                    if (cell.classList.contains('status-dropdown-cell')) {
                        const select = cell.querySelector('select');
                        if (select) {
                            select.disabled = newState; // newState is true for locking
                        }
                    } 
                    // Keep locking/unlocking other cells
                    else if (!cell.classList.contains('actions-cell')) {
                        cell.contentEditable = !newState; 
                    }
                });
            }
        }
        
        if (button) {
            button.innerHTML = newState ? '🔒' : '✏️';
        }
    }

    // --- Table Rendering ---
    
    // --- UPDATED: 'renderHeaders' to add .qty-column class ---
    function renderHeaders() {
        coordHeader.innerHTML = '';
        titleHeader.innerHTML = '';

        coordHeader.appendChild(document.createElement('th'));
        titleHeader.appendChild(document.createElement('th'));
        
        for (let i = 0; i < COLS; i++) {
            const coordCell = document.createElement('th');
            coordCell.textContent = String.fromCharCode(65 + i); 
            
            const titleCell = document.createElement('th');
            titleCell.textContent = HEADER_TITLES[i];
            
            // NEW: Add class for Qty (index 1)
            if (i === 1) {
                coordCell.classList.add('qty-column');
                titleCell.classList.add('qty-column');
            }
            
            if (i === COLS - 1) {
                coordCell.classList.add('actions-header-cell');
                titleCell.classList.add('actions-header-cell');
            }
            
            coordHeader.appendChild(coordCell);
            titleHeader.appendChild(titleCell);
        }
    }

    // --- UPDATED: 'createMainRow' to add dropdown to *every* main row ---
    function createMainRow(mainRowIndex, isLocked = false) {
        for (let subRow = 0; subRow < 3; subRow++) {
            const tr = document.createElement('tr');
            const absoluteRowIndex = (mainRowIndex * 3) + subRow;
            tr.dataset.mainRowIndex = mainRowIndex;
            tr.dataset.subRowIndex = subRow;
            tr.dataset.absoluteRowIndex = absoluteRowIndex;
            tr.dataset.locked = isLocked;
            tr.classList.toggle('row-locked', isLocked);

            const rowNumCell = document.createElement('th');
            rowNumCell.className = 'coord-cell';
            rowNumCell.textContent = absoluteRowIndex + 1; // 1-based
            tr.appendChild(rowNumCell);

            // Create the data cells
            for (let col = 0; col < COLS; col++) {
                // "Order No." (col 0)
                if (col === 0) {
                    if (subRow === 0) {
                        const td = document.createElement('td');
                        td.contentEditable = !isLocked;
                        td.dataset.colIndex = col;
                        td.rowSpan = 3; 
                        tr.appendChild(td);
                    }
                } 
                // "Actions" (last col)
                else if (col === COLS - 1) {
                    if (subRow === 0) {
                        const td = document.createElement('td');
                        td.dataset.colIndex = col;
                        td.rowSpan = 3;
                        td.classList.add('actions-cell'); 
                        
                        const lockBtn = document.createElement('button');
                        lockBtn.className = 'lock-btn';
                        lockBtn.innerHTML = isLocked ? '🔒' : '✏️';
                        lockBtn.dataset.mainRowIndex = mainRowIndex;
                        td.appendChild(lockBtn);
                        
                        tr.appendChild(td);
                    }
                }
                // --- NEW: Status Dropdown Cell ---
                // "Status" (col 11), on the first sub-row (index 0) of *every* main row
                else if (col === 11 && subRow === 0) { // <--- FIX: Removed 'mainRowIndex === 0'
                    const td = document.createElement('td');
                    td.dataset.colIndex = col;
                    td.classList.add('status-dropdown-cell'); // For styling

                    const select = document.createElement('select');
                    select.dataset.colIndex = col; // Help find it
                    select.disabled = isLocked; // <--- FIX: Set initial locked state
                    
                    const options = ["", "Arrived", "Process", "Shipped"];
                    options.forEach(optText => {
                        const option = document.createElement('option');
                        option.value = optText;
                        option.textContent = optText;
                        select.appendChild(option);
                    });

                    // Add change listener to save
                    select.addEventListener('change', (e) => {
                        processAndSaveCell(td); // Save the parent TD
                    });

                    td.appendChild(select);
                    tr.appendChild(td);
                }
                // All other data cells
                else {
                    const td = document.createElement('td');
                    td.contentEditable = !isLocked; 
                    td.dataset.colIndex = col;
                    
                    // NEW: Add class for Qty (index 1)
                    if (col === 1) {
                        td.classList.add('qty-column');
                    }
                    
                    tr.appendChild(td);
                }
            }
            tableBody.appendChild(tr);
        }
    }
    
    // --- Helper function from 'keydown' ---
    function moveFocusDown(currentCell) {
        const currentCoords = getCoordsFromId(getCellId(currentCell));
        if (!currentCoords) return;

        const nextRow = currentCoords.row + 1; // row is 0-indexed absolute row
        const col = currentCoords.col;

        const nextCell = findCellByCoords(col, nextRow);
        if (nextCell) {
            nextCell.focus();
        }
    }

    // --- Cell Coordinate & Value Helpers ---
    function getCellId(cell) {
        const col = parseInt(cell.dataset.colIndex);
        const colLetter = String.fromCharCode(65 + col);
        const row = parseInt(cell.closest('tr').dataset.absoluteRowIndex) + 1;
        return `${colLetter}${row}`;
    }

    function getCoordsFromId(cellId) {
        const match = cellId.match(/^([A-Z]+)(\d+)$/i);
        if (!match) return null;
        
        const colLetter = match[1].toUpperCase();
        const row = parseInt(match[2]);
        
        let col = 0;
        for (let i = 0; i < colLetter.length; i++) {
            col = col * 26 + (colLetter.charCodeAt(i) - 64);
        }
        
        return { col: col - 1, row: row - 1 }; // 0-indexed
    }

    function findCellByCoords(col, row) {
        // Find the correct sub-row
        const tr = tableBody.querySelector(`tr[data-absolute-row-index="${row}"]`);
        if (!tr) return null;
        
        // Handle merged cells
        if (col === 0) {
             // Find the parent row's cell
             const mainRowIndex = tr.dataset.mainRowIndex;
             const parentRow = tableBody.querySelector(`tr[data-main-row-index="${mainRowIndex}"][data-sub-row-index="0"]`);
             return parentRow ? parentRow.querySelector(`td[data-col-index="${col}"]`) : null;
        }
        
        return tr.querySelector(`td[data-col-index="${col}"]`);
    }
    
    function getCellValue(cellId, calculationStack) {
        const upperCellId = cellId.toUpperCase();

        if (calculationStack.includes(upperCellId)) {
            throw new Error("#REF!");
        }
        
        // Merged cell logic
        const coords = getCoordsFromId(upperCellId);
        let rawValue;
        if (coords && coords.col === 0) { // Is it in Column A (Order No.)?
            const tr = tableBody.querySelector(`tr[data-absolute-row-index="${coords.row}"]`);
            const mainRow = tr.dataset.mainRowIndex;
            const parentAbsRow = mainRow * 3;
            rawValue = String(cellDataCache[`A${parentAbsRow + 1}`] || "");
        } else {
             rawValue = String(cellDataCache[upperCellId] || "");
        }
        
        let finalValue;

        if (rawValue.startsWith('=')) {
            const newStack = [...calculationStack, upperCellId];
            finalValue = parseAndCalcFormula(rawValue, null, newStack); 
        } else {
            finalValue = rawValue;
        }
        
        if (finalValue === "") return 0;

        const numericValue = String(finalValue).replace(/,/g, '');
        const isNumeric = /^-?(\d+|\.\d+|\d+\.\d+)$/.test(numericValue);

        if (isNumeric) {
            return parseFloat(numericValue); 
        } else {
            return finalValue; 
        }
    }

    // --- Formula Engine ---
    
    function parseAndCalcFormula(formula, cellIdToUpdate, calculationStack = []) {
        let expression = formula.substring(1); 
        const cellRegex = /[A-Z]+[0-9]+/gi; 
        
        const dependencies = expression.match(cellRegex) || [];
        
        if (cellIdToUpdate) {
            dependencies.forEach(depId => {
                const upperDepId = depId.toUpperCase();
                if (!dependencyGraph[upperDepId]) {
                    dependencyGraph[upperDepId] = [];
                }
                if (!dependencyGraph[upperDepId].includes(cellIdToUpdate)) {
                    dependencyGraph[upperDepId].push(cellIdToUpdate);
                }
            });
        }
        
        try {
            expression = expression.replace(cellRegex, (match) => {
                const value = getCellValue(match.toUpperCase(), [...calculationStack]);
                
                if (typeof value === 'string') {
                    const escapedValue = value.replace(/"/g, '\\"');
                    return `"${escapedValue}"`;
                }
                return value; 
            });
            
            return evaluateFormula(expression);

        } catch (error) {
            return error.message; 
        }
    }

    function updateDependencies(updatedCellId) {
        const upperCellId = updatedCellId.toUpperCase();
        if (dependencyGraph[upperCellId]) {
            dependencyGraph[upperCellId].forEach(dependentCellId => {
                const coords = getCoordsFromId(dependentCellId);
                if (!coords) return;
                
                const cell = findCellByCoords(coords.col, coords.row);
                if (cell) {
                    processAndSaveCell(cell, true); // true = is-a-dependency
                }
            });
        }
    }

    // --- Core Logic ---

    // --- NEW HELPER: Converts "10-Nov-25" string to a Date object ---
    function parseDateString(dateStr) {
        const parts = dateStr.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2})$/);
        if (!parts) return null;

        const day = parseInt(parts[1]);
        const monthStr = parts[2];
        const year = parseInt(parts[3]) + 2000; // '25' -> 2025

        const monthMap = {
            'Jan': 0, 'Feb': 1, 'Mar': 2, 'Apr': 3, 'May': 4, 'Jun': 5,
            'Jul': 6, 'Aug': 7, 'Sep': 8, 'Oct': 9, 'Nov': 10, 'Dec': 11
        };
        
        const monthKey = Object.keys(monthMap).find(k => k.toLowerCase() === monthStr.toLowerCase());
        if (monthKey === undefined) return null;
        
        const month = monthMap[monthKey];

        // Note: new Date(year, month, day) handles day overflows (e.g., Nov 31 -> Dec 1)
        return new Date(year, month, day);
    }

    // --- NEW HELPER: Converts a Date object back to "10-Nov-25" string ---
    function formatDateObject(date) {
        if (!date || isNaN(date.getTime())) return null;

        const day = date.getDate();
        const year = date.getFullYear().toString().slice(-2);
        const month = date.toLocaleString('en-US', { month: 'short' });

        return `${day}-${month}-${year}`;
    }
    
    // --- 'evaluateFormula' (Unchanged from previous step) ---
    function evaluateFormula(expression) {
        if (expression.includes("#REF!")) return "#REF!";
        
        // --- NEW DATE ARITHMETIC LOGIC (RUNS FIRST) ---
        try {
            // Regex to find: "DD-Mon-YY" +/- number
            // Example: "10-Nov-25" + 5
            const dateMathRegex = /"(\d{1,2}-[A-Za-z]{3}-\d{2})"\s*([+-])\s*(\d+(\.\d+)?)/g;
            expression = expression.replace(dateMathRegex, (match, dateStr, operator, numStr) => {
                const date = parseDateString(dateStr);
                if (!date) return match; // If parsing fails, return original string

                const days = parseFloat(numStr);
                
                // Perform the date calculation
                if (operator === '+') {
                    date.setDate(date.getDate() + days);
                } else if (operator === '-') {
                    date.setDate(date.getDate() - days);
                }

                // Format the new date back to a string and wrap in quotes
                const newDateStr = formatDateObject(date);
                return newDateStr ? `"${newDateStr}"` : match;
            });

            // Also check for: number + "DD-Mon-YY"
            // Example: 5 + "10-Nov-25"
            const dateMathRegexReverse = /(\d+(\.\d+)?)\s*([+])\s*"(\d{1,2}-[A-Za-z]{3}-\d{2})"/g;
            expression = expression.replace(dateMathRegexReverse, (match, numStr, _, operator, dateStr) => {
                // Note: Only addition is commutative. 5 - "date" doesn't make sense here.
                const date = parseDateString(dateStr);
                if (!date) return match;

                const days = parseFloat(numStr);
                
                if (operator === '+') {
                    date.setDate(date.getDate() + days);
                }
                
                const newDateStr = formatDateObject(date);
                return newDateStr ? `"${newDateStr}"` : match;
            });
        } catch (e) {
            console.error("Error during date arithmetic pre-processing:", e);
            // Continue anyway, maybe the main evaluator can handle it
        }
        // --- END NEW DATE LOGIC ---

        const hasText = /"[^"]*"/.test(expression);
        const hasMath = /[+\-*/]/.test(expression);

        if (hasText && hasMath) {
            if (/[*/-]/.test(expression)) {
                 // Block "text" * 5 or "text" / 5
                 // But allow our date strings to pass
                if (!expression.match(/"(\d{1,2}-[A-Za-z]{3}-\d{2})"/) && (expression.includes('*') || expression.includes('/'))) {
                    return "#VALUE!";
                }
            }
            // Check for `number + "text"` or `"text" + number`
            if (expression.match(/".*?"\s*\+\s*\d|\d\s*\+\s*".*?"/)) {
                 return "#VALUE!";
            }
        }

        try {
            const result = new Function('return ' + expression)();
            
            if (typeof result === 'string') {
                return result; 
            }
            
            if (result === undefined || result === null || !isFinite(result) || isNaN(result)) {
                return "#VALUE!"; 
            }
            
            return result.toFixed(2);

        } catch (error) {
            return "#VALUE!"; 
        }
    }

    function safeCalculate(expression) {
        if (!expression) return ''; 
        try {
            if (String(expression).includes("#REF!")) {
                return "#REF!";
            }
            
            const mathRegex = /^[0-9+\-*/().\s]*$/;
            if (!mathRegex.test(expression)) {
                return expression; 
            }
            
            const isCalculation = /[+\-*/]/.test(expression);
            
            const result = new Function('return ' + expression)();
            if (result === undefined || result === null || isNaN(result) || !isFinite(result)) {
                return expression; 
            }
            
            if (isCalculation) {
                return result.toFixed(2); 
            } else {
                return String(result); 
            }

        } catch (error) {
            return "#ERROR!"; 
        }
    }

    // --- 'formatDate' (Unchanged from previous step) ---
    function formatDate(text) {
        if (!text) return null;
        const originalText = text.trim();
        // Check if it already IS in our format
        if (/^(\d{1,2})-([A-Za-z]{3})-(\d{2})$/.test(originalText)) {
            return originalText;
        }

        if (/^[0-9.]+$/.test(originalText)) {
            return null;
        }
        const monthRegex = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
        if (!monthRegex.test(originalText)) {
            return null;
        }
        const numberRegex = /\d+/g;
        const numbersFound = originalText.match(numberRegex);
        if (!numbersFound || numbersFound.length < 2) {
            return null;
        }
        
        let parsableText = originalText.replace(/-/g, ' ').replace(/\//g, ' ');
        const date = new Date(parsableText);
        if (isNaN(date.getTime())) {
            return null; 
        }
        
        // Use the new helper function to format it
        return formatDateObject(date);
    }

    // --- Data Persistence (Load & Save) ---
    
    // --- UPDATED: 'processAndSaveCell' to handle dropdown ---
    function processAndSaveCell(cell, isDependencyUpdate = false) {
        if (!currentSheetId) return;

        const cellId = getCellId(cell).toUpperCase(); 
        
        let originalText;
        const select = cell.querySelector('select'); // NEW: Check for a select
        
        if (select) { // NEW: If this is the dropdown cell
            originalText = select.value;
            isDependencyUpdate = false; // A select change is always a direct update
        }
        else if (isDependencyUpdate) {
            originalText = cellDataCache[cellId] || "";
        } else {
            originalText = cell.textContent || "";
        }
        
        let finalText = originalText.trim(); 
        let displayValue = finalText;
        let valueToSave = finalText;

        // NEW: Don't clear dependencies for select cell
        if (!isDependencyUpdate && !select) {
            Object.keys(dependencyGraph).forEach(key => {
                dependencyGraph[key] = dependencyGraph[key].filter(dep => dep !== cellId);
            });
        }

        // 1. Is it a formula? (And not a select)
        if (finalText.startsWith('=') && !select) {
            valueToSave = finalText; 
            displayValue = parseAndCalcFormula(finalText, cellId, []); 
            cell.classList.add('formula-cell');
            
            if (formatDate(displayValue)) {
                 cell.classList.add('date-cell');
            } else {
                 cell.classList.remove('date-cell');
            }
        } 
        // 2. Is it a non-formula (text, date, or smart date)?
        else {
            cell.classList.remove('formula-cell');
            
            // --- NEW SMART DATE INPUT LOGIC ---
            const smartDateRegex = /^(.*?)(\s*[+-]\s*)(\d+(\.\d+)?)$/;
            const match = finalText.match(smartDateRegex);
            let calculatedDateStr = null; 

            if (match && !select) { // Don't run on select values
                const datePart = match[1].trim();
                const operator = match[2].includes('+') ? '+' : '-';
                const numPart = parseFloat(match[3]);

                const baseDateStr = formatDate(datePart); 
                if (baseDateStr) {
                    const dateObj = parseDateString(baseDateStr); 
                    if (dateObj) {
                        if (operator === '+') {
                            dateObj.setDate(dateObj.getDate() + numPart);
                        } else {
                            dateObj.setDate(dateObj.getDate() - numPart);
                        }
                        calculatedDateStr = formatDateObject(dateObj); 
                    }
                }
            }
            // --- END NEW SMART DATE LOGIC ---

            // 3. Check if smart date logic produced a result
            if (calculatedDateStr) {
                displayValue = calculatedDateStr;
                valueToSave = calculatedDateStr;
                cell.classList.add('date-cell');
            } 
            // 4. If not, try to format as a normal date
            else {
                const normalFormattedDate = formatDate(finalText);
                if (normalFormattedDate) {
                    displayValue = normalFormattedDate;
                    valueToSave = normalFormattedDate;
                    cell.classList.add('date-cell');
                } 
                // 5. If not a date, treat as text or simple math (or select value)
                else {
                    cell.classList.remove('date-cell');
                    displayValue = safeCalculate(finalText); 
                    valueToSave = displayValue;
                }
            }
        }

        // 6. Update the display and cache
        if (!select) { // Don't overwrite the select element
            cell.textContent = displayValue;
        }
        cellDataCache[cellId] = valueToSave; // Save raw formula or formatted value

        // 7. Save to database (only if it's a fresh update)
        if (!isDependencyUpdate) {
            const tr = cell.closest('tr');
            const dbCellData = {
                mainRowIndex: parseInt(tr.dataset.mainRowIndex),
                subRowIndex: parseInt(tr.dataset.subRowIndex),
                colIndex: parseInt(cell.dataset.colIndex),
                value: valueToSave // Save the raw formula or value
            };
            sendDataToBackend([dbCellData]);
        }

        // 8. Trigger live updates for dependencies
        updateDependencies(cellId);
    }
    
    // --- UPDATED: 'loadSheetData' to handle dropdown ---
    async function loadSheetData(sheetId) {
        console.log(`Loading data for sheet ${sheetId}...`);
        
        tableBody.innerHTML = ''; 
        cellDataCache = {};
        dependencyGraph = {};

        try {
            const response = await fetch(`/api/load/${sheetId}`);
            if (!response.ok) throw new Error("Failed to fetch data.");
            const data = await response.json();

            if (data.length === 0) {
                console.log("Sheet is empty. User can add rows.");
                return;
            }

            const maxMainRow = Math.max(...data.map(cell => cell.mainRowIndex));
            // Create all loaded rows as LOCKED
            for (let i = 0; i <= maxMainRow; i++) {
                createMainRow(i, true); // true = locked
            }

            data.forEach(cell => {
                const tr = tableBody.querySelector(
                    `tr[data-main-row-index="${cell.mainRowIndex}"][data-sub-row-index="${cell.subRowIndex}"]`
                );
                if (tr) {
                    const td = tr.querySelector(`td[data-col-index="${cell.colIndex}"]`);
                    if (td) {
                        const cellId = getCellId(td).toUpperCase();
                        cellDataCache[cellId] = cell.value;
                    }
                }
            });

            const allCells = tableBody.querySelectorAll('td:not(.actions-cell)');
            
            allCells.forEach(cell => {
                const cellId = getCellId(cell).toUpperCase();
                const rawValue = String(cellDataCache[cellId] || ""); 

                const select = cell.querySelector('select'); // NEW: Check for select

                if (select) { // NEW: If it's the dropdown cell
                    select.value = rawValue; // Just set the value
                }
                else if (rawValue.startsWith('=')) {
                    const result = parseAndCalcFormula(rawValue, cellId, []);
                    cell.textContent = result;
                    cell.classList.add('formula-cell');
                    if (formatDate(result)) {
                        cell.classList.add('date-cell');
                    }
                } else {
                    const formattedDate = formatDate(rawValue);
                    if (formattedDate) {
                        cell.textContent = formattedDate;
                        cell.classList.add('date-cell');
                    } else {
                        cell.textContent = safeCalculate(rawValue);
                    }
                }
            });

        } catch (error) {
            console.error("Failed to load data:", error);
            alert("Error: Could not load sheet data.");
        }
    }
    
    async function sendDataToBackend(cellDataArray) {
        if (!currentSheetId) return;
        
        try {
            const response = await fetch(`/api/save/${currentSheetId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cellDataArray),
            });
            if (!response.ok) throw new Error(`Server error: ${response.statusText}`);
            const result = await response.json();
            // console.log("Save successful:", result); // (Optional: can be noisy)
        } catch (error)
        {
            console.error("Failed to save data:", error);
        }
    }

    //
    // >>>>> ZOOM LOGIC <<<<<
    //

    // --- UPDATED: 'applyZoom' now uses 'zoom' property on the table ---
    function applyZoom() {
        // Find the table element
        const table = document.getElementById('sheet');
        if (!table) return;

        // Apply the 'zoom' property. This scales content *and* reflows.
        table.style.zoom = currentZoom;
        
        // Update the percentage display
        zoomLevelDisplay.textContent = `${Math.round(currentZoom * 100)}%`;
    }

    function attachZoomListeners() {
        // Slider listener
        zoomSlider.addEventListener('input', (e) => {
            currentZoom = parseFloat(e.target.value) / 100;
            applyZoom();
        });

        // Ctrl + Mouse Wheel listener
        tableContainer.addEventListener('wheel', (event) => {
            // Check if Ctrl key is pressed
            if (event.ctrlKey) {
                event.preventDefault(); // Stop the *browser* from zooming
                
                // Determine zoom direction
                const zoomAmount = event.deltaY > 0 ? -10 : 10;
                let newZoomValue = parseInt(zoomSlider.value) + zoomAmount;
                
                // Clamp the value between 50 and 200
                newZoomValue = Math.max(50, Math.min(200, newZoomValue));
                
                // Update slider and apply zoom
                zoomSlider.value = newZoomValue;
                currentZoom = newZoomValue / 100; // <--- BUG FIX HERE
                applyZoom();
            }
        }, { passive: false }); // We must set passive: false to allow preventDefault
    }
    // --- END ZOOM LOGIC ---


    // --- Start the application ---
    init();
});