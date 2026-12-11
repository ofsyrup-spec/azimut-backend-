const bcrypt = require('bcryptjs'); bcrypt.hash('admin123', 10).then(h => { console.log('--- COPIA QUESTO ---'); console.log(h); console.log('---------------------'); });
