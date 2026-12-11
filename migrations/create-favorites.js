// migrations/create-favorites.js
// Crea la tabella favorites per i preferiti del cliente
require('dotenv').config();
const pool = require('../database');

const run = async () => {
  try {
    console.log('▶ Creazione tabella favorites...');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS favorites (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(user_id, product_id)
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_favorites_user
      ON favorites(user_id)
    `);

    console.log('✅ Tabella favorites creata (o già esistente)');
    console.log('✅ Indice idx_favorites_user creato');
  } catch (err) {
    console.error('❌ Errore:', err.message);
  } finally {
    await pool.end();
  }
};

run();