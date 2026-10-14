import * as functions from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import fetch from 'node-fetch';
import * as FormData from 'form-data';
import { enforceUserRateLimit } from './rateLimit';

const FUNCTION_REGION = 'asia-southeast1';
const elevenLabsApiKey = defineSecret('ELEVENLABS_API_KEY');

// ~35 MB of base64 ≈ 25 MB of audio; reject anything larger up front.
const MAX_AUDIO_BASE64_LEN = 35 * 1024 * 1024;
const ALLOWED_AUDIO_TYPES = new Set(['audio/webm', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/flac']);

const getMimeType = (value: unknown): string => {
  const mimeType = typeof value === 'string' && value ? value.toLowerCase().split(';', 1)[0].trim() : 'audio/webm';
  if (!ALLOWED_AUDIO_TYPES.has(mimeType)) {
    throw new functions.https.HttpsError('invalid-argument', 'Unsupported audio type');
  }
  return mimeType;
};

// iPhone records AAC in MP4; Chrome/Android record Opus in WebM. Name the upload to match.
const recordingFilename = (mimeType: string): string => {
  if (mimeType.includes('wav')) return 'recording.wav';
  if (mimeType === 'audio/mpeg') return 'recording.mp3';
  if (mimeType === 'audio/mp4') return 'recording.m4a';
  if (mimeType === 'audio/ogg') return 'recording.ogg';
  if (mimeType === 'audio/flac') return 'recording.flac';
  return 'recording.webm';
};

const decodeAudio = (value: unknown): Buffer => {
  if (typeof value !== 'string' || !value || value.length > MAX_AUDIO_BASE64_LEN ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid audio payload');
  }
  const audioBuffer = Buffer.from(value, 'base64');
  if (audioBuffer.length === 0) throw new functions.https.HttpsError('invalid-argument', 'Invalid audio payload');
  return audioBuffer;
};

const getDeepgramKey = (): string => (process.env.DEEPGRAM_API_KEY || '').trim();
// Secret Manager values are opaque bytes and can accidentally include a
// trailing newline when entered from a shell. Header values must never contain
// that whitespace, so normalize the server-only value before using it.
const getElevenLabsKey = (): string => {
  const apiKey = elevenLabsApiKey.value().trim();
  if (apiKey && !/^[\x21-\x7E]+$/.test(apiKey)) {
    // Fail before node-fetch builds a header. Never log the malformed value.
    console.error('ElevenLabs credential contains invalid header characters');
    throw new functions.https.HttpsError(
      'failed-precondition',
      'ElevenLabs server credential is malformed'
    );
  }
  return apiKey;
};

const getElevenLabsError = (status: number): string => {
  if (status === 401 || status === 403) return 'ElevenLabs API key was rejected by the server';
  if (status === 429) return 'ElevenLabs rate limit or quota reached';
  if (status === 413) return 'This recording is too large to transcribe';
  if (status === 422) return 'ElevenLabs could not process this recording';
  if (status >= 500) return 'ElevenLabs is temporarily unavailable';
  return `ElevenLabs request failed (${status})`;
};

class ElevenLabsUpstreamError extends Error {
  constructor(
    readonly status: number,
    readonly providerMessage: string,
  ) {
    super(`ElevenLabs request failed with status ${status}`);
    this.name = 'ElevenLabsUpstreamError';
  }
}

const getSafeProviderMessage = (body: string): string => {
  try {
    const parsed = JSON.parse(body) as any;
    const detail = parsed?.detail;
    const message = typeof detail === 'string'
      ? detail
      : detail?.message || parsed?.message || parsed?.error;
    if (typeof message === 'string' && message.trim()) {
      return message.replace(/\s+/g, ' ').trim().slice(0, 240);
    }
  } catch {
    // The provider may return a non-JSON error body. Do not log that body.
  }
  return 'Provider returned an error response';
};

/**
 * Deepgram Batch Transcription Proxy
 */
export const deepgramTranscribe = functions
  .region(FUNCTION_REGION)
  .runWith({ timeoutSeconds: 120, memory: '256MB' })
  .https.onCall(async (data: {
    audioBase64: string;
    mimeType?: string;
    keywords?: string[];
  }, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Authentication required');
    }
    await enforceUserRateLimit(context.auth.uid, { action: 'deepgramTranscribe', max: 120, windowMs: 60_000 });
    const apiKey = getDeepgramKey();
    if (!apiKey) {
      throw new functions.https.HttpsError('failed-precondition', 'Deepgram API key not configured on server');
    }
    const audioBuffer = decodeAudio(data?.audioBase64);
    const mimeType = getMimeType(data?.mimeType);
    // SECURITY: client-supplied keywords are interpolated into the upstream request
    // URL. Filter to a safe charset and URL-encode each value to prevent query/param
    // injection into the Deepgram API call.
    const kw = (data.keywords || [])
      .filter((k): k is string => typeof k === 'string')
      .map((k) => k.replace(/[^\w \-]/g, '').trim())
      .filter((k) => k.length > 0 && k.length <= 50)
      .slice(0, 100);
    const params = new URLSearchParams({
      model: 'nova-2-medical',
      smart_format: 'true',
      punctuate: 'true',
      numerals: 'true',
      language: 'en',
    });
    for (const k of kw) params.append('keywords', k);
    const url = `https://api.deepgram.com/v1/listen?${params.toString()}`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Token ${apiKey}`,
          'Content-Type': mimeType,
        },
        body: audioBuffer,
      });

      if (!response.ok) {
        throw new Error(`Deepgram request failed with status ${response.status}`);
      }

      const result: any = await response.json();
      const transcript: string = result.results?.channels?.[0]?.alternatives?.[0]?.transcript || '';
      return { transcript };
    } catch (err) {
      console.error('Deepgram transcription failed');
      throw new functions.https.HttpsError('internal', 'Transcription failed');
    }
  });

/**
 * ElevenLabs Batch Transcription Proxy
 */
export const elevenLabsTranscribe = functions
  .region(FUNCTION_REGION)
  .runWith({ timeoutSeconds: 120, memory: '256MB', secrets: [elevenLabsApiKey] })
  .https.onCall(async (data: {
    audioBase64: string;
    mimeType?: string;
  }, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Authentication required');
    }
    await enforceUserRateLimit(context.auth.uid, { action: 'elevenLabsTranscribe', max: 120, windowMs: 60_000 });
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      throw new functions.https.HttpsError('failed-precondition', 'ElevenLabs API key not configured on server');
    }
    const audioBuffer = decodeAudio(data?.audioBase64);
    const mimeType = getMimeType(data?.mimeType);
    const filename = recordingFilename(mimeType);

    const formData = new FormData();
    formData.append('file', audioBuffer, { filename, contentType: mimeType });
    formData.append('model_id', 'scribe_v2');
    formData.append('language_code', 'en');
    formData.append('diarize', 'false');
    formData.append('tag_audio_events', 'false');
    formData.append('timestamps_granularity', 'none');

    try {
      const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          ...formData.getHeaders(),
        },
        body: formData as any,
      });

      if (!response.ok) {
        const providerMessage = getSafeProviderMessage(await response.text());
        console.error('ElevenLabs rejected transcription request', {
          status: response.status,
          message: providerMessage,
          mimeType,
          audioBytes: audioBuffer.length,
        });
        throw new ElevenLabsUpstreamError(response.status, providerMessage);
      }

      const result: any = await response.json();
      const transcript: string =
        result.text ||
        result.transcription ||
        (result.chunks || []).map((c: any) => c.text || '').join(' ') ||
        '';
      return { transcript };
    } catch (err) {
      if (err instanceof ElevenLabsUpstreamError) {
        const code = err.status >= 500 ? 'unavailable' : 'failed-precondition';
        throw new functions.https.HttpsError(code, getElevenLabsError(err.status));
      }
      console.error('ElevenLabs transcription failed', {
        // Never log the raw exception message here. node-fetch includes an
        // invalid header value in that message, which can disclose API keys.
        errorType: err instanceof Error ? err.name : 'UnknownError',
        mimeType,
        audioBytes: audioBuffer.length,
      });
      throw new functions.https.HttpsError('internal', 'ElevenLabs transcription failed');
    }
  });

/**
 * Get Deepgram streaming key (for live WebSocket connections)
 * The key is fetched server-side so it is never bundled in the client.
 */
export const getDeepgramStreamKey = functions
  .region(FUNCTION_REGION)
  .https.onCall(async (_data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Authentication required');
    }
    // Provider master keys must never be returned to a browser. Until a
    // provider-issued ephemeral token or server-side websocket relay is
    // implemented, callers must use deepgramTranscribe instead.
    throw new functions.https.HttpsError('failed-precondition', 'Live transcription is unavailable; use batch transcription.');
  });

/**
 * Get ElevenLabs streaming key (for live WebSocket connections)
 */
export const getElevenLabsStreamKey = functions
  .region(FUNCTION_REGION)
  .runWith({ secrets: [elevenLabsApiKey] })
  .https.onCall(async (_data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Authentication required');
    }
    await enforceUserRateLimit(context.auth.uid, { action: 'elevenLabsRealtimeToken', max: 20, windowMs: 60_000 });
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      throw new functions.https.HttpsError('failed-precondition', 'ElevenLabs API key not configured on server');
    }

    try {
      const response = await fetch('https://api.elevenlabs.io/v1/single-use-token/realtime_scribe', {
        method: 'POST',
        headers: { 'xi-api-key': apiKey },
      });
      if (!response.ok) {
        console.error('ElevenLabs realtime token request rejected', { status: response.status });
        throw new functions.https.HttpsError('failed-precondition', getElevenLabsError(response.status));
      }
      const result: any = await response.json();
      if (!result.token || typeof result.token !== 'string') {
        throw new functions.https.HttpsError('internal', 'ElevenLabs did not return a realtime token');
      }
      return { key: result.token, expiresAt: Date.now() + 15 * 60 * 1000 };
    } catch (err) {
      console.error('ElevenLabs realtime token request failed');
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError('internal', 'Unable to start ElevenLabs realtime transcription');
    }
  });
