import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetKey, mockTranscribe } = vi.hoisted(() => ({
  mockGetKey: vi.fn(),
  mockTranscribe: vi.fn(),
}));
vi.mock('../aiProxyClient', () => ({
  getElevenLabsStreamKey: (...args: unknown[]) => mockGetKey(...args),
  callElevenLabsTranscribe: (...args: unknown[]) => mockTranscribe(...args),
}));

// ---------------------------------------------------------------- browser fakes
class FakeNode {
  connect = vi.fn();
  disconnect = vi.fn();
}
class FakeProcessor extends FakeNode {
  onaudioprocess: ((e: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null = null;
  feed(samples: Float32Array) {
    this.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
  }
}
let lastContext: FakeAudioContext;
class FakeAudioContext {
  sampleRate = 48000;
  state = 'running';
  currentTime = 0;
  destination = {};
  processor = new FakeProcessor();
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => Promise.resolve());
  constructor() { lastContext = this; }
  createMediaStreamSource() { return new FakeNode(); }
  createAnalyser() { return Object.assign(new FakeNode(), { fftSize: 0 }); }
  createScriptProcessor() { return this.processor; }
  createGain() { return Object.assign(new FakeNode(), { gain: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } }); }
  createOscillator() { return Object.assign(new FakeNode(), { frequency: { value: 0 }, start: vi.fn(), stop: vi.fn() }); }
}
class FakeMediaRecorder {
  static isTypeSupported = (type: string) => type === 'audio/mp4'; // like iPhone Safari
  state = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: unknown, options?: { mimeType?: string }) { this.mimeType = options?.mimeType || ''; }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['aac-bytes'], { type: this.mimeType }) });
    this.onstop?.();
  }
}
let lastSocket: FakeWebSocket;
class FakeWebSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = FakeWebSocket.CONNECTING;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) { lastSocket = this; }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = FakeWebSocket.CLOSED; }
  open() { this.readyState = FakeWebSocket.OPEN; this.onopen?.(); }
  receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
}

const getUserMedia = vi.fn();
const fakeStream = { getTracks: () => [{ stop: vi.fn() }] };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const sine = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 10) * 0.5);

describe('elevenLabsSTTService (voice scribe)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getUserMedia.mockResolvedValue(fakeStream);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('WebSocket', FakeWebSocket);
    // test/setup.ts defines navigator.mediaDevices as writable (not configurable).
    (navigator as any).mediaDevices = { getUserMedia };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the microphone immediately, before waiting for the network (iPhone requirement)', async () => {
    mockGetKey.mockReturnValue(new Promise(() => undefined)); // token never arrives
    const svc = await import('../elevenLabsSTTService');

    void svc.startLiveTranscription(vi.fn());
    // Synchronously, in the same tick as the tap:
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(lastContext.resume).toHaveBeenCalled();
  });

  it('records instantly, buffers speech while connecting, then streams it in order with VAD commits', async () => {
    let resolveToken!: (v: { key: string }) => void;
    mockGetKey.mockReturnValue(new Promise((r) => { resolveToken = r; }));
    const svc = await import('../elevenLabsSTTService');
    const onTranscript = vi.fn();

    await svc.startLiveTranscription(onTranscript);
    lastContext.processor.feed(sine(4096)); // spoken before the connection is up
    lastContext.processor.feed(sine(4096));

    resolveToken({ key: 'tok-1' });
    await flush();
    expect(lastSocket.url).toContain('commit_strategy=vad');
    expect(lastSocket.url).toContain('audio_format=pcm_16000');
    expect(lastSocket.url).toContain('token=tok-1');

    lastSocket.open();
    expect(lastSocket.sent).toHaveLength(2); // buffered audio flushed
    lastContext.processor.feed(sine(4096));
    expect(lastSocket.sent).toHaveLength(3); // then streamed live
    expect(lastSocket.sent[0]).toMatchObject({ message_type: 'input_audio_chunk', commit: false, sample_rate: 16000 });

    lastSocket.receive({ message_type: 'partial_transcript', text: 'baby is' });
    lastSocket.receive({ message_type: 'committed_transcript', text: 'Baby is on CPAP.' });
    expect(onTranscript).toHaveBeenCalledWith('baby is', false);
    expect(onTranscript).toHaveBeenCalledWith('Baby is on CPAP.', true);
  });

  it('resamples 48 kHz audio to 16 kHz PCM', async () => {
    mockGetKey.mockResolvedValue({ key: 'tok' });
    const svc = await import('../elevenLabsSTTService');
    await svc.startLiveTranscription(vi.fn());
    await flush();
    lastSocket.open();

    lastContext.processor.feed(sine(4800)); // 100 ms at 48 kHz
    const bytes = atob(lastSocket.sent[0].audio_base_64).length;
    expect(bytes / 2).toBeGreaterThanOrEqual(1595); // ≈1600 samples at 16 kHz
    expect(bytes / 2).toBeLessThanOrEqual(1600);
  });

  it('on stop: asks for the final segment, waits for it, returns the compressed backup recording', async () => {
    mockGetKey.mockResolvedValue({ key: 'tok' });
    const svc = await import('../elevenLabsSTTService');
    await svc.startLiveTranscription(vi.fn());
    await flush();
    lastSocket.open();
    lastSocket.receive({ message_type: 'session_started', session_id: 's1' });

    const stopping = svc.stopLiveTranscription();
    const commit = lastSocket.sent.at(-1);
    expect(commit).toMatchObject({ commit: true, audio_base_64: '' });
    lastSocket.receive({ message_type: 'committed_transcript', text: 'Plan continue.' });

    const result = await stopping;
    expect(result.realtimeWorked).toBe(true);
    expect(result.audio?.type).toBe('audio/mp4'); // iPhone format, not webm
    expect(lastContext.close).toHaveBeenCalled();
  });

  it('turns a blocked microphone into a clear, retryable permission error', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    mockGetKey.mockResolvedValue({ key: 'tok' });
    const svc = await import('../elevenLabsSTTService');

    const error = await svc.startLiveTranscription(vi.fn()).catch((e) => e);
    expect(error).toBeInstanceOf(svc.MicrophoneError);
    expect(error.isPermissionError).toBe(true);
    expect(error.message).toMatch(/Website Settings → Microphone/);
  });

  it('keeps recording without live text when no token is available', async () => {
    mockGetKey.mockRejectedValue(new Error('offline'));
    const svc = await import('../elevenLabsSTTService');
    await svc.startLiveTranscription(vi.fn());
    await flush();
    const result = await svc.stopLiveTranscription();
    expect(result.realtimeWorked).toBe(false);
    expect(result.audio).not.toBeNull();
  });

  it('sends the compressed recording for backup transcription (no WAV blow-up)', async () => {
    mockTranscribe.mockResolvedValue({ transcript: ' Hello ' });
    const svc = await import('../elevenLabsSTTService');
    const text = await svc.transcribeWithElevenLabs(new Blob(['x'], { type: 'audio/mp4;codecs=mp4a.40.2' }));
    expect(text).toBe('Hello');
    expect(mockTranscribe).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'audio/mp4' }));
  });

  it('uses the prefetched token once, then fetches a fresh one', async () => {
    mockGetKey.mockResolvedValueOnce({ key: 'prefetched' }).mockResolvedValueOnce({ key: 'fresh' });
    const svc = await import('../elevenLabsSTTService');
    svc.prefetchRealtimeToken();

    await svc.startLiveTranscription(vi.fn());
    await flush();
    expect(lastSocket.url).toContain('token=prefetched');
    await svc.stopLiveTranscription();

    await svc.startLiveTranscription(vi.fn());
    await flush();
    expect(lastSocket.url).toContain('token=fresh');
    await svc.stopLiveTranscription();
  });
});
