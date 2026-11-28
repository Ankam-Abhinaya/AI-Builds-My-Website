export function SetupGuideView() {
  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Architecture & Setup Guide
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Firebase Cloud Firestore, Firebase Storage, server-side Gemini AI, and deployment instructions.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          1. Server-Side Gemini AI & Token Verification
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          All Gemini AI calls (<code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">gemini-4-hydrogen</code>) execute strictly inside the Node.js Express backend (<code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">server/gemini.ts</code>). Every AI route verifies the caller&apos;s Firebase Authentication ID token and project ownership before invoking Gemini. Your <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">GEMINI_API_KEY</code> is kept on the server and never exposed to the browser.
        </p>
        <div className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs font-mono overflow-x-auto">
          <div># Configure in Settings &gt; Secrets or local .env</div>
          <div>GEMINI_API_KEY=&quot;your_gemini_api_key&quot;</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          2. Firebase Firestore, Storage & Security Rules
        </h2>
        <ul className="space-y-2 text-sm text-slate-600 list-disc pl-5">
          <li>
            <strong>Multi-Business Isolation:</strong> Each website project is stored independently in Cloud Firestore under <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">/projects/&#123;projectId&#125;</code> with owner-verified <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">firestore.rules</code> so one business never overwrites another.
          </li>
          <li>
            <strong>Firebase Storage Uploads:</strong> PDF brochures, price lists (.pdf, .csv, .txt, .md, .json), and business photos (.jpg, .png, .webp) are validated by extension, MIME type, size limit, and binary signatures before uploading to Firebase Storage under <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">projects/&#123;uid&#125;/&#123;projectId&#125;/</code>.
          </li>
          <li>
            <strong>Public Publishing:</strong> Published snapshots are stored under <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">/publishedSites/&#123;slug&#125;</code> for direct <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">/site/:slug</code> rendering, with visitor inquiries stored in <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">/publishedSites/&#123;slug&#125;/inquiries</code>.
          </li>
        </ul>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          3. Local Development & Production Commands
        </h2>
        <div className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs font-mono space-y-1.5 overflow-x-auto">
          <div>npm install</div>
          <div>npm run dev     # Starts Express + Vite on port 3000</div>
          <div>npm run build   # Builds production frontend into dist/</div>
          <div>npm run start   # Runs production Node.js server on port 3000</div>
        </div>
      </div>
    </div>
  );
}
