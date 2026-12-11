const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      INSERT INTO ddt (
        ddt_number, ddt_date, recipient_name, recipient_address,
        sender_name, sender_address, shipment_type, transport_reason,
        total_quantity, total_value, status, assigned_courier_id, courier
      ) VALUES (
        'DDT-TEST-' || EXTRACT(EPOCH FROM NOW())::bigint,
        CURRENT_DATE,
        'Officina Bianchi',
        'Via del Corso 50, 00186 Roma (RM)',
        'Catalogo Ricambi Srl',
        'Via Roma 10, 00100 Roma (RM)',
        'Vendita', 'Vendita', 3, 250.00,
        'in_transito', 12, 'rossi'
      )
      RETURNING id, ddt_number, recipient_name, recipient_address, status, assigned_courier_id
    `);
    console.log('✅ Nuovo DDT creato:');
    console.table(r.rows);
    console.log(`\nApri l\'app corriere su: http://localhost:5173/corriere`);
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();