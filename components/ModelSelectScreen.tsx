import React from 'react';
import type { CompatibleModel } from '../types';
import ModelSelector from './ModelSelector';

interface ModelSelectScreenProps {
  models: CompatibleModel[];
  selectedModel: string;
  onSelect: (id: string) => void;
  isLoading: boolean;
  onRefresh: () => void;
  notice: string | null;
  onDone: () => void;
  isEgypt: boolean;
}

const ModelSelectScreen: React.FC<ModelSelectScreenProps> = ({
  models, selectedModel, onSelect, isLoading, onRefresh, notice, onDone, isEgypt,
}) => (
  <div className="flex flex-col items-center justify-center h-full text-center p-8">
    <h2 className="text-3xl md:text-4xl font-bold text-cyan-400 mb-4">
      {isEgypt ? 'اختر نموذج الذكاء الاصطناعي' : 'Choose Your AI Model'}
    </h2>
    <p className="text-slate-300 mb-8 max-w-2xl">
      {isEgypt
        ? 'اختار النموذج المفضّل. لو مش متاح، هنجرب بديل تلقائيًا ونكمّل نفس المحادثة. ظهور النموذج في القائمة لا يضمن وجود حصة استخدام له.'
        : 'Choose your preferred model. If unavailable, an alternative continues the same conversation automatically. A listed model may still have no available quota.'}
    </p>
    <div className="w-full max-w-md bg-slate-800 p-6 rounded-lg border border-slate-700 space-y-6">
      <ModelSelector
        models={models}
        selectedModel={selectedModel}
        onSelect={onSelect}
        isLoading={isLoading}
        error={null}
        onRefresh={onRefresh}
        isEgypt={isEgypt}
      />

      {notice && (
        <p className="text-xs text-amber-400 text-left" role="status">{notice}</p>
      )}

      <button
        onClick={onDone}
        className="w-full bg-cyan-600 hover:bg-cyan-700 text-white font-bold py-3 px-4 rounded-lg transition-all duration-300"
      >
        {isEgypt ? 'تم' : 'Done'}
      </button>
    </div>
  </div>
);

export default ModelSelectScreen;
