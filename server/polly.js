import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';

// Amazon Polly reads Blanket Mode questions and answers aloud. Returns null when it is
// switched off. Credentials come from the server's IAM role on EC2.
export function polly() {
  if (process.env.USE_POLLY !== '1') return null;
  const client = new PollyClient({ region: process.env.AWS_REGION || 'ap-south-1', maxAttempts: 2 });
  return async (text) => {
    const res = await client.send(new SynthesizeSpeechCommand({
      Engine: 'neural', VoiceId: process.env.POLLY_VOICE || 'Kajal', LanguageCode: 'en-IN',
      OutputFormat: 'mp3', Text: text.slice(0, 2900), // Polly takes 3000 characters at most
    }), { abortSignal: AbortSignal.timeout(15 * 1000) });
    console.log(`Polly: spoke ${res.RequestCharacters} characters`);
    return Buffer.from(await res.AudioStream.transformToByteArray());
  };
}
