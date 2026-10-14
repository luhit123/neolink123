/**
 * Speech-to-text compatibility service.
 *
 * The old browser-side OpenAI Whisper request has been removed. Audio now
 * goes through the authenticated Cloud Function proxy, which keeps provider
 * credentials and provider-specific error details off the client.
 */

import { callDeepgramTranscribe } from './aiProxyClient';

export interface WhisperResponse {
  text: string;
  language?: string;
  duration?: number;
}

const blobToBase64 = (audioBlob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onloadend = () => resolve(String(reader.result).split(',').pop() || '');
  reader.onerror = reject;
  reader.readAsDataURL(audioBlob);
});

export const transcribeWithWhisper = async (audioBlob: Blob): Promise<string> => {
  const { transcript } = await callDeepgramTranscribe({
    audioBase64: await blobToBase64(audioBlob),
    mimeType: audioBlob.type || 'audio/webm',
  });
  return transcript.trim();
};

export const isWhisperConfigured = (): boolean => true;

export default {
  transcribe: transcribeWithWhisper,
  isConfigured: isWhisperConfigured,
};
