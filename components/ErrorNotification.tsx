import React from 'react';

interface ErrorNotificationProps {
  message: string | null;
  onDismiss: () => void;
  onRetry?: () => void;
  isEgypt?: boolean;
}

export default function ErrorNotification({ message, onDismiss, onRetry, isEgypt = false }: ErrorNotificationProps) {
  if (!message) return null;
  // Older in-memory sessions may still hold the old, over-specific quota copy.
  const display = /لقد استهلكت الحصة اليومية|you've reached the daily request limit/i.test(message)
    ? (isEgypt ? 'تعذر إكمال الطلب بسبب حدود استخدام النماذج المتاحة. احتفظنا بالمحادثة؛ جرّب لاحقًا أو اختار نموذجًا بحصة متاحة.' : 'The available models hit a usage limit. Your conversation is kept; try later or choose a model with available quota.')
    : message;
  return <div className="chat-error" role="alert" dir={isEgypt ? 'rtl' : 'ltr'}>
    <p className="chat-error-message">{display}</p>
    <div className="chat-error-actions">
      {onRetry && <button type="button" onClick={onRetry}>{isEgypt ? 'إعادة المحاولة' : 'Retry'}</button>}
      <button type="button" onClick={onDismiss} aria-label={isEgypt ? 'إغلاق التنبيه' : 'Dismiss'}>
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
      </button>
    </div>
  </div>;
}
