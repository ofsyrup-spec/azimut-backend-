// Test rotta /categories/tree senza autenticazione (solo per debug)
(async () => {
  try {
    // Prima login come cliente
    const login = await fetch('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'prova5@prova.it',
        password: 'password',
      }),
    });
    const loginData = await login.json();
    if (!loginData.token) {
      console.error('❌ Login fallito:', loginData);
      process.exit(1);
    }
    console.log('✅ Login OK');

    // Chiama la rotta
    const res = await fetch('http://localhost:3000/api/client/categories/tree', {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    console.log('Status:', res.status);
    const data = await res.json();
    console.log('Risposta:', JSON.stringify(data, null, 2));
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();