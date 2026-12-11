// routes/clients.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const bcrypt = require('bcryptjs');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/clients - Lista clienti con filtri
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { search, province, agent_id } = req.query;
    
    let query = `
      SELECT 
        c.*, 
        u.username, 
        u.email AS user_email, 
        u.password_plain,
        r.name AS role_name, 
        r.color AS role_color,
        a.username AS agent_name
      FROM clients c
      LEFT JOIN users u ON u.id = c.user_id
      LEFT JOIN client_roles r ON r.id = c.role_id
      LEFT JOIN users a ON a.id = c.agent_id
      WHERE c.deleted_at IS NULL
    `;
    const params = [];

    // Mappa delle province italiane
    const provinceMap = {
      'agrigento': 'AG', 'alessandria': 'AL', 'ancona': 'AN', 'aosta': 'AO', 'arezzo': 'AR',
      'ascoli piceno': 'AP', 'asti': 'AT', 'avellino': 'AV', 'bari': 'BA', 'barletta andria trani': 'BT',
      'belluno': 'BL', 'benevento': 'BN', 'bergamo': 'BG', 'biella': 'BI', 'bologna': 'BO',
      'bolzano': 'BZ', 'brescia': 'BS', 'brindisi': 'BR', 'cagliari': 'CA', 'caltanissetta': 'CL',
      'campobasso': 'CB', 'caserta': 'CE', 'catania': 'CT', 'catanzaro': 'CZ', 'chieti': 'CH',
      'como': 'CO', 'cosenza': 'CS', 'cremona': 'CR', 'crotone': 'KR', 'cuneo': 'CN',
      'enna': 'EN', 'fermo': 'FM', 'ferrara': 'FE', 'firenze': 'FI', 'foggia': 'FG',
      'forli cesena': 'FC', 'frosinone': 'FR', 'genova': 'GE', 'gorizia': 'GO', 'grosseto': 'GR',
      'imperia': 'IM', 'isernia': 'IS', 'laquila': 'AQ', 'la spezia': 'SP', 'latina': 'LT',
      'lecce': 'LE', 'lecco': 'LC', 'livorno': 'LI', 'lodi': 'LO', 'lucca': 'LU',
      'macerata': 'MC', 'mantova': 'MN', 'massa carrara': 'MS', 'matera': 'MT', 'messina': 'ME',
      'milano': 'MI', 'modena': 'MO', 'monza brianza': 'MB', 'napoli': 'NA', 'novara': 'NO',
      'nuoro': 'NU', 'oristano': 'OR', 'padova': 'PD', 'palermo': 'PA', 'parma': 'PR',
      'pavia': 'PV', 'perugia': 'PG', 'pesaro urbino': 'PU', 'pescara': 'PE', 'piacenza': 'PC',
      'pisa': 'PI', 'pistoia': 'PT', 'pordenone': 'PN', 'potenza': 'PZ', 'prato': 'PO',
      'ragusa': 'RG', 'ravenna': 'RA', 'reggio calabria': 'RC', 'reggio emilia': 'RE', 'rieti': 'RI',
      'rimini': 'RN', 'roma': 'RM', 'rovigo': 'RO', 'salerno': 'SA', 'sassari': 'SS',
      'savona': 'SV', 'siena': 'SI', 'siracusa': 'SR', 'sondrio': 'SO', 'sud sardegna': 'SU',
      'taranto': 'TA', 'teramo': 'TE', 'terni': 'TR', 'torino': 'TO', 'trapani': 'TP',
      'trento': 'TN', 'treviso': 'TV', 'trieste': 'TS', 'udine': 'UD', 'varese': 'VA',
      'venezia': 'VE', 'verbania': 'VB', 'vercelli': 'VC', 'verona': 'VR', 'vibo valentia': 'VV',
      'vicenza': 'VI', 'viterbo': 'VT'
    };

    let searchProvince = province;
    if (province) {
      const lowerProvince = province.toLowerCase().trim();
      searchProvince = provinceMap[lowerProvince] || province;
    }

    if (search) {
      let searchProvinceFromSearch = search;
      const lowerSearch = search.toLowerCase().trim();
      if (provinceMap[lowerSearch]) {
        searchProvinceFromSearch = provinceMap[lowerSearch];
      }
      
      params.push(`%${search}%`);
      params.push(`%${searchProvinceFromSearch}%`);
      
      query += ` AND (
        c.company_name ILIKE $${params.length - 1} OR 
        c.alias ILIKE $${params.length - 1} OR
        c.vat_number ILIKE $${params.length - 1} OR 
        c.city ILIKE $${params.length - 1} OR 
        c.postal_code ILIKE $${params.length - 1} OR
        c.province ILIKE $${params.length} OR
        r.name ILIKE $${params.length - 1}
      )`;
    }
    if (province) {
      params.push(searchProvince);
      query += ` AND c.province ILIKE $${params.length}`;
    }
    if (agent_id) {
      params.push(agent_id);
      query += ` AND c.agent_id = $${params.length}`;
    }

    query += ` ORDER BY c.company_name ASC`;
    const result = await pool.query(query, params);
    res.json({ success: true, clients: result.rows });
  } catch (error) {
    console.error("ERRORE GET CLIENTI:", error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/clients/agents - Lista agenti per il filtro
router.get('/agents', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query("SELECT id, username FROM users WHERE role = 'agente' AND is_active = TRUE");
    res.json({ success: true, agents: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/clients/:id - Dettaglio singolo cliente
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT c.*, u.username, u.email AS user_email, u.password_plain, a.username AS agent_name
      FROM clients c
      LEFT JOIN users u ON u.id = c.user_id
      LEFT JOIN users a ON a.id = c.agent_id
      WHERE c.id = $1 AND c.deleted_at IS NULL
    `, [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Cliente non trovato' });
    }
    res.json({ success: true, client: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/clients - Crea nuovo cliente
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    
    const {
      company_name, alias, vat_number, email, phone, address, city, postal_code, province,
      role_id, default_discount, username, password, agent_id
    } = req.body;

    if (!company_name) {
      return res.status(400).json({ success: false, message: 'La ragione sociale è obbligatoria' });
    }

    let userId = null;

    if (username && username.trim() !== '') {
      if (email && email.trim() !== '') {
        const existingEmail = await dbClient.query('SELECT id FROM users WHERE email = $1', [email]);
        if (existingEmail.rowCount > 0) {
          await dbClient.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'Questa email è già registrata.' });
        }
      }

      const existingUsername = await dbClient.query('SELECT id FROM users WHERE username = $1', [username]);
      if (existingUsername.rowCount > 0) {
        await dbClient.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Questo username è già in uso.' });
      }

      const finalPassword = (password && password.trim() !== '') ? password : Math.floor(10000 + Math.random() * 90000).toString();
      const hashedPassword = await bcrypt.hash(finalPassword, 10);

      // AGGIUNTO password_plain
      const userRes = await dbClient.query(`
        INSERT INTO users (username, email, password_hash, password_plain, role, is_active)
        VALUES ($1, $2, $3, $4, 'cliente', TRUE)
        RETURNING id
      `, [username, (email && email.trim() !== '') ? email : null, hashedPassword, finalPassword]);

      userId = userRes.rows[0].id;
    }

    const clientRes = await dbClient.query(`
      INSERT INTO clients (
        company_name, alias, vat_number, email, phone, address, city, postal_code, province,
        role_id, default_discount, user_id, agent_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING id
    `, [
      company_name, alias || null, vat_number || null, (email && email.trim() !== '') ? email : null, phone || null, address || null,
      city || null, postal_code || null, province || null,
      role_id || null, default_discount || 0, userId, agent_id || null
    ]);

    await dbClient.query('COMMIT');
    res.status(201).json({ success: true, client: { id: clientRes.rows[0].id } });

  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error("ERRORE POST CLIENTE:", error.message);
    
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Email o username già esistente nel sistema.' });
    }
    res.status(500).json({ success: false, message: 'Errore durante il salvataggio: ' + error.message });
  } finally {
    dbClient.release();
  }
});

// PUT /api/clients/:id - Modifica cliente
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { id } = req.params;
    const {
      company_name, alias, vat_number, email, phone, address, city, postal_code, province,
      role_id, default_discount, username, password, agent_id
    } = req.body;

    const currentClient = await dbClient.query('SELECT user_id FROM clients WHERE id = $1', [id]);
    if (currentClient.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Cliente non trovato' });
    }
    let userId = currentClient.rows[0].user_id;

    if (!userId && username && username.trim() !== '') {
      if (email && email.trim() !== '') {
        const existingEmail = await dbClient.query('SELECT id FROM users WHERE email = $1', [email]);
        if (existingEmail.rowCount > 0) {
          await dbClient.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'Questa email è già registrata.' });
        }
      }
      
      const existingUsername = await dbClient.query('SELECT id FROM users WHERE username = $1', [username]);
      if (existingUsername.rowCount > 0) {
        await dbClient.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Questo username è già in uso.' });
      }

      const finalPassword = (password && password.trim() !== '') ? password : Math.floor(10000 + Math.random() * 90000).toString();
      const hashedPassword = await bcrypt.hash(finalPassword, 10);

      // AGGIUNTO password_plain
      const userRes = await dbClient.query(`
        INSERT INTO users (username, email, password_hash, password_plain, role, is_active)
        VALUES ($1, $2, $3, $4, 'cliente', TRUE) RETURNING id
      `, [username, (email && email.trim() !== '') ? email : null, hashedPassword, finalPassword]);
      
      userId = userRes.rows[0].id;
      await dbClient.query('UPDATE clients SET user_id = $1 WHERE id = $2', [userId, id]);
    } 
    else if (userId) {
      if (email && email.trim() !== '') {
        const existingEmail = await dbClient.query('SELECT id FROM users WHERE email = $1 AND id != $2', [email, userId]);
        if (existingEmail.rowCount > 0) {
          await dbClient.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'Questa email è già usata da un altro utente.' });
        }
      }

      if (username && username.trim() !== '') {
        const existingUsername = await dbClient.query('SELECT id FROM users WHERE username = $1 AND id != $2', [username, userId]);
        if (existingUsername.rowCount > 0) {
          await dbClient.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'Questo username è già in uso.' });
        }
      }

      let updateUserQuery = 'UPDATE users SET email = $1';
      const userParams = [(email && email.trim() !== '') ? email : null];
      
      if (username && username.trim() !== '') {
        updateUserQuery += ', username = $2';
        userParams.push(username);
      }
      
      if (password && password.trim() !== '') {
        const hashedPassword = await bcrypt.hash(password, 10);
        // AGGIUNTO password_plain
        updateUserQuery += `, password_hash = $${userParams.length + 1}, password_plain = $${userParams.length + 2}`;
        userParams.push(hashedPassword, password);
      }
      
      updateUserQuery += ` WHERE id = $${userParams.length + 1}`;
      userParams.push(userId);
      
      await dbClient.query(updateUserQuery, userParams);
    }

    await dbClient.query(`
      UPDATE clients SET
        company_name = $1, alias = $2, vat_number = $3, email = $4, phone = $5, address = $6,
        city = $7, postal_code = $8, province = $9, role_id = $10, default_discount = $11,
        agent_id = $12, updated_at = NOW()
      WHERE id = $13
    `, [
      company_name, alias || null, vat_number || null, (email && email.trim() !== '') ? email : null, phone || null, address || null,
      city || null, postal_code || null, province || null, role_id || null, default_discount || 0, agent_id || null, id
    ]);

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Cliente aggiornato' });

  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error("ERRORE PUT CLIENTE:", error.message);
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Email o username già esistente.' });
    }
    res.status(500).json({ success: false, message: 'Errore durante il salvataggio: ' + error.message });
  } finally {
    dbClient.release();
  }
});

// DELETE /api/clients/:id - Soft delete cliente (e libera lo username)
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { id } = req.params;

    const clientRes = await dbClient.query('SELECT user_id FROM clients WHERE id = $1', [id]);
    if (clientRes.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Cliente non trovato' });
    }

    const userId = clientRes.rows[0].user_id;

    await dbClient.query('UPDATE clients SET deleted_at = NOW() WHERE id = $1', [id]);

    if (userId) {
      await dbClient.query(`
        UPDATE users 
        SET is_active = FALSE, username = CONCAT('cancellato_', id) 
        WHERE id = $1
      `, [userId]);
    }

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Cliente spostato nel cestino e credenziali liberate.' });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error("ERRORE DELETE CLIENTE:", error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

module.exports = router;