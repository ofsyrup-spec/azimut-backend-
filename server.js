// server.js
require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const fs = require('fs'); // <-- AGGIUNTO PER RENDER
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const pool = require('./database');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;

// ============================================================
// SOCKET.IO CONFIGURATION
// ============================================================
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

app.set('io', io);

// Middleware di autenticazione per Socket.IO
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error('Authentication error'));
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    socket.user = decoded;
    next();
  } catch (err) {
    next(new Error('Authentication error'));
  }
});

io.on('connection', (socket) => {
  console.log(`🔌 Utente connesso al socket: ${socket.user.id} (${socket.user.role})`);
 
  if (socket.user.role === 'corriere') {
    socket.join('couriers');
  } else if (socket.user.role === 'admin') {
    socket.join('admins');
  }

  socket.on('tracking:join', (data) => {
    if (data.ddtId) {
      socket.join(`ddt_${data.ddtId}`);
      console.log(`👁️ Admin ${socket.user.id} osserva DDT ${data.ddtId}`);
    }
  });

  socket.on('courier:position', async (data) => {
    const { ddtId, lat, lng, accuracy, speed, heading } = data;
    try {
      await pool.query(`
        INSERT INTO delivery_tracking (ddt_id, lat, lng, accuracy, speed, heading, recorded_at)
        VALUES ($1, $2, $3, $4, $5, $6, NOW())
      `, [ddtId, lat, lng, accuracy || null, speed || null, heading || null]);

      await pool.query(`
        UPDATE ddt SET
          current_lat = $1, current_lng = $2, last_position_at = NOW()
        WHERE id = $3
      `, [lat, lng, ddtId]);

      const payload = {
        ddtId, lat, lng, recorded_at: new Date().toISOString()
      };
     
      io.to('admins').emit('tracking:position:admin', payload);
      io.to(`ddt_${ddtId}`).emit('tracking:position', payload);
     
    } catch (err) {
      console.error('Errore salvataggio posizione:', err.message);
    }
  });

  socket.on('courier:event', async (data) => {
    const { ddtId, eventType, note } = data;
    try {
      await pool.query(`
        INSERT INTO delivery_events (ddt_id, event_type, note, courier_id, created_at)
        VALUES ($1, $2, $3, $4, NOW())
      `, [ddtId, eventType, note || null, socket.user.id]);

      if (eventType === 'consegnato' || eventType === 'fallito') {
        await pool.query(`UPDATE ddt SET status = $1 WHERE id = $2`, [eventType, ddtId]);
      }

      const payload = {
        ddtId, eventType, note, courier_name: socket.user.name,
        created_at: new Date().toISOString()
      };
     
      io.to('admins').emit('tracking:event', payload);
      io.to(`ddt_${ddtId}`).emit('tracking:event', payload);
     
    } catch (err) {
      console.error('Errore salvataggio evento:', err.message);
    }
  });

  socket.on('disconnect', () => {
    console.log(`🔌 Utente disconnesso: ${socket.user.id}`);
  });
});

io.emitToAdmins = (event, data) => {
  io.to('admins').emit(event, data);
};

// ============================================================
// SICUREZZA E MIDDLEWARE
// ============================================================
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  message: { success: false, message: 'Troppe richieste, riprova più tardi.' },
});
app.use('/api/', limiter);

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Le immagini vanno fuori dal prefisso /api!
app.use('/uploads', express.static(path.join('C:/uploads'))); 

// Favicon: risponde vuoto (204) per evitare errori nella console del browser
app.get('/favicon.ico', (req, res) => res.status(204).end());

// ============================================================
// ROTTE API
// ============================================================
app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/clients', require('./routes/clients'));
app.use('/api/suppliers', require('./routes/suppliers'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/purchase-invoices', require('./routes/purchaseInvoices'));
app.use('/api/ddt', require('./routes/ddt'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/supplier-orders', require('./routes/supplierOrders'));
app.use('/api/supplier-returns', require('./routes/supplierReturns'));
app.use('/api/quotes', require('./routes/quotes'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/inventories', require('./routes/inventories'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/slides', require('./routes/slides'));
app.use('/api/fabrics', require('./routes/fabrics'));
app.use('/api/product-variants', require('./routes/productVariants'));
app.use('/api/client', require('./routes/clientPortal'));
app.use('/api/client-filters', require('./routes/clientFilters'));
app.use('/api/agent', require('./routes/agent'));
app.use('/api/product-images', require('./routes/productImages'));
app.use('/api/goldok', require('./routes/goldok'));

app.use('/api/campaigns', require('./routes/campaigns'));
app.use('/api/whatsapp', require('./routes/whatsapp'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/users', require('./routes/users'));
app.use('/api/stats', require('./routes/stats'));
app.use('/api/trash', require('./routes/trash'));
app.use('/api/company', require('./routes/company'));
app.use('/api/price-history', require('./routes/priceHistory'));
app.use('/api/fatture-cloud', require('./routes/fattureCloud'));

app.use('/api/counter-sales', require('./routes/counterSales'));
app.use('/api/credit-notes', require('./routes/creditNotes'));
app.use('/api/ocr', require('./routes/ocr'));
app.use('/api/tracking', require('./routes/deliveryTracking'));

// ============================================================
// GESTIONE ERRORI GLOBALE
// ============================================================
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, error: err.message });
});

// ============================================================
// SERVE IL FRONTEND (REACT) IN PRODUZIONE
// ============================================================
// Questo blocco serve per quando andrai su Render: 
// se l'utente chiede una pagina (es. /admin), gli restituiamo index.html
const frontendBuildPath = path.join(__dirname, '../catalogo-frontend/dist');
if (fs.existsSync(frontendBuildPath)) {
  app.use(express.static(frontendBuildPath));
  // Usiamo una Regular Expression invece di '*' per evitare l'errore di Express 5
  app.get(/.*/, (req, res) => {
    res.sendFile(path.join(frontendBuildPath, 'index.html'));
  });
}

// ============================================================
// AVVIO SERVER
// ============================================================
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server in ascolto sulla porta ${PORT}`);
  console.log(`📁 Uploads: C:/uploads`);
  console.log(`📍 Tracking WebSocket attivo`);
});