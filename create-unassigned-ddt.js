const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      INSERT INTO ddt (
        ddt_number, ddt_date, recipient_name, recipient_address,
        sender_name, sender_address, shipment_type, transport_reason,
        total_quantity, total_value, status
      ) VALUES (
        'DDT-NEW-' || EXTRACT(EPOCH FROM NOW())::bigint,
        CURRENT_DATE,
        'Autofficina Verdi',
        'Via Nazionale 100, 00184 Roma (RM)',
        'Catalogo Ricambi Srl',
        'Via Roma 10, 00100 Roma (RM)',
        'Vendita', 'Vendita', 2, 150.00,
        'emesso'
      )
      RETURNING id, ddt_number, recipient_name, status
    `);
    console.log('✅ DDT non assegnato creato:');
    console.table(r.rows);
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();