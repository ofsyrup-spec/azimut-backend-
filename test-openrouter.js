require('dotenv').config();
const OpenAI = require('openai');

const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: 'https://openrouter.ai/api/v1',
  defaultHeaders: {
    'HTTP-Referer': 'http://localhost:5173',
    'X-Title': 'Catalogo Ricambi',
  },
});

(async () => {
  try {
    console.log('Test OpenRouter + DeepSeek...\n');

    const completion = await client.chat.completions.create({
      model: 'nvidia/nemotron-3-super-120b-a12b:free',
      messages: [
        { role: 'user', content: 'Rispondi solo "OK funziona"' },
      ],
      max_tokens: 50,
    });

    console.log('✅ Risposta:', completion.choices[0].message.content);
    console.log('Modello:', completion.model);
    console.log('Token usati:', completion.usage.total_tokens);
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    if (e.status) console.error('Status:', e.status);
    if (e.response?.data) console.error('Dettaglio:', JSON.stringify(e.response.data, null, 2));
    process.exit(1);
  }
})();