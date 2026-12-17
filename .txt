// match-images.js
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./database');

const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads', 'products');

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(str) {
  return normalize(str)
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

async function main() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    console.error('❌ Cartella non trovata:', UPLOADS_DIR);
    process.exit(1);
  }

  const files = fs
    .readdirSync(UPLOADS_DIR)
    .filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f));

  const fileSet = new Set(files);

  const images = files.map((f) => ({
    filename: f,
    tokens: new Set(tokens(path.parse(f).name)),
  }));

  const { rows: products } = await pool.query(
    'SELECT id, code, name, image_url FROM products'
  );

  const usedProducts = new Set();
  const usedImages = new Set();
  const matches = [];

  // 1. Mantieni i prodotti che hanno già un'immagine esistente nella cartella
  for (const p of products) {
    if (!p.image_url) continue;
    const base = path.basename(p.image_url);
    if (fileSet.has(base)) {
      usedProducts.add(p.id);
      usedImages.add(base);
      matches.push({ product: p, img: { filename: base }, score: 999, keep: true });
    }
  }

  // 2. Calcola tutti i possibili abbinamenti per similarità
  const candidates = [];
  for (const p of products) {
    if (usedProducts.has(p.id)) continue;
    const pTokens = tokens(`${p.name} ${p.code || ''}`);
    for (const img of images) {
      if (usedImages.has(img.filename)) continue;
      let score = 0;
      for (const t of pTokens) {
        if (img.tokens.has(t)) score++;
      }
      if (score > 0) {
        candidates.push({ product: p, img, score });
      }
    }
  }

  // 3. Ordina per punteggio decrescente e assegna in modo univoco
  candidates.sort((a, b) => b.score - a.score);

  for (const c of candidates) {
    if (usedProducts.has(c.product.id) || usedImages.has(c.img.filename)) continue;
    usedProducts.add(c.product.id);
    usedImages.add(c.img.filename);
    matches.push(c);
  }

  console.log(`\n🔎 Trovati ${matches.length} abbinamenti su ${products.length} prodotti\n`);

  for (const m of matches) {
    const url = `/uploads/products/${m.img.filename}`;

    if (!m.keep) {
      await pool.query('UPDATE products SET image_url = $1 WHERE id = $2', [
        url,
        m.product.id,
      ]);
    }

    // Aggiorna o inserisce la foto principale in product_images
    const existing = await pool.query(
      'SELECT id FROM product_images WHERE product_id = $1 AND is_primary = TRUE LIMIT 1',
      [m.product.id]
    );

    if (existing.rows.length > 0) {
      await pool.query(
        'UPDATE product_images SET url = $1, alt_text = $2 WHERE id = $3',
        [url, m.product.name, existing.rows[0].id]
      );
    } else {
      await pool.query(
        `INSERT INTO product_images (product_id, url, alt_text, position, is_primary)
         VALUES ($1, $2, $3, 0, TRUE)`,
        [m.product.id, url, m.product.name]
      );
    }

    console.log(
      `${m.keep ? '✅ (già ok)' : '🔗'} #${m.product.id} [${m.product.code || '-'}] ${m.product.name}  ->  ${m.img.filename}` +
        (m.keep ? '' : `  (score ${m.score})`)
    );
  }

  const unmatched = products.filter((p) => !usedProducts.has(p.id));
  console.log(`\n⚠️ Prodotti senza abbinamento: ${unmatched.length}\n`);

  unmatched.slice(0, 100).forEach((p) => {
    console.log(`  - [${p.code || '-'}] ${p.name}`);
  });

  await pool.end();
  console.log('\n✅ Fatto.');
}

main().catch((err) => {
  console.error('❌ Errore:', err);
  process.exit(1);
});