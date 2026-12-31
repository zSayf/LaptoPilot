# 🚀 LaptoPilot - AI-Powered Laptop Recommendation Assistant

<div align="center">

![LaptoPilot](https://img.shields.io/badge/LaptoPilot-v1.0.0-2196F3?style=for-the-badge&logo=react&logoColor=white)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](https://opensource.org/licenses/MIT)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Electron](https://img.shields.io/badge/Electron-38-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)

**AI-powered laptop recommendation assistant with Google Gemini**

 [🚀 Quick Start](#-quick-start)
 [🧠 Models](#-models)
 [☁️ Deployment](#-deployment)
 [⚠️ Known Limitations](#-known-limitations)

</div>

## 🎯 What is LaptoPilot?

LaptoPilot is an **AI-powered laptop recommendation assistant** that helps users find a laptop based on their needs, budget, and location. It runs **entirely in your browser** on **Google Gemini 3.8 Flash**, grounding on live Google Search for current pricing and availability, and it lets **you pick which model to use** from the ones your own API key can access.

Gemini requests run in the browser: your API key is sent only to Google. A small public catalogue endpoint provides Egyptian retailer listings without sending keys or conversation history to the server.

### 🌟 Development Process

This application was initially built using **Google AI Studio Apps Builder** which generated approximately 70% of the core functionality. The remaining 30% involved significant improvements, enhancements, and customizations. The AI Studio importmap that served React and the Gemini SDK from a CDN has since been removed — Vite now resolves and bundles both from `node_modules`, and the app is deployed to Cloudflare Pages.

### 🌟 Why Choose LaptoPilot?

- **🧠 Advanced AI Analysis**: Multi-phase Gemini conversation, defaulting to `gemini-3.8-flash`, with **your choice of model** from a per-key catalogue
- **🔍 Real-time Web Search**: Finds current pricing and availability from major retailers worldwide
- **🌐 Multi-language Support**: Full English and Egyptian Arabic support with RTL layout
- **🎨 Modern Professional UI**: React 19 + Tailwind CSS v4 interface with responsive design
- **🔒 Bring Your Own Key**: Your key stays in your browser's `localStorage` and is sent only to Google — but it is stored **in plaintext**, readable by any script on the origin (see [Known Limitations](#-known-limitations))
- **⚡ Resilient**: Automatic fallback with bounded waiting, cancellation and per-key model cooldowns when a model is unavailable
- **💻 Cross-Platform**: The web app runs everywhere; the Electron desktop build is configured for **Windows**

---
## 📸 Screenshots

<div align="center">

### 🏠 Welcome Screen
*Country and budget selection with clean, intuitive interface*

![Welcome Screen](https://github.com/zSayf/LaptoPilot/blob/main/Assests/Home%20Page.png)

### 💬 AI Chat Interface
*Conversational AI gathering user requirements*

![AI Chat Interface](https://github.com/zSayf/LaptoPilot/blob/main/Assests/Ai%20Chat.png)

### 💻 Laptop Recommendations
*Detailed laptop recommendations with specifications and feature highlights*

![Laptop Recommendations](https://github.com/zSayf/LaptoPilot/blob/main/Assests/recommendation.png)

</div>

---

## 🚀 Quick Start

### 📋 Prerequisites

- **Node.js** (v18 or higher — Vite 6 requires `^18.0.0 || ^20.0.0 || >=22.0.0`)
- **Google Gemini API Key** ([Get free key](https://ai.google.dev/gemini-api))

### ⚡ Installation Methods

#### **Method 1: Live Web App (Easiest)**
- Open **https://laptopilot.pages.dev**
- No installation, no Node.js — bring your own API key

#### **Method 2: From Source**
```bash
# Clone the repository
git clone https://github.com/zSayf/laptopilot.git
cd laptopilot

# Install dependencies
npm install

# Run the application in development mode (http://127.0.0.1:3005)
npm run dev

# Run the test suite
npm test
```

#### **Method 3: Pre-built Windows Executable**
- Download an executable from the [Releases](https://github.com/zSayf/laptopilot/releases) page
- Run it to start the desktop app — no Node.js installation required
- ⚠️ These binaries are **unsigned** and are not configured for auto-update (see [Known Limitations](#-known-limitations))

### 🎮 First Run Guide

1. **🚀 Start the application**
   ```bash
   # Use the live web app at https://laptopilot.pages.dev
   # Or run in development mode:
   npm run dev
   ```

2. **🔑 Configure API key**
   - Get your free API key from [Google AI Studio](https://ai.google.dev/gemini-api)
   - Enter it in the API key dialog and press **Validate and Continue**
   - The key is saved to `localStorage` under `geminiApiKey` as **plaintext**, and is only ever sent to Google's Gemini API

3. **🤖 Optional: pick your model**
   - Use the model button in the header to open the model picker
   - LaptoPilot calls `models.list` with *your* key and offers only the models that key can actually use

4. **🌍 Select your country**
   - Choose from 12 supported countries
   - Currency and budget range adjust automatically

5. **💰 Set your budget**
   - Use the slider to set your approximate budget
   - Budget ranges automatically adjust based on selected country

6. **💬 Start the conversation**
   - Click "Start Discovery" to begin the AI-guided requirement gathering
   - Answer questions about your laptop usage and preferences

7. **💻 Get recommendations**
   - Receive up to 5 personalized laptop recommendations
   - View in card or comparison format
   - Ask follow-up questions about the recommendations

---

## 🛠️ Technology Stack

| Component | Technology | Purpose | Version |
|-----------|------------|---------|---------|
| **AI Engine** | Google Gemini (user-selectable) | Intelligent recommendations | `gemini-3.8-flash` default |
| **AI SDK** | `@google/genai` | Official Gemini client | `^1.21.0` |
| **Frontend Framework** | React | Modern web interface | `^19.1.1` |
| **Language** | TypeScript | Type safety and developer experience | `~5.8.2` |
| **Styling** | Tailwind CSS | Responsive design system | `^4.3.3` (via `@tailwindcss/vite`) |
| **Build Tool** | Vite | Fast development and building | `^6.2.0` |
| **Testing** | Vitest | Unit tests (`npm test`) | `^5.0.3` |
| **Desktop App** | Electron | Cross-platform desktop shell | `^38.2.0` |
| **Desktop Packaging** | electron-builder | NSIS + portable Windows builds | `^26.0.12` |
| **Hosting** | Cloudflare Pages | Frontend and a public catalogue Function | `wrangler ^4.145.0` |
| **State Management** | React Hooks | Application state management | Built-in |
| **Package Manager** | npm | Dependency management | 11.x recommended |

> Tailwind is a **real dependency** now (`tailwindcss` + `@tailwindcss/vite` in `package.json`), wired through the `@tailwindcss/vite` plugin in `vite.config.ts` with `styles.css` as the CSS entry point. Earlier versions loaded Tailwind from a CDN.

---

## 🧠 Models

LaptoPilot does not hard-code a single model. Model selection lives in `services/modelStore.ts`, which is the single source of truth:

- **Default / primary:** `gemini-3.8-flash`
- **Fallback chain:** `gemini-3.8-flash → gemini-3.7-flash → gemini-3.1-flash-lite`

### The model selector

- When your key validates, the app calls `models.list` **scoped to that key**, so a free-tier key sees a smaller catalogue than a billed one
- The list is filtered to models that can actually power this app. LaptoPilot needs two capabilities — **Google Search grounding** (for live pricing) and **JSON-schema structured output** (for extraction and feature analysis) — so embedding, image, TTS, live, Veo, music, robotics, computer-use, Gemma, LearnLM, transcribe and omni families are dropped up front
- Your pick is stored in `localStorage` (`laptopilot.selectedModel`) and re-applied on reload, to both the selected model *and* the fallback chain
- **The fallback chain includes every other compatible model in the key's catalogue once.** Your selection stays first. A Pro pick tries Flash, then Flash Lite; Flash tries Lite and Pro; Lite tries Flash and Pro. Other versions are interleaved by tier so one family cannot crowd out the others. Each operation still bounds the number of requests it makes.
- Changing the model makes **no API call** — a capability probe on every change used to burn 1-2 requests each time, enough to spend a free-tier day's quota just by opening the dropdown

### Request reduction, caching and retries

- Key validation uses `models.list`, shared with the picker: no generation probe. Concurrent checks share the same work, including React StrictMode startup.
- Model catalogues stay in memory for 5 minutes. Changing country does not reload them; **Refresh list** explicitly bypasses the cache. A model catalogue confirms authentication, not generation quota or tool support.
- Matching searches share in-flight work and keep successful results in memory for 3 minutes. Cache identity includes the key, model chain, language and every search criterion. Failures are not cached; returned objects are independent copies.
- Egypt/EGP searches use `/api/product-search` to check twelve stores: Compumarts, Kimo Store, El Badr Group, Sigma Computer, Egypt Laptop, High End Stores, Alfrensia, Geeks Store, El Nour Tech, Dream 2000, Hankerz and CompuScience. Discovery makes at most twenty-one fixed public catalogue requests: four Compumarts pages, one collection each from Kimo and Dream, one Badr category, one Sigma category, two Egypt Laptop listing orders, one High End category, and two laptop-category pages each from Alfrensia, Geeks, El Nour, Hankerz and CompuScience. They are shared and cached for ten minutes. A shortlist of up to twelve offers is ranked across stores, with at most three concurrent verification workers, a 24-second deadline, and a maximum of five returned offers. These are bounded catalogue samples, not an exhaustive market comparison. Missing or insufficient specs are stated rather than invented.
- Every search rechecks exact variant stock and price against Shopify product data plus the product URL, or a matching canonical HTML product page. Badr and Sigma require consistent in-stock EGP structured offers. Egypt Laptop additionally requires matching visible stock and price in the primary product form, excluding recommendations below it. High End requires its product-specific stock and visible EGP price when structured offers are absent. Unresolved variant selections, sold-out, redirected, unverifiable, over-budget and unrequested used listings are excluded. Only known retailer product routes are accepted; Sigma's public HTML is used without its private API routes. Partial store failures are disclosed and do not discard verified results from other stores. Once five offers pass, verification stops. Availability and prices remain snapshots at the displayed check time.
- Alfrensia and Geeks use public WooCommerce HTML: only simple, in-stock products with matching canonical identity, EGP structured offers, visible price/stock and an enabled product purchase control can pass. Multi-variant ranges remain excluded until a specific configuration can be verified. El Nour's public HTML requires matching structured stock/price, its visible product price (including comma-decimal formatting), and an enabled product control. Desktop/AIO computers and laptop accessories are excluded even when miscategorized by a store. No cart or purchase action is performed.
- Dream's missing Shopify type is accepted only with its explicit laptop-collection tag, checked again on the fresh variant response. Hankerz uses the same simple-product checks, reading its nested unit-price evidence and requiring consistent EGP amounts. CompuScience requires matching canonical identity, structured and visible cash prices, positive stock, new condition, no backorders and an enabled purchase control. Only its observed cash payment selector is accepted; additional hardware selectors or installment selections are excluded. HTML routes request HTML explicitly to avoid empty responses from stores that negotiate JSON differently.
- Images come only from the verified product gallery, preferring the selected variant and usable product views. Explicit brand/model conflicts, other-variant photos, placeholders and tiny images are excluded. Cards preserve the full image with `object-fit: contain`, try up to three product-owned images on failure, and show an honest unavailable state if none work. No additional model calls or generic image searches are used.
- Vite dev/preview and Cloudflare Pages Functions serve the catalogue endpoint. Other countries, static-only hosting and Electron file URLs retain the Gemini grounded-search route. If the Egyptian catalogue endpoint cannot verify results, the app offers a retry instead of replacing them with unverified grounded offers. No Gemini key or full transcript is sent to the catalogue endpoint.
- The Gemini search route is one grounded structured request, including optional best-feature text and any product image already present in the evidence. No separate image searches or feature-analysis calls are made. Model response quota and Google Search grounding availability are different capabilities; a key that can chat may not have grounding allowance.
- If a model rejects search combined with structured output, the app immediately switches to grounded prose plus extraction. That incompatibility is remembered for the session. Extraction receives the retrieved references alongside the text.
- Search/extraction tries the compatible model chain within a shared 60-second pipeline deadline, with at most 25 seconds per attempt. It starts with the chat's successful backup; prose and extraction retain the model that just worked. Authentication failures and cancellation stop immediately; transient failures are paced between models.
- Chat, including its opening turn, uses at most 20 seconds per attempt and 60 seconds for the turn. Each attempt starts from the last successful history, so a failed attempt cannot duplicate the user turn or commit a late reply. The successful backup handles following messages and is shown in the header. Results-context rebuilds retain the active model. When moving between models, private thoughts and opaque signatures are omitted; visible conversation and completed tool results are kept as context.
- Failure cooldowns survive chat rebuilds and are isolated by API key and operation. Search quota failures never disable normal chat. Temporary failures pause a model for 15 seconds, rate limits for at least 60 seconds, zero/daily allowances for 5 minutes, and retired models for 30 minutes. Submitting a key clears cached availability and validates the submitted key afresh.
- Switching alternatives uses one calm progress message. The composer offers **Stop response**. A failed search writes an explanation into the conversation, preserves the confirmed user turn and closes the pending tool exchange locally, allowing normal follow-ups without another tool-response request.
- Start Over and changing keys abort client requests and block late replies. Cancellation cannot undo work Google has already accepted or billed.
- Conversation state survives reloads in the same tab through `sessionStorage`. Saved chat JSON contains the transcript and recommendation data, never the API key. Start Over and changing keys clear the saved session. The chat can export a JSON backup; the welcome screen can restore a file or pasted backup locally.
- Chat renders Markdown lists, labels, links and tables with HTML execution and message images disabled. The transcript owns scrolling, the composer stays visible, and incoming replies do not move someone reading older messages.
- Quota errors distinguish zero available allowance, a documented daily limit, and an unspecified usage limit. A failed confirmed search retries directly with its existing criteria rather than issuing another chat generation.
- Sources are collected from grounding metadata, normalized, deduplicated, and checked for HTTP(S) safety. Each card shows matching references when available; missing prices are displayed as unavailable. Google grounding redirects are preserved rather than fetched separately.

---

## ☁️ Deployment

The frontend keeps Gemini keys in the browser. `functions/api/product-search.ts` is a Pages Function for the fixed public retailer catalogue; it requires no server-side secrets. Deploy from the project root so Wrangler includes the `functions/` directory alongside `dist/`.

```bash
npm run deploy:cloudflare             # production
npm run deploy:cloudflare:preview     # preview branch
```

- Config: `wrangler.jsonc` (project `laptopilot`, output dir `dist`)
- **Live at https://laptopilot.pages.dev**
- `public/_headers` ships a strict **Content-Security-Policy** (`script-src 'self'`, `connect-src` limited to `https://generativelanguage.googleapis.com`, `frame-ancestors 'none'`) alongside `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and a `Permissions-Policy` that disables geolocation, microphone and camera
- ⚠️ The CSP only applies on Cloudflare Pages. Neither `electron/main.cjs` nor `vite dev` ships one.

---

## 🧪 Tests

```bash
npm test        # vitest run — offline SDK stubs; no real API key required
```

Coverage includes model filtering and selection, catalogue validation, request coalescing and cache expiry, hung SDK promises and total deadlines, cancellation, structured-output fallback, malformed model data, currency repair, chat function calls, and source URL normalization. HTTP contract tests exercise the installed SDK with a replaced fetch boundary, verifying the Google endpoint, submitted key, serialized context/tools and exact request counts without contacting Google.

---

## ⚠️ Known Limitations

- **The key lives in the browser, in plaintext.** `localStorage.geminiApiKey` is readable by any script running on the origin, and by anyone with access to the browser profile. The CSP on `laptopilot.pages.dev` reduces the blast radius, but this is *not* hardened storage — do not use a key you would not paste into a page yourself. The catalogue server receives no Gemini key.
- **API quotas depend on the model and account.** The Egyptian catalogue path and its refresh button use no Gemini generation requests. The Gemini search route uses one grounded structured request, or prose search plus extraction when combined output is unsupported. Its results are cached for three minutes; the Egyptian path always rechecks stock. Conversation turns and model retries consume additional quota. Grounding alone does not guarantee a working product URL or stock status.

- **`release/` binaries are unsigned.** There is no signing certificate and no signing configuration, so Windows SmartScreen will warn (macOS Gatekeeper would block them outright). There is also **no `electron-updater` dependency and no auto-update implementation** — new versions must be downloaded manually.
- **Desktop packaging is configured for Windows only** (`nsis` + `portable` in the `electron-builder` config). The web app is cross-platform; no macOS or Linux desktop artifacts are produced.
- **`npm run release` builds the desktop app and prints release instructions.** Its helper does not publish a GitHub release automatically.
- **The Electron build is not in parity with the web build.** The entry point is `electron/main.cjs` (sandbox on, external links forced to the OS browser, in-app navigation blocked). It picks up the same CSP as the web build via a `<meta http-equiv>` tag in `index.html`, since Cloudflare's `public/_headers` only applies at the edge.
- **No server-side hardening, rate limiting or auth** — any static host serves the same unprotected bundle.

---

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

---

<div align="center">

**⭐ Star this repository if LaptoPilot helped you find your perfect laptop! ⭐**

[![GitHub stars](https://img.shields.io/github/stars/zSayf/LaptoPilot?style=social)](https://github.com/zSayf/LaptoPilot/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/zSayf/LaptoPilot?style=social)](https://github.com/zSayf/LaptoPilot/network/members)
[![GitHub issues](https://img.shields.io/github/issues/zSayf/LaptoPilot?style=social)](https://github.com/zSayf/LaptoPilot/issues)


**Made with ❤️ for laptop shoppers everywhere**

*Professional AI-powered laptop recommendations for everyone*

</div>
