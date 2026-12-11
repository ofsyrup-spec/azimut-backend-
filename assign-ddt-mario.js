const pool = require('./database');

(async () => {
  try {
    // Aggiorna DDT per il test
    const r = await pool.query(`
      UPDATE ddt SET
        recipient_name = 'Cliente Test Roma',
        recipient_address = 'Via del Corso 1, 00186 Roma (RM)',
        sender_name = 'Catalogo Ricambi Srl',
        sender_address = 'Via Roma 10, 00100 Roma (RM)',
        status = 'in_transito',
        assigned_courier_id = 12,
        courier = 'rossi',
        current_lat = 41.9028,
        current_lng = 12.4964,
        last_position_at = NOW(),
        delivery_started_at = NOW(),
        delivery_eta = NOW() + INTERVAL '1 hour'
      WHERE id = 1
      RETURNING id, ddt_number, recipient_name, status, assigned_courier_id, current_lat, current_lng
    `);

    console.log('=== DDT aggiornato ===');
    console.table(r.rows);

    // Verifica anche i dati di Mario
    const u = await pool.query(`
      SELECT id, username, name, role FROM users WHERE id = 12
    `);
    console.log('\n=== Utente corriere ===');
    console.table(u.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();