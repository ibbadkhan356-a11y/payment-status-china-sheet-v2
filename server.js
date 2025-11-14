// Import required packages
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');

// Initialize the Express app
const app = express();
const port = 3000;

// --- Database Setup ---
const db = new sqlite3.Database('./database.db', (err) => {
    if (err) {
        console.error("Error opening database:", err.message);
    } else {
        console.log("Connected to the SQLite database.");
        db.serialize(() => {
            // 1. Create a new table to store our sheets
            const createSheetsTableSql = `
                CREATE TABLE IF NOT EXISTS sheets (
                    sheet_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sheet_name TEXT NOT NULL
                )
            `;
            db.run(createSheetsTableSql, (err) => {
                if (err) console.error("Error creating sheets table:", err.message);
                else console.log("Table 'sheets' is ready.");
            });

            // 2. Create the 'cells' table to store cell data
            const createCellsTableSql = `
                CREATE TABLE IF NOT EXISTS cells (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sheet_id INTEGER NOT NULL,
                    mainRowIndex INTEGER NOT NULL,
                    subRowIndex INTEGER NOT NULL,
                    colIndex INTEGER NOT NULL,
                    value TEXT,
                    FOREIGN KEY(sheet_id) REFERENCES sheets(sheet_id) ON DELETE CASCADE,
                    UNIQUE(sheet_id, mainRowIndex, subRowIndex, colIndex) 
                )
            `;
            db.run(createCellsTableSql, (err) => {
                if (err) console.error("Error creating cells table:", err.message);
                else console.log("Table 'cells' is ready.");
            });
        });
    }
});

// --- Middleware ---
app.use(bodyParser.json());
app.use(express.static('public'));

// --- API Endpoints ---

// GET /api/sheets: Fetches all sheets for the lobby.
app.get('/api/sheets', (req, res) => {
    const sql = "SELECT * FROM sheets ORDER BY sheet_name";
    db.all(sql, [], (err, rows) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        res.json(rows);
    });
});

// POST /api/sheets: Creates a new, empty sheet.
app.post('/api/sheets', (req, res) => {
    const { name } = req.body;
    if (!name || name.trim() === '') {
        return res.status(400).json({ error: "Sheet name is required." });
    }
    const sql = "INSERT INTO sheets (sheet_name) VALUES (?)";
    db.run(sql, [name], function (err) { 
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        res.json({ sheet_id: this.lastID, sheet_name: name });
    });
});

// GET /api/load/:sheetId: Fetches all cell data for a specific sheet.
app.get('/api/load/:sheetId', (req, res) => {
    const sheetId = req.params.sheetId;
    const sql = "SELECT * FROM cells WHERE sheet_id = ?";
    db.all(sql, [sheetId], (err, rows) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        res.json(rows);
    });
});

// POST /api/save/:sheetId: Saves an array of cell data.
app.post('/api/save/:sheetId', (req, res) => {
    const sheetId = req.params.sheetId;
    const cells = req.body;
    if (!Array.isArray(cells) || cells.length === 0) {
        return res.status(400).json({ error: "Invalid payload." });
    }

    const sql = `
        INSERT OR REPLACE INTO cells (sheet_id, mainRowIndex, subRowIndex, colIndex, value) 
        VALUES (?, ?, ?, ?, ?)
    `;

    db.serialize(() => {
        db.run("BEGIN TRANSACTION", (err) => {
            if (err) return res.status(500).json({ error: err.message });
        });

        const stmt = db.prepare(sql);
        let errors = [];

        cells.forEach(cell => {
            stmt.run([sheetId, cell.mainRowIndex, cell.subRowIndex, cell.colIndex, cell.value], (err) => {
                if (err) errors.push(err.message);
            });
        });

        stmt.finalize((err) => {
            if (err) errors.push(err.message);
            
            if (errors.length > 0) {
                db.run("ROLLBACK", () => {
                    if (!res.headersSent) res.status(500).json({ error: "Some cells failed to save.", details: errors });
                });
            } else {
                db.run("COMMIT", (commitErr) => {
                    if (commitErr) {
                         if (!res.headersSent) return res.status(500).json({ error: "Failed to commit changes." });
                    }
                     if (!res.headersSent) res.json({ success: true, count: cells.length });
                });
            }
        });
    });
});

// --- Start the Server ---
app.listen(port, () => {
    console.log(`Payment Status China server running at http://localhost:${port}`);
});