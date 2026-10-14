import * as functions from 'firebase-functions';
import fetch from 'node-fetch';
import { enforceUserRateLimit } from './rateLimit';

const FUNCTION_REGION = 'asia-southeast1';
const MAX_PROMPT_BYTES = 120_000;
const MAX_TOKENS = 2_048;

const runpodKey = (): string => process.env.MEDGEMMA_RUNPOD_API_KEY || '';
const runpodEndpoint = (): string => process.env.MEDGEMMA_RUNPOD_ENDPOINT_ID || '';
const huggingFaceKey = (): string => process.env.MEDGEMMA_HF_API_KEY || '';
const huggingFaceEndpoint = (): string => process.env.MEDGEMMA_HF_ENDPOINT || '';

const extractText = (value: any): string => {
  const output = value?.output ?? value;
  if (typeof output === 'string') return output;
  return output?.text || output?.generated_text || output?.response || '';
};

/** Server-only MedGemma proxy. Provider credentials are never sent to clients. */
export const medGemmaProxy = functions
  .region(FUNCTION_REGION)
  .runWith({ timeoutSeconds: 120, memory: '512MB' })
  .https.onCall(async (data: { prompt?: string; maxTokens?: number }, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Authentication required');
    }

    await enforceUserRateLimit(context.auth.uid, { action: 'medGemmaProxy', max: 30, windowMs: 60_000 });

    const prompt = typeof data?.prompt === 'string' ? data.prompt : '';
    const maxTokens = data?.maxTokens == null ? 2_048 : data.maxTokens;
    if (!prompt || Buffer.byteLength(prompt, 'utf8') > MAX_PROMPT_BYTES) {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid MedGemma prompt');
    }
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_TOKENS) {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid MedGemma token limit');
    }

    try {
      if (runpodKey() && runpodEndpoint()) {
        const response = await fetch(`https://api.runpod.ai/v2/${runpodEndpoint()}/runsync`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${runpodKey()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            input: {
              prompt,
              max_new_tokens: maxTokens,
              temperature: 0.3,
              top_p: 0.9,
              do_sample: true,
            },
          }),
        });
        if (!response.ok) throw new Error(`RunPod responded with ${response.status}`);
        const result: any = await response.json();
        if (result.status === 'FAILED') throw new Error('RunPod job failed');
        const text = extractText(result);
        if (!text) throw new Error('Empty RunPod response');
        return { text, provider: 'runpod' };
      }

      if (huggingFaceKey() && huggingFaceEndpoint()) {
        const response = await fetch(huggingFaceEndpoint(), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${huggingFaceKey()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            inputs: prompt,
            parameters: {
              max_new_tokens: maxTokens,
              temperature: 0.3,
              top_p: 0.9,
              do_sample: true,
              return_full_text: false,
            },
          }),
        });
        if (!response.ok) throw new Error(`Hugging Face responded with ${response.status}`);
        const result: any = await response.json();
        const text = Array.isArray(result) ? result[0]?.generated_text : result?.generated_text;
        if (!text) throw new Error('Empty Hugging Face response');
        return { text, provider: 'huggingface' };
      }

      throw new functions.https.HttpsError('failed-precondition', 'MedGemma is not configured on the server');
    } catch (error: any) {
      if (error instanceof functions.https.HttpsError) throw error;
      console.error('MedGemma proxy error:', error?.message || error);
      throw new functions.https.HttpsError('internal', 'MedGemma request failed');
    }
  });
