/**
 * Server-backed Faster Whisper compatibility service.
 *
 * The browser no longer calls RunPod or uploads public audio URLs. Batch
 * transcription is handled by the authenticated MedASR/AI proxy; the live
 * helpers below only record locally and submit the final audio on stop.
 */

import { transcribeAudioBlob } from './medAsrService';

export const isFasterWhisperConfigured = (): boolean => true;

export const transcribeWithFasterWhisper = async (
  audioBlob: Blob,
  onProgress?: (status: string) => void,
): Promise<string> => {
  onProgress?.('Processing audio securely...');
  return transcribeAudioBlob(audioBlob, onProgress);
};

export const transcribeBase64WithFasterWhisper = async (
  audioBase64: string,
  onProgress?: (status: string) => void,
): Promise<string> => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(audioBase64) || audioBase64.length === 0) {
    throw new Error('Invalid audio data.');
  }

  const byteCharacters = atob(audioBase64);
  const byteArray = Uint8Array.from(byteCharacters, (character) => character.charCodeAt(0));
  return transcribeWithFasterWhisper(new Blob([byteArray], { type: 'audio/webm' }), onProgress);
};

/** Batch transcription is available; no provider health check is exposed. */
export const testFasterWhisperConnection = async (): Promise<boolean> => isFasterWhisperConfigured();

let liveRecordingChunks: Blob[] = [];
let liveMediaRecorder: MediaRecorder | null = null;
let liveStream: MediaStream | null = null;

export const startLiveFasterWhisper = async (
  onTranscript: (text: string, isFinal: boolean) => void,
  onError?: (error: string) => void,
  onReady?: () => void,
): Promise<MediaStream> => {
  if (liveMediaRecorder && liveMediaRecorder.state !== 'inactive') {
    throw new Error('A transcription recording is already active.');
  }

  try {
    liveRecordingChunks = [];
    liveStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const preferredMimeType = 'audio/webm;codecs=opus';
    const options = MediaRecorder.isTypeSupported(preferredMimeType)
      ? { mimeType: preferredMimeType }
      : undefined;
    liveMediaRecorder = new MediaRecorder(liveStream, options);
    liveMediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) liveRecordingChunks.push(event.data);
    };
    liveMediaRecorder.start(1_000);
    onReady?.();
    return liveStream;
  } catch (error) {
    liveStream?.getTracks().forEach((track) => track.stop());
    liveStream = null;
    liveMediaRecorder = null;
    liveRecordingChunks = [];
    onError?.('Microphone access or recording could not be started.');
    throw error;
  }
};

export const stopLiveFasterWhisper = async (
  onTranscript?: (text: string) => void,
  onProgress?: (status: string) => void,
): Promise<string> => {
  const recorder = liveMediaRecorder;
  const stream = liveStream;
  if (!recorder || recorder.state === 'inactive') return '';

  return new Promise((resolve, reject) => {
    recorder.onstop = async () => {
      const audioBlob = new Blob(liveRecordingChunks, { type: recorder.mimeType || 'audio/webm' });
      stream?.getTracks().forEach((track) => track.stop());
      liveMediaRecorder = null;
      liveStream = null;
      liveRecordingChunks = [];

      if (audioBlob.size === 0) {
        resolve('');
        return;
      }

      try {
        onProgress?.('Transcribing audio...');
        const transcript = await transcribeWithFasterWhisper(audioBlob, onProgress);
        onTranscript?.(transcript);
        resolve(transcript);
      } catch (error) {
        reject(error);
      }
    };

    try {
      recorder.stop();
    } catch (error) {
      liveMediaRecorder = null;
      liveStream = null;
      liveRecordingChunks = [];
      stream?.getTracks().forEach((track) => track.stop());
      reject(error);
    }
  });
};

export const cancelLiveFasterWhisper = (): void => {
  const recorder = liveMediaRecorder;
  if (recorder && recorder.state !== 'inactive') recorder.onstop = null;
  try {
    recorder?.stop();
  } catch {
    // The recorder may already have stopped between the state check and stop().
  }
  liveStream?.getTracks().forEach((track) => track.stop());
  liveMediaRecorder = null;
  liveStream = null;
  liveRecordingChunks = [];
};

export const isLiveFasterWhisperRecording = (): boolean => (
  liveMediaRecorder !== null && liveMediaRecorder.state === 'recording'
);

export default {
  transcribe: transcribeWithFasterWhisper,
  transcribeBase64: transcribeBase64WithFasterWhisper,
  isConfigured: isFasterWhisperConfigured,
  testConnection: testFasterWhisperConnection,
  startLive: startLiveFasterWhisper,
  stopLive: stopLiveFasterWhisper,
  cancelLive: cancelLiveFasterWhisper,
  isRecording: isLiveFasterWhisperRecording,
};
