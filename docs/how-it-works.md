# How LaptoPilot works

Implementation notes for contributors. For setup and usage, see the [README](../README.md).

## Model selection

`services/modelStore.ts` holds the default model and the fallback order.

- Default: `gemini-3.8-flash`
- Fallbacks before a key's catalogue loads: `gemini-3.7-flash`, then `gemini-3.1-flash-lite`
- When your key validates, the app calls `models.list` scoped to that key, so a free-tier key sees a smaller catalogue than a billed one
- The list is filtered to models that can run this app. LaptoPilot needs Google Search grounding for live pricing and JSON-schema structured output for extraction, so embedding, image, TTS, live, Veo, music, robotics, computer-use, Gemma, LearnLM, transcribe and omni families are dropped up front
- Your pick is stored in `localStorage` (`laptopilot.selectedModel`) and re-applied on reload, to both the selected model and the fallback chain
- The fallback chain includes every other compatible model in the key's catalogue once. Your selection stays first. A Pro pick tries Flash, then Flash Lite; Flash tries Lite and Pro; Lite tries Flash and Pro. Other versions are interleaved by tier so one family cannot crowd out the others. Each operation still bounds the number of requests it makes.
- Changing the model makes no API call. Earlier versions probed the model on every change, which cost 1-2 requests each time

## Requests and caching

- Key validation uses `models.list`, shared with the picker: no generation probe. Concurrent checks share the same work, including React StrictMode startup.
- Model catalogues stay in memory for 5 minutes. Changing country does not reload them; Refresh list explicitly bypasses the cache. A model catalogue confirms authentication, not generation quota or tool support.
- Matching searches share in-flight work and keep successful results in memory for 3 minutes. Cache identity includes the key, model chain, language and every search criterion. Failures are not cached; returned objects are independent copies.
- Start Over and changing keys abort client requests and block late replies. Cancellation cannot undo work Google has already accepted or billed.

## Egyptian store search

- Egypt/EGP searches use `/api/product-search` to check twelve stores: Compumarts, Kimo Store, El Badr Group, Sigma Computer, Egypt Laptop, High End Stores, Alfrensia, Geeks Store, El Nour Tech, Dream 2000, Hankerz and CompuScience. Discovery makes at most twenty-one fixed public catalogue requests: four Compumarts pages, one collection each from Kimo and Dream, one Badr category, one Sigma category, two Egypt Laptop listing orders, one High End category, and two laptop-category pages each from Alfrensia, Geeks, El Nour, Hankerz and CompuScience. They are shared and cached for ten minutes. A shortlist of up to twelve offers is ranked across stores, with at most three concurrent verification workers, a 24-second deadline, and a maximum of five returned offers. These are bounded catalogue samples, not an exhaustive market comparison. Missing or insufficient specs are stated rather than invented.
- Every search rechecks exact variant stock and price against Shopify product data plus the product URL, or a matching canonical HTML product page. Badr and Sigma require consistent in-stock EGP structured offers. Egypt Laptop additionally requires matching visible stock and price in the primary product form, excluding recommendations below it. High End requires its product-specific stock and visible EGP price when structured offers are absent. Unresolved variant selections, sold-out, redirected, unverifiable, over-budget and unrequested used listings are excluded. Only known retailer product routes are accepted; Sigma's public HTML is used without its private API routes. Partial store failures are disclosed and do not discard verified results from other stores. Once five offers pass, verification stops. Availability and prices remain snapshots at the displayed check time.
- Alfrensia and Geeks use public WooCommerce HTML: only simple, in-stock products with matching canonical identity, EGP structured offers, visible price/stock and an enabled product purchase control can pass. Multi-variant ranges remain excluded until a specific configuration can be verified. El Nour's public HTML requires matching structured stock/price, its visible product price (including comma-decimal formatting), and an enabled product control. Desktop/AIO computers and laptop accessories are excluded even when miscategorized by a store. No cart or purchase action is performed.
- Dream's missing Shopify type is accepted only with its explicit laptop-collection tag, checked again on the fresh variant response. Hankerz uses the same simple-product checks, reading its nested unit-price evidence and requiring consistent EGP amounts. CompuScience requires matching canonical identity, structured and visible cash prices, positive stock, new condition, no backorders and an enabled purchase control. Only its observed cash payment selector is accepted; additional hardware selectors or installment selections are excluded. HTML routes request HTML explicitly to avoid empty responses from stores that negotiate JSON differently.
- Images come only from the verified product gallery, preferring the selected variant and usable product views. Explicit brand/model conflicts, other-variant photos, placeholders and tiny images are excluded. Cards preserve the full image with `object-fit: contain`, try up to three product-owned images on failure, and show an unavailable state if none work. No additional model calls or generic image searches are used.
- Vite dev/preview and Cloudflare Pages Functions serve the catalogue endpoint. Other countries and static-only hosting retain the Gemini grounded-search route. If the Egyptian catalogue endpoint cannot verify results, the app offers a retry instead of replacing them with unverified grounded offers. No Gemini key or full transcript is sent to the catalogue endpoint.

## Gemini search

- The Gemini search route is one grounded structured request, including optional best-feature text and any product image already present in the evidence. No separate image searches or feature-analysis calls are made. Model response quota and Google Search grounding availability are different capabilities; a key that can chat may not have grounding allowance.
- If a model rejects search combined with structured output, the app immediately switches to grounded prose plus extraction. That incompatibility is remembered for the session. Extraction receives the retrieved references alongside the text.
- Search/extraction tries the compatible model chain within a shared 60-second pipeline deadline, with at most 25 seconds per attempt. It starts with the chat's successful backup; prose and extraction retain the model that just worked. Authentication failures and cancellation stop immediately; transient failures are paced between models.
- Sources are collected from grounding metadata, normalized, deduplicated, and checked for HTTP(S) safety. Each card shows matching references when available; missing prices are displayed as unavailable. Google grounding redirects are preserved rather than fetched separately.

## Chat

- Chat, including its opening turn, uses at most 20 seconds per attempt and 60 seconds for the turn. Each attempt starts from the last successful history, so a failed attempt cannot duplicate the user turn or commit a late reply. The successful backup handles following messages and is shown in the header. Results-context rebuilds retain the active model. When moving between models, private thoughts and opaque signatures are omitted; visible conversation and completed tool results are kept as context.
- Switching alternatives uses one progress message. The composer offers Stop response. A failed search writes an explanation into the conversation, preserves the confirmed user turn and closes the pending tool exchange locally, allowing normal follow-ups without another tool-response request.
- Conversation state survives reloads in the same tab through `sessionStorage`. Saved chat JSON contains the transcript and recommendation data, never the API key. Start Over and changing keys clear the saved session. The chat can export a JSON backup; the welcome screen can restore a file or pasted backup locally.
- Chat renders Markdown lists, labels, links and tables with HTML execution and message images disabled. The transcript owns scrolling, the composer stays visible, and incoming replies do not move someone reading older messages.

## Errors and cooldowns

- Failure cooldowns survive chat rebuilds and are isolated by API key and operation. Search quota failures never disable normal chat. Temporary failures pause a model for 15 seconds, rate limits for at least 60 seconds, zero/daily allowances for 5 minutes, and retired models for 30 minutes. Submitting a key clears cached availability and validates the submitted key afresh.
- Quota errors distinguish zero available allowance, a documented daily limit, and an unspecified usage limit. A failed confirmed search retries directly with its existing criteria rather than issuing another chat generation.

## Test coverage

Coverage includes model filtering and selection, catalogue validation, request coalescing and cache expiry, hung SDK promises and total deadlines, cancellation, structured-output fallback, malformed model data, currency repair, chat function calls, and source URL normalization. HTTP contract tests exercise the installed SDK with a replaced fetch boundary, verifying the Google endpoint, submitted key, serialized context/tools and exact request counts without contacting Google.
