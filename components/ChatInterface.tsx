import React, { lazy, memo, Suspense, useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../types';
import { cleanAssistantOpening } from '../services/chatCopy';
import { SendIcon } from './icons';

const MessageContent = lazy(() => import('./MessageContent'));

interface ChatInterfaceProps {
  chatHistory: ChatMessage[];
  onSendMessage: (message: string) => void;
  onCancel?: () => void;
  onRefresh?: () => void;
  isLoading: boolean;
  loadingMessage?: string;
  direction?: 'ltr' | 'rtl';
  isEgypt?: boolean;
  suggestions?: string[];
}

const MessageBubble = memo(function MessageBubble({ message, isEgypt }: { message: ChatMessage; isEgypt: boolean }) {
  const assistant = message.role === 'model';
  const text = assistant ? cleanAssistantOpening(message.text) : message.text;
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copyStatus === 'idle') return;
    const timer = setTimeout(() => setCopyStatus('idle'), 2500);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  return <article className={`chat-message ${assistant ? 'chat-message-assistant' : 'chat-message-user'}`}>
    <p className="chat-message-author">{assistant ? 'LaptoPilot' : isEgypt ? 'أنت' : 'You'}</p>
    <div className="chat-message-body" dir="auto">
      {assistant ? <Suspense fallback={<p className="chat-plain-text">{text}</p>}>
        <MessageContent text={text} />
      </Suspense> : <p className="chat-plain-text">{text}</p>}
    </div>
    {assistant && <div className="chat-message-actions">
      <button type="button" className="chat-copy" onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopyStatus('copied'); }
        catch { setCopyStatus('failed'); }
      }}>{isEgypt ? 'نسخ الرد' : 'Copy reply'}</button>
      <span role="status">{copyStatus === 'copied' ? (isEgypt ? 'تم النسخ' : 'Copied')
        : copyStatus === 'failed' ? (isEgypt ? 'تعذر النسخ؛ حدّد النص وانسخه' : 'Could not copy; select the text to copy') : ''}</span>
    </div>}
  </article>;
});

export default function ChatInterface({ chatHistory, onSendMessage, onCancel, onRefresh, isLoading, loadingMessage, direction = 'ltr', isEgypt = false, suggestions }: ChatInterfaceProps) {
  const [input, setInput] = useState('');
  const [showLatest, setShowLatest] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const followLatestRef = useRef(true);
  const sendingRef = useRef(false);

  const scrollToLatest = () => {
    const transcript = messagesRef.current;
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
    followLatestRef.current = true;
    setShowLatest(false);
  };

  const downloadConversation = () => {
    try {
      const saved = sessionStorage.getItem('laptopilot.conversation.v1');
      if (!saved) return;
      const url = URL.createObjectURL(new Blob([saved], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'laptopilot-conversation.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* The live conversation remains available if downloads are blocked. */ }
  };

  useEffect(() => {
    if (followLatestRef.current) scrollToLatest();
    else setShowLatest(true);
  }, [chatHistory, isLoading]);

  useEffect(() => {
    const content = messagesRef.current?.firstElementChild;
    if (!content || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (followLatestRef.current) scrollToLatest();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 176)}px`;
  }, [input]);

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    const message = input.trim();
    if (!message || isLoading || sendingRef.current) return;
    sendingRef.current = true;
    followLatestRef.current = true;
    setShowLatest(false);
    try {
      const pending = onSendMessage(message);
      setInput('');
      void Promise.resolve(pending)
        .catch(() => setInput(current => current || message))
        .finally(() => { sendingRef.current = false; });
    } catch {
      sendingRef.current = false;
    }
  };

  const transcriptLabel = isEgypt ? 'المحادثة' : 'Chat transcript';
  return <section className="chat-shell" dir={direction} lang={isEgypt ? 'ar-EG' : 'en'} aria-label={isEgypt ? 'مساعد اختيار اللابتوب' : 'Laptop advisor'}>
    <header className="chat-heading">
      <button type="button" className="chat-save" onClick={downloadConversation}>{isEgypt ? 'حفظ المحادثة' : 'Save conversation'}</button>
      {onRefresh && <button type="button" className="chat-save" disabled={isLoading} onClick={onRefresh}>{isEgypt ? 'إعادة البحث' : 'Search again'}</button>}
      <h2>{suggestions?.length ? (isEgypt ? 'ناقش الترشيحات' : 'Discuss your options') : (isEgypt ? 'نختار اللابتوب المناسب' : 'Find the right laptop')}</h2>
      <p>{suggestions?.length ? (isEgypt ? 'اسأل عن الفرق أو عدّل احتياجاتك.' : 'Compare the details or adjust your needs.') : (isEgypt ? 'حسب استخدامك وميزانيتك.' : 'Based on your needs and budget.')}</p>
    </header>
    <div className="chat-transcript-wrap">
      <div
        ref={messagesRef}
        className="chat-transcript"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-busy={isLoading}
        aria-label={transcriptLabel}
        onScroll={() => {
          const transcript = messagesRef.current;
          if (!transcript) return;
          followLatestRef.current = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 96;
          if (followLatestRef.current) setShowLatest(false);
        }}
      >
        <div className="chat-content">
        {chatHistory.length ? chatHistory.map((message, index) =>
          <MessageBubble key={`${message.role}-${index}`} message={message} isEgypt={isEgypt} />
        ) : !isLoading && <p className="chat-empty">{isEgypt ? 'احكي عن استخدامك للابتوب، ونبدأ من هناك.' : 'Tell me what you need your laptop for.'}</p>}
        {isLoading && <div className="chat-loading" role="status">
          <span className="chat-loading-dot" aria-hidden="true" />
          <p>{loadingMessage || (isEgypt ? 'جارٍ إعداد الرد…' : 'Preparing a reply…')}</p>
        </div>}
        </div>
      </div>
      {showLatest && <button type="button" className="chat-jump" onClick={scrollToLatest}>
        {isEgypt ? 'عرض آخر رسالة' : 'Show latest message'}
      </button>}
    </div>
    <form className="chat-composer" onSubmit={submit}>
      {!!suggestions?.length && !input.trim() && !isLoading && <div className="chat-suggestions" aria-label={isEgypt ? 'أسئلة للمتابعة' : 'Follow-up questions'}>
        {suggestions.map(suggestion => <button type="button" key={suggestion} onClick={() => {
          setInput(suggestion);
          textareaRef.current?.focus();
        }}>{suggestion}</button>)}
      </div>}
      <div className="chat-input-row">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={isEgypt ? 'اكتب رسالتك…' : 'Write a message…'}
          aria-label={isEgypt ? 'اكتب سؤالك هنا' : 'Chat input'}
          aria-describedby="chat-input-hint"
          rows={1}
          dir={input.trim() ? 'auto' : direction}
        />
        {isLoading && onCancel ? <button type="button" className="chat-send" onClick={() => { sendingRef.current = false; onCancel(); }} aria-label={isEgypt ? 'إيقاف الرد' : 'Stop response'}>
          <svg viewBox="0 0 20 20" className="w-5 h-5" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="2" fill="currentColor" /></svg>
        </button> : <button type="submit" disabled={isLoading || !input.trim()} className="chat-send" aria-label={isEgypt ? 'إرسال الرسالة' : 'Send message'}>
          <SendIcon className={`w-5 h-5 ${direction === 'rtl' ? '-scale-x-100' : ''}`} />
        </button>}
      </div>
      <p id="chat-input-hint" className="chat-input-hint">
        {isEgypt ? <><bdi>Enter</bdi> للإرسال · <bdi>Shift + Enter</bdi> لسطر جديد</> : 'Enter to send · Shift + Enter for a new line'}
      </p>
    </form>
  </section>;
}
