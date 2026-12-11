// routes/ai.js
const express = require('express');
const router = express.Router();
const OpenAI = require('openai');
const { authenticate, isAdmin } = require('../middleware/auth');

// Client OpenRouter (compatibile OpenAI SDK)
const getClient = () => {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error('OPENROUTER_API_KEY mancante nel .env');
  }
  return new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: 'https://openrouter.ai/api/v1',
    defaultHeaders: {
      'HTTP-Referer': 'http://localhost:5173',
      'X-Title': 'Catalogo Ricambi',
    },
  });
};

// Modello gratuito (se non funziona, prova altri)
const MODEL = process.env.AI_MODEL || 'openai/gpt-oss-20b:free';

// ============================================================
// POST /api/ai/generate-description
// Body: { name, brand, model, category, code }
// Ritorna: { success, description }
// ============================================================
router.post('/generate-description', authenticate, isAdmin, async (req, res) => {
  try {
    const { name, brand, model, category, code } = req.body;

    if (!name || name.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Il nome dell\'articolo è obbligatorio per generare la descrizione',
      });
    }

    const client = getClient();

    const prompt = `Sei un copywriter specializzato in ricambi auto.
Genera una descrizione professionale, chiara e accattivante in italiano per questo prodotto.
La descrizione deve essere di 2-3 frasi (max 350 caratteri), evidenziare i punti di forza e invogliare all'acquisto.
NON usare emoji, NON usare markdown, NON usare elenchi puntati.
Restituisci SOLO il testo della descrizione, senza introduzioni tipo "Ecco la descrizione" o simili.

Dati del prodotto:
- Nome: ${name}
${brand ? `- Marca: ${brand}` : ''}
${model ? `- Modello: ${model}` : ''}
${category ? `- Categoria: ${category}` : ''}
${code ? `- Codice: ${code}` : ''}

Descrizione:`;

    const completion = await client.chat.completions.create({
  model: req.body.model || MODEL,
      messages: [
        {
          role: 'system',
          content: 'Sei un assistente che scrive descrizioni commerciali per ricambi auto. Rispondi SEMPRE in italiano. Non usare emoji né formattazione markdown.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 300,
      temperature: 0.7,
    });

    let description = completion.choices[0].message.content || '';

    // Pulisci eventuali prefissi/emoji
    description = description
      .replace(/^(Ecco la descrizione[^:]*:?\s*)/i, '')
      .replace(/^["']|["']$/g, '')
      .replace(/[\u{1F600}-\u{1F64F}]/gu, '')
      .replace(/[\u{1F300}-\u{1F5FF}]/gu, '')
      .replace(/[\u{1F680}-\u{1F6FF}]/gu, '')
      .replace(/[\u{2600}-\u{26FF}]/gu, '')
      .trim();

    res.json({
      success: true,
      description,
      model: completion.model,
      tokens: completion.usage?.total_tokens || 0,
    });
  } catch (error) {
    console.error('[POST /ai/generate-description] ERRORE:', error.message);
    res.status(500).json({
      success: false,
      error: error.message,
      message: 'Errore nella generazione della descrizione',
    });
  }
});

// ============================================================
// GET /api/ai/status - Test connessione
// ============================================================
router.get('/status', authenticate, isAdmin, async (req, res) => {
  try {
    const client = getClient();
    const completion = await client.chat.completions.create({
      model: MODEL,
      messages: [{ role: 'user', content: 'Rispondi solo "OK"' }],
      max_tokens: 10,
    });

    res.json({
      success: true,
      status: 'online',
      model: MODEL,
      response: completion.choices[0].message.content,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      status: 'offline',
      error: error.message,
    });
  }
});

module.exports = router;