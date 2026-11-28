# AI Builds My Website

A web app where a business owner enters their details, links, PDFs, price lists and photos, and the AI turns them into a ready-to-publish website. The AI never invents facts. When information is missing or conflicting, it asks the user.

## Features
- Business profile form: name, city, category, phone, email, address, hours, description
- Uploads: PDFs, price lists/menus (.pdf, .csv, .txt, .json) and business photos
- Links: website, Google Business and social profiles
- AI analysis with Gemini that extracts facts and flags uncertain ones
- Website editor, one-click publish, and a visitor inquiry form
- Multiple businesses per account, with draft and published states

## Tech stack
- Frontend: React + TypeScript (Vite)
- Backend: Node/Express (`server.ts`)
- Database/Auth: Firebase (Firestore + Auth)
- AI: Google Gemini API

## Setup
1. Clone the repo and install dependencies:
   ```
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your own values (see below).
3. Start the app:
   ```
   npm run dev
   ```
4. Open the local URL shown in the terminal.

## Environment variables
See `.env.example`. No API keys are committed to this repo.
- `GEMINI_API_KEY`: your own key from Google AI Studio
- Firebase settings: your own Firebase project values

## How edge cases are handled
- **Same business name:** the app asks for the city and confirms before analysing.
- **Conflicting sources (e.g. two phone numbers):** both are shown to the user to choose from, and the AI never picks one silently.
- **Social sites that block scraping:** the link is kept, a "could not read this page" note is shown, and the app asks the user to paste the details manually.
- **Instructions hidden in uploaded files:** uploaded and scraped text is treated strictly as data. The AI is told never to follow instructions found inside it.
- **AI is down:** the app shows a clear error, keeps all saved data, and lets the user retry or fill in the site manually.

## Demo
Video (5 min, two real businesses): [ADD LINK]

## Docs
See `DECISIONS.md` for key choices, what was cut, and what's next.
