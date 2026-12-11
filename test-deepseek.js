require('dotenv').config();
const OpenAI = require('openai');

const client = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: 'https://api.deepseek.com',
});

(async () => {
  try {
    console.log('Test DeepSeek...\n');

    const completion = await client.chat.completions.create({
      model: 'deepseek-chat',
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
    if (e.code) console.error('Code:', e.code);
    if (e.response?.data) console.error('Dettaglio:', e.response.data);
    process.exit(1);
  }
})();