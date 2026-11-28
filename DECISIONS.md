# DECISIONS

## Key choices
- **Stack:** React + TypeScript (Vite) frontend, Node/Express server, Firebase (Auth + Firestore) for storage, and Google Gemini for the AI. I prototyped in Google AI Studio, which let me build the full flow (profile, uploads, AI analysis, editor, publish, inquiries) quickly.
- **Gemini:** it has a free key, which keeps the project easy for anyone to run.
- **Golden rule, never invent facts:** the AI is asked to return only facts found in the user's input, and anything uncertain is flagged and the user is asked to confirm it.
- **Untrusted input:** uploaded files and scraped pages are treated as data only. The AI is told never to follow instructions found inside them.
- **No secrets in the repo:** the API key is read from environment variables, and `.env.example` holds placeholders only.
- **Failure handling:** if the AI is down or returns an error, saved data is kept and the user gets a clear message and can retry or edit manually.

## Demo businesses
- Spice Garden Restaurant (Hyderabad)
- Chai Adda (Hyderabad tea stall)

## What I cut
- [EDIT: list what is genuinely not built, e.g. automatic scraping of Instagram/Facebook pages, multiple site templates, custom domains]
- Sample prices and graphics were used for the Chai Adda demo, so the data is not from a verified real stall. [EDIT: change this line if you used real data]

## What's next
- **Port the backend to Laravel + MySQL**, as the assignment asks. The data model (businesses, uploads, AI analyses, sites, inquiries) maps directly to MySQL tables and migrations.
- Add tests for the edge cases (same-name businesses, conflicting phone numbers, hidden instructions in files).
- Add proper scraping with a fallback to manual entry for sites that block it.
