import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("ugr_activa.db");

// Initialize DB and handle schema updates
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    total_km_walk REAL DEFAULT 0,
    total_km_bike REAL DEFAULT 0,
    credits_earned INTEGER DEFAULT 0,
    avatar TEXT
  );

  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    type TEXT,
    distance REAL,
    duration INTEGER,
    path TEXT,
    is_valid INTEGER DEFAULT 0,
    date DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS rewards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    km_required REAL,
    type TEXT
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

// Add missing columns if they don't exist (migration)
try {
  db.exec("ALTER TABLE users ADD COLUMN avatar TEXT");
} catch (e) {}
try {
  db.exec("ALTER TABLE activities ADD COLUMN path TEXT");
} catch (e) {}
try {
  db.exec("ALTER TABLE activities ADD COLUMN is_valid INTEGER DEFAULT 0");
} catch (e) {}

db.exec(`
  -- Insert mock users for ranking if table is empty
  INSERT OR IGNORE INTO users (id, name, total_km_walk, total_km_bike, avatar) VALUES 
  (1, 'Tú (Estudiante)', 0, 0, 'https://api.dicebear.com/7.x/avataaars/svg?seed=Felix'),
  (2, 'María García', 45.2, 120.5, 'https://api.dicebear.com/7.x/avataaars/svg?seed=Maria'),
  (3, 'Juan Pérez', 32.1, 210.8, 'https://api.dicebear.com/7.x/avataaars/svg?seed=Juan'),
  (4, 'Ana López', 12.5, 45.0, 'https://api.dicebear.com/7.x/avataaars/svg?seed=Ana'),
  (5, 'Carlos Ruiz', 8.2, 300.2, 'https://api.dicebear.com/7.x/avataaars/svg?seed=Carlos');
  
  -- Insert default rewards
  INSERT OR REPLACE INTO rewards (id, name, km_required, type) VALUES 
  (1, 'Descuento Cafetería (10%)', 5, 'cafeteria'),
  (2, 'Descuento Cafetería (25%)', 15, 'cafeteria'),
  (3, '0.5 Créditos ECTS', 500, 'credits'),
  (4, '1.0 Créditos ECTS', 1000, 'credits'),
  (5, 'Sorteo Exclusivo: Equipación Deportiva UGR', 100, 'raffle'),
  (6, 'Sorteo Exclusivo: Pack Nutrición Deportiva', 200, 'raffle'),
  (8, 'Sorteo: Bicicleta de Montaña', 400, 'raffle');

  -- Delete removed rewards to be clean
  DELETE FROM rewards WHERE id = 7; -- Viaje Activo


  -- Insert default settings
  INSERT OR IGNORE INTO settings (key, value) VALUES ('faculty_lat', '37.2082');
  INSERT OR IGNORE INTO settings (key, value) VALUES ('faculty_lng', '-3.6172');
  INSERT OR IGNORE INTO settings (key, value) VALUES ('faculty_address', 'Cam. de Alfacar, 21, Norte, 18071 Granada');
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get("/api/user", (req, res) => {
    const user = db.prepare("SELECT * FROM users WHERE id = 1").get();
    res.json(user);
  });

  app.get("/api/leaderboard", (req, res) => {
    const users = db.prepare("SELECT *, (total_km_walk + total_km_bike) as total_km FROM users ORDER BY total_km DESC").all();
    res.json(users);
  });

  app.get("/api/activities", (req, res) => {
    const activities = db.prepare("SELECT * FROM activities WHERE user_id = 1 ORDER BY date DESC").all();
    res.json(activities.map(a => ({ ...a, path: JSON.parse((a as any).path || '[]') })));
  });

  app.post("/api/activities", (req, res) => {
    const { type, distance, duration, path, is_valid } = req.body;
    
    const insert = db.prepare("INSERT INTO activities (user_id, type, distance, duration, path, is_valid) VALUES (?, ?, ?, ?, ?, ?)");
    insert.run(1, type, distance, duration, JSON.stringify(path), is_valid ? 1 : 0);

    // Update user totals only if valid
    if (is_valid) {
      if (type === 'walk') {
        db.prepare("UPDATE users SET total_km_walk = total_km_walk + ? WHERE id = 1").run(distance);
      } else {
        db.prepare("UPDATE users SET total_km_bike = total_km_bike + ? WHERE id = 1").run(distance);
      }
    }

    res.json({ success: true, is_valid });
  });

  app.get("/api/rewards", (req, res) => {
    const rewards = db.prepare("SELECT * FROM rewards").all();
    res.json(rewards);
  });

  app.get("/api/settings", (req, res) => {
    const settings = db.prepare("SELECT * FROM settings").all() as { key: string, value: string }[];
    const result = settings.reduce((acc, curr) => ({ ...acc, [curr.key]: curr.value }), {});
    res.json(result);
  });

  app.put("/api/settings", (req, res) => {
    const { faculty_lat, faculty_lng, faculty_address } = req.body;
    if (faculty_lat !== undefined) db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run("faculty_lat", faculty_lat.toString());
    if (faculty_lng !== undefined) db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run("faculty_lng", faculty_lng.toString());
    if (faculty_address !== undefined) db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run("faculty_address", faculty_address);
    res.json({ success: true });
  });

  app.put("/api/user", (req, res) => {
    const { name, avatar } = req.body;
    db.prepare("UPDATE users SET name = ?, avatar = ? WHERE id = 1").run(name, avatar);
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[SERVER] CAFyD Activo running on http://0.0.0.0:${PORT}`);
    console.log(`[SERVER] Environment: ${process.env.NODE_ENV || 'development'}`);
  });
}

console.log("[SERVER] Starting server initialization...");
startServer().catch(err => {
  console.error("[SERVER] Failed to start server:", err);
});
