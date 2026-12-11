// database.js
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  // Usiamo la stringa di connessione completa che abbiamo messo nel file .env
  connectionString: process.env.DATABASE_URL,
  // Questa riga è FONDAMENTALE per far connettere Neon in modo sicuro
  ssl: {
    rejectUnauthorized: false
  },
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 30000,
});

// RIMOSSO IL LOG "Database connesso" PER EVITARE SPAM
pool.on('error', (err) => {
  console.error('❌ Errore database:', err.message);
});

module.exports = pool;