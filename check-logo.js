const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(
      "SELECT key, value FROM settings WHERE key = 'company_logo_url'"
    );
    console.log('=== company_logo_url in settings ===');
    console.log(r.rows);

    // Verifica anche se il file esiste
    const fs = require('fs');
    const dir = 'C:/uploads/logos';
    if (fs.existsSync(dir)) {
      console.log('\n=== File in C:/uploads/logos ===');
      fs.readdirSync(dir).forEach(f => {
        const stat = fs.statSync(`${dir}/${f}`);
        console.log(` - ${f} (${stat.size} bytes)`);
      });
    } else {
      console.log('\nCartella C:/uploads/logos NON esiste');
    }

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();