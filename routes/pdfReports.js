// routes/pdfReports.js
// Generazione PDF: listino, preventivi, fatture, report vendite
const express = require('express');
const router = express.Router();
const PDFDocument = require('pdfkit');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ---------------------------------------------
// Helper: intestazione aziendale sul PDF
// ---------------------------------------------
const drawHeader = async (doc, title) => {
  // Carica logo + nome azienda dal DB
  let companyName = 'Catalogo Ricambi Auto';
  let companyLogo = null;

  try {
    const s = await pool.query(
      `SELECT key, value FROM settings WHERE key IN ('company_name', 'company_logo')`
    );
    s.rows.forEach((row) => {
      if (row.key === 'company_name' && row.value) companyName = row.value;
      if (row.key === 'company_logo' && row.value) companyLogo = row.value;
    });
  } catch (e) {
    // ignora, uso default
  }

  // Logo (se esiste)
  if (companyLogo) {
    try {
      const logoPath = `C:/uploads${companyLogo.replace(/^\/uploads/, '')}`;
      doc.image(logoPath, 40, 40, { height: 50 });
    } catch (e) {
      // ignora se il file non esiste
    }
  }

  // Nome azienda
  doc
    .fontSize(18)
    .font('Helvetica-Bold')
    .fillColor('#0f172a')
    .text(companyName, 100, 50);

  // Titolo documento
  doc
    .fontSize(14)
    .font('Helvetica')
    .fillColor('#64748b')
    .text(title, 100, 75);

  // Linea separatrice
  doc
    .moveTo(40, 110)
    .lineTo(555, 110)
    .strokeColor('#e2e8f0')
    .lineWidth(1)
    .stroke();

  doc.moveDown(3);
  return { companyName };
};

// ---------------------------------------------
// Helper: footer con numero pagina
// ---------------------------------------------
const drawFooter = (doc, pageLabel = '') => {
  const bottom = doc.page.height - 40;
  doc
    .fontSize(8)
    .fillColor('#94a3b8')
    .text(
      `${pageLabel} — Generato il ${new Date().toLocaleDateString('it-IT')} ${new Date().toLocaleTimeString('it-IT')}`,
      40,
      bottom,
      { align: 'center', width: 515 }
    );
};

// ---------------------------------------------
// GET /api/pdf/listino
// Listino prodotti (opzionale: ?category_id=X&brand=Y)
// ---------------------------------------------
router.get('/listino', authenticate, isAdmin, async (req, res) => {
  try {
    const { category_id, brand } = req.query;

    // --- Query prodotti ---
    const params = [];
    let where = `
      WHERE p.is_active = TRUE
        AND p.is_published = TRUE
        AND p.needs_completion = FALSE
        AND p.deleted_at IS NULL
    `;

    if (category_id) {
      params.push(category_id);
      where += ` AND (p.category_id = $${params.length}
                  OR p.category_id IN (SELECT id FROM categories WHERE parent_id = $${params.length}))`;
    }
    if (brand) {
      params.push(brand);
      where += ` AND p.brand = $${params.length}`;
    }

    const result = await pool.query(`
      SELECT
        p.id, p.code, p.name, p.brand, p.model,
        p.base_price, p.unit, p.vat_rate,
        c.name AS category_name,
        COALESCE(i.quantity, 0) AS stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN inventory i ON i.product_id = p.id
      ${where}
      ORDER BY c.name NULLS LAST, p.name
    `, params);

    const products = result.rows;

    // --- Genera PDF ---
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: {
        Title: 'Listino Prodotti',
        Author: 'Catalogo Ricambi Auto',
      },
    });

    // Header HTTP
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="listino-${Date.now()}.pdf"`
    );

    doc.pipe(res);

    await drawHeader(doc, `Listino Prodotti (${products.length} articoli)`);

    // Intestazione tabella
    const colX = { code: 40, name: 130, brand: 300, price: 420, stock: 500 };
    const rowHeight = 20;
    let y = 130;

    const drawTableHeader = () => {
      doc
        .fontSize(9)
        .font('Helvetica-Bold')
        .fillColor('#1e293b')
        .rect(40, y - 4, 515, 18)
        .fill('#f1f5f9');

      doc.fillColor('#1e293b');
      doc.text('Codice', colX.code, y, { width: 85 });
      doc.text('Descrizione', colX.name, y, { width: 165 });
      doc.text('Marca', colX.brand, y, { width: 115 });
      doc.text('Prezzo', colX.price, y, { width: 75, align: 'right' });
      doc.text('Disp.', colX.stock, y, { width: 55, align: 'right' });

      y += rowHeight;
    };

    drawTableHeader();

    // Righe
    doc.font('Helvetica').fontSize(9);
    let altRow = false;

    for (const p of products) {
      // Nuova pagina se serve
      if (y > doc.page.height - 60) {
        drawFooter(doc, 'Listino Prodotti');
        doc.addPage();
        y = 60;
        drawTableHeader();
        doc.font('Helvetica').fontSize(9);
      }

      // Sfondo alternato
      if (altRow) {
        doc.rect(40, y - 4, 515, rowHeight).fill('#fafafa');
      }
      altRow = !altRow;

      doc.fillColor('#0f172a');
      doc.text(p.code || '-', colX.code, y, { width: 85 });
      doc.text((p.name || '-').substring(0, 60), colX.name, y, { width: 165 });
      doc.text((p.brand || '-').substring(0, 30), colX.brand, y, { width: 115 });
      doc.text(
        `EUR ${parseFloat(p.base_price || 0).toFixed(2)}`,
        colX.price,
        y,
        { width: 75, align: 'right' }
      );
      doc.text(String(p.stock || 0), colX.stock, y, { width: 55, align: 'right' });

      y += rowHeight;
    }

    drawFooter(doc, 'Listino Prodotti');
    doc.end();
  } catch (error) {
    console.error('❌ /pdf/listino:', error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
});

module.exports = router;