// simulate-courier.js
// Simula un corriere che si muove e invia posizioni GPS in tempo reale
// Uso: node simulate-courier.js

require('dotenv').config();
const { io } = require('socket.io-client');
const axios = require('axios');

const API_URL = 'http://localhost:3000/api';
const WS_URL = 'http://localhost:3000';

// Parametri simulazione
const USERNAME = 'mario';
const PASSWORD = '31546'
const DDT_ID = 1;
const UPDATE_INTERVAL_MS = 3000;   // ogni 3 secondi
const TOTAL_POINTS = 30;           // totale posizioni da inviare

// Percorso: da Via del Corso verso Via Roma (approssimato)
// Via del Corso ~ 41.9028, 12.4964
// Via Roma 10 ~ 41.9070, 12.4820 (fittizio)
const startLat = 41.9028;
const startLng = 12.4964;
const endLat = 41.9070;
const endLng = 12.4820;

(async () => {
  try {
    console.log('');
    console.log('═══════════════════════════════════════════════');
    console.log('   🚚 SIMULATORE CORRIERE');
    console.log('═══════════════════════════════════════════════');

    // 1. Login
    console.log(`\n1. Login come ${USERNAME}...`);
    const loginRes = await axios.post(`${API_URL}/auth/login`, {
      username: USERNAME,
      password: PASSWORD,
    });

    const token = loginRes.data.token;
    const user = loginRes.data.user;
    console.log(`   ✅ Loggato: ${user.name} (id: ${user.id}, role: ${user.role})`);

    if (user.role !== 'corriere') {
      console.error(`   ❌ L'utente non è un corriere (role: ${user.role})`);
      process.exit(1);
    }

    // 2. Connessione WebSocket
    console.log(`\n2. Connessione WebSocket...`);
    const socket = io(WS_URL, {
      auth: { token },
      transports: ['websocket'],
    });

    await new Promise((resolve, reject) => {
      socket.on('connect', () => {
        console.log(`   ✅ WebSocket connesso (socket id: ${socket.id})`);
        resolve();
      });
      socket.on('connect_error', (err) => {
        console.error(`   ❌ Errore connessione:`, err.message);
        reject(err);
      });
      setTimeout(() => reject(new Error('Timeout connessione')), 5000);
    });

    // Gestisci eventi
    socket.on('tracking:error', (err) => {
      console.error('   ❌ Errore server:', err.message);
    });

    socket.on('disconnect', () => {
      console.log('   🔌 Disconnesso dal server');
    });

    // 3. Entra nella stanza del DDT
    console.log(`\n3. Join stanza ddt:${DDT_ID}...`);
    socket.emit('tracking:join', { ddtId: DDT_ID });
    await new Promise((r) => setTimeout(r, 500));
    console.log(`   ✅ Nella stanza`);

    // 4. Invia evento "partenza"
    console.log(`\n4. Invio evento "partenza"...`);
    socket.emit('tracking:event', {
      ddtId: DDT_ID,
      eventType: 'partenza',
      note: 'Corriere partito dal magazzino',
      lat: startLat,
      lng: startLng,
    });
    await new Promise((r) => setTimeout(r, 1000));

    // 5. Loop: invia posizioni progressive
    console.log(`\n5. Invio ${TOTAL_POINTS} posizioni GPS ogni ${UPDATE_INTERVAL_MS}ms...`);
    console.log(`   Da (${startLat}, ${startLng}) → (${endLat}, ${endLng})\n`);

    let step = 0;

    const sendPosition = () => {
      if (step >= TOTAL_POINTS) {
        // Fine: invia "consegnato"
        console.log('\n6. Invio evento "consegnato"...');
        socket.emit('tracking:event', {
          ddtId: DDT_ID,
          eventType: 'consegnato',
          note: 'Consegna completata con successo',
          lat: endLat,
          lng: endLng,
        });

        setTimeout(() => {
          console.log('\n🎉 Simulazione completata!');
          console.log('   Controlla la mappa admin: la consegna è arrivata!');
          socket.disconnect();
          process.exit(0);
        }, 2000);
        return;
      }

      // Interpola posizione
      const progress = step / TOTAL_POINTS;
      const lat = startLat + (endLat - startLat) * progress;
      const lng = startLng + (endLng - startLng) * progress;

      // Aggiungi un po' di rumore per renderlo realistico
      const jitter = 0.0001;
      const latJ = lat + (Math.random() - 0.5) * jitter;
      const lngJ = lng + (Math.random() - 0.5) * jitter;

      const speed = 20 + Math.random() * 20; // 20-40 km/h
      const heading = Math.atan2(endLng - startLng, endLat - startLat) * (180 / Math.PI);

      // Evento ogni 1/3 del percorso
      if (step === Math.floor(TOTAL_POINTS / 3)) {
        socket.emit('tracking:event', {
          ddtId: DDT_ID,
          eventType: 'in_transito',
          note: 'In transito verso destinazione',
          lat: latJ,
          lng: lngJ,
        });
      }
      if (step === Math.floor(TOTAL_POINTS * 2 / 3)) {
        socket.emit('tracking:event', {
          ddtId: DDT_ID,
          eventType: 'in_consegna',
          note: 'Arrivato vicino al cliente',
          lat: latJ,
          lng: lngJ,
        });
      }

      socket.emit('tracking:update', {
        ddtId: DDT_ID,
        lat: latJ,
        lng: lngJ,
        accuracy: 5 + Math.random() * 5,
        speed,
        heading,
      });

      process.stdout.write(`\r   📍 Step ${step + 1}/${TOTAL_POINTS} → (${latJ.toFixed(5)}, ${lngJ.toFixed(5)})   `);

      step++;
      setTimeout(sendPosition, UPDATE_INTERVAL_MS);
    };

    sendPosition();

  } catch (e) {
    console.error('\n❌ ERRORE:', e.message);
    if (e.response?.data) console.error('   Dettagli:', JSON.stringify(e.response.data));
    process.exit(1);
  }
})();