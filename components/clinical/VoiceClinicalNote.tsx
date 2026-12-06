import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ProgressNote, Patient, VoiceNoteSource } from '../../types';
import {
  isElevenLabsConfigured,
  startLiveTranscription,
  stopLiveTranscription,
  cancelLiveTranscription,
  prefetchRealtimeToken,
  getLiveAnalyser,
  playReadyBeep,
  transcribeWithElevenLabs,
  MicrophoneError
} from '../../services/elevenLabsSTTService';
import {
  Mic, Square, FileText, RefreshCw, X, Plus, Edit3,
  Volume2, Pause, Play, Trash2, Save, Wand2, Stethoscope, Radio, Loader2
} from 'lucide-react';
import { showToast } from '../../utils/toast';
import {
  buildVoiceSource,
  draftNoteFromDictation,
  progressNoteFrom,
  recheckEditedNote,
  warmNoteWriter,
} from '../../services/clinicalNote/voiceNote';
import NoteCheckPanel from './NoteCheckPanel';

/** A note that keeps the dictation as spoken, when the AI note writer is unavailable. */
const dictationOnlyNote = (transcript: string): string =>
  `CLINICAL PROGRESS NOTE\nDictation, saved as spoken (the AI note writer was unavailable)\n\n${transcript.trim()}`;

interface VoiceClinicalNoteProps {
  patient?: Patient;
  onSave: (note: ProgressNote) => void;
  onCancel: () => void;
  onUpdatePatient?: (patient: Patient) => void; // Callback to update patient data (e.g., medications)
  existingNote?: ProgressNote;
  userEmail?: string;
  userName?: string;
  autoStart?: boolean; // Auto-start recording on mount
  onBackgroundSave?: (patientId: string, note: ProgressNote) => void; // For background processing
  onProcessingStart?: (patientId: string, patientName: string) => string; // Called immediately when Done clicked, returns saveId
  onProcessingComplete?: (saveId: string, patientId: string, note: ProgressNote) => void | Promise<void>; // Called when processing done
  onProcessingError?: (saveId: string, error: string) => void; // Called on error
}

interface RecordingSession {
  id: string;
  transcript: string;
  duration: number;
  timestamp: Date;
}


/**
 * VoiceClinicalNote - World-Class Voice Clinical Documentation
 *
 * State-of-the-art features:
 * - ElevenLabs Scribe for medical speech-to-text
 * - Real-time streaming transcription
 * - Audio waveform visualization
 * - Multiple recording sessions with append mode
 * - Editable formatted note
 * - AI-assisted clinical note formatting
 * - Advanced medical terminology recognition
 */
const VoiceClinicalNote: React.FC<VoiceClinicalNoteProps> = ({
  patient,
  onSave,
  onCancel,
  onUpdatePatient,
  existingNote,
  userEmail,
  userName,
  autoStart = true, // Default to auto-start
  onBackgroundSave,
  onProcessingStart,
  onProcessingComplete,
  onProcessingError
}) => {
  // Core states
  const [isRecording, setIsRecording] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<'transcribing' | 'formatting' | 'enhancing' | ''>('');
  const [recordingTime, setRecordingTime] = useState(0);

  // Transcription states
  const [liveTranscript, setLiveTranscript] = useState('');
  const [transcriptionStatus, setTranscriptionStatus] = useState('');
  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [combinedTranscript, setCombinedTranscript] = useState('');

  // Note states
  const [formattedNote, setFormattedNote] = useState<string>(existingNote?.note || '');
  const [isEditing, setIsEditing] = useState(false);
  const [editableNote, setEditableNote] = useState('');
  // Where the note under review came from, and what to check in it.
  const [draftVoice, setDraftVoice] = useState<VoiceNoteSource | undefined>(existingNote?.voice);
  const author = { name: userName || userEmail || '', email: userEmail || '' };

  // UI states
  const [error, setError] = useState('');
  // Auto-start was refused by the browser (iPhone needs a direct tap): invite a tap, not an error.
  const [tapToStart, setTapToStart] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showSessions, setShowSessions] = useState(true);
  const [audioLevels, setAudioLevels] = useState<number[]>(new Array(32).fill(0));

  // Refs
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const finalTranscriptRef = useRef<string>('');
  // Latest not-yet-finalised live text; used if the last segment is not finalised in time.
  const partialTranscriptRef = useRef<string>('');
  const autoStartedRef = useRef(false);
  // Set when the note is handed to background processing, so unmount does not cut the recording.
  const handedOffRef = useRef(false);
  const submissionStartedRef = useRef(false);

  // Check ElevenLabs configuration on mount
  useEffect(() => {
    // Fetch the live-transcription token now, so tapping record starts instantly,
    // and wake the note writer so the note is ready soon after Done.
    prefetchRealtimeToken();
    warmNoteWriter();

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
      // Closed without saving: release the microphone (unless a save is finishing in the background).
      if (!handedOffRef.current) {
        cancelLiveTranscription();
      }
    };
  }, []);

  // Auto-start recording on mount - Start immediately but show connecting status
  useEffect(() => {
    if (autoStart && !existingNote && !autoStartedRef.current) {
      autoStartedRef.current = true;
      console.log('🚀 Auto-starting recording...');
      // Runs right after the tap that opened this screen. If the browser still
      // refuses (iPhone), startRecording shows a "tap to start" prompt instead.
      startRecording('auto');
    }
  }, [autoStart, existingNote]);

  // Simple audio visualization (no silence detection)
  const startAudioVisualization = () => {
    try {
      // Reuse the recording's audio graph: a second AudioContext would start
      // muted on iPhone because it is not created inside the tap.
      analyserRef.current = getLiveAnalyser();
      if (!analyserRef.current) return;

      const bufferLength = analyserRef.current.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const updateLevels = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        const levels = Array.from(dataArray).map(v => v / 255);
        setAudioLevels(levels);
        animationFrameRef.current = requestAnimationFrame(updateLevels);
      };

      updateLevels();
    } catch (err) {
      console.error('Audio visualization error:', err);
    }
  };

  const stopAudioVisualization = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    setAudioLevels(new Array(32).fill(0));
  };

  // Format time display
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Current date and time (24-hour clock).
  const getCurrentDateTime = () => {
    const now = new Date();
    const date = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return { date, time };
  };

  // Start recording with real-time ElevenLabs transcription
  // `trigger` is 'auto' for the automatic start on open; button clicks pass their event.
  const startRecording = async (trigger?: unknown) => {
    if (isRecording || isInitializing) return;
    const isAutoStart = trigger === 'auto';

    setError('');
    setTapToStart(false);
    setLiveTranscript('');
    setRecordingTime(0);
    setIsInitializing(true);
    finalTranscriptRef.current = '';
    partialTranscriptRef.current = '';

    if (!isElevenLabsConfigured()) {
      setError('ElevenLabs not configured.');
      setIsInitializing(false);
      return;
    }

    try {
      // Start ElevenLabs live transcription - returns the stream for visualization
      const stream = await startLiveTranscription(
        // onTranscript callback
        (transcript: string, isFinal: boolean) => {
          if (isFinal) {
            finalTranscriptRef.current = finalTranscriptRef.current
              ? `${finalTranscriptRef.current} ${transcript}`
              : transcript;
            partialTranscriptRef.current = '';
            setLiveTranscript(finalTranscriptRef.current);
          } else {
            partialTranscriptRef.current = transcript;
            setLiveTranscript(
              finalTranscriptRef.current
                ? `${finalTranscriptRef.current} ${transcript}`
                : transcript
            );
          }
        },
        // onError callback
        (error: string) => {
          console.error('Transcription error:', error);
          setError(error);
        }
      );

      // Use the same stream for visualization
      mediaStreamRef.current = stream;
      startAudioVisualization();

      // Ready!
      setIsInitializing(false);
      setIsRecording(true);
      playReadyBeep();

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (err) {
      console.error('Failed to start:', err);
      setIsInitializing(false);
      if (isAutoStart && err instanceof MicrophoneError && err.isPermissionError) {
        // iPhone only allows the microphone straight from a tap: ask for one.
        setTapToStart(true);
        return;
      }
      setError(err instanceof MicrophoneError ? err.message : 'Could not start recording: ' + (err as Error).message);
    }
  };

  /** Everything heard so far: finalised segments + the latest unfinalised one. */
  const currentLiveText = (): string =>
    [finalTranscriptRef.current, partialTranscriptRef.current].map((part) => part.trim()).filter(Boolean).join(' ');

  // Pause recording
  const pauseRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    setIsPaused(true);
  };

  // Resume recording
  const resumeRecording = () => {
    timerRef.current = setInterval(() => {
      setRecordingTime(prev => prev + 1);
    }, 1000);
    setIsPaused(false);
  };

  // The note from a dictation: written by AI and checked. If the AI is unavailable,
  // the dictation is kept as spoken rather than lost.
  const noteFromDictation = async (transcript: string): Promise<ProgressNote> => {
    if (!patient?.id) throw new Error('Patient must be saved before creating a voice note');
    try {
      const drafted = await draftNoteFromDictation(patient, transcript);
      return progressNoteFrom(drafted.text, drafted.voice, author);
    } catch (err) {
      console.error('AI note writer unavailable; saving the dictation as spoken.', err);
      showToast('warning', 'The AI note writer was unavailable, so your dictation was saved as spoken.');
      const text = dictationOnlyNote(transcript);
      return progressNoteFrom(text, buildVoiceSource(text, transcript, patient), author);
    }
  };

  // Background: write and check the note after the screen has closed.
  const processNoteInBackground = async (transcript: string, saveId: string) => {
    try {
      const progressNote = await noteFromDictation(transcript);
      if (onProcessingComplete && patient?.id) {
        await onProcessingComplete(saveId, patient.id, progressNote);
      }
    } catch (err) {
      console.error('Background note failed:', err);
      onProcessingError?.(saveId, (err as Error).message);
    }
  };

  // Process ALL in background - transcription (if needed) + note formatting - runs after modal closes immediately
  const processAllInBackground = async (saveId: string, currentTranscript: string) => {
    console.log('🔄 Processing ALL in background...');

    let transcript = currentTranscript;

    // Stop and give ElevenLabs a moment to finalise the last segment. The callback
    // updates the transcript refs while stopLiveTranscription is awaiting it.
    const { audio: audioBlob } = await stopLiveTranscription();
    transcript = currentLiveText() || transcript;

    // Only if live text produced nothing: transcribe the backup recording.
    if (audioBlob && audioBlob.size > 0 && (!transcript || transcript.length < 3)) {
      console.log('🔄 Background: no live text - transcribing the recording');
      try {
        const batchTranscript = await transcribeWithElevenLabs(audioBlob, (status) => {
          console.log('Background transcription status:', status);
        });
        if (batchTranscript && batchTranscript.trim()) {
          transcript = batchTranscript.trim();
        }
      } catch (err) {
        console.error('Background batch transcription failed:', err);
        if (onProcessingError) {
          onProcessingError(saveId, 'Transcription failed: ' + (err as Error).message);
        }
        return;
      }
    }

    // Check if we have a valid transcript
    if (!transcript || transcript.length < 3) {
      console.error('Background: No valid transcript');
      if (onProcessingError) {
        onProcessingError(saveId, 'No speech detected. Please try again.');
      }
      return;
    }

    console.log('Background transcription completed');

    // Now format the clinical note
    await processNoteInBackground(transcript, saveId);
  };

  // Stop, Generate, and Save - ALL IN ONE (with immediate background indicator)
  const stopAndSaveNote = async () => {
    if (submissionStartedRef.current) return;
    submissionStartedRef.current = true;
    console.log('🛑 Stop → Generate → Save');

    // =====================================================================
    // IMMEDIATE BACKGROUND INDICATOR - Show indicator & close modal FIRST
    // This must happen BEFORE any cleanup to ensure instant response on mobile
    // =====================================================================
    if (onProcessingStart && patient?.id) {
      // Capture transcript BEFORE any cleanup
      const currentTranscript = currentLiveText();

      // Show indicator IMMEDIATELY
      const saveId = onProcessingStart(patient.id, patient.name);
      console.log('📤 Processing started IMMEDIATELY, saveId:', saveId);

      // Close modal IMMEDIATELY so user can proceed to next patient.
      // The recording keeps running until processAllInBackground stops it.
      handedOffRef.current = true;
      onCancel();

      // NOW do cleanup and processing in background (after modal is closed)
      setTimeout(() => {
        // Stop recording cleanup
        if (timerRef.current) {
          clearInterval(timerRef.current);
        }
        stopAudioVisualization();

        // Do ALL processing in background (transcription if needed + note formatting)
        processAllInBackground(saveId, currentTranscript);
      }, 0);

      return;
    }

    // Fallback: Original flow if onProcessingStart not provided
    // 1. STOP RECORDING
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    stopAudioVisualization();
    setIsRecording(false);

    // Fallback: Original flow if onProcessingStart not provided
    // Stop live transcription and await the provider's final commit.
    setTranscriptionStatus('Processing audio...');
    const { audio: audioBlob } = await stopLiveTranscription();
    finalTranscriptRef.current = currentLiveText();
    partialTranscriptRef.current = '';

    // Only if live text produced nothing: transcribe the backup recording.
    if (audioBlob && audioBlob.size > 0 && finalTranscriptRef.current.length < 3) {
      console.log('🔄 No live text - transcribing the recording');
      try {
        setTranscriptionStatus('Transcribing audio...');
        const batchTranscript = await transcribeWithElevenLabs(audioBlob, (status) => {
          setTranscriptionStatus(status);
        });
        if (batchTranscript && batchTranscript.trim()) {
          finalTranscriptRef.current = batchTranscript;
        }
      } catch (err) {
        console.error('Batch transcription failed:', err);
        setError('Transcription failed: ' + (err as Error).message);
        setTranscriptionStatus('');
        submissionStartedRef.current = false;
        return;
      }
    }

    setTranscriptionStatus('');
    const transcript = finalTranscriptRef.current.trim();
    console.log('Transcription completed');

    if (!transcript || transcript.length < 3) {
      setError('No speech detected. Please speak clearly and try again.');
      finalTranscriptRef.current = '';
      submissionStartedRef.current = false;
      return;
    }

    // 2. Write the note, check it against the dictation, and save it.
    setIsProcessing(true);
    setProcessingStep('formatting');
    try {
      const progressNote = await noteFromDictation(transcript);
      setIsProcessing(false);
      finalTranscriptRef.current = '';
      if (onBackgroundSave && patient?.id) {
        // Close now; the page saves in the background.
        onBackgroundSave(patient.id, progressNote);
        onCancel();
      } else {
        await onSave(progressNote);
        showToast('success', 'Note saved');
        setTimeout(() => onCancel(), 500);
      }
    } catch (err) {
      console.error('Voice note failed:', err);
      setError('Failed: ' + (err as Error).message);
      setIsProcessing(false);
      submissionStartedRef.current = false;
    }
  };

  // Generate the formatted clinical note
  const generateFormattedNote = async () => {
    if (!combinedTranscript && sessions.length === 0) {
      setError('No recordings to process. Please record first.');
      return;
    }

    const fullTranscript = combinedTranscript || sessions.map(s => s.transcript).join(' ');

    if (!fullTranscript.trim()) {
      setError('No transcript available. Please record again.');
      return;
    }

    setIsProcessing(true);
    setProcessingStep('formatting');
    await generateNoteFromText(fullTranscript);
  };

  // Write the note for review (multi-recording mode).
  const generateNoteFromText = async (fullTranscript: string) => {
    setIsProcessing(true);
    setProcessingStep('formatting');
    try {
      if (!patient?.id) throw new Error('Patient must be saved before creating a voice note');
      const drafted = await draftNoteFromDictation(patient, fullTranscript);
      setDraftVoice(drafted.voice);
      setFormattedNote(drafted.text);
      setEditableNote(drafted.text);
    } catch (err) {
      console.error('Note writing failed:', err);
      setError('Could not write the note. Please try again.');
    } finally {
      setIsProcessing(false);
      setProcessingStep('');
    }
  };

  // Delete a recording session
  const deleteSession = (sessionId: string) => {
    setSessions(prev => prev.filter(s => s.id !== sessionId));
    // Recalculate combined transcript
    const remaining = sessions.filter(s => s.id !== sessionId);
    setCombinedTranscript(remaining.map(s => s.transcript).join(' '));
  };

  // Save the reviewed note (re-checked against the dictation if it was edited).
  const handleSave = async () => {
    if (isSaving) return;
    const noteToSave = (isEditing ? editableNote : formattedNote).trim();
    if (!noteToSave) {
      setError('No note content to save. Please generate a note first.');
      return;
    }
    setIsSaving(true);
    try {
      const checked = recheckEditedNote(noteToSave, draftVoice || existingNote?.voice, patient);
      const progressNote = progressNoteFrom(checked.text, checked.voice, author, existingNote?.id);
      await onSave(progressNote);
      setTimeout(() => onCancel(), 500);
    } catch (err) {
      console.error('Failed to save note:', err);
      setError('Failed to save note: ' + (err as Error).message);
      setIsSaving(false);
    }
  };

  // Clear everything
  const handleClear = () => {
    setSessions([]);
    setCombinedTranscript('');
    setFormattedNote('');
    setEditableNote('');
    setDraftVoice(undefined);
    setLiveTranscript('');
    setError('');
    setIsEditing(false);
  };

  // Toggle edit mode
  const toggleEdit = () => {
    if (!isEditing) {
      setEditableNote(formattedNote);
    }
    setIsEditing(!isEditing);
  };

  const { date, time } = getCurrentDateTime();

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-600 to-blue-700 text-white px-4 py-4 shadow-lg">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-white/20 backdrop-blur-sm rounded-xl flex items-center justify-center">
              <Stethoscope className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Voice Clinical Note</h1>
              <div className="flex items-center gap-2">
                <p className="text-blue-100 text-xs">{patient?.name} | {patient?.unit || 'NICU'} | {date}</p>
              </div>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto p-4 pb-32">
        {/* Recording Interface */}
        {!formattedNote && (
          <>
            {/* Audio Waveform Visualization - shows during init AND recording */}
            {(isInitializing || isRecording) && (
              <div className="mb-4 bg-white rounded-2xl p-4 shadow-sm border border-slate-200">
                <div className="flex items-center justify-center gap-0.5 h-12">
                  {audioLevels.slice(0, 32).map((level, i) => (
                    <motion.div
                      key={i}
                      className={`w-1.5 rounded-full ${isInitializing ? 'bg-gradient-to-t from-violet-500 to-violet-400' : 'bg-gradient-to-t from-red-500 to-red-400'}`}
                      animate={{ height: isInitializing ? Math.max(4, Math.sin(Date.now() / 200 + i) * 20 + 20) : Math.max(4, level * 50) }}
                      transition={{ duration: 0.1 }}
                    />
                  ))}
                </div>
                <div className="text-center mt-2">
                  <span className="text-xl font-bold text-slate-800 font-mono">
                    {formatTime(recordingTime)}
                  </span>
                  <span className={`ml-2 text-xs font-medium animate-pulse ${isInitializing ? 'text-violet-500' : 'text-red-500'}`}>
                    {isInitializing ? 'STARTING' : 'REC'}
                  </span>
                </div>

                </div>
            )}

            {/* Recording indicator with DONE button */}
            {(isInitializing || isRecording) && !isProcessing && (
              <div className="flex flex-col items-center py-4">
                <div className={`w-16 h-16 rounded-full flex items-center justify-center ${
                  isInitializing ? 'bg-violet-500' : 'bg-red-500 animate-pulse'
                }`}>
                  {isInitializing ? (
                    <Loader2 className="w-8 h-8 text-white animate-spin" />
                  ) : (
                    <Mic className="w-8 h-8 text-white" />
                  )}
                </div>
                <p className="mt-3 text-slate-500 text-sm">
                  {isInitializing ? 'Connecting...' : 'Speak now...'}
                </p>
                {!isInitializing && !liveTranscript && (
                  <p className="mt-1 max-w-xs text-center text-xs text-slate-400">
                    Say events, vitals, support, feeds and examination, then each problem with its plan.
                  </p>
                )}

                {/* Live transcript preview */}
                {liveTranscript && (
                  <div className="mt-3 px-4 py-2 bg-blue-50 rounded-lg max-w-md">
                    <p className="text-sm text-blue-800 italic">{liveTranscript}</p>
                  </div>
                )}

                {/* DONE Button - Stop, Generate, Save all in one */}
                {isRecording && !isInitializing && (
                  <motion.button
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={stopAndSaveNote}
                    className="mt-6 px-8 py-4 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white text-lg font-bold rounded-2xl shadow-xl flex items-center gap-3 transition-all"
                  >
                    <Save className="w-5 h-5" />
                    Done
                  </motion.button>
                )}
              </div>
            )}

            {/* Processing indicator */}
            {isProcessing && (
              <div className="flex flex-col items-center py-8">
                <div className="w-20 h-20 rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 flex items-center justify-center shadow-xl">
                  <Loader2 className="w-10 h-10 text-white animate-spin" />
                </div>
                <p className="mt-4 text-lg font-semibold text-slate-700">
                  {processingStep === 'formatting' ? 'Generating note...' : 'Saving...'}
                </p>
                <p className="mt-1 text-sm text-slate-500">This will take a few seconds</p>
              </div>
            )}

            {/* Show record button only when not recording and no sessions */}
            {!isInitializing && !isRecording && !isProcessing && sessions.length === 0 && !formattedNote && (
              <div className="flex flex-col items-center py-6">
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={startRecording}
                  className="w-24 h-24 rounded-full shadow-xl flex flex-col items-center justify-center bg-gradient-to-br from-blue-500 to-blue-700 shadow-blue-200 hover:shadow-2xl"
                >
                  <Mic className="w-8 h-8 text-white" />
                  <span className="text-white text-xs font-medium mt-1">REC</span>
                </motion.button>
                {tapToStart && (
                  <p className="mt-4 text-center text-base font-semibold text-slate-700" role="status">
                    Tap the microphone to start recording
                  </p>
                )}
              </div>
            )}

            {/* Recording Sessions */}
            {sessions.length > 0 && (
              <div className="mt-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-500" />
                    Recordings ({sessions.length})
                  </h3>
                  <button
                    onClick={() => setShowSessions(!showSessions)}
                    className="text-xs text-blue-600 hover:text-blue-700"
                  >
                    {showSessions ? 'Hide' : 'Show'}
                  </button>
                </div>

                <AnimatePresence>
                  {showSessions && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="space-y-2"
                    >
                      {sessions.map((session, index) => (
                        <motion.div
                          key={session.id}
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm"
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-xs font-bold text-blue-600">#{index + 1}</span>
                                <span className="text-xs text-slate-400">{formatTime(session.duration)}</span>
                              </div>
                              <p className="text-sm text-slate-700 leading-relaxed">{session.transcript}</p>
                            </div>
                            <button
                              onClick={() => deleteSession(session.id)}
                              className="ml-2 p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </motion.div>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Generate Button */}
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={generateFormattedNote}
                  disabled={isProcessing}
                  className="mt-4 w-full py-4 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white rounded-xl font-semibold flex items-center justify-center gap-2 shadow-lg shadow-blue-200 disabled:opacity-50 transition-all"
                >
                  {isProcessing ? (
                    <>
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>
                        {processingStep === 'transcribing' ? 'Transcribing...' : 'Generating Note...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-5 h-5" />
                      Generate Clinical Note
                    </>
                  )}
                </motion.button>

                {/* Add More Recording Button */}
                {!isRecording && (
                  <button
                    onClick={startRecording}
                    disabled={isInitializing}
                    className={`mt-2 w-full py-3 rounded-xl font-medium flex items-center justify-center gap-2 transition-all ${
                      isInitializing
                        ? 'bg-slate-200 text-slate-400 cursor-wait'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {isInitializing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Starting...
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        Add Another Recording
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* Processing State */}
        {isProcessing && (
          <div className="mt-8 flex flex-col items-center">
            <div className="relative">
              <div className="w-20 h-20 border-4 border-blue-200 rounded-full" />
              <div className="absolute top-0 left-0 w-20 h-20 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Radio className="w-8 h-8 text-blue-500" />
              </div>
            </div>
            <p className="mt-6 text-slate-700 font-semibold">
              {processingStep === 'transcribing' ? 'Transcribing...' : 'Generating clinical note...'}
            </p>
            {transcriptionStatus && (
              <p className="mt-2 text-blue-600 text-sm font-medium">{transcriptionStatus}</p>
            )}
            <p className="mt-2 text-slate-500 text-sm">
              {processingStep === 'transcribing'
                ? 'Medical speech recognition in progress'
                : 'Formatting your clinical note'}
            </p>
            <div className="mt-4 flex items-center gap-2 text-xs text-slate-400">
              <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
              Secure medical processing
            </div>
          </div>
        )}

        {/* Formatted Note Display */}
        {formattedNote && !isProcessing && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 space-y-4"
          >
            {/* Combined Transcript */}
            {combinedTranscript && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Volume2 className="w-4 h-4 text-blue-500" />
                  <span className="text-xs font-semibold text-blue-600 uppercase tracking-wide">Voice Input</span>
                </div>
                <p className="text-sm text-blue-800 leading-relaxed">{combinedTranscript}</p>
              </div>
            )}

            {draftVoice && <NoteCheckPanel voice={draftVoice} />}

            {/* Clinical Note */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-md overflow-hidden">
              <div className="bg-gradient-to-r from-slate-700 to-slate-800 px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-slate-300" />
                  <span className="text-sm font-semibold text-white">Clinical Progress Note</span>
                </div>
                <button
                  onClick={toggleEdit}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                    isEditing
                      ? 'bg-amber-500 text-white'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {isEditing ? 'Editing' : 'Edit'}
                </button>
              </div>

              <div className="p-4 max-h-[55vh] overflow-y-auto">
                {isEditing ? (
                  <textarea
                    value={editableNote}
                    onChange={(e) => setEditableNote(e.target.value)}
                    className="w-full h-96 font-mono text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                    spellCheck={false}
                  />
                ) : (
                  <pre className="font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {formattedNote}
                  </pre>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3">
              <button
                onClick={handleClear}
                className="py-3.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-medium flex items-center justify-center gap-2 transition-all"
              >
                <RefreshCw className="w-4 h-4" />
                Start Over
              </button>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="flex-1 py-3.5 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-xl font-semibold flex items-center justify-center gap-2 shadow-lg shadow-green-200 disabled:opacity-50 transition-all"
              >
                {isSaving ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Save Note
                  </>
                )}
              </button>
            </div>
          </motion.div>
        )}
      </div>

      {/* Error Toast */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-6 left-4 right-4 bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl shadow-xl max-w-md mx-auto"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{error}</p>
              <button onClick={() => setError('')} className="text-red-400 hover:text-red-600 ml-4">
                <X className="w-5 h-5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default VoiceClinicalNote;
