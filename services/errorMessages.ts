export interface ApiErrorInfo {
  status?: number;
  message: string;
  quota: 'none' | 'limited' | 'daily' | 'unavailable';
  retryAfterMs?: number;
}

/** The SDK wraps the API's JSON error inside Error.message. */
export function apiErrorInfo(error: unknown): ApiErrorInfo {
  const outer = error && typeof error === 'object' ? error as Record<string, any> : {};
  const message = typeof outer.message === 'string' ? outer.message : typeof error === 'string' ? error : '';
  let body = outer.error ?? {};
  try { body = JSON.parse(message)?.error ?? body; } catch { /* Plain network error. */ }
  const status = [outer.status, outer.code, body.code].find(value => typeof value === 'number')
    ?? (/\b429\b|\bquota\b|RESOURCE_EXHAUSTED/i.test(message) ? 429 : undefined);
  const detailText = `${message} ${JSON.stringify(body)}`;
  const quota = status !== 429 ? 'none'
    : /limit\s*:\s*0(?:\D|$)|"quotaValue"\s*:\s*"?0"?/i.test(detailText) ? 'unavailable'
    : /PerDay|daily (?:quota|limit)|requests per day/i.test(detailText) ? 'daily' : 'limited';
  const retry = (Array.isArray(body.details) ? body.details : [])
    .find((detail: any) => typeof detail?.retryDelay === 'string')?.retryDelay;
  const seconds = typeof retry === 'string' && /^\d+(?:\.\d+)?s$/.test(retry) ? Number.parseFloat(retry) : 0;
  return { status, message: typeof body.message === 'string' ? body.message : message, quota,
    ...(seconds > 0 ? { retryAfterMs: seconds * 1000 } : {}) };
}

export function describeChatError(error: unknown, isEgypt: boolean, fallback: string): string {
  if (error && typeof error === 'object' && 'failures' in error && Array.isArray(error.failures)) {
    const failures = error.failures as { model: string; error: unknown }[];
    const count = failures.length;
    if ('timedOut' in error && error.timedOut) return isEgypt
      ? 'الرد اتأخر عن المهلة المتاحة أثناء تجربة البدائل. أوقفنا الانتظار؛ المحادثة محفوظة وتقدر تحاول تاني.'
      : 'The available models did not respond within the time limit. Waiting has stopped; your conversation is kept.';
    const allLimited = count > 0 && failures.every(failure => apiErrorInfo(failure.error).status === 429);
    if (allLimited) return isEgypt
      ? `البدائل المتاحة رجّعت حدود استخدام من Google. ده لا يثبت إنك استهلكت حصة اليوم؛ بعض النماذج قد تكون حصتها صفر للمشروع. المحادثة محفوظة.`
      : `Google returned usage limits for all available alternatives. This does not prove you used today's allowance; some models may have zero quota for the project. Your conversation is kept.`;
    return isEgypt
      ? `جرّبنا ${count} نموذج تلقائيًا، ولم يتمكن أي منهم من إكمال الطلب. جرّب لاحقًا؛ المحادثة محفوظة.`
      : `Automatically tried ${count} models; none could complete the request. Try again later. Your conversation is kept.`;
  }
  const info = apiErrorInfo(error);
  if (info.quota === 'unavailable') return isEgypt
    ? 'النموذج ده مش له حصة متاحة على مفتاحك حاليًا. اختار نموذجًا آخر؛ المحادثة محفوظة.'
    : 'This model has no available allowance for your key. Choose another model; your conversation is kept.';
  if (info.quota === 'daily') return isEgypt
    ? 'الطلب وصل للحد اليومي للنموذج. جرّب نموذجًا بحصة متاحة أو ارجع بعد تجدد الحصة؛ المحادثة محفوظة.'
    : 'This model reached its daily limit. Choose a model with available quota or return after it resets; your conversation is kept.';
  if (info.quota === 'limited') return isEgypt
    ? 'تعذر إكمال الطلب بسبب حد استخدام النموذج. جرّب لاحقًا أو اختار نموذجًا بحصة متاحة؛ المحادثة محفوظة.'
    : 'The model hit a usage limit. Try later or choose a model with available quota; your conversation is kept.';
  if ([401, 403].includes(info.status ?? 0) || /API_KEY_INVALID|API key not valid|invalid api key|api_key/i.test(info.message)) return isEgypt
    ? 'تعذر استخدام مفتاح API. راجع المفتاح وصلاحياته من الإعدادات.'
    : 'The API key could not be used. Check the key and its permissions in settings.';
  if ([408, 500, 502, 503, 504].includes(info.status ?? 0)) return isEgypt
    ? 'الخدمة غير متاحة مؤقتًا. جرّب مرة أخرى؛ المحادثة محفوظة.'
    : 'The service is temporarily unavailable. Try again; your conversation is kept.';
  if (/Failed to fetch|NetworkError|offline|ENOTFOUND/i.test(info.message)) return isEgypt
    ? 'تعذر الاتصال بالخدمة. راجع اتصال الإنترنت وحاول مرة أخرى.'
    : 'Could not connect to the service. Check your connection and try again.';
  return fallback;
}

export function describeSearchFailure(error: unknown, isEgypt: boolean): string {
  const failures = error && typeof error === 'object' && 'failures' in error && Array.isArray(error.failures)
    ? error.failures as { error: unknown }[] : [{ error }];
  const limited = failures.some(failure => apiErrorInfo(failure.error).status === 429);
  return isEgypt
    ? `${limited ? 'Google رفضت طلب البحث بسبب حدود الإتاحة أو الاستخدام للمشروع، حتى لو المفتاح جديد.' : 'البحث عن الأسعار ماكملش في الوقت المتاح.'} متطلباتك محفوظة ونقدر نكمل المحادثة. إعادة المحاولة هتعيد البحث فقط.`
    : `${limited ? 'Google rejected the search because of project availability or usage limits, which can affect a new key too.' : 'The price search could not finish in time.'} Your requirements are kept and we can continue chatting. Retry will repeat only the search.`;
}
