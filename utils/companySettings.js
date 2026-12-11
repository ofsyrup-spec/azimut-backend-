// utils/companySettings.js
const pool = require('../database');

/**
 * Recupera i dati aziendali dalla tabella settings.
 * Mappa le chiavi della pagina Impostazioni (ragione_sociale, partita_iva, ecc.)
 * alle chiavi usate dai PDF (company_name, company_vat, ecc.).
 */
async function getCompanySettings() {
  try {
    const result = await pool.query(`
      SELECT key, value FROM settings 
      WHERE key IN (
        'company_name', 'company_vat', 'company_address', 'company_email', 'company_phone', 'company_logo_url',
        'ragione_sociale', 'partita_iva', 'indirizzo', 'citta', 'cap', 'provincia', 'email', 'telefono'
      )
    `);
    const settings = {};
    result.rows.forEach((r) => { settings[r.key] = r.value; });

    // Mappa le chiavi della pagina Impostazioni a quelle del PDF
    return {
      company_name: settings.company_name || settings.ragione_sociale || 'La Tua Azienda',
      company_vat: settings.company_vat || settings.partita_iva || '',
      company_address: settings.company_address || settings.indirizzo || '',
      company_email: settings.company_email || settings.email || '',
      company_phone: settings.company_phone || settings.telefono || '',
      company_logo_url: settings.company_logo_url || null,
    };
  } catch (err) {
    console.error('Errore recupero impostazioni aziendali:', err.message);
    return {};
  }
}

module.exports = { getCompanySettings };