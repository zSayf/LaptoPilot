# LaptoPilot

Tell LaptoPilot your country, your budget and what you need a laptop for. It asks a few questions, then suggests up to five laptops with prices and store links.

**[Open LaptoPilot](https://laptopilot.pages.dev)**. It runs in your browser and needs your own [Gemini API key](https://aistudio.google.com/apikey).

![Laptop recommendation cards with prices in Egyptian pounds, shown in the Arabic interface](Assests/recommendation.png)

## What it does

- Supports 12 countries and shows prices in the local currency.
- Works in English, and in Egyptian Arabic with a right-to-left layout.
- For Egypt, searches 12 local stores and rechecks price and stock before showing an offer.
- For other countries, finds laptops through Gemini with Google Search.
- Shows results as cards or a comparison table, and answers follow-up questions about them.
- Lets you choose any compatible Gemini model your key can use, and switches to another if that one is unavailable.
- Keeps the conversation when you reload the tab. You can also save it to a file and restore it later.

## How to use it

1. Open [laptopilot.pages.dev](https://laptopilot.pages.dev), paste your Gemini API key and press **Validate and Continue**.
2. Pick a model, or keep the default, `gemini-3.8-flash`.
3. Choose your country, set your budget and press **Start Discovery**.
4. Answer the questions about how you will use the laptop.

<details>
<summary>More screenshots</summary>

![Welcome screen with country and budget fields](<Assests/Home Page.png>)

![Chat asking about laptop needs](<Assests/Ai Chat.png>)

</details>

## Your API key

The key is stored as plain text in your browser's `localStorage` and sent only to Google. Any script running on the site, or anyone who can open your browser profile, could read it. Use a key you can revoke.

The Egyptian store search runs on a small server function. It never receives your key or your conversation, only the search details: budget, intended use and specific needs.

## Limits

- Gemini quotas depend on your account and model. Chat messages and retries use quota. The Egyptian store search does not.
- Store results are a sample of each catalogue, not a full market comparison. Prices and stock can change after the time shown.
- Outside Egypt, a product link or its stock status may be wrong. Check the store page before buying.
- The store search has no login or rate limiting.

## Run it locally

You need Node.js 22.19 or newer.

```bash
git clone https://github.com/zSayf/LaptoPilot.git
cd LaptoPilot
npm install
npm run dev     # http://127.0.0.1:3005
npm test        # no API key or network needed
```

## Deploy

The site runs on Cloudflare Pages. Deploy from the project root so the store search function in `functions/` is included.

```bash
npm run deploy:cloudflare             # production
npm run deploy:cloudflare:preview     # preview branch
```

Settings are in `wrangler.jsonc`. Security headers are in `public/_headers`, and `index.html` repeats the Content Security Policy for other hosts.

## How it is built

React 19, TypeScript, Tailwind CSS 4, Vite and the `@google/genai` SDK, tested with Vitest. [How LaptoPilot works](docs/how-it-works.md) covers model fallback, store verification, caching and time limits.

The first version came from Google AI Studio's app builder, which generated about 70% of the core features. I built and customized the rest.

## License

[MIT](LICENSE). Made by [Seif Elsayed](https://github.com/zSayf).
