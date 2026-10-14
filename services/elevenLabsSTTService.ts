/**
 * ElevenLabs Speech-to-Text (Scribe) for voice clinical notes.
 *
 * Live path:   microphone → 16 kHz PCM → ElevenLabs realtime WebSocket (single-use
 *              token from the getElevenLabsStreamKey Cloud Function). Segments are
 *              finalised by ElevenLabs on each pause (VAD), so the text is ready the
 *              moment the clinician stops.
 * Backup path: the same audio is also recorded (compressed) and sent to the
 *              elevenLabsTranscribe Cloud Function only if the live path produced
 *              nothing.
 *
 * iPhone/iPad Safari only grants the microphone (and starts audio) when it is
 * requested directly from the user's tap. So startLiveTranscription asks for the
 * microphone and creates the AudioContext synchronously, BEFORE any network call;
 * the realtime token is prefetched and audio spoken while the socket connects is
 * buffered, so nothing is lost and recording starts instantly.
 *
 * API: https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
 */

import { callElevenLabsTranscribe, getElevenLabsStreamKey } from './aiProxyClient';

export const isElevenLabsConfigured = (): boolean => true;

const ELEVENLABS_WS_URL = 'wss://api.elevenlabs.io/v1/speech-to-text/realtime';
const TARGET_SAMPLE_RATE = 16000;
/** Pause length (s) after which ElevenLabs finalises a segment. Range 0.3–3.0. */
const VAD_SILENCE_SECS = 1.2;
/** How long to wait for the last segment to be finalised after Stop. */
const FINAL_COMMIT_WAIT_MS = 1500;
/** ElevenLabs single-use tokens expire after 15 minutes; refresh well before. */
const TOKEN_MAX_AGE_MS = 10 * 60 * 1000;
/** Audio buffered while the socket connects (~85 ms per chunk → ~30 s). */
const MAX_PENDING_CHUNKS = 400;

// ============================================================================
// Realtime token (prefetched so starting is instant)
// ============================================================================

let prefetchedToken: { promise: Promise<string | null>; at: number } | null = null;

const fetchToken = (): Promise<string | null> =>
  getElevenLabsStreamKey()
    .then(({ key }) => key || null)
    .catch((error) => {
      console.warn('ElevenLabs realtime token unavailable; will transcribe after recording.', error);
      return null;
    });

/** Call when the voice note screen opens, so the token is ready before the tap. */
export const prefetchRealtimeToken = (): void => {
  if (prefetchedToken && Date.now() - prefetchedToken.at < TOKEN_MAX_AGE_MS) return;
  prefetchedToken = { promise: fetchToken(), at: Date.now() };
};

/** Tokens are single-use: hand out the prefetched one once, else fetch a new one. */
const takeRealtimeToken = (): Promise<string | null> => {
  const cached = prefetchedToken && Date.now() - prefetchedToken.at < TOKEN_MAX_AGE_MS ? prefetchedToken.promise : null;
  prefetchedToken = null;
  return cached ? cached.then((token) => token ?? fetchToken()) : fetchToken();
};

// ============================================================================
// Microphone errors in plain language
// ============================================================================

const microphoneErrorMessage = (name: string | undefined, fallback?: string): string => {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Microphone access was blocked. Tap the microphone button to try again. If it is still blocked, allow the ' +
        'microphone for this site — on iPhone: tap "aA" in the address bar → Website Settings → Microphone → Allow ' +
        '(or Settings → Safari → Microphone).';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The microphone is busy — another app or a call may be using it. Close it and try again.';
    default:
      return fallback || 'Could not access the microphone.';
  }
};

/** Error thrown by startLiveTranscription; `micErrorName` is the browser's error name. */
export class MicrophoneError extends Error {
  constructor(public readonly micErrorName: string | undefined, message: string) {
    super(message);
    this.name = 'MicrophoneError';
  }

  /** The browser refused the request (not a hardware problem): retrying from a tap usually works. */
  get isPermissionError(): boolean {
    return this.micErrorName === 'NotAllowedError' || this.micErrorName === 'SecurityError';
  }
}

// ============================================================================
// Audio helpers
// ============================================================================

/**
 * Streaming linear-interpolation resampler (device rate, usually 44.1/48 kHz → 16 kHz)
 * with a light low-pass to limit aliasing. Keeps state between buffers so there are
 * no clicks at chunk boundaries.
 */
const createDownsampler = (inputRate: number, outputRate: number) => {
  const ratio = inputRate / outputRate;
  const alpha = ratio > 1 ? 1 - Math.exp((-2 * Math.PI * (outputRate * 0.45)) / inputRate) : 1;
  let position = 0; // position of the next output sample, in input samples, relative to the current buffer
  let previous = 0; // last (filtered) sample of the previous buffer
  let lowpass = 0;

  return (input: Float32Array): Int16Array => {
    const filtered = new Float32Array(input.length);
    for (let i = 0; i < input.length; i++) {
      lowpass += alpha * (input[i] - lowpass);
      filtered[i] = lowpass;
    }

    const output: number[] = [];
    while (Math.floor(position) + 1 < filtered.length) {
      const index = Math.floor(position);
      const fraction = position - index;
      const a = index < 0 ? previous : filtered[index];
      const b = filtered[index + 1];
      const sample = Math.max(-1, Math.min(1, a + (b - a) * fraction));
      output.push(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
      position += ratio;
    }
    position -= filtered.length;
    previous = filtered[filtered.length - 1] ?? previous;
    return Int16Array.from(output);
  };
};

const int16ToBase64 = (pcm: Int16Array): string => {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

/** Compressed format the browser can record: Opus/WebM (Chrome, Android) or AAC/MP4 (iPhone). */
const pickRecorderMimeType = (): string | undefined => {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((type) =>
    MediaRecorder.isTypeSupported(type)
  );
};

// ============================================================================
// Live session
// ============================================================================

interface LiveSession {
  stream: MediaStream;
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  processor: ScriptProcessorNode;
  sink: GainNode;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  mimeType: string;
  socket: WebSocket | null;
  /** Audio captured before the socket opened; null once flushed (or if live is off). */
  pending: string[] | null;
  realtimeWorked: boolean;
  realtimeFailed: boolean;
  finalCommit: (() => void) | null;
  closed: boolean;
}

let session: LiveSession | null = null;

const sendAudio = (socket: WebSocket, audioBase64: string, commit: boolean) => {
  socket.send(JSON.stringify({
    message_type: 'input_audio_chunk',
    audio_base_64: audioBase64,
    commit,
    sample_rate: TARGET_SAMPLE_RATE,
  }));
};

const SOFT_ERRORS = new Set(['insufficient_audio_activity', 'commit_throttled']);

const teardown = (s: LiveSession) => {
  s.closed = true;
  s.processor.onaudioprocess = null;
  [s.source, s.analyser, s.processor, s.sink].forEach((node) => {
    try { node.disconnect(); } catch { /* already disconnected */ }
  });
  if (s.recorder && s.recorder.state !== 'inactive') {
    try { s.recorder.stop(); } catch { /* ignore */ }
  }
  if (s.socket && s.socket.readyState <= WebSocket.OPEN) {
    try { s.socket.close(); } catch { /* ignore */ }
  }
  s.stream.getTracks().forEach((track) => track.stop());
  s.context.close().catch(() => undefined);
};

/**
 * Start recording with live transcription. MUST be called directly from a user tap
 * (or right after one) — see the file header.
 *
 * @returns the microphone stream. Recording has started when this resolves; audio is
 *          buffered until the live connection is ready.
 */
export const startLiveTranscription = async (
  onTranscript: (text: string, isFinal: boolean) => void,
  onError?: (error: string) => void,
  onReady?: () => void
): Promise<MediaStream> => {
  if (session) {
    teardown(session);
    session = null;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new MicrophoneError(undefined, 'This browser cannot record audio. Please use Safari or Chrome.');
  }

  // ---- Everything that needs the user's tap happens synchronously, before any await ----
  const micPromise = navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioContextClass();
  context.resume().catch(() => undefined);
  const tokenPromise = takeRealtimeToken();

  let stream: MediaStream;
  try {
    stream = await micPromise;
  } catch (error) {
    context.close().catch(() => undefined);
    const name = (error as DOMException)?.name;
    throw new MicrophoneError(name, microphoneErrorMessage(name, (error as Error)?.message));
  }
  if (context.state === 'suspended') context.resume().catch(() => undefined);

  // Backup recording (compressed), in 1 s pieces so nothing is lost if the tab is closed.
  const preferredType = pickRecorderMimeType();
  let recorder: MediaRecorder | null = null;
  try {
    recorder = preferredType ? new MediaRecorder(stream, { mimeType: preferredType }) : new MediaRecorder(stream);
  } catch {
    try { recorder = new MediaRecorder(stream); } catch { recorder = null; }
  }

  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 64;
  const processor = context.createScriptProcessor(4096, 1, 1);
  const sink = context.createGain();
  sink.gain.value = 0; // the processor must reach the output to run; keep it silent
  source.connect(analyser);
  source.connect(processor);
  processor.connect(sink);
  sink.connect(context.destination);

  const s: LiveSession = {
    stream, context, source, analyser, processor, sink,
    recorder,
    chunks: [],
    mimeType: recorder?.mimeType || preferredType || 'audio/webm',
    socket: null,
    pending: [],
    realtimeWorked: false,
    realtimeFailed: false,
    finalCommit: null,
    closed: false,
  };
  session = s;

  if (recorder) {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) s.chunks.push(event.data);
    };
    recorder.start(1000);
  }

  const downsample = createDownsampler(context.sampleRate, TARGET_SAMPLE_RATE);
  processor.onaudioprocess = (event) => {
    if (s.closed) return;
    const pcm = downsample(event.inputBuffer.getChannelData(0));
    if (pcm.length === 0) return;
    const chunk = int16ToBase64(pcm);
    if (s.socket && s.socket.readyState === WebSocket.OPEN && s.pending === null) {
      sendAudio(s.socket, chunk, false);
    } else if (s.pending) {
      s.pending.push(chunk);
      if (s.pending.length > MAX_PENDING_CHUNKS) s.pending.shift();
    }
  };

  // ---- Live connection (does not block recording) ----
  const reportLiveFailure = (message: string) => {
    if (s.realtimeFailed || s.closed) return;
    s.realtimeFailed = true;
    s.pending = null;
    console.warn('Live transcription stopped:', message);
    onError?.('Live text paused — your recording is still being captured and will be transcribed when you stop.');
  };

  void tokenPromise.then((token) => {
    if (s.closed) return;
    if (!token) {
      s.pending = null; // no live text; the backup recording is transcribed on Stop
      return;
    }

    const params = new URLSearchParams({
      model_id: 'scribe_v2_realtime',
      token,
      audio_format: 'pcm_16000',
      language_code: 'en',
      commit_strategy: 'vad',
      vad_silence_threshold_secs: String(VAD_SILENCE_SECS),
    });

    let socket: WebSocket;
    try {
      socket = new WebSocket(`${ELEVENLABS_WS_URL}?${params.toString()}`);
    } catch (error) {
      reportLiveFailure(String(error));
      return;
    }
    s.socket = socket;

    socket.onopen = () => {
      if (s.closed) return;
      const queued = s.pending || [];
      queued.forEach((chunk) => sendAudio(socket, chunk, false));
      s.pending = null;
    };

    socket.onmessage = (event) => {
      let data: { message_type?: string; text?: string; error?: string; message?: string; warning?: string };
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      const type = data.message_type || '';
      if (type === 'session_started') {
        s.realtimeWorked = true;
      } else if (type === 'partial_transcript') {
        if (data.text) onTranscript(data.text, false);
      } else if (type === 'committed_transcript') {
        s.realtimeWorked = true;
        if (data.text) onTranscript(data.text, true);
        const resolveCommit = s.finalCommit;
        if (resolveCommit) {
          s.finalCommit = null;
          resolveCommit();
        }
      } else if (type === 'warning') {
        console.warn('ElevenLabs warning:', data.warning);
      } else if (type.includes('error') || type.includes('exceeded') || type.includes('limited') ||
                 type.includes('overflow') || type.includes('exhausted') || type === 'invalid_request' ||
                 type === 'unaccepted_terms' || SOFT_ERRORS.has(type)) {
        if (SOFT_ERRORS.has(type)) return;
        reportLiveFailure(`${type}: ${data.error || data.message || ''}`);
      }
    };

    socket.onerror = () => reportLiveFailure('WebSocket error');
    socket.onclose = (event) => {
      if (!s.closed && event.code !== 1000) reportLiveFailure(`WebSocket closed (${event.code})`);
    };
  });

  onReady?.();
  return stream;
};

/** Analyser for the recording waveform (shares the live session's audio graph). */
export const getLiveAnalyser = (): AnalyserNode | null => session?.analyser ?? null;

/** Short "ready" beep through the session's (already unlocked) audio context. */
export const playReadyBeep = (): void => {
  const context = session?.context;
  if (!context) return;
  try {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 800;
    gain.gain.setValueAtTime(0.25, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, context.currentTime + 0.2);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.2);
  } catch {
    /* a missing beep must never break recording */
  }
};

export interface LiveStopResult {
  /** Compressed backup recording (null if the browser could not record). */
  audio: Blob | null;
  /** True if the live connection delivered transcripts without failing. */
  realtimeWorked: boolean;
}

/** Stop recording: finalise the last live segment (briefly) and return the backup audio. */
export const stopLiveTranscription = async (): Promise<LiveStopResult> => {
  const s = session;
  if (!s) return { audio: null, realtimeWorked: false };
  session = null;

  // Stop feeding audio before asking for the final segment.
  s.processor.onaudioprocess = null;

  const commitPromise = new Promise<void>((resolve) => {
    const socket = s.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || s.realtimeFailed) {
      resolve();
      return;
    }
    s.finalCommit = resolve;
    try {
      sendAudio(socket, '', true);
    } catch {
      resolve();
      return;
    }
    setTimeout(resolve, FINAL_COMMIT_WAIT_MS);
  });

  const audioPromise = new Promise<Blob | null>((resolve) => {
    const recorder = s.recorder;
    const build = () => (s.chunks.length ? new Blob(s.chunks, { type: recorder?.mimeType || s.mimeType }) : null);
    if (!recorder || recorder.state === 'inactive') {
      resolve(build());
      return;
    }
    recorder.onstop = () => resolve(build());
    try {
      recorder.stop();
    } catch {
      resolve(build());
    }
  });

  const [audio] = await Promise.all([audioPromise, commitPromise]);
  s.finalCommit = null;
  const realtimeWorked = s.realtimeWorked && !s.realtimeFailed;
  teardown(s);
  return { audio, realtimeWorked };
};

/** Abandon recording immediately (screen closed without saving). */
export const cancelLiveTranscription = (): void => {
  if (!session) return;
  teardown(session);
  session = null;
};

export const isLiveTranscriptionReady = (): boolean => session !== null && !session.closed;

// ============================================================================
// Backup: transcribe a finished recording
// ============================================================================

/**
 * Transcribe a recording with ElevenLabs Scribe (via the elevenLabsTranscribe Cloud
 * Function). The compressed recording is sent as-is — converting it to WAV used to
 * make uploads ~10x larger and hit the request size limit on longer notes.
 */
export const transcribeWithElevenLabs = async (
  audioBlob: Blob,
  onProgress?: (status: string) => void
): Promise<string> => {
  try {
    onProgress?.('Uploading audio...');
    const mimeType = (audioBlob.type || 'audio/webm').split(';')[0].trim();
    const audioBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(audioBlob);
    });

    onProgress?.('Transcribing with ElevenLabs Scribe...');
    const { transcript } = await callElevenLabsTranscribe({ audioBase64, mimeType });
    if (!transcript) throw new Error('No speech was recognised');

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

/** Checks that the server can issue realtime tokens (does not consume a prefetched one). */
export const testElevenLabsConnection = async (): Promise<boolean> => Boolean(await fetchToken());

export default {
  transcribe: transcribeWithElevenLabs,
  isConfigured: isElevenLabsConfigured,
  testConnection: testElevenLabsConnection,
  startLive: startLiveTranscription,
  stopLive: stopLiveTranscription,
  cancelLive: cancelLiveTranscription,
  isLiveReady: isLiveTranscriptionReady,
};
