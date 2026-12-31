import React from 'react';
import { KeyIcon } from './icons';

interface ApiKeySetupProps {
  apiKey: string;
  onApiKeyChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: () => void;
  /** Non-empty while validating; doubles as the submit button's disabled state. */
  loadingMessage: string;
  error: string | null;
}

const ApiKeySetup: React.FC<ApiKeySetupProps> = ({ apiKey, onApiKeyChange, onSubmit, loadingMessage, error }) => (
  <div className="flex flex-col items-center justify-center h-full text-center p-8">
    <h2 className="text-3xl md:text-4xl font-bold text-cyan-400 mb-4">Gemini API Key Setup</h2>
    <p className="text-slate-300 mb-8 max-w-2xl">
      To use this application, you need to provide your own Gemini API key.
      This key will be stored locally in your browser and will only be used to make requests to Google's Gemini API.
    </p>
    <div className="w-full max-w-md bg-slate-800 p-6 rounded-lg border border-slate-700 space-y-6">
      <div className="text-left">
        <label htmlFor="api-key" className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2">
          <KeyIcon className="w-5 h-5" />
          Gemini API Key
        </label>
        <input
          id="api-key"
          type="password"
          value={apiKey}
          onChange={onApiKeyChange}
          placeholder="Enter your Gemini API key"
          className="w-full p-3 bg-slate-700 border border-slate-600 rounded-lg text-white focus:ring-2 focus:ring-cyan-500 focus:outline-none"
        />
        <p className="mt-2 text-xs text-slate-400">
          Get your API key from{' '}
          <a
            href="https://aistudio.google.com/app/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-400 hover:underline"
          >
            Google AI Studio
          </a>
        </p>
      </div>

      <button
        onClick={onSubmit}
        disabled={!apiKey.trim() || !!loadingMessage}
        className={`w-full bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-600 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-all duration-300 ${apiKey.trim() && !loadingMessage ? 'animate-button-glow' : ''}`}
      >
        {loadingMessage ? loadingMessage : 'Validate and Continue'}
      </button>

      {error && (
        <div className="text-red-400 text-sm text-center">
          {error}
        </div>
      )}
    </div>
  </div>
);

export default ApiKeySetup;
