const pool = require('./database');

(async () => {
  try {
    const prod = await pool.query('SELECT id, name FROM products ORDER BY id DESC LIMIT 1');
    if (prod.rowCount === 0) {
      console.log('Nessun prodotto nel DB');
      process.exit(0);
    }

    const productId = prod.rows[0].id;
    console.log('Prodotto di test:', prod.rows[0]);

    // 1. Taglia
    const opt1 = await pool.query(`
      INSERT INTO product_options (product_id, name, display_order)
      VALUES ($1, 'Taglia', 1) RETURNING id
    `, [productId]);
    console.log('Opzione Taglia creata:', opt1.rows[0].id);

    for (const v of ['S', 'M', 'L']) {
      await pool.query(`
        INSERT INTO product_option_values (option_id, value)
        VALUES ($1, $2)
      `, [opt1.rows[0].id, v]);
    }
    console.log('Valori S, M, L creati');

    // 2. Colore
    const opt2 = await pool.query(`
      INSERT INTO product_options (product_id, name, display_order)
      VALUES ($1, 'Colore', 2) RETURNING id
    `, [productId]);
    console.log('Opzione Colore creata:', opt2.rows[0].id);

    for (const v of ['Nero', 'Grigio']) {
      await pool.query(`
        INSERT INTO product_option_values (option_id, value)
        VALUES ($1, $2)
      `, [opt2.rows[0].id, v]);
    }
    console.log('Valori Nero, Grigio creati');

    // 3. Genera combinazioni
    const allValues = await pool.query(`
      SELECT pov.id, pov.value, pov.option_id
      FROM product_option_values pov
      JOIN product_options po ON po.id = pov.option_id
      WHERE po.product_id = $1
      ORDER BY pov.option_id, pov.display_order
    `, [productId]);

    const taglie = allValues.rows.filter(v => v.option_id === opt1.rows[0].id);
    const colori = allValues.rows.filter(v => v.option_id === opt2.rows[0].id);

    let created = 0;
    for (const t of taglie) {
      for (const c of colori) {
        const label = `${t.value} / ${c.value}`;
        const sku = `${productId}-${t.value}-${c.value.toUpperCase()}`;

        const vRes = await pool.query(`
          INSERT INTO product_variants (product_id, sku, variant_label, price_net, price_gross)
          VALUES ($1, $2, $3, 25.00, 30.50) RETURNING id
        `, [productId, sku, label]);

        await pool.query(`
          INSERT INTO variant_option_values (variant_id, option_id, option_value_id)
          VALUES ($1, $2, $3), ($1, $4, $5)
        `, [vRes.rows[0].id, opt1.rows[0].id, t.id, opt2.rows[0].id, c.id]);

        await pool.query(`
          INSERT INTO inventory_by_variant (variant_id, quantity)
          VALUES ($1, 10)
        `, [vRes.rows[0].id]);

        created++;
      }
    }
    console.log(`${created} varianti create!`);

    const variants = await pool.query(`
      SELECT v.id, v.variant_label, v.sku, i.quantity
      FROM product_variants v
      LEFT JOIN inventory_by_variant i ON i.variant_id = v.id
      WHERE v.product_id = $1
      ORDER BY v.id
    `, [productId]);

    console.log('\nVarianti create:');
    console.table(variants.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    console.error('Detail:', e.detail);
    process.exit(1);
  }
})();