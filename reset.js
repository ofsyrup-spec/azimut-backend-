const bcrypt = require('bcryptjs');
const pool = require('./database');

bcrypt.hash('password', 10).then(hash => {
  pool.query('UPDATE users SET password_hash = $1 WHERE username = $2', [hash, 'prova66'])
    .then(() => {
      console.log('Password aggiornata con successo!');
      pool.end();
    })
    .catch(err => {
      console.error('Errore:', err);
      pool.end();
    });
});