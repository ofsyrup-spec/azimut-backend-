(async () => {
  try {
    // Login admin
    const login = await fetch('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' }),
    });
    const loginData = await login.json();
    if (!loginData.token) {
      console.error('❌ Login fallito:', loginData);
      process.exit(1);
    }
    console.log('✅ Login OK\n');

    console.log('📝 Chiamo /api/ai/generate-description...\n');
    const startTime = Date.now();

    const res = await fetch('http://localhost:3000/api/ai/generate-description', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginData.token}`,
      },
      body: JSON.stringify({
        name: 'Filtro olio BMW Serie 3',
        category: 'Filtri',
      }),
    });

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`⏱️ Tempo: ${elapsed} secondi`);
    console.log('Status:', res.status);
    const data = await res.json();
    console.log('Risposta:', JSON.stringify(data, null, 2));

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();