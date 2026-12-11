// socket/tracking.js
// Gestore WebSocket per tracking consegne in tempo reale

const pool = require('../database');

// Mappa: userId → Set di socketId (per notifiche dirette)
const userSockets = new Map();

// Mappa: ddtId → Set di socketId (stanze tracking)
const trackingRooms = new Map();

const setupTracking = (io) => {
  // Middleware autenticazione JWT
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token) {
        return next(new Error('Token mancante'));
      }

      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');

      // Recupera utente
      const userRes = await pool.query(
        'SELECT id, username, name, role FROM users WHERE id = $1::int',
        [parseInt(decoded.id || decoded.userId, 10)]
      );

      if (userRes.rows.length === 0) {
        return next(new Error('Utente non trovato'));
      }

      socket.user = userRes.rows[0];
      next();
    } catch (err) {
      console.error('[Socket auth]', err.message);
      next(new Error('Autenticazione fallita'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    console.log(`🔌 Socket connesso: ${user.name} (${user.role}) [${socket.id}]`);

    // Registra socket per utente
    if (!userSockets.has(user.id)) {
      userSockets.set(user.id, new Set());
    }
    userSockets.get(user.id).add(socket.id);

    // ============================================================
    // EVENTO: corriere vuole entrare nella stanza tracking di un DDT
    // ============================================================
    socket.on('tracking:join', async ({ ddtId }) => {
      try {
        const ddtIdInt = parseInt(ddtId, 10);
        if (isNaN(ddtIdInt)) {
          return socket.emit('tracking:error', { message: 'ddtId non valido' });
        }

        // Verifica che il corriere sia assegnato a questo DDT (o sia admin)
        if (user.role === 'corriere') {
          const check = await pool.query(
            'SELECT id FROM ddt WHERE id = $1::int AND assigned_courier_id = $2::int',
            [ddtIdInt, parseInt(user.id, 10)]
          );
          if (check.rows.length === 0) {
            return socket.emit('tracking:error', { message: 'DDT non assegnato a te' });
          }
        } else if (user.role !== 'admin' && user.role !== 'operatore') {
          return socket.emit('tracking:error', { message: 'Permesso negato' });
        }

        const roomName = `ddt:${ddtIdInt}`;
        socket.join(roomName);

        if (!trackingRooms.has(ddtIdInt)) {
          trackingRooms.set(ddtIdInt, new Set());
        }
        trackingRooms.get(ddtIdInt).add(socket.id);

        // Invia ultima posizione nota
        const last = await pool.query(`
          SELECT lat, lng, accuracy, speed, heading, recorded_at
          FROM delivery_tracking
          WHERE ddt_id = $1::int
          ORDER BY recorded_at DESC
          LIMIT 1
        `, [ddtIdInt]);

        if (last.rows.length > 0) {
          socket.emit('tracking:position', { ddtId: ddtIdInt, ...last.rows[0] });
        }

        socket.emit('tracking:joined', { ddtId: ddtIdInt });
        console.log(`   👁️  ${user.name} → stanza ddt:${ddtIdInt}`);
      } catch (err) {
        console.error('[tracking:join]', err.message);
        socket.emit('tracking:error', { message: err.message });
      }
    });

    // ============================================================
    // EVENTO: corriere invia posizione GPS
    // ============================================================
    socket.on('tracking:update', async (data) => {
      try {
        const { ddtId, lat, lng, accuracy, speed, heading } = data;

        if (!ddtId || lat == null || lng == null) {
          return socket.emit('tracking:error', { message: 'Dati posizione incompleti' });
        }

        const ddtIdInt = parseInt(ddtId, 10);
        const courierIdInt = parseInt(user.id, 10);
        const latNum = parseFloat(lat);
        const lngNum = parseFloat(lng);
        const accuracyNum = accuracy != null ? parseFloat(accuracy) : null;
        const speedNum = speed != null ? parseFloat(speed) : null;
        const headingNum = heading != null ? parseFloat(heading) : null;

        if (isNaN(ddtIdInt) || isNaN(latNum) || isNaN(lngNum)) {
          return socket.emit('tracking:error', { message: 'Dati numerici non validi' });
        }

        // Verifica ruolo
        if (user.role !== 'corriere' && user.role !== 'admin') {
          return socket.emit('tracking:error', { message: 'Solo i corrieri possono inviare posizioni' });
        }

        // Se corriere, verifica assegnazione
        if (user.role === 'corriere') {
          const check = await pool.query(
            'SELECT id FROM ddt WHERE id = $1::int AND assigned_courier_id = $2::int',
            [ddtIdInt, courierIdInt]
          );
          if (check.rows.length === 0) {
            return socket.emit('tracking:error', { message: 'DDT non assegnato a te' });
          }
        }

        // Salva posizione nello storico
        await pool.query(`
          INSERT INTO delivery_tracking
            (ddt_id, courier_id, lat, lng, accuracy, speed, heading)
          VALUES ($1::int, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7::numeric)
        `, [ddtIdInt, courierIdInt, latNum, lngNum, accuracyNum, speedNum, headingNum]);

        // Aggiorna ultima posizione in ddt
        await pool.query(`
          UPDATE ddt SET
            current_lat = $1::numeric,
            current_lng = $2::numeric,
            last_position_at = NOW()
          WHERE id = $3::int
        `, [latNum, lngNum, ddtIdInt]);

        // Broadcast a tutti nella stanza (admin + corriere stesso)
        const payload = {
          ddtId: ddtIdInt,
          courierId: courierIdInt,
          courierName: user.name,
          lat: latNum,
          lng: lngNum,
          accuracy: accuracyNum,
          speed: speedNum,
          heading: headingNum,
          recorded_at: new Date().toISOString(),
        };

        io.to(`ddt:${ddtIdInt}`).emit('tracking:position', payload);

        // Anche a tutti gli admin collegati (anche se non nella stanza)
        for (const [userId, socketIds] of userSockets.entries()) {
          for (const sid of socketIds) {
            const s = io.sockets.sockets.get(sid);
            if (s && s.user?.role === 'admin') {
              s.emit('tracking:position:admin', payload);
            }
          }
        }
      } catch (err) {
        console.error('[tracking:update]', err.message);
        socket.emit('tracking:error', { message: err.message });
      }
    });

    // ============================================================
    // EVENTO: cambio stato consegna (partenza, in transito, consegnato)
    // ============================================================
    socket.on('tracking:event', async (data) => {
      try {
        const { ddtId, eventType, note, lat, lng } = data;

        if (!ddtId || !eventType) {
          return socket.emit('tracking:error', { message: 'ddtId e eventType obbligatori' });
        }

        const ddtIdInt = parseInt(ddtId, 10);
        const courierIdInt = parseInt(user.id, 10);
        const latNum = lat != null ? parseFloat(lat) : null;
        const lngNum = lng != null ? parseFloat(lng) : null;

        if (isNaN(ddtIdInt)) {
          return socket.emit('tracking:error', { message: 'ddtId non valido' });
        }

        if (user.role !== 'corriere' && user.role !== 'admin' && user.role !== 'operatore') {
          return socket.emit('tracking:error', { message: 'Permesso negato' });
        }

        // Salva evento
        await pool.query(`
          INSERT INTO delivery_events
            (ddt_id, courier_id, event_type, lat, lng, note)
          VALUES ($1::int, $2::int, $3::varchar, $4::numeric, $5::numeric, $6::text)
        `, [ddtIdInt, courierIdInt, String(eventType), latNum, lngNum, note || null]);

        // Aggiorna stato DDT
        const statusMap = {
          partenza: 'in_transito',
          in_transito: 'in_transito',
          in_consegna: 'in_consegna',
          consegnato: 'consegnato',
          fallito: 'fallito',
        };
        const newStatus = statusMap[eventType];
        if (newStatus) {
          await pool.query(`
            UPDATE ddt SET
              status = $1::varchar,
              delivery_started_at = CASE
                WHEN $1::varchar = 'in_transito' AND delivery_started_at IS NULL THEN NOW()
                ELSE delivery_started_at
              END,
              delivery_completed_at = CASE
                WHEN $1::varchar = 'consegnato' THEN NOW()
                ELSE delivery_completed_at
              END
            WHERE id = $2::int
          `, [newStatus, ddtIdInt]);
        }

        // Broadcast evento
        const payload = {
          ddtId: ddtIdInt,
          eventType,
          note: note || null,
          lat: latNum,
          lng: lngNum,
          courierName: user.name,
          created_at: new Date().toISOString(),
        };

        io.to(`ddt:${ddtIdInt}`).emit('tracking:event', payload);

        // Anche a tutti gli admin
        for (const [userId, socketIds] of userSockets.entries()) {
          for (const sid of socketIds) {
            const s = io.sockets.sockets.get(sid);
            if (s && s.user?.role === 'admin') {
              s.emit('tracking:event:admin', payload);
            }
          }
        }
      } catch (err) {
        console.error('[tracking:event]', err.message);
        socket.emit('tracking:error', { message: err.message });
      }
    });

    // ============================================================
    // DISCONNECT
    // ============================================================
    socket.on('disconnect', () => {
      if (userSockets.has(user.id)) {
        userSockets.get(user.id).delete(socket.id);
        if (userSockets.get(user.id).size === 0) {
          userSockets.delete(user.id);
        }
      }
      // Rimuovi dalle stanze
      for (const [ddtId, socketIds] of trackingRooms.entries()) {
        socketIds.delete(socket.id);
        if (socketIds.size === 0) {
          trackingRooms.delete(ddtId);
        }
      }
      console.log(`🔌 Socket disconnesso: ${user.name} [${socket.id}]`);
    });
  });

  // ============================================================
  // API server-side per inviare eventi da codice
  // ============================================================
  io.emitToDdt = (ddtId, event, payload) => {
    io.to(`ddt:${ddtId}`).emit(event, payload);
  };

  io.emitToAdmins = (event, payload) => {
    for (const [userId, socketIds] of userSockets.entries()) {
      for (const sid of socketIds) {
        const s = io.sockets.sockets.get(sid);
        if (s && s.user?.role === 'admin') {
          s.emit(event, payload);
        }
      }
    }
  };

  console.log('✅ WebSocket tracking configurato');
};

module.exports = { setupTracking };