import { z } from 'zod';
import { bad } from './http.js';

const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

// Free models get busy, so the next one is tried when one does not answer.
const models = () => [...new Set([process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'].filter(Boolean))];

// One JSON answer from Gemini, checked against the schema.
export async function askGemini(schema, system, content) {
  const { $schema, ...jsonSchema } = z.toJSONSchema(schema);
  let failure;
  for (const model of models()) {
    try {
      const res = await fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        signal: AbortSignal.timeout(120 * 1000),
        body: JSON.stringify({
          model,
          system_instruction: system,
          input: content,
          response_format: { type: 'text', mime_type: 'application/json', schema: jsonSchema },
          store: false, // resumes are not kept for later retrieval
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) throw bad('The free AI limit is reached. Wait a while and try again.', 429);
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${data.error?.message ?? 'request failed'}`);
      if (data.status !== 'completed') throw new Error(`Gemini stopped early: ${data.status}`);
      console.log(`AI: ${data.model} used ${data.usage?.total_input_tokens} input and ${data.usage?.total_output_tokens} output tokens`);
      const text = data.steps.filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('');
      return schema.parse(JSON.parse(text));
    } catch (e) {
      console.error(`${model} failed: ${e.message.slice(0, 200)}`);
      failure = e;
    }
  }
  throw failure;
}
