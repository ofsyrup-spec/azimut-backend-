const express = require('express');
const router = express.Router();
const pool = require('../database');

// 1. GET: Ottieni tutte le categorie con il conteggio degli articoli
router.get('/', async (req, res) => {
  try {
    const query = `
      SELECT 
        c.*, 
        (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.id) AS articles_count
      FROM categories c
      WHERE c.deleted_at IS NULL
      ORDER BY c.name ASC;
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error("ERRORE GET CATEGORIE:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// 2. POST: Crea una nuova categoria
router.post('/', async (req, res) => {
  try {
    const { name, parent_id, is_published } = req.body;
    const query = `
      INSERT INTO categories (name, parent_id, is_published) 
      VALUES ($1, $2, $3) 
      RETURNING *;
    `;
    const result = await pool.query(query, [name, parent_id || null, is_published !== false]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("ERRORE POST CATEGORIA:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// 3. PUT: Modifica una categoria (es. Metti in bozza / Pubblica)
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, parent_id, is_published } = req.body;

    const query = `
      UPDATE categories 
      SET name = $1, parent_id = $2, is_published = $3 
      WHERE id = $4 
      RETURNING *;
    `;
    const result = await pool.query(query, [name, parent_id || null, is_published, id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Categoria non trovata" });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error("ERRORE PUT CATEGORIA:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// 4. DELETE: Elimina una categoria spostando prima gli articoli
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // A. Troviamo o creiamo una categoria di default per spostare gli articoli
    let defaultCategoryQuery = await pool.query("SELECT id FROM categories WHERE name = 'Senza Categoria' LIMIT 1");
    let defaultCategoryId;

    if (defaultCategoryQuery.rows.length === 0) {
      // Se non esiste, la creiamo
      const newCat = await pool.query(
        "INSERT INTO categories (name, is_published) VALUES ('Senza Categoria', false) RETURNING id"
      );
      defaultCategoryId = newCat.rows[0].id;
    } else {
      defaultCategoryId = defaultCategoryQuery.rows[0].id;
    }

    // B. Spostiamo gli articoli nella categoria di default
    await pool.query('UPDATE products SET category_id = $1 WHERE category_id = $2', [defaultCategoryId, id]);

    // C. Spostiamo le eventuali sottocategorie nella categoria di default
    await pool.query('UPDATE categories SET parent_id = $1 WHERE parent_id = $2', [defaultCategoryId, id]);

    // D. Eliminiamo la categoria
    const result = await pool.query('DELETE FROM categories WHERE id = $1 RETURNING *', [id]);
    
    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Categoria non trovata" });
    }
    
    res.json({ message: 'Categoria eliminata con successo' });

  } catch (err) {
    console.error("ERRORE DELETE CATEGORIA:", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;