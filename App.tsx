import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { Chat, ChatMessage, Laptop, AppState, GroundingSource, CompatibleModel, RecommendationArgs } from './types';
import { clearRequestCaches, getLaptopRecommendations, validateApiKey, listCompatibleModels, getDefaultCompatibleModels } from './services/geminiService';
import { getSelectedModel, setSelectedModel, hydrateModelSelection } from './services/modelStore';
import { extractRecommendationCall, type ModelReply, type ParsedCall } from './services/functionCall';
import { CHAT_TOOLS, createChat, historyAfterFailedSearch, portableChatHistory, withoutUnansweredCall } from './services/chatSession';
import { describeChatError, describeSearchFailure } from './services/errorMessages';
import { observeModelActivity, type ModelActivity } from './services/modelActivity';
import { laptopIdentity } from './services/laptopPresentation';
import { clearSession, parseSession, readSession, saveSession } from './services/sessionStore';
import { discoveryInstruction, resultsInstruction } from './prompts';
import Header from './components/Header';
import ChatInterface from './components/ChatInterface';
import RecommendationsDisplay from './components/RecommendationsDisplay';
import ErrorNotification from './components/ErrorNotification';
import ApiKeySetup from './components/ApiKeySetup';
import WelcomeScreen from './components/WelcomeScreen';
import ModelSelectScreen from './components/ModelSelectScreen';
import { COUNTRIES } from './constants';

type Direction = 'ltr' | 'rtl';

const App: React.FC = () => {
  const [appState, setAppState] = useState<AppState>('apiKeySetup');
  const [apiKey, setApiKey] = useState<string>('');
  const [isApiKeyValid, setIsApiKeyValid] = useState<boolean>(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [modelActivity, setModelActivity] = useState<ModelActivity | null>(null);
  const [country, setCountry] = useState<string>('');
  const [budget, setBudget] = useState<number>(0);
  const [currency, setCurrency] = useState<string>('');
  const [direction, setDirection] = useState<Direction>('ltr');
  const [budgetConfig, setBudgetConfig] = useState<{min: number; max: number; step: number} | null>(null);

  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chat, setChat] = useState<Chat | null>(null);
  // Mirrors `chat` for async code and retry closures, which would otherwise
  // hold whichever session was current when they were created. The system
  // instruction is kept alongside so a session can be rebuilt after a failed
  // search (see withoutUnansweredCall).
  const chatRef = useRef<Chat | null>(null);
  const chatInstructionRef = useRef<string>('');
  const [recommendations, setRecommendations] = useState<Laptop[]>([]);
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [searchCriteria, setSearchCriteria] = useState<RecommendationArgs>();
  const [favorites, setFavorites] = useState<Laptop[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [models, setModels] = useState<CompatibleModel[]>([]);
  const [selectedModel, setSelected] = useState<string>(() => getSelectedModel());
  const [modelsLoading, setModelsLoading] = useState<boolean>(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);

  const mainContentRef = useRef<HTMLElement>(null);
  // Remembers which screen the user came from before opening the model picker.
  const returnStateRef = useRef<AppState>('welcome');
  // Holds a retry callback for the most recent retryable failure, so the error
  // banner can offer a Retry button (ported from origin/main).
  const retryAction = useRef<(() => void) | null>(null);

  // Abort transport work when a session is abandoned; generation guards also
  // reject late replies already queued by the SDK or served from cache.
  const requestAbortRef = useRef(new AbortController());

  // Bumped by "Start Over", "Change API Key" and by every keystroke in the key
  // box. An in-flight search or conversation that resolves against an old value
  // belongs to a session that no longer exists, so it must not write state.
  const requestGenerationRef = useRef<number>(0);
  // The key currently in the input box, mirrored into a ref. Async
  // continuations need to answer "is the key I started with still the current
  // one?" and React state cannot answer that from a microtask: the commit that
  // would apply it hasn't happened yet.
  const currentApiKeyRef = useRef<string>('');
  // Set synchronously when the conversation bootstrap is issued, cleared when
  // it settles or is abandoned. The `!chat` guard looked equivalent but is not
  // atomic - `chat` is only assigned several awaits later, so an effect re-run
  // inside that window fired a second opening generateContent for the same turn.
  const conversationStartedRef = useRef<boolean>(false);
  // Bumped by the conversation bootstrap right after it installs the discovery
  // chat, to force the results effect to (re)build the results-context chat
  // afterwards. See the comment at its call site for why the write order must
  // not be left to React's batching schedule.
  const [resultsChatNonce, setResultsChatNonce] = useState<number>(0);

  const isEgypt = country === 'Egypt';
  const localeRef = useRef(isEgypt);
  localeRef.current = isEgypt;
  const modelLoadRef = useRef(0);
  const messageFlightRef = useRef<symbol | null>(null);
  const validationFlightRef = useRef<symbol | null>(null);

  useEffect(() => observeModelActivity(activity => {
    if (requestAbortRef.current.signal.aborted) return;
    setModelActivity(activity);
  }), []);

  useEffect(() => {
    if (requestAbortRef.current.signal.aborted) requestAbortRef.current = new AbortController();
    return () => { requestAbortRef.current.abort(); };
  }, []);

  // Load API key from localStorage on component mount
  useEffect(() => {
    // Fast Refresh reruns effects; keep an existing live conversation intact.
    if (currentApiKeyRef.current && isApiKeyValid) return;
    const savedSession = readSession();
    hydrateModelSelection();
    setSelected(getSelectedModel());

    let savedApiKey: string | null = null;
    try { savedApiKey = localStorage.getItem('geminiApiKey'); } catch { /* Storage may be unavailable. */ }
    if (!savedApiKey) return;

    setApiKey(savedApiKey);
    currentApiKeyRef.current = savedApiKey;
    setLoadingMessage('Checking saved API key...');

    // The catalogue check can retry temporary failures, so its result needs
    // two guards before it is
    // allowed to decide the fate of the app:
    //   * `cancelled` covers unmount (and StrictMode's intentional double-invoke).
    //   * the key comparison covers the user typing, or submitting, a different
    //     key while this one is still being checked. Without it the late result
    //     for the *old* key would call setIsApiKeyValid(false) and tear down a
    //     session that is now running on a perfectly good new key.
    let cancelled = false;
    const savedGeneration = requestGenerationRef.current;
    const isStale = () => cancelled || currentApiKeyRef.current !== savedApiKey
      || savedGeneration !== requestGenerationRef.current;

    // Validate the saved API key
    validateApiKey(savedApiKey).then(check => {
        if (isStale()) return;
        if (check.valid) {
          setIsApiKeyValid(true);
          if (savedSession) {
            const selectedCountry = COUNTRIES.find(item => item.name === savedSession.country);
            if (selectedCountry) {
              const egypt = selectedCountry.code === 'EG';
              const instruction = savedSession.appState === 'results'
                ? resultsInstruction(savedSession.recommendations, egypt)
                : discoveryInstruction(savedSession, egypt);
              setCountry(savedSession.country);
              setBudget(savedSession.budget);
              setCurrency(savedSession.currency);
              setBudgetConfig({ min: selectedCountry.budgetMin, max: selectedCountry.budgetMax, step: selectedCountry.budgetStep });
              setDirection(['EG', 'SA', 'AE'].includes(selectedCountry.code) ? 'rtl' : 'ltr');
              setChatHistory(savedSession.chatHistory);
              setRecommendations(savedSession.recommendations);
              setSources(savedSession.sources);
              setSearchCriteria(savedSession.searchCriteria);
              conversationStartedRef.current = true;
              installChat(createChat(savedApiKey, instruction, savedSession.chatHistory.map(message => ({ role: message.role, parts: [{ text: message.text }] }))), instruction);
              setAppState(savedSession.appState);
              return;
            }
          }
          setAppState('welcome');
        } else if (check.reason === 'model') {
          // The key authenticated fine; the models this app tried are simply not
          // available on it. Blocking with "invalid key" would be wrong and
          // offers the user nothing they can act on.
          setIsApiKeyValid(true);
          setAppState('welcome');
          setError(
            "Your key works, but none of the models this app tried are available on it. Pick a different model, or use a key with access to Gemini 3."
          );
        } else if (check.transient) {
          // Google's servers are overloaded, not the user's key. Blocking here
          // would lock someone out over a capacity blip, so let them proceed -
          // a genuinely bad key fails fast with 400 and is caught below.
          setIsApiKeyValid(true);
          setAppState('welcome');
          setError(
            "Google's servers are busy right now, so your key couldn't be verified. You can continue, but requests may fail until it recovers."
          );
        } else {
          setIsApiKeyValid(false);
          setAppState('apiKeySetup');
          setError(
            "Your saved API key appears to be invalid. You can change it using the 'Change API Key' button."
          );
        }
      }).catch(err => {
        console.error("Error validating saved API key:", err);
        // If validation fails, we'll still go to welcome page but show option to change key
        if (isStale()) return;
        setIsApiKeyValid(false);
        setAppState('welcome');
        setError("There was an error validating your saved API key. You can change it using the 'Change API Key' button.");
      }).finally(() => { if (!isStale()) setLoadingMessage(''); });

    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    document.documentElement.dir = direction;
    // index.html hardcodes lang="en". Without this, screen readers announce the
    // Arabic UI with English pronunciation.
    document.documentElement.lang = direction === 'rtl' ? 'ar' : 'en';
    // Do not erase the saved conversation while a reload validates its key.
    if (appState !== 'apiKeySetup') saveSession({ appState, country, budget, currency, chatHistory, recommendations, sources, searchCriteria });
  }, [direction, appState, country, budget, currency, chatHistory, recommendations, sources, searchCriteria]);

  useEffect(() => {
    if (appState === 'results') {
      const timer = setTimeout(() => {
        mainContentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [appState]);

  // Fetch every model this key can use, filtered to the ones that can actually
  // run this app. Re-runs whenever the key changes.
  const loadModels = useCallback(async (key: string, refresh = false) => {
    if (!key) return;
    const loadId = ++modelLoadRef.current;
    const isStale = () => loadId !== modelLoadRef.current || key !== currentApiKeyRef.current;
    setModelsLoading(true);
    setModelNotice(null);
    try {
      const found = await listCompatibleModels(key, refresh);
      if (isStale()) return;
      const usable = found.length ? found : getDefaultCompatibleModels();
      setModels(usable);
      const selected = usable.find(m => m.id === getSelectedModel())
        ?? usable.find(m => m.tier === 'flash') ?? usable[0];
      if (selected) {
        // Rebuild even when the selected ID survives: stale defaults must not
        // remain in the fallback chain after the key's catalogue is known.
        const changed = selected.id !== getSelectedModel();
        setSelectedModel(selected.id, usable);
        setSelected(selected.id);
        if (changed) setModelNotice(localeRef.current
          ? `تم التبديل إلى ${selected.displayName} لأنه متاح للمفتاح الحالي.`
          : `Switched to ${selected.displayName}, available for this key.`);
      }
    } catch {
      if (isStale()) return;
      setModels(getDefaultCompatibleModels());
      setModelNotice(localeRef.current
        ? 'تعذر جلب قائمة النماذج. يتم عرض النماذج الافتراضية.'
        : "Couldn't fetch the model list. Showing the default models.");
    } finally {
      if (!isStale()) setModelsLoading(false);
    }
  }, []);

  // Fetch the compatible model list once we have a *validated* key.
  //
  // Deliberately not keyed on `apiKey` directly: that state updates on every
  // keystroke, so a dependency on it fired a full paginated models.list() per
  // character typed - dozens of wasted requests against a quota that is
  // already the bottleneck. `isApiKeyValid` flips once, on submit or restore.
  useEffect(() => {
    if (apiKey && isApiKeyValid) loadModels(apiKey);
  }, [apiKey, isApiKeyValid, loadModels]);

  /**
   * Save the user's model choice.
   *
   * Deliberately makes NO API call. An earlier version ran a capability probe on
   * every change, which cost 1-2 requests each time - enough to burn through the
   * available quota just by clicking around the dropdown. Unsupported model
   * operations are handled by the fallback chain when an actual request is made.
   */
  const handleModelSelect = useCallback((id: string) => {
    if (id === getSelectedModel()) return;
    setSelectedModel(id, models);
    setModelActivity(null);
    setSelected(id);
    setModelNotice(null);
    if (chatRef.current) {
      installChat(createChat(apiKey, chatInstructionRef.current, portableChatHistory(withoutUnansweredCall(chatRef.current.getHistory()))), chatInstructionRef.current);
    }
  }, [models, apiKey]);

  const handleChangeModel = () => {
    returnStateRef.current = appState;
    setAppState('modelSelect');
  };

  const handleDismissError = () => {
    setError(null);
    retryAction.current = null;
  };

  const handleRetry = () => {
    const actionToRetry = retryAction.current;
    handleDismissError();
    if (actionToRetry) actionToRetry();
  };

  const handleApiKeyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setModelActivity(null);
    setApiKey(e.target.value);
    // Mirror the key for the staleness checks in async continuations, and
    // invalidate the current session: any request still in flight was made with
    // a different key, so it no longer has the right to write results.
    currentApiKeyRef.current = e.target.value;
    validationFlightRef.current = null;
    setLoadingMessage('');
    requestAbortRef.current.abort();
    requestAbortRef.current = new AbortController();
    requestGenerationRef.current += 1;
    setIsApiKeyValid(false); // Reset validation when user types
  };

  const handleApiKeySubmit = async () => {
    if (!apiKey.trim()) {
      setError("Please enter your Gemini API key");
      return;
    }

    // Snapshot the session generation: validation is slow, and a result that
    // arrives after the user has started editing the key again must not drag
    // them onto the welcome screen with a key they didn't submit.
    if (validationFlightRef.current) return;
    const validationToken = Symbol();
    validationFlightRef.current = validationToken;
    const generation = requestGenerationRef.current;
    const submittedKey = apiKey.trim();
    clearRequestCaches();
    setApiKey(submittedKey);
    currentApiKeyRef.current = submittedKey;
    const saveKey = () => {
      try { localStorage.setItem('geminiApiKey', submittedKey); } catch { /* Keep working in memory. */ }
    };

    retryAction.current = null;
    setLoadingMessage('Validating API key...');
    try {
      const check = await validateApiKey(submittedKey);
      if (generation !== requestGenerationRef.current) return;
      if (check.valid) {
        setIsApiKeyValid(true);
        // Save to localStorage
        saveKey();
        setAppState('welcome');
        setError(null);
      } else if (check.reason === 'model') {
        // Key is fine, the models aren't. Don't blame the key.
        setIsApiKeyValid(true);
        saveKey();
        setAppState('welcome');
        setError(
          "Your key works, but none of the models this app tried are available on it. You can pick a different model."
        );
      } else if (check.transient) {
        // Overload, not a bad key - accept it so the user isn't locked out.
        setIsApiKeyValid(true);
        saveKey();
        setAppState('welcome');
        setError(
          "Google's servers are busy right now, so the key couldn't be verified. Continuing, but requests may fail until it recovers."
        );
      } else {
        setIsApiKeyValid(false);
        setError("Invalid API key. Please check your key and try again.");
      }
      // A key that failed on a busy API is worth retrying.
      retryAction.current = !check.valid && check.transient ? handleApiKeySubmit : null;
    } catch (err) {
      if (generation !== requestGenerationRef.current) return;
      setError("Error validating API key. Please try again.");
      console.error("API key validation error:", err);
    } finally {
      // Always cleared: this label doubles as the submit button's disabled
      // state, so a stale string here would permanently lock the button.
      if (validationFlightRef.current === validationToken) {
        validationFlightRef.current = null;
        setLoadingMessage('');
      }
    }
  };

  const handleCountryChange = (selectedCountryName: string) => {
    const selectedCountry = COUNTRIES.find(c => c.name === selectedCountryName);
    if (selectedCountry) {
        setCountry(selectedCountry.name);
        setCurrency(selectedCountry.currency);
        setDirection(selectedCountry.code === 'EG' || selectedCountry.code === 'SA' || selectedCountry.code === 'AE' ? 'rtl' : 'ltr');
        const config = { min: selectedCountry.budgetMin, max: selectedCountry.budgetMax, step: selectedCountry.budgetStep };
        setBudgetConfig(config);
        setBudget(config.min + (config.max - config.min) / 4);
        setError(null);
    } else {
        setCountry('');
        setCurrency('');
        setDirection('ltr');
        setBudgetConfig(null);
        setBudget(0);
    }
  };

  const handleStartChat = () => {
    if (!country) {
        const errorMessage = isEgypt ? "برجاء اختيار بلد للبدء." : "Please select a country to begin.";
        setError(errorMessage);
        return;
    }
    // Without a verified key the conversation effect below is skipped, which
    // previously dumped the user into an empty, unresponsive chat screen with no
    // explanation and no way forward. Fail loudly and route them back.
    if (!isApiKeyValid) {
        setError(
            isEgypt
                ? 'مفتاح الـ API غير صالح. برجاء إدخال مفتاح صحيح للبدء.'
                : 'Your API key could not be verified. Please enter a working key to start.'
        );
        setAppState('apiKeySetup');
        return;
    }
    // A new conversation: release the in-flight guard so the bootstrap effect
    // is allowed to fire, and start a fresh generation so a previous session's
    // stragglers can't interfere with this one.
    conversationStartedRef.current = false;
    requestAbortRef.current.abort();
    requestAbortRef.current = new AbortController();
    requestGenerationRef.current += 1;
    setError(null);
    setAppState('chatting');
  };

  const installChat = (next: Chat | null, systemInstruction = '') => {
    chatRef.current = next;
    chatInstructionRef.current = systemInstruction;
    setChat(next);
  };

  // Run a search the model asked for, then switch to the results screen.
  const handleFunctionCall = async ({ args: recommendationArgs, remainingText }: ParsedCall) => {
    // Snapshot the session generation *before* the first await. Everything below
    // is multi-request work (search + images), so there is a wide window in
    // which the user can hit "Start Over" or swap the API key. Without this
    // check the search would resume afterwards and call setAppState('results'),
    // yanking the user back into a search they had already abandoned.
    const generation = requestGenerationRef.current;
    const isStale = () => generation !== requestGenerationRef.current;

    setSearchCriteria(recommendationArgs);
    setLoadingMessage(isEgypt ? 'بنفحص توفر النسخ وأسعارها وروابطها…' : 'Checking listings, prices and availability…');
    let result: Awaited<ReturnType<typeof getLaptopRecommendations>>;
    const searchingChat = chatRef.current;
    try {
      result = await getLaptopRecommendations(recommendationArgs, apiKey, isEgypt, requestAbortRef.current.signal, searchingChat?.getActiveModel());
    } catch (failure) {
      if (isStale()) throw failure;
      const explanation = describeSearchFailure(failure, isEgypt);
      setChatHistory(previous => previous.at(-1)?.role === 'model' && previous.at(-1)?.text === explanation
        ? previous : [...previous, { role: 'model', text: explanation }]);
      if (searchingChat && chatRef.current === searchingChat) {
        installChat(createChat(apiKey, chatInstructionRef.current,
          historyAfterFailedSearch(searchingChat.getHistory(), explanation), searchingChat.getActiveModel()), chatInstructionRef.current);
      }
      throw failure;
    }
    const { laptops, sources } = result;
    if (isStale()) return;

    if (!laptops.length && result.summary) {
      setRecommendations([]);
      setSources([]);
      setAppState('chatting');
      const instruction = discoveryInstruction({ country, budget, currency }, isEgypt);
      setChatHistory(previous => [...previous, { role: 'model', text: result.summary! }]);
      if (searchingChat && chatRef.current === searchingChat) installChat(createChat(apiKey, instruction,
        historyAfterFailedSearch(searchingChat.getHistory(), result.summary), searchingChat.getActiveModel()), instruction);
      return;
    }

    // Final guard immediately before touching state.
    if (isStale()) return;

    setRecommendations(laptops);
    setSources(sources);
    setAppState('results');

    const aiResponseText = result.summary || remainingText ||
      (isEgypt ? "دي الترشيحات اللي لقيتها حسب احتياجاتك. راجع السعر والتوفر في صفحة المتجر قبل الشراء." :
       "Here are the recommendations for your requirements. Check current price and availability at the retailer before buying.");
    setChatHistory(prev => [...prev, { role: 'model', text: aiResponseText }]);
  };

  // A failed web search already has confirmed criteria. Retry that operation
  // directly rather than charging for another conversation turn first.
  const handleRetrySearch = async (call: ParsedCall) => {
    if (messageFlightRef.current) return;
    const generation = requestGenerationRef.current;
    const token = Symbol();
    messageFlightRef.current = token;
    setError(null);
    retryAction.current = null;
    try {
      await handleFunctionCall(call);
    } catch (failure) {
      if (generation !== requestGenerationRef.current) return;
      retryAction.current = () => handleRetrySearch(call);
      setError(describeChatError(failure, isEgypt, isEgypt ? 'تعذر إكمال البحث. جرّب مرة أخرى.' : 'Search could not finish. Try again.'));
    } finally {
      if (messageFlightRef.current === token) {
        messageFlightRef.current = null;
        if (generation === requestGenerationRef.current) setLoadingMessage('');
      }
    }
  };

  const currentSearchArgs = (): RecommendationArgs => searchCriteria ?? {
    country, budget, currency,
    primaryUse: chatHistory.filter(message => message.role === 'user').map(message => message.text).join(' ').slice(0, 1000),
    // Older saved sessions did not store criteria. Include the confirmed summary
    // so short answers such as "yes" do not lose the agreed ports or keyboard.
    specificNeeds: chatHistory.map(message => message.text).join(' ').slice(0, 4000),
  };

  useEffect(() => {
    if (appState !== 'results' || country !== 'Egypt' || currency !== 'EGP' || !recommendations.length) return;
    const outdated = recommendations.some(laptop => laptop.availability !== 'in_stock'
      || !Number.isFinite(Date.parse(laptop.availabilityCheckedAt ?? ''))
      || Date.now() - Date.parse(laptop.availabilityCheckedAt!) > 5 * 60_000);
    if (outdated) void handleRetrySearch({ args: currentSearchArgs(), remainingText: '' });
  }, [appState, recommendations]);

  /** Route a model reply: either a search request or an ordinary chat turn. */
  const handleModelReply = async (reply: ModelReply) => {
    const call = extractRecommendationCall(reply, { country, budget, currency });
    if (call) {
      await handleFunctionCall(call);
    } else if (reply.text) {
      setChatHistory(prev => [...prev, { role: 'model', text: reply.text! }]);
    }
  };

  /** A reply worth acting on: some text, a function call, or both. */
  const isUsableReply = (reply: ModelReply) => !!reply.text || !!reply.functionCalls?.length;


  // Effect to start the AI conversation.
  useEffect(() => {
    const startAiConversation = async () => {
      if (appState === 'chatting' && !chat && isApiKeyValid) {
        // `!chat` on its own is not an atomic "already started" check: `chat` is
        // only assigned several awaits later, so any effect re-run inside that
        // window (a dependency changing, StrictMode's double-invoke) issued a
        // second opening generateContent for the same turn, and both runs raced
        // to overwrite the transcript. The flag is claimed synchronously, as the
        // first thing in this block, before the first await.
        if (conversationStartedRef.current) return;
        conversationStartedRef.current = true;

        // Same generation guard as the search: a session the user has abandoned
        // must not be able to drag them back to a chat or to the welcome page.
        const generation = requestGenerationRef.current;
        const isStale = () => generation !== requestGenerationRef.current;

        setLoadingMessage(isEgypt ? 'جارٍ بدء المحادثة…' : 'Starting the conversation…');
        setError(null);

        const systemInstruction = discoveryInstruction({ country, budget, currency }, isEgypt);

        try {
          const initialUserMessageText = isEgypt ? "أهلاً، يلا نبدأ." : "Hello, let's get started.";
          const initialUserMessage: ChatMessage = { role: 'user', text: initialUserMessageText };
          setChatHistory([initialUserMessage]);

          const firstTurnChat = createChat(apiKey, systemInstruction);
          const firstTurnResult = await firstTurnChat.sendMessage({
            message: initialUserMessageText,
            config: { systemInstruction, tools: CHAT_TOOLS, abortSignal: requestAbortRef.current.signal },
          });

          if (isUsableReply(firstTurnResult) && firstTurnResult.candidates?.[0]?.content) {
              if (isStale()) return;

              await handleModelReply(firstTurnResult);
              if (isStale()) return;

              // Keep the successful fallback session and its complete history.
              installChat(firstTurnChat, systemInstruction);

              // The write above is the *discovery* chat, whose system instruction
              // knows nothing about the laptops. When the opening turn contained
              // a function call, handleFunctionCall has already switched the app
              // to 'results' and the results effect has built a chat that does
              // list them - so if this write landed last it would wipe that
              // context and the follow-up chat would no longer know what was
              // recommended. Bumping the nonce makes the results effect rebuild
              // its chat *after* this write, deterministically instead of relying
              // on the order React happens to flush these two effects in.
              setResultsChatNonce(n => n + 1);
          } else {
              throw new Error("The AI didn't respond. Please try starting over.");
          }

        } catch (e) {
          console.error("Failed to start conversation:", e);

          // An abandoned session must not report failures into whatever the user
          // is doing now.
          if (isStale()) return;

          const errorMessage = describeChatError(
            e,
            isEgypt,
            isEgypt
              ? "حدث خطأ في الاتصال بالذكاء الاصطناعي. برجاء التحقق من اتصالك بالإنترنت والمحاولة مرة أخرى."
              : "There was a problem communicating with the AI. Please check your internet connection and try again.",
          );

          // Release the start-guard so the user can try again from the welcome
          // screen; the new attempt re-enters this block and re-claims it.
          conversationStartedRef.current = false;
          setError(errorMessage);
          setChatHistory([]);
          setAppState('welcome'); // Go back to welcome screen on failure
          installChat(null); // Ensure chat is reset
          // Offer a retry: the failure is usually a transient 503, not a bad setup.
          if (!isStale()) retryAction.current = () => {
            conversationStartedRef.current = false;
            setAppState('chatting');
          };
        } finally {
          // Skipped when stale: whoever invalidated this session has already
          // cleared the label, and clearing it again could wipe the spinner
          // belonging to whatever the user started next.
          if (!isStale()) setLoadingMessage('');
        }
      }
    };
    startAiConversation();
  }, [appState, country, budget, currency, isEgypt, apiKey, isApiKeyValid]);

  // Effect to create the *results-context* chat session when results are
  // displayed, so follow-ups can talk about the laptops that were found.
  useEffect(() => {
    if (appState === 'results' && recommendations.length > 0 && isApiKeyValid) {
        const systemInstruction = resultsInstruction(recommendations, isEgypt);

        // Seed the session with the transcript the UI is already showing. It used
        // to be created empty, so every refined search threw the conversation
        // away on the floor while the messages stayed visible on screen: the
        // model then answered follow-ups ("cheaper but still a dedicated GPU?")
        // as if it had never been asked anything.
        //
        // The SDK requires history that alternates user/model and starts with a
        // user turn, so it is normalised defensively rather than risking a thrown
        // error while the user is looking at their results.
        const merged = chatHistory.reduce<ChatMessage[]>((acc, msg) => {
            if (!msg.text) return acc;
            const last = acc[acc.length - 1];
            if (last && last.role === msg.role) last.text = `${last.text}\n${msg.text}`;
            else acc.push({ role: msg.role, text: msg.text });
            return acc;
        }, []);
        const firstUserTurn = merged.findIndex(m => m.role === 'user');
        const seedHistory = firstUserTurn === -1 ? [] : merged.slice(firstUserTurn);

        installChat(createChat(
            apiKey,
            systemInstruction,
            seedHistory.map(m => ({ role: m.role, parts: [{ text: m.text }] })),
            chatRef.current?.getActiveModel(),
        ), systemInstruction);
    }
    // `chatHistory` is read but deliberately NOT a dependency: this effect creates
    // one session per search, so depending on the transcript would rebuild the
    // session - and drop the live conversation - on every message.
    // `resultsChatNonce` is the handle the conversation bootstrap uses to have
    // this chat rebuilt *after* it installs the discovery chat, so the
    // results-context session is always the last writer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
}, [appState, recommendations, country, isEgypt, apiKey, isApiKeyValid, resultsChatNonce]);


  const handleSendMessage = useCallback(async (message: string, retry = false) => {
    if (messageFlightRef.current) return;
    const generation = requestGenerationRef.current;
    const isStale = () => generation !== requestGenerationRef.current;
    const token = Symbol();
    let activeChat = chatRef.current;
    if (!activeChat) {
        setError(isEgypt ? "جلسة المحادثة غير مفعلة. برجاء البدء من جديد." : "Chat session not initialized. Please start over.");
        return;
    }
    // Apply prompt improvements to an existing/restored conversation too.
    const instruction = recommendations.length
      ? resultsInstruction(recommendations, isEgypt)
      : discoveryInstruction({ country, budget, currency }, isEgypt);
    if (instruction !== chatInstructionRef.current) {
      activeChat = createChat(apiKey, instruction, activeChat.getHistory(), activeChat.getActiveModel());
      installChat(activeChat, instruction);
    }
    messageFlightRef.current = token;
    if (!retry) setChatHistory(prev => [...prev, { role: 'user', text: message }]);
    retryAction.current = null;
    setLoadingMessage(isEgypt ? 'جارٍ إعداد الرد…' : 'Preparing a reply…');
    setError(null);

    let failedSearch: ParsedCall | null = null;
    try {
      const response = await activeChat.sendMessage({ message, config: { systemInstruction: chatInstructionRef.current, tools: CHAT_TOOLS, abortSignal: requestAbortRef.current.signal } });
      if (isStale()) return;

      if (!isUsableReply(response)) {
        throw new Error("I received an unexpected response. Please try rephrasing your request.");
      }
      try {
        await handleModelReply(response);
      } catch (searchError) {
        failedSearch = extractRecommendationCall(response, { country, budget, currency });
        // The search failed, so the session still ends in a function call with
        // no response, and the API would reject the next message. Rebuild it
        // without that exchange - unless the user has already moved on.
        if (chatRef.current === activeChat) {
          installChat(
            createChat(apiKey, chatInstructionRef.current, withoutUnansweredCall(activeChat.getHistory()), activeChat.getActiveModel()),
            chatInstructionRef.current,
          );
        }
        throw searchError;
      }

    } catch (e) {
      if (isStale()) return;
      console.error("Error during chat:", e);

      const errorMessage = describeChatError(
        e,
        isEgypt,
        e instanceof Error ? e.message : (isEgypt ? 'حدث خطأ غير معروف. برجاء إعادة صياغة رسالتك أو الضغط على "ابدأ من جديد".' : 'An unknown error occurred. Please try rephrasing your message or click "Start Over".'),
      );

      setError(errorMessage);
      // Let the user resend the message that failed.
      retryAction.current = failedSearch
        ? () => handleRetrySearch(failedSearch!)
        : () => handleSendMessage(message, true);
    } finally {
      if (messageFlightRef.current === token) {
        messageFlightRef.current = null;
        if (!isStale()) setLoadingMessage('');
      }
    }
  }, [chat, chatHistory, isEgypt, apiKey, country, budget, currency, recommendations]);
  
  const toggleFavorite = (laptop: Laptop) => {
    setFavorites(prev =>
      prev.find(fav => laptopIdentity(fav) === laptopIdentity(laptop))
        ? prev.filter(fav => laptopIdentity(fav) !== laptopIdentity(laptop))
        : [...prev, laptop]
    );
  };
  
  const handleReset = () => {
    setModelActivity(null);
    clearSession();
    // Invalidate everything that is still in flight *before* tearing state down.
    // Requests already awaiting a response would otherwise resume afterwards and
    // call setAppState('results') / setRecommendations, dragging the user straight
    // back into the search they just abandoned.
    requestAbortRef.current.abort();
    requestAbortRef.current = new AbortController();
    requestGenerationRef.current += 1;
    conversationStartedRef.current = false;

    retryAction.current = null;
    messageFlightRef.current = null;
    validationFlightRef.current = null;
    setModelsLoading(false);
    setAppState('welcome');
    setCountry('');
    setBudget(0);
    setCurrency('');
    setBudgetConfig(null);
    setDirection('ltr');
    setChatHistory([]);
    installChat(null);
    setRecommendations([]);
    setSources([]);
    setSearchCriteria(undefined);
    // Favourites are snapshots of laptops from the abandoned search (price,
    // retailer, link) and they are matched by model name - so a later search that
    // surfaces a same-named laptop renders a filled star next to the old price
    // and a dead URL. They are part of the session, so they go with it.
    setFavorites([]);
    setError(null);
    setLoadingMessage('');
  };

  const handleChangeApiKey = () => {
    handleReset();
    modelLoadRef.current += 1;
    setModels([]);
    setModelNotice(null);
    setAppState('apiKeySetup');
    setIsApiKeyValid(false);
  };

  const handleRestoreSession = async (file: File) => {
    const generation = requestGenerationRef.current;
    if (file.size > 2_000_000) {
      setError(isEgypt ? 'حجم ملف المحادثة أكبر من المسموح.' : 'The conversation file is too large.');
      return;
    }
    const saved = parseSession(await file.text().catch(() => 'null'));
    if (generation !== requestGenerationRef.current) return;
    const selectedCountry = saved && COUNTRIES.find(item => item.name === saved.country);
    if (!saved || !selectedCountry) {
      setError(isEgypt ? 'ملف المحادثة غير صالح.' : 'This is not a valid conversation file.');
      return;
    }
    const egypt = selectedCountry.code === 'EG';
    const instruction = saved.appState === 'results'
      ? resultsInstruction(saved.recommendations, egypt) : discoveryInstruction(saved, egypt);
    setCountry(saved.country);
    setBudget(saved.budget);
    setCurrency(saved.currency);
    setBudgetConfig({ min: selectedCountry.budgetMin, max: selectedCountry.budgetMax, step: selectedCountry.budgetStep });
    setDirection(['EG', 'SA', 'AE'].includes(selectedCountry.code) ? 'rtl' : 'ltr');
    setChatHistory(saved.chatHistory);
    setRecommendations(saved.recommendations);
    setSources(saved.sources);
    setSearchCriteria(saved.searchCriteria);
    conversationStartedRef.current = true;
    installChat(createChat(apiKey, instruction, saved.chatHistory.map(message => ({ role: message.role, parts: [{ text: message.text }] }))), instruction);
    setError(null);
    retryAction.current = null;
    setAppState(saved.appState);
  };

  const handleCancelReply = () => {
    requestAbortRef.current.abort();
    requestAbortRef.current = new AbortController();
    requestGenerationRef.current += 1;
    messageFlightRef.current = null;
    retryAction.current = null;
    const active = chatRef.current;
    if (active) installChat(createChat(apiKey, chatInstructionRef.current,
      portableChatHistory(withoutUnansweredCall(active.getHistory())), active.getActiveModel()), chatInstructionRef.current);
    setLoadingMessage('');
    setModelActivity(null);
    setError(null);
  };

  const activeLoadingMessage = loadingMessage && modelActivity?.status === 'trying'
    ? modelActivity.index > 1
      ? isEgypt ? 'بنجرّب بديل متاح… المحادثة هتكمل هنا.' : 'Trying an available alternative… your conversation stays here.'
      : modelActivity.operation === 'chat'
        ? isEgypt ? 'جارٍ إعداد الرد…' : 'Preparing a reply…'
        : isEgypt ? 'جارٍ البحث عن الأسعار والمواصفات…' : 'Looking up prices and specifications…'
    : loadingMessage;

  const renderContent = () => {
    switch (appState) {
      case 'apiKeySetup':
        return <ApiKeySetup
                  apiKey={apiKey}
                  onApiKeyChange={handleApiKeyChange}
                  onSubmit={handleApiKeySubmit}
                  loadingMessage={loadingMessage}
                  error={error}
               />;
      case 'chatting':
        return <ChatInterface
                  chatHistory={chatHistory}
                  onSendMessage={handleSendMessage}
                  onCancel={handleCancelReply}
                  onRefresh={searchCriteria ? () => handleRetrySearch({ args: searchCriteria, remainingText: '' }) : undefined}
                  isLoading={!!loadingMessage}
                  loadingMessage={activeLoadingMessage}
                  direction={direction}
                  isEgypt={isEgypt}
                />;
      case 'results':
        return <RecommendationsDisplay
                  laptops={recommendations}
                  sources={sources}
                  favorites={favorites}
                  toggleFavorite={toggleFavorite}
                  onRefresh={() => handleRetrySearch({ args: currentSearchArgs(), remainingText: '' })}
                  chatHistory={chatHistory}
                  onSendMessage={handleSendMessage}
                  onCancel={handleCancelReply}
                  isLoading={!!loadingMessage}
                  loadingMessage={activeLoadingMessage}
                  direction={direction}
                  isEgypt={isEgypt}
               />;
      case 'modelSelect':
        return <ModelSelectScreen
                  models={models}
                  selectedModel={selectedModel}
                  onSelect={handleModelSelect}
                  isLoading={modelsLoading}
                  onRefresh={() => loadModels(apiKey, true)}
                  notice={modelNotice}
                  onDone={() => setAppState(returnStateRef.current)}
                  isEgypt={isEgypt}
               />;
      case 'welcome':
      default:
        return <WelcomeScreen
                  country={country}
                  currency={currency}
                  budget={budget}
                  budgetConfig={budgetConfig}
                  isEgypt={isEgypt}
                  onCountryChange={handleCountryChange}
                  onBudgetChange={setBudget}
                  onStart={handleStartChat}
                  onRestoreSession={handleRestoreSession}
               />;
    }
  };

  return (
    <div className={`min-h-screen bg-slate-900 text-slate-100 flex flex-col ${appState === 'chatting' ? 'chat-layout' : ''}`}>
      <Header
        onReset={handleReset}
        showReset={appState !== 'apiKeySetup' && appState !== 'modelSelect'}
        isEgypt={isEgypt}
        onChangeApiKey={handleChangeApiKey}
        onChangeModel={isApiKeyValid && !loadingMessage ? handleChangeModel : undefined}
        currentModel={modelActivity?.status === 'ready' ? modelActivity.model : chatRef.current?.getActiveModel() ?? selectedModel}
      />
      <ErrorNotification
        message={error}
        isEgypt={isEgypt}
        onDismiss={handleDismissError}
        onRetry={retryAction.current ? handleRetry : undefined}
      />
      <main ref={mainContentRef} className="flex-grow min-h-0 container mx-auto p-4 flex flex-col">
        {renderContent()}
      </main>
    </div>
  );
};

export default App;
