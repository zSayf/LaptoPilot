import React, { useState } from 'react';
import { COUNTRIES } from '../constants';
import { CountryIcon, MoneyIcon } from './icons';

interface WelcomeScreenProps {
  country: string;
  currency: string;
  budget: number;
  budgetConfig: { min: number; max: number; step: number } | null;
  isEgypt: boolean;
  onCountryChange: (countryName: string) => void;
  onBudgetChange: (budget: number) => void;
  onStart: () => void;
  onRestoreSession: (file: File) => void;
}

const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  country, currency, budget, budgetConfig, isEgypt, onCountryChange, onBudgetChange, onStart, onRestoreSession,
}) => {
  const [restoreText, setRestoreText] = useState('');
  const isButtonEnabled = !!country;
  const textAlignClass = isEgypt ? 'text-right' : 'text-left';

  const translations = {
      welcomeTitle: isEgypt ? "أهلاً بك في لابتوبايلوت" : "Welcome to LaptoPilot",
      welcomeSubtitle: isEgypt ? "مساعدك الذكي لاختيار اللابتوب المثالي. لنبدأ بتحديد اختياراتك." : "Your personal AI co-pilot for the perfect laptop. Let's start by setting up your search.",
      selectCountryLabel: isEgypt ? "١. اختر بلدك" : "1. Select Your Country",
      setBudgetLabel: isEgypt ? "٢. حدد ميزانيتك التقريبية" : "2. Set Your Approximate Budget",
      selectCountryPlaceholder: isEgypt ? "اختر بلد..." : "Select a country...",
      selectCountryFirst: isEgypt ? "اختر البلد أولاً" : "Select a country first",
      startDiscovery: isEgypt ? "ابدأ البحث" : "Start Discovery",
  };

  return (
    <div className="flex flex-col items-center justify-center h-full text-center p-8">
      <h2 className="text-3xl md:text-4xl font-bold text-cyan-400 mb-4">{translations.welcomeTitle}</h2>
      <p className="text-slate-300 mb-8 max-w-2xl">{translations.welcomeSubtitle}</p>
      <div className="w-full max-w-sm bg-slate-800 p-6 rounded-lg border border-slate-700 space-y-6">
        <div className={textAlignClass}>
            <label htmlFor="country-select" className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2"><CountryIcon className="w-5 h-5"/>{translations.selectCountryLabel}</label>
            <select
              id="country-select"
              value={country}
              onChange={(e) => onCountryChange(e.target.value)}
              className="w-full p-3 bg-slate-700 border border-slate-600 rounded-lg text-white focus:ring-2 focus:ring-cyan-500 focus:outline-none"
            >
              <option value="">{translations.selectCountryPlaceholder}</option>
              {COUNTRIES.map(c => <option key={c.code} value={c.name}>{c.name}</option>)}
            </select>
        </div>

        {/* Credit Section */}
        <div className="text-center py-4 border-t border-slate-700">
          <p className="text-slate-400 text-sm">
            Developed by Seif Elsayed
          </p>
          <div className="flex justify-center space-x-4 mt-2">
            <a
              href="https://github.com/zSayf"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-300 hover:text-cyan-400 transition-colors"
            >
              GitHub
            </a>
            <a
              href="https://www.linkedin.com/in/seif-elsayed"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-300 hover:text-cyan-400 transition-colors"
            >
              LinkedIn
            </a>
          </div>
        </div>
        {/* End Credit Section */}

        <div className={`transition-opacity duration-500 ${textAlignClass} ${country ? 'opacity-100' : 'opacity-50'}`}>
          <label htmlFor="budget-slider" className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2"><MoneyIcon className="w-5 h-5"/>{translations.setBudgetLabel}</label>
          <div className="text-2xl font-bold text-cyan-400 mb-3 text-center" aria-live="polite">
             {country ? new Intl.NumberFormat(isEgypt ? 'ar-EG' : 'en-US', { style: 'currency', currency: currency, maximumFractionDigits: 0 }).format(budget) : translations.selectCountryFirst}
          </div>
          <input
            id="budget-slider"
            type="range"
            min={budgetConfig?.min ?? 0}
            max={budgetConfig?.max ?? 1}
            step={budgetConfig?.step ?? 1}
            value={budget}
            onChange={(e) => onBudgetChange(Number(e.target.value))}
            disabled={!country}
            className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer disabled:cursor-not-allowed [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-cyan-500"
            aria-label="Budget slider"
          />
        </div>

        <button
          onClick={onStart}
          disabled={!isButtonEnabled}
          className={`w-full bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-600 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-all duration-300 ${isButtonEnabled ? 'animate-button-glow' : ''}`}
        >
          {translations.startDiscovery}
        </button>
        <label className="block text-sm text-slate-300 text-start">
          {isEgypt ? 'استيراد محادثة محفوظة' : 'Import a saved conversation'}
          <input
            type="file"
            accept=".json,application/json"
            aria-label={isEgypt ? 'استيراد محادثة محفوظة' : 'Import a saved conversation'}
            className="block mt-2 w-full text-xs file:me-3 file:rounded-md file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:text-slate-200"
            onChange={event => { const file = event.target.files?.[0]; if (file) onRestoreSession(file); event.target.value = ''; }}
          />
        </label>
        <details className="text-start text-sm text-slate-300">
          <summary className="cursor-pointer">{isEgypt ? 'أو استيراد نسخة نصية' : 'Or import pasted text'}</summary>
          <textarea
            value={restoreText}
            onChange={event => setRestoreText(event.target.value)}
            aria-label={isEgypt ? 'نص المحادثة المحفوظة' : 'Saved conversation text'}
            placeholder="JSON"
            rows={4}
            className="mt-3 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-sm text-white focus:outline-2 focus:outline-cyan-300"
          />
          <button type="button" disabled={!restoreText.trim()} onClick={() => onRestoreSession(new File([restoreText], 'conversation.json', { type: 'application/json' }))} className="mt-2 rounded-md bg-slate-700 px-3 py-2 text-sm disabled:opacity-50">
            {isEgypt ? 'استعادة المحادثة' : 'Restore conversation'}
          </button>
        </details>
      </div>
    </div>
  );
};

export default WelcomeScreen;
