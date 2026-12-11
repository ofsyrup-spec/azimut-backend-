// test-generate.js - usa fetch (nativo di Node.js)
(async () => {
  try {
    console.log('1. Login...');
    const loginRes = await fetch('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@azienda.it',
        password: 'admin123',
      }),
    });
    const loginData = await loginRes.json();
    if (!loginData.token) {
      console.error('❌ Login fallito:', loginData);
      process.exit(1);
    }
    console.log('   ✅ Login OK\n');

    console.log('2. POST /api/product-variants/10/generate ...');
    const res = await fetch('http://localhost:3000/api/product-variants/10/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginData.token}`,
      },
      body: JSON.stringify({
        default_price_net: 25,
        default_price_gross: 30.5,
        default_supplier_price: 15,
        default_stock: 10,
        default_min_stock: 2,
        default_max_stock: 100,
      }),
    });

    console.log('   Status:', res.status);
    const data = await res.json();
    console.log('   Risposta:', JSON.stringify(data, null, 2));

    if (res.status === 404) {
      console.log('\n❌ PROBLEMA: la rotta POST /api/product-variants/:id/generate NON esiste nel back-end!');
    } else if (res.status === 200) {
      console.log('\n✅ La rotta funziona! Il problema è nel FRONT-END.');
    }

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();