// routes/productVariants.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/product-variants/:productId - Ottieni opzioni e varianti del prodotto
router.get('/:productId', authenticate, isAdmin, async (req, res) => {
  try {
    const { productId } = req.params;

    const optionsRes = await pool.query(`
      SELECT 
        po.id, 
        po.name, 
        po.display_order,
        COALESCE(
          json_agg(
            json_build_object(
              'id', pov.id,
              'value', pov.value,
              'hex_color', pov.hex_color,
              'fabric_id', pov.fabric_id
            ) ORDER BY pov.id
          ) FILTER (WHERE pov.id IS NOT NULL),
          '[]'::json
        ) AS values
      FROM product_options po
      LEFT JOIN product_option_values pov ON pov.option_id = po.id
      WHERE po.product_id = $1
      GROUP BY po.id
      ORDER BY po.display_order, po.id
    `, [productId]);

    const variantsRes = await pool.query(`
      SELECT 
        pv.id, 
        pv.sku, 
        pv.variant_label, 
        pv.price_net, 
        pv.price_gross, 
        pv.supplier_price,
        pv.discount_percent, 
        pv.image_url, 
        pv.is_active,
        COALESCE(iv.quantity, 0) AS stock
      FROM product_variants pv
      LEFT JOIN inventory_by_variant iv ON iv.variant_id = pv.id
      WHERE pv.product_id = $1 AND pv.is_active = TRUE
      ORDER BY pv.id
    `, [productId]);

    res.json({ 
      success: true, 
      options: optionsRes.rows, 
      variants: variantsRes.rows 
    });
  } catch (error) {
    console.error('[GET /product-variants/:productId]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/product-variants/:productId/options - Crea opzione
router.post('/:productId/options', authenticate, isAdmin, async (req, res) => {
  try {
    const { productId } = req.params;
    const { name, display_order } = req.body;

    if (!name) return res.status(400).json({ success: false, error: 'Nome opzione obbligatorio' });

    const result = await pool.query(`
      INSERT INTO product_options (product_id, name, display_order)
      VALUES ($1, $2, $3) RETURNING *
    `, [productId, name, display_order || 0]);

    res.status(201).json({ success: true, option: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/product-variants/options/:id - Modifica opzione
router.put('/options/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, display_order } = req.body;
    await pool.query('UPDATE product_options SET name = $1, display_order = $2 WHERE id = $3', [name, display_order, id]);
    res.json({ success: true, message: 'Opzione aggiornata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/product-variants/options/:id - Elimina opzione
router.delete('/options/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM product_options WHERE id = $1', [id]);
    res.json({ success: true, message: 'Opzione eliminata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/product-variants/options/:optionId/values - Aggiungi valore (con tessuto)
router.post('/options/:optionId/values', authenticate, isAdmin, async (req, res) => {
  try {
    const { optionId } = req.params;
    const { value, hex_color, fabric_id } = req.body;

    if (!value) return res.status(400).json({ success: false, error: 'Valore obbligatorio' });

    // ✅ Salva il fabric_id (se presente) nella tabella product_option_values
    const result = await pool.query(`
      INSERT INTO product_option_values (option_id, value, hex_color, fabric_id)
      VALUES ($1, $2, $3, $4) RETURNING *
    `, [optionId, value, hex_color || '#000000', fabric_id || null]);

    res.status(201).json({ success: true, value: result.rows[0] });
  } catch (error) {
    console.error("ERRORE POST VALORE:", error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/product-variants/values/:id - Modifica un valore esistente
router.put('/values/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { value, hex_color, fabric_id } = req.body;

    if (!value) {
      return res.status(400).json({ success: false, error: 'Il valore è obbligatorio' });
    }

    const result = await pool.query(`
      UPDATE product_option_values 
      SET value = $1, hex_color = $2, fabric_id = $3
      WHERE id = $4
      RETURNING *
    `, [value, hex_color || '#000000', fabric_id || null, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Valore non trovato' });
    }

    res.json({ success: true, value: result.rows[0] });
  } catch (error) {
    console.error('[PUT /product-variants/values/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/product-variants/values/:id - Elimina valore
router.delete('/values/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM product_option_values WHERE id = $1', [id]);
    res.json({ success: true, message: 'Valore eliminato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/product-variants/:productId/generate - Genera varianti
router.post('/:productId/generate', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { productId } = req.params;
    const {
      default_price_net,
      default_price_gross,
      default_supplier_price,
      default_stock,
      default_min_stock,
      default_max_stock,
    } = req.body;

    // 1. Recupera tutte le opzioni e i loro valori
    const optionsRes = await client.query(`
      SELECT po.id AS option_id, po.name AS option_name, pov.id AS value_id, pov.value AS value_name
      FROM product_options po
      JOIN product_option_values pov ON pov.option_id = po.id
      WHERE po.product_id = $1
      ORDER BY po.display_order, po.id, pov.id
    `, [productId]);

    if (optionsRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'Nessuna opzione o valore definito.' });
    }

    // 2. Raggruppa i valori per opzione
    const optionsMap = {};
    optionsRes.rows.forEach(row => {
      if (!optionsMap[row.option_id]) {
        optionsMap[row.option_id] = { name: row.option_name, values: [] };
      }
      optionsMap[row.option_id].values.push({ id: row.value_id, name: row.value_name });
    });

    // 3. Genera tutte le combinazioni (prodotto cartesiano)
    const optionIds = Object.keys(optionsMap);
    const combinations = [];

    const generateCombos = (index, currentCombo) => {
      if (index === optionIds.length) {
        combinations.push([...currentCombo]);
        return;
      }
      const option = optionsMap[optionIds[index]];
      option.values.forEach(val => {
        currentCombo.push({ optionId: optionIds[index], valueId: val.id, valueName: val.name });
        generateCombos(index + 1, currentCombo);
        currentCombo.pop();
      });
    };
    generateCombos(0, []);

    // 4. Elimina le varianti esistenti per questo prodotto
    await client.query('DELETE FROM product_variants WHERE product_id = $1', [productId]);

    // 5. Inserisci le nuove varianti
    let generatedCount = 0;
    for (const combo of combinations) {
      const variantLabel = combo.map(c => c.valueName).join(' / ');
      const variantRes = await client.query(`
        INSERT INTO product_variants (
          product_id, variant_label, price_net, price_gross, supplier_price, is_active
        ) VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id
      `, [
        productId, variantLabel,
        default_price_net || 0, default_price_gross || 0, default_supplier_price || 0
      ]);

      const variantId = variantRes.rows[0].id;

      // Inserisci i collegamenti opzione-valore
      for (const item of combo) {
        await client.query(`
          INSERT INTO variant_option_values (variant_id, option_id, option_value_id)
          VALUES ($1, $2, $3)
        `, [variantId, item.optionId, item.valueId]);
      }

      // Inserisci la giacenza
      await client.query(`
        INSERT INTO inventory_by_variant (variant_id, quantity, min_stock, max_stock)
        VALUES ($1, $2, $3, $4)
      `, [variantId, default_stock || 0, default_min_stock || 0, default_max_stock || 100]);

      generatedCount++;
    }

    await client.query('COMMIT');
    res.json({ success: true, message: `${generatedCount} varianti generate con successo.` });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[POST /product-variants/generate]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// PUT /api/product-variants/variants/:id - Modifica variante
router.put('/variants/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { sku, variant_label, price_net, price_gross, discount_percent, image_url } = req.body;

    await pool.query(`
      UPDATE product_variants SET
        sku = $1, variant_label = $2, price_net = $3, price_gross = $4,
        discount_percent = $5, image_url = $6, updated_at = NOW()
      WHERE id = $7
    `, [sku, variant_label, price_net, price_gross, discount_percent, image_url, id]);

    res.json({ success: true, message: 'Variante aggiornata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/product-variants/variants/:id/stock - Modifica giacenza
router.put('/variants/:id/stock', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { quantity } = req.body;

    await pool.query(`
      UPDATE inventory_by_variant SET quantity = $1, updated_at = NOW() WHERE variant_id = $2
    `, [quantity, id]);

    res.json({ success: true, message: 'Giacenza aggiornata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/product-variants/variants/:id - Elimina variante
router.delete('/variants/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM product_variants WHERE id = $1', [id]);
    res.json({ success: true, message: 'Variante eliminata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;