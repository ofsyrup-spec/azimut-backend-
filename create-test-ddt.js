const pool = require('./database');

(async () => {
  try {
    const year = new Date().getFullYear();
    const ddtNumber = `DDT-TEST-${Date.now()}`;

    const client = await pool.query('SELECT * FROM clients LIMIT 1');
    if (client.rowCount === 0) {
      console.log('❌ Nessun cliente nel DB');
      process.exit(0);
    }
    const c = client.rows[0];

    const result = await pool.query(`
      INSERT INTO ddt (
        ddt_number, ddt_date, client_id,
        sender_name, sender_address, sender_vat,
        recipient_name, recipient_address, recipient_vat,
        shipment_number, shipment_type,
        total_quantity, transport_reason, appearance, port,
        status
      ) VALUES ($1, CURRENT_DATE, $2,
        'Azienda Srl', 'Via delle Officine 12, 20100 Milano', 'IT12345678901',
        $3, $4, $5,
        2, 'completa',
        10, 'Vendita', 'Colli', 'Franco destino',
        'emesso')
      RETURNING id, ddt_number
    `, [
      ddtNumber, c.id,
      c.company_name, c.address, c.vat_number,
    ]);

    const ddtId = result.rows[0].id;

    // Aggiungi 2 righe
    const products = await pool.query('SELECT * FROM products LIMIT 2');
    for (const p of products.rows) {
      await pool.query(`
        INSERT INTO ddt_lines (
          ddt_id, product_id, product_code, product_name, quantity, unit
        ) VALUES ($1, $2, $3, $4, 5, 'pz')
      `, [ddtId, p.id, p.code, p.name]);
    }

    console.log('✅ DDT di test creato:');
    console.log('  ID:', ddtId);
    console.log('  Numero:', ddtNumber);

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();