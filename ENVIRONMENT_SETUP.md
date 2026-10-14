# Environment Setup Guide

This guide explains how to configure environment variables for the NeoLink PICU/NICU Medical Records System.

## Quick Setup

1. Copy the `.env.example` file to create your local `.env` file:
   ```bash
   cp .env.example .env
   ```

2. Open the `.env` file and replace the placeholder values with your actual credentials.

## Required Environment Variables

### Firebase Configuration

You'll need to get these values from your Firebase Console:

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Select your project
3. Click the gear icon and go to "Project settings"
4. Scroll down to "Your apps" section
5. Select your web app or create a new one
6. Copy the configuration values

Required variables:
- `VITE_FIREBASE_API_KEY` - Your Firebase API key
- `VITE_FIREBASE_AUTH_DOMAIN` - Your Firebase auth domain (usually `<project-id>.firebaseapp.com`)
- `VITE_FIREBASE_PROJECT_ID` - Your Firebase project ID
- `VITE_FIREBASE_STORAGE_BUCKET` - Your Firebase storage bucket
- `VITE_FIREBASE_MESSAGING_SENDER_ID` - Your Firebase messaging sender ID
- `VITE_FIREBASE_APP_ID` - Your Firebase app ID
- `VITE_FIREBASE_MEASUREMENT_ID` - Your Firebase measurement ID (optional)

### Server-only AI/STT credentials

AI and speech providers are called by Cloud Functions. Set `GEMINI_API_KEY`,
`OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`, and the MedGemma/
RunPod variables shown in `.env.example` through the Functions secret/config
mechanism. Do not prefix provider credentials with `VITE_`; Vite embeds those
values into the browser bundle.

## Example .env File

```env
# Firebase Configuration
VITE_FIREBASE_API_KEY=your_firebase_web_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
VITE_FIREBASE_APP_ID=your_app_id
VITE_FIREBASE_MEASUREMENT_ID=your_measurement_id
```

## Security Notes

- **NEVER commit your `.env` file to Git**. It's already added to `.gitignore`.
- The `.env.example` file should only contain placeholder values, never real credentials.
- If you accidentally commit sensitive data, immediately:
  1. Rotate all exposed credentials (generate new API keys)
  2. Remove the sensitive data from Git history
  3. Update your `.env` file with new credentials

## Development

After setting up your `.env` file, you can run the development server:

```bash
npm run dev
```

The application will automatically load environment variables from your `.env` file.

## Production Deployment

For production deployments (e.g., Firebase Hosting, Vercel, Netlify):

1. **DO NOT** commit your `.env` file
2. Set environment variables through your hosting provider's dashboard:
   - **Firebase Hosting**: Use Firebase environment configuration
   - **Vercel**: Add variables in Project Settings > Environment Variables
   - **Netlify**: Add variables in Site Settings > Build & Deploy > Environment

## Troubleshooting

### Error: Missing required environment variables

If you see this error in the console:
```
Missing required environment variables: VITE_FIREBASE_API_KEY, ...
```

**Solution**: Make sure you've created a `.env` file and added all required variables.

### Error: AI provider is not configured

If you see this error:
```
Gemini API key is not configured. Please check your .env file.
```

**Solution**: Configure the relevant server-only Functions secret and redeploy Functions.

### Changes to .env not reflected

If you've updated your `.env` file but don't see the changes:

**Solution**: Restart your development server. Vite loads environment variables at startup.

## Additional Resources

- [Vite Environment Variables Documentation](https://vitejs.dev/guide/env-and-mode.html)
- [Firebase Setup Guide](https://firebase.google.com/docs/web/setup)
- [Google AI Studio](https://makersuite.google.com/)
