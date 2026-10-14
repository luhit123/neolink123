"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.medGemmaProxy = exports.getElevenLabsStreamKey = exports.getDeepgramStreamKey = exports.elevenLabsTranscribe = exports.deepgramTranscribe = exports.generateFastClinicalNote = exports.openaiProxy = exports.geminiProxy = exports.authSystemStatus = exports.healthCheck = exports.medAsrTranscribe = exports.deleteInstitutionStaffAccount = exports.updateInstitutionStaffAccount = exports.createInstitutionStaffAccount = exports.listAllLoginAccounts = exports.listInstitutionStaff = exports.getAuthAuditLogs = exports.getAuthenticatedProfile = exports.createSecureUser = void 0;
const functions = require("firebase-functions");
const node_fetch_1 = require("node-fetch");
const rateLimit_1 = require("./rateLimit");
// ============================================================================
// REGION CONFIGURATION - MUST MATCH CLIENT (firebaseConfig.ts)
// ============================================================================
const FUNCTION_REGION = 'asia-southeast1'; // Singapore - matches database region
// Export account administration and sanitized profile functions
var auth_1 = require("./auth");
Object.defineProperty(exports, "createSecureUser", { enumerable: true, get: function () { return auth_1.createSecureUser; } });
Object.defineProperty(exports, "getAuthenticatedProfile", { enumerable: true, get: function () { return auth_1.getAuthenticatedProfile; } });
Object.defineProperty(exports, "getAuthAuditLogs", { enumerable: true, get: function () { return auth_1.getAuthAuditLogs; } });
Object.defineProperty(exports, "listInstitutionStaff", { enumerable: true, get: function () { return auth_1.listInstitutionStaff; } });
Object.defineProperty(exports, "listAllLoginAccounts", { enumerable: true, get: function () { return auth_1.listAllLoginAccounts; } });
Object.defineProperty(exports, "createInstitutionStaffAccount", { enumerable: true, get: function () { return auth_1.createInstitutionStaffAccount; } });
Object.defineProperty(exports, "updateInstitutionStaffAccount", { enumerable: true, get: function () { return auth_1.updateInstitutionStaffAccount; } });
Object.defineProperty(exports, "deleteInstitutionStaffAccount", { enumerable: true, get: function () { return auth_1.deleteInstitutionStaffAccount; } });
// SECURITY: `autoFixPasswords` and `syncUsersToFirebaseAuth` were unauthenticated
// onRequest endpoints that could set/reset credentials for any account (including
// SuperAdmins) — a full account-takeover vector. They have been removed. One-off
// migrations must be run locally via the Admin SDK, never exposed as a deployed HTTP endpoint.
const RUNPOD_API_KEY = process.env.RUNPOD_API_KEY;
const MEDASR_ENDPOINT_ID = process.env.MEDASR_ENDPOINT_ID || 'tiv2evbbzqxdkg';
const RUNPOD_BASE_URL = 'https://api.runpod.io/v2';
/**
 * MedASR Transcription - Submit audio for transcription
 */
exports.medAsrTranscribe = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    // Verify authentication
    if (!context.auth) {
        throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated to use transcription');
    }
    // Limit paid transcription calls per user (cost-DoS protection).
    await (0, rateLimit_1.enforceUserRateLimit)(context.auth.uid, { action: 'medAsrTranscribe', max: 60, windowMs: 60000 });
    const { audio } = data;
    if (!audio || typeof audio !== 'string' || audio.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(audio)) {
        throw new functions.https.HttpsError('invalid-argument', 'Audio data is required');
    }
    // ~35 MB of base64 ≈ 25 MB of audio.
    if (audio.length > 35 * 1024 * 1024) {
        throw new functions.https.HttpsError('invalid-argument', 'Audio payload too large');
    }
    if (!RUNPOD_API_KEY) {
        throw new functions.https.HttpsError('failed-precondition', 'RunPod API key not configured');
    }
    try {
        // Submit job to RunPod
        const submitResponse = await (0, node_fetch_1.default)(`${RUNPOD_BASE_URL}/${MEDASR_ENDPOINT_ID}/run`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${RUNPOD_API_KEY}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                input: {
                    audio: audio,
                    language: 'en',
                    task: 'transcribe'
                }
            })
        });
        if (!submitResponse.ok) {
            const errorText = await submitResponse.text();
            throw new Error(`RunPod submit failed: ${submitResponse.status} - ${errorText}`);
        }
        const jobData = await submitResponse.json();
        const jobId = jobData.id;
        console.log(`MedASR job submitted: ${jobId}`);
        // Poll for completion (max 2 minutes)
        const maxWaitMs = 120000;
        const pollIntervalMs = 2000;
        const startTime = Date.now();
        while (Date.now() - startTime < maxWaitMs) {
            const statusResponse = await (0, node_fetch_1.default)(`${RUNPOD_BASE_URL}/${MEDASR_ENDPOINT_ID}/status/${jobId}`, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${RUNPOD_API_KEY}`,
                }
            });
            if (!statusResponse.ok) {
                throw new Error(`Status check failed: ${statusResponse.status}`);
            }
            const statusData = await statusResponse.json();
            if (statusData.status === 'COMPLETED') {
                const output = statusData.output;
                if (output) {
                    const transcription = output.transcription || output.text || output.transcript || '';
                    console.log(`MedASR completed for job: ${jobId}`);
                    return { transcription, jobId };
                }
                throw new Error('No transcription in response');
            }
            if (statusData.status === 'FAILED') {
                throw new Error(statusData.error || 'Transcription job failed');
            }
            // Wait before next poll
            await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
        }
        throw new Error('Transcription timeout - job took too long');
    }
    catch (error) {
        console.error('MedASR error:', error);
        throw new functions.https.HttpsError('internal', 'Transcription failed');
    }
});
/**
 * Health check endpoint
 */
exports.healthCheck = functions.region(FUNCTION_REGION).https.onRequest((req, res) => {
    // SECURITY: do not disclose whether secrets are configured or any internal state
    // to unauthenticated callers.
    res.json({ status: 'ok' });
});
/**
 * Authentication System Status
 * Lightweight liveness probe. Previously this UNAUTHENTICATED endpoint leaked
 * internal configuration and authentication implementation details to anyone
 * on the internet. It now returns only liveness.
 */
exports.authSystemStatus = functions.region(FUNCTION_REGION).https.onRequest(async (req, res) => {
    res.json({ status: 'ok' });
});
// Export AI Proxy Functions
var aiProxy_1 = require("./aiProxy");
Object.defineProperty(exports, "geminiProxy", { enumerable: true, get: function () { return aiProxy_1.geminiProxy; } });
Object.defineProperty(exports, "openaiProxy", { enumerable: true, get: function () { return aiProxy_1.openaiProxy; } });
Object.defineProperty(exports, "generateFastClinicalNote", { enumerable: true, get: function () { return aiProxy_1.generateFastClinicalNote; } });
// Export STT Proxy Functions
var sttProxy_1 = require("./sttProxy");
Object.defineProperty(exports, "deepgramTranscribe", { enumerable: true, get: function () { return sttProxy_1.deepgramTranscribe; } });
Object.defineProperty(exports, "elevenLabsTranscribe", { enumerable: true, get: function () { return sttProxy_1.elevenLabsTranscribe; } });
Object.defineProperty(exports, "getDeepgramStreamKey", { enumerable: true, get: function () { return sttProxy_1.getDeepgramStreamKey; } });
Object.defineProperty(exports, "getElevenLabsStreamKey", { enumerable: true, get: function () { return sttProxy_1.getElevenLabsStreamKey; } });
var medGemmaProxy_1 = require("./medGemmaProxy");
Object.defineProperty(exports, "medGemmaProxy", { enumerable: true, get: function () { return medGemmaProxy_1.medGemmaProxy; } });
//# sourceMappingURL=index.js.map