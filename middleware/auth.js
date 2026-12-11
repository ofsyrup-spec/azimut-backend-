// middleware/auth.js
const jwt = require('jsonwebtoken');

function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      success: false,
      message: 'Accesso negato. Devi essere loggato.'
    });
  }

  const token = authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Token non valido'
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Token scaduto o non valido'
    });
  }
}

function isAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Non autenticato' });
  }

  if (req.user.role !== 'admin' && req.user.role !== 'operatore') {
    return res.status(403).json({
      success: false,
      message: 'Accesso negato'
    });
  }

  next();
}

module.exports = { authenticate, isAdmin };
