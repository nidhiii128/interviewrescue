import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { z } from 'zod';
import { bad } from './http.js';

// Amazon Nova 2 Lite. The "global." profile can be called from Mumbai, and may
// process the request in an AWS region outside India.
const DEFAULT_MODEL = 'global.amazon.nova-2-lite-v1:0';

// One JSON answer from Amazon Bedrock, checked against the schema. The model is made
// to "call a tool" whose input is the answer. Credentials come from the usual AWS
// places: the server's IAM role on EC2, or `aws configure` on your computer.
export async function askBedrock(schema, system, content) {
  const client = new BedrockRuntimeClient({ region: process.env.AWS_REGION || 'ap-south-1' });
  // Nova accepts only these three keys at the top of a tool schema.
  const { type, properties, required } = z.toJSONSchema(schema);
  let res;
  try {
    res = await client.send(new ConverseCommand({
      modelId: process.env.BEDROCK_MODEL_ID || DEFAULT_MODEL,
      system: [{ text: system }],
      messages: [{ role: 'user', content: [{ text: content }] }],
      inferenceConfig: { maxTokens: 32000, temperature: 0 },
      toolConfig: {
        tools: [{ toolSpec: { name: 'answer', description: 'Return the answer.', inputSchema: { json: { type, properties, required } } } }],
        toolChoice: { tool: { name: 'answer' } },
      },
    }), { abortSignal: AbortSignal.timeout(90 * 1000) });
  } catch (e) {
    if (e.name === 'ThrottlingException') throw bad('The AI is busy. Wait a minute and try again.', 429);
    throw e;
  }
  console.log(`AI: Bedrock used ${res.usage?.inputTokens} input and ${res.usage?.outputTokens} output tokens`);
  if (res.stopReason === 'max_tokens') throw new Error('Bedrock stopped early: max_tokens');
  const answer = res.output?.message?.content?.find((c) => c.toolUse)?.toolUse.input;
  return schema.parse(answer);
}
