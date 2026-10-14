/**
 * ElevenLabs Speech-to-Text Service
 *
 * Uses ElevenLabs Scribe API for medical speech transcription
 * Supports both batch and real-time transcription
 *
 * API Documentation: https://elevenlabs.io/docs/api-reference/speech-to-text
 */

import { callElevenLabsTranscribe, getElevenLabsStreamKey } from './aiProxyClient';

/**
 * Check if ElevenLabs is configured
 */
export const isElevenLabsConfigured = (): boolean => true;

/**
 * Medical keyterms to improve transcription accuracy
 */
const MEDICAL_KEYTERMS = [
  'adrenaline', 'epinephrine', 'noradrenaline', 'dopamine', 'dobutamine',
  'vancomycin', 'ampicillin', 'gentamicin', 'meropenem', 'cefotaxime',
  'phenobarbital', 'phenobarbitone', 'midazolam', 'fentanyl', 'morphine',
  'furosemide', 'lasix', 'spironolactone', 'caffeine', 'aminophylline',
  'surfactant', 'CPAP', 'PEEP', 'FiO2', 'ventilator', 'intubation',
  'tachycardia', 'bradycardia', 'desaturation', 'apnea', 'cyanosis',
  'fontanelle', 'hypotonia', 'hypertonia', 'seizures', 'lethargy',
  'hepatomegaly', 'splenomegaly', 'distension', 'bowel sounds',
  'jaundice', 'phototherapy', 'bilirubin', 'sepsis', 'meningitis',
  'RDS', 'TTN', 'MAS', 'NEC', 'PDA', 'IVH', 'BPD', 'HIE',
  'NICU', 'PICU', 'neonate', 'preterm', 'term', 'gestational age',
  'SpO2', 'saturation', 'oxygen', 'respiratory rate', 'heart rate',
  'blood pressure', 'temperature', 'weight', 'feeding', 'TPN',
  'umbilical catheter', 'UVC', 'UAC', 'PICC', 'peripheral IV',
  'chest x-ray', 'CXR', 'ABG', 'CBC', 'CRP', 'blood culture',
  'lumbar puncture', 'CSF', 'electrolytes', 'glucose', 'calcium'
];

/**
 * Convert audio blob to WAV format for better compatibility
 */
const convertToWav = async (audioBlob: Blob): Promise<Blob> => {
  return new Promise((resolve, reject) => {
    const audioContext = new AudioContext();
    const reader = new FileReader();

    reader.onload = async () => {
      try {
        const arrayBuffer = reader.result as ArrayBuffer;
        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

        // Convert to WAV
        const wavBuffer = audioBufferToWav(audioBuffer);
        const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });

        audioContext.close();
        resolve(wavBlob);
      } catch (err) {
        audioContext.close();
        reject(err);
      }
    };

    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(audioBlob);
  });
};

/**
 * Convert AudioBuffer to WAV format
 */
const audioBufferToWav = (buffer: AudioBuffer): ArrayBuffer => {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1; // PCM
  const bitDepth = 16;

  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;

  const samples = buffer.length;
  const dataSize = samples * blockAlign;
  const bufferSize = 44 + dataSize;

  const arrayBuffer = new ArrayBuffer(bufferSize);
  const view = new DataView(arrayBuffer);

  // WAV header
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  // Write audio data
  const offset = 44;
  const channelData: Float32Array[] = [];
  for (let i = 0; i < numChannels; i++) {
    channelData.push(buffer.getChannelData(i));
  }

  for (let i = 0; i < samples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channelData[ch][i]));
      const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
      view.setInt16(offset + (i * blockAlign) + (ch * bytesPerSample), intSample, true);
    }
  }

  return arrayBuffer;
};

/**
 * Transcribe audio using ElevenLabs API (batch/synchronous)
 * @param audioBlob - Audio blob to transcribe
 * @param onProgress - Optional callback for progress updates
 * @returns Transcribed text
 */
export const transcribeWithElevenLabs = async (
  audioBlob: Blob,
  onProgress?: (status: string) => void
): Promise<string> => {
  try {
    onProgress?.('Initializing ElevenLabs transcription...');
    console.log('🎤 Sending audio to ElevenLabs for transcription...');

    // Convert webm to WAV for better compatibility
    onProgress?.('Converting audio format...');
    let audioToSend: Blob;
    let mimeType: string;

    try {
      audioToSend = await convertToWav(audioBlob);
      mimeType = 'audio/wav';
      console.log('✅ Converted to WAV:', audioToSend.size, 'bytes');
    } catch (conversionError) {
      console.warn('WAV conversion failed, using original format:', conversionError);
      audioToSend = audioBlob;
      mimeType = audioBlob.type || 'audio/webm';
    }

    onProgress?.('Uploading audio...');

    // Convert blob to base64
    const audioBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        const base64Data = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64Data);
      };
      reader.onerror = reject;
      reader.readAsDataURL(audioToSend);
    });

    onProgress?.('Transcribing with ElevenLabs Scribe...');

    const { transcript } = await callElevenLabsTranscribe({ audioBase64, mimeType });

    if (!transcript) {
      console.warn('No transcript in response');
      throw new Error('No transcript returned from ElevenLabs');
    }

    console.log('ElevenLabs transcription completed');
    onProgress?.('Transcription complete');

    return transcript.trim();

  } catch (error) {
    console.error('ElevenLabs transcription failed:', error);
    const rawMessage = error instanceof Error ? error.message : '';
    const message = rawMessage
      .replace(/^FirebaseError:\s*/i, '')
      .replace(/^functions\/[\w-]+:\s*/i, '')
      .trim();
    throw new Error(message || 'Transcription failed. Please try again.');
  }
};

// Live transcription state
let mediaRecorder: MediaRecorder | null = null;
let recordedChunks: Blob[] = [];
let mediaStream: MediaStream | null = null;
let websocket: WebSocket | null = null;
let audioContext: AudioContext | null = null;
let scriptProcessor: ScriptProcessorNode | null = null;
let sourceNode: MediaStreamAudioSourceNode | null = null;
let finalCommitResolver: (() => void) | null = null;

// WebSocket streaming endpoint (Scribe v2 Realtime)
const ELEVENLABS_WS_URL = 'wss://api.elevenlabs.io/v1/speech-to-text/realtime';

/**
 * Convert Float32Array to Int16Array for streaming
 */
const float32ToInt16 = (float32Array: Float32Array): Int16Array => {
  const int16Array = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16Array[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  return int16Array;
};

/**
 * Start REAL-TIME streaming transcription with ElevenLabs WebSocket
 * Audio is sent live as you speak, transcription appears instantly
 *
 * @param onTranscript - Callback for real-time transcript updates
 * @param onError - Callback for errors
 * @param onReady - Callback when ready to record
 * @returns Promise with the MediaStream (for visualization)
 */
export const startLiveTranscription = async (
  onTranscript: (text: string, isFinal: boolean) => void,
  onError?: (error: string) => void,
  onReady?: () => void
): Promise<MediaStream> => {
  // Reset state
  recordedChunks = [];
  finalCommitResolver = null;

  // Realtime uses a single-use token. If token creation is unavailable, keep
  // recording locally and let the stop flow use the secure batch endpoint.
  let realtimeToken: string | null = null;
  try {
    const { key } = await getElevenLabsStreamKey();
    realtimeToken = key;
  } catch (tokenError) {
    console.warn('ElevenLabs realtime unavailable; using batch transcription after recording.', tokenError);
  }

  // Get microphone
  console.log('🎤 Requesting microphone access...');
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      sampleRate: 16000
    }
  });
  console.log('✅ Microphone access granted');

  // Also start MediaRecorder as fallback
  mediaRecorder = new MediaRecorder(mediaStream, {
    mimeType: 'audio/webm;codecs=opus'
  });
  mediaRecorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      recordedChunks.push(event.data);
    }
  };
  mediaRecorder.start();

  // Setup WebSocket for real-time streaming when a temporary token is available.
  console.log('🔌 Connecting to ElevenLabs Realtime WebSocket...');

  try {
    if (!realtimeToken) {
      onReady?.();
      return mediaStream;
    }

    // Browser clients must use the temporary token; the master API key never
    // leaves the Firebase Function.
    const wsUrl = `${ELEVENLABS_WS_URL}?model_id=scribe_v2_realtime&token=${encodeURIComponent(realtimeToken)}&audio_format=pcm_16000&language_code=en`;
    websocket = new WebSocket(wsUrl);

    websocket.onopen = () => {
      console.log('✅ WebSocket connected to ElevenLabs Realtime');
      // Start audio processing immediately - no config message needed
      setupAudioProcessing(onTranscript, onError);
      onReady?.();
    };

    websocket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log('📥 WebSocket message:', data.message_type);

        if (data.message_type === 'session_started') {
          console.log('✅ Session started:', data.session_id);
        } else if (data.message_type === 'partial_transcript') {
          // Real-time partial results as user speaks
          const text = data.text || '';
          if (text) {
            console.log(`📝 Partial: ${text}`);
            onTranscript(text, false);
          }
        } else if (data.message_type === 'final_transcript' || data.message_type === 'committed_transcript' || data.message_type === 'committed_transcript_with_timestamps') {
          // Final committed transcript
          const text = data.text || '';
          if (text) {
            console.log(`📝 Final: ${text}`);
            onTranscript(text, true);
          }
          if (finalCommitResolver &&
              (data.message_type === 'committed_transcript' || data.message_type === 'committed_transcript_with_timestamps')) {
            const resolveCommit = finalCommitResolver;
            finalCommitResolver = null;
            resolveCommit();
          }
        } else if (data.message_type === 'error' || data.message_type?.includes('error')) {
          console.error('❌ WebSocket error from server:', data);
          onError?.(data.message || data.error || 'Transcription error');
        }
      } catch (e) {
        console.log('📥 WebSocket non-JSON message:', event.data);
      }
    };

    websocket.onerror = (error) => {
      console.error('❌ WebSocket error:', error);
      onError?.('WebSocket connection error');
    };

    websocket.onclose = (event) => {
      console.log('🔌 WebSocket closed:', event.code, event.reason);
    };

  } catch (wsError) {
    console.error('❌ Failed to create WebSocket:', wsError);
    // Fall back to batch mode - still return stream for recording
    onReady?.();
  }

  return mediaStream;
};

/**
 * Setup audio processing to stream audio chunks to WebSocket
 */
const setupAudioProcessing = (
  onTranscript: (text: string, isFinal: boolean) => void,
  onError?: (error: string) => void
) => {
  if (!mediaStream || !websocket) return;

  try {
    audioContext = new AudioContext({ sampleRate: 16000 });
    sourceNode = audioContext.createMediaStreamSource(mediaStream);

    // Use ScriptProcessorNode for audio processing (deprecated but widely supported)
    // Buffer size of 4096 at 16kHz = 256ms chunks
    scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);

    scriptProcessor.onaudioprocess = (event) => {
      if (websocket && websocket.readyState === WebSocket.OPEN) {
        const inputData = event.inputBuffer.getChannelData(0);
        const pcmData = float32ToInt16(inputData);

        // Send audio chunk in ElevenLabs Realtime format
        const base64Audio = btoa(String.fromCharCode(...new Uint8Array(pcmData.buffer)));

        const audioMessage = {
          message_type: 'input_audio_chunk',
          audio_base_64: base64Audio,
          sample_rate: 16000
        };

        websocket.send(JSON.stringify(audioMessage));
      }
    };

    sourceNode.connect(scriptProcessor);
    scriptProcessor.connect(audioContext.destination);

    console.log('🎙️ Real-time audio streaming started');

  } catch (error) {
    console.error('❌ Audio processing setup failed:', error);
    onError?.('Failed to setup audio processing');
  }
};

/**
 * Stop real-time transcription and cleanup
 * @returns Promise<Blob | null> - Returns audio blob as fallback
 */
export const stopLiveTranscription = async (): Promise<Blob | null> => {
  try {
    // Stop sending audio before committing the final provider segment.
    if (scriptProcessor) {
      scriptProcessor.disconnect();
      scriptProcessor = null;
    }
    if (sourceNode) {
      sourceNode.disconnect();
      sourceNode = null;
    }
    if (audioContext) {
      await audioContext.close().catch(() => undefined);
      audioContext = null;
    }

    const commitPromise = new Promise<void>((resolve) => {
      if (!websocket || websocket.readyState !== WebSocket.OPEN) {
        resolve();
        return;
      }

      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        finalCommitResolver = null;
        resolve();
      };
      finalCommitResolver = settle;
      websocket.send(JSON.stringify({
        message_type: 'input_audio_chunk',
        audio_base_64: '',
        commit: true
      }));
      // Do not hang a ward round if the provider omits the final event.
      setTimeout(settle, 900);
    });

    const audioBlobPromise = new Promise<Blob | null>((resolve) => {
      if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        resolve(null);
        return;
      }

      const recorder = mediaRecorder;
      recorder.onstop = () => {
        const audioBlob = new Blob(recordedChunks, { type: recorder.mimeType || 'audio/webm' });
        console.log(`📦 Recording complete: ${recordedChunks.length} chunks, total size: ${audioBlob.size} bytes`);
        mediaRecorder = null;
        recordedChunks = [];
        resolve(audioBlob);
      };
      recorder.stop();
      console.log('🎤 Stopping recording...');
    });

    const [audioBlob] = await Promise.all([audioBlobPromise, commitPromise]);

    if (websocket) {
      websocket.close();
      websocket = null;
      console.log('🔌 WebSocket closed');
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach(track => track.stop());
      mediaStream = null;
    }
    return audioBlob;
  } catch (error) {
    console.error('Error stopping recording:', error);
    finalCommitResolver = null;
    websocket?.close();
    websocket = null;
    mediaStream?.getTracks().forEach(track => track.stop());
    mediaStream = null;
    mediaRecorder = null;
    recordedChunks = [];
    return null;
  }
};

/**
 * Check if recording is active
 */
export const isLiveTranscriptionReady = (): boolean => {
  return mediaRecorder !== null && mediaRecorder.state === 'recording';
};

/**
 * Test ElevenLabs connection
 */
export const testElevenLabsConnection = async (): Promise<boolean> => {
  try {
    // The callable validates the server-side key and returns a single-use
    // realtime token. Never send that temporary token to another API endpoint
    // as if it were the provider master key.
    const { key } = await getElevenLabsStreamKey();
    return Boolean(key);
  } catch (error) {
    console.error('ElevenLabs connection test failed:', error);
    return false;
  }
};

export default {
  transcribe: transcribeWithElevenLabs,
  isConfigured: isElevenLabsConfigured,
  testConnection: testElevenLabsConnection,
  startLive: startLiveTranscription,
  stopLive: stopLiveTranscription,
  isLiveReady: isLiveTranscriptionReady
};
