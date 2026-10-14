/**
 * Clinical Note AI Service
 * Supports both Google Gemini and OpenAI GPT-4o for clinical note generation
 * Provider can be configured by super admin (no automatic fallback)
 */

import { db } from '../firebaseConfig';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { callFastClinicalNote, callGeminiProxy, callOpenAIProxy } from './aiProxyClient';

// AI Provider types
export type ClinicalNoteAIProvider = 'gemini' | 'gpt4o';

export interface ClinicalNoteAIConfig {
  provider: ClinicalNoteAIProvider;
  updatedAt: string;
  updatedBy: string;
}

// Default configuration
const DEFAULT_CONFIG: ClinicalNoteAIConfig = {
  provider: 'gpt4o', // GPT-4o as default
  updatedAt: new Date().toISOString(),
  updatedBy: 'system'
};

// Cached configuration
let cachedConfig: ClinicalNoteAIConfig = { ...DEFAULT_CONFIG };
let configListenerUnsubscribe: (() => void) | null = null;

/**
 * Initialize the config listener
 */
export const initClinicalNoteAIConfig = () => {
  if (configListenerUnsubscribe) return; // Already initialized

  const configRef = doc(db, 'globalConfig', 'clinicalNoteAI');

  configListenerUnsubscribe = onSnapshot(configRef, (docSnap) => {
    if (docSnap.exists()) {
      const data = docSnap.data() as ClinicalNoteAIConfig;
      cachedConfig = data;
      // Debug logging disabled in production - uncomment for debugging:
      // console.log('📥 AI Config loaded:', cachedConfig.provider);
    } else {
      // Create default config if it doesn't exist (silently)
      setDoc(configRef, DEFAULT_CONFIG).catch(() => {});
      cachedConfig = { ...DEFAULT_CONFIG };
    }
  }, (error) => {
    // Only log if it's not a permission error (which is expected for non-SuperAdmins)
    if (error.code !== 'permission-denied') {
      console.warn('Clinical Note AI config listener error:', error.message);
    }
    // Use default config silently on permission error
  });
};

/**
 * Get current AI provider configuration
 */
export const getClinicalNoteAIConfig = async (): Promise<ClinicalNoteAIConfig> => {
  try {
    const configRef = doc(db, 'globalConfig', 'clinicalNoteAI');
    const docSnap = await getDoc(configRef);

    if (docSnap.exists()) {
      return docSnap.data() as ClinicalNoteAIConfig;
    }

    // Create default config if it doesn't exist
    await setDoc(configRef, DEFAULT_CONFIG);
    return DEFAULT_CONFIG;
  } catch (error) {
    console.error('Error getting clinical note AI config:', error);
    return cachedConfig;
  }
};

/**
 * Update AI provider configuration (Super Admin only)
 */
export const updateClinicalNoteAIConfig = async (
  provider: ClinicalNoteAIProvider,
  updatedBy: string
): Promise<void> => {
  const configRef = doc(db, 'globalConfig', 'clinicalNoteAI');
  const config: ClinicalNoteAIConfig = {
    provider,
    updatedAt: new Date().toISOString(),
    updatedBy
  };

  await setDoc(configRef, config);
  cachedConfig = config;
  console.log(`Clinical Note AI provider updated to: ${provider} by ${updatedBy}`);
};

/**
 * Get current cached provider
 */
export const getCurrentProvider = (): ClinicalNoteAIProvider => {
  return cachedConfig.provider;
};

/**
 * Generate clinical note using the configured AI provider
 */
export const generateClinicalNote = async (prompt: string): Promise<string> => {
  const provider = cachedConfig.provider;

  console.log('🤖 ========== CLINICAL NOTE AI ==========');
  console.log('🤖 Current cached provider:', provider);
  console.log('🤖 Full cached config:', JSON.stringify(cachedConfig));

  if (provider === 'gpt4o') {
    console.log('🤖 Using GPT-5.2 for generation');
    return generateWithGPT4o(prompt);
  } else {
    console.log('🤖 Using Gemini for generation');
    return generateWithGemini(prompt);
  }
};

/**
 * Generate the primary voice-round note through the dedicated server endpoint.
 * Patient authorization, clinical prompt policy, model selection, and the
 * OpenAI credential remain on the backend.
 */
export const generateFastClinicalNote = async (
  patientId: string,
  transcript: string,
  clinicianName?: string,
): Promise<string> => {
  const result = await callFastClinicalNote({ patientId, transcript, clinicianName });
  const note = result.note?.trim();
  if (!note) throw new Error('Clinical note generation returned no content');
  return note;
};

/**
 * Generate clinical note using OpenAI GPT-5.2
 */
const generateWithGPT4o = async (prompt: string): Promise<string> => {
  const response = await callOpenAIProxy({
      model: 'gpt-5.2',
      messages: [
        {
          role: 'system',
          content: 'You are an expert NICU/PICU intensivist creating clinical documentation. Follow the exact format and instructions provided. Do not use markdown formatting.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      temperature: 0.3,
      maxTokens: 4000
  });
  const noteText = response.text?.trim();

  if (!noteText) {
    throw new Error('Empty response from GPT-5.2');
  }

  console.log('🟢 GPT-5.2: Generated note length:', noteText.length, 'characters');
  return noteText;
};

/**
 * Generate clinical note using Google Gemini
 */
const generateWithGemini = async (prompt: string): Promise<string> => {
  const response = await callGeminiProxy({
    model: 'gemini-2.0-flash',
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
  });
  const noteText = response.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim();

  if (!noteText) {
    throw new Error('Empty response from Gemini');
  }

  console.log('Gemini generated note, length:', noteText.length);
  return noteText;
};

/**
 * Check if AI providers are available
 */
export const checkAIProviderAvailability = (): { gemini: boolean; gpt4o: boolean } => {
  return {
    gemini: true,
    gpt4o: true
  };
};

// Initialize on import
initClinicalNoteAIConfig();

export default {
  initConfig: initClinicalNoteAIConfig,
  getConfig: getClinicalNoteAIConfig,
  updateConfig: updateClinicalNoteAIConfig,
  getCurrentProvider,
  generateNote: generateClinicalNote,
  generateFastNote: generateFastClinicalNote,
  checkAvailability: checkAIProviderAvailability
};
