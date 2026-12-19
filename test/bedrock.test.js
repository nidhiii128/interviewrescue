import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { aiEnabled, extractTopics } from '../server/ai.js';

test('with USE_BEDROCK the reply is read, and a failure still gives a plan', async (t) => {
  process.env.USE_BEDROCK = '1';
  t.after(() => { delete process.env.USE_BEDROCK; });
  delete process.env.BEDROCK_MODEL_ID;
  const topic = { name: 'Java', category: 'skill', inJD: false, onResume: true, blocks: 9, questions: [] };
  const stub = t.mock.method(BedrockRuntimeClient.prototype, 'send', async () => ({
    stopReason: 'tool_use', usage: {}, output: { message: { content: [{ toolUse: { name: 'answer', input: { topics: [topic] } } }] } },
  }));
  assert.ok(aiEnabled());
  const result = await extractTopics('resume text', '');
  assert.equal(result.mode, 'ai');
  assert.equal(result.topics[0].blocks, 3);
  const { input } = stub.mock.calls[0].arguments[0];
  assert.equal(input.modelId, 'global.amazon.nova-2-lite-v1:0');
  assert.deepEqual(Object.keys(input.toolConfig.tools[0].toolSpec.inputSchema.json), ['type', 'properties', 'required']);
  stub.mock.mockImplementation(async () => { throw new Error('no access'); });
  assert.equal((await extractTopics('Java developer', '')).mode, 'basic');
});
