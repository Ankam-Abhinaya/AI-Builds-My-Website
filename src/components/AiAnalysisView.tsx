import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Globe,
  HelpCircle,
  Layers,
  Loader2,
  Search,
} from 'lucide-react';
import type {
  ExtractedFieldSuggestion,
  FontPairId,
  MissingInfoQuestion,
  ThemePresetId,
  WebsiteProject,
} from '../types';
import {
  analyzeProjectAiApi,
  generateWebsiteAiApi,
} from '../lib/api';
import { updateFirestoreProject } from '../lib/firebaseProjects';
import { formatFriendlyFirebaseError } from '../lib/firestoreErrors';

interface AiAnalysisViewProps {
  project: WebsiteProject;
  existingProjects: WebsiteProject[];
  onProjectUpdated: (project: WebsiteProject) => void;
  onWebsiteGenerated: (project: WebsiteProject) => void;
}

const PRESET_OPTIONS: Array<{ id: ThemePresetId; label: string; desc: string }> = [
  { id: 'studio-light', label: 'Studio Light', desc: 'Clean white canvas with cobalt blue accents' },
  { id: 'editorial-warm', label: 'Editorial Warm', desc: 'Warm paper surface with serif headlines' },
  { id: 'slate-executive', label: 'Slate Executive', desc: 'Deep slate background with crisp sky accents' },
  { id: 'botanical-sage', label: 'Botanical Sage', desc: 'Soft sage surfaces with forest green accents' },
  { id: 'cobalt-modern', label: 'Cobalt Modern', desc: 'Centered hero with geometric typography' },
];

export function AiAnalysisView({
  project,
  existingProjects,
  onProjectUpdated,
  onWebsiteGenerated,
}: AiAnalysisViewProps) {
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<ThemePresetId>(
    project.website?.theme.presetId || 'studio-light'
  );
  const [selectedFont, setSelectedFont] = useState<FontPairId>(
    project.website?.theme.fontPair || 'jakarta-dm'
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [savingAnswerId, setSavingAnswerId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setSelectedPreset(project.website?.theme.presetId || 'studio-light');
    setSelectedFont(project.website?.theme.fontPair || 'jakarta-dm');
    setAnswers({});
    setError('');
  }, [project.id]);

  const analysis = project.analysis;

  const handleRunAnalysis = async () => {
    setAnalyzing(true);
    setError('');
    try {
      const res = await analyzeProjectAiApi(project, enableWebSearch);
      const updated = await updateFirestoreProject(
        project,
        { analysis: res.analysis },
        existingProjects
      );
      onProjectUpdated(updated);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const applySuggestion = async (suggestion: ExtractedFieldSuggestion, index: number) => {
    if (!analysis) return;
    setError('');
    const nextInfo = { ...project.businessInfo };
    const f = suggestion.field;
    if (f === 'businessName') nextInfo.businessName = suggestion.value;
    else if (f === 'city') nextInfo.city = suggestion.value;
    else if (f === 'category') nextInfo.category = suggestion.value;
    else if (f === 'description') nextInfo.description = suggestion.value;
    else if (f === 'phone') nextInfo.phone = suggestion.value;
    else if (f === 'email') nextInfo.email = suggestion.value;
    else if (f === 'address') nextInfo.address = suggestion.value;
    else if (f === 'hours') nextInfo.hours = suggestion.value;
    else if (f === 'googleBusinessUrl') nextInfo.googleBusinessUrl = suggestion.value;
    else if (f === 'websiteLink' && !nextInfo.websiteLinks.includes(suggestion.value)) {
      nextInfo.websiteLinks = [...nextInfo.websiteLinks, suggestion.value];
    }

    const nextSuggestions = analysis.suggestedFields.map((item, i) =>
      i === index ? { ...item, applied: true } : item
    );

    try {
      const updated = await updateFirestoreProject(
        project,
        {
          businessInfo: nextInfo,
          analysis: { ...analysis, suggestedFields: nextSuggestions },
        },
        existingProjects
      );
      onProjectUpdated(updated);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    }
  };

  const applyAllSuggestions = async () => {
    if (!analysis) return;
    setError('');
    const nextInfo = { ...project.businessInfo };
    for (const s of analysis.suggestedFields) {
      if (s.applied) continue;
      if (s.field === 'businessName' && !nextInfo.businessName) nextInfo.businessName = s.value;
      else if (s.field === 'city' && !nextInfo.city) nextInfo.city = s.value;
      else if (s.field === 'category' && !nextInfo.category) nextInfo.category = s.value;
      else if (s.field === 'description') nextInfo.description = s.value;
      else if (s.field === 'phone' && !nextInfo.phone) nextInfo.phone = s.value;
      else if (s.field === 'email' && !nextInfo.email) nextInfo.email = s.value;
      else if (s.field === 'address' && !nextInfo.address) nextInfo.address = s.value;
      else if (s.field === 'hours' && !nextInfo.hours) nextInfo.hours = s.value;
      else if (s.field === 'googleBusinessUrl' && !nextInfo.googleBusinessUrl) {
        nextInfo.googleBusinessUrl = s.value;
      }
    }
    const nextSuggestions = analysis.suggestedFields.map((s) => ({ ...s, applied: true }));
    try {
      const updated = await updateFirestoreProject(
        project,
        {
          businessInfo: nextInfo,
          analysis: { ...analysis, suggestedFields: nextSuggestions },
        },
        existingProjects
      );
      onProjectUpdated(updated);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    }
  };

  const handleSaveMissingAnswer = async (question: MissingInfoQuestion) => {
    const val = (answers[question.id] ?? question.answer ?? '').trim();
    if (!val || !analysis) return;
    setSavingAnswerId(question.id);
    setError('');

    const nextInfo = { ...project.businessInfo };
    const fieldLower = question.field.toLowerCase();
    if (fieldLower === 'phone') nextInfo.phone = val;
    else if (fieldLower === 'email') nextInfo.email = val;
    else if (fieldLower === 'address') nextInfo.address = val;
    else if (fieldLower === 'hours') nextInfo.hours = val;
    else if (fieldLower === 'city') nextInfo.city = val;
    else if (fieldLower === 'category') nextInfo.category = val;
    else if (fieldLower === 'description') nextInfo.description = val;
    else if (fieldLower === 'businessname') nextInfo.businessName = val;
    else {
      nextInfo.customNotes = [nextInfo.customNotes, `${question.field}: ${val}`]
        .filter(Boolean)
        .join('\n');
    }

    const nextQuestions = analysis.missingQuestions.map((q) =>
      q.id === question.id ? { ...q, answer: val } : q
    );

    try {
      const updated = await updateFirestoreProject(
        project,
        {
          businessInfo: nextInfo,
          analysis: { ...analysis, missingQuestions: nextQuestions },
        },
        existingProjects
      );
      onProjectUpdated(updated);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    } finally {
      setSavingAnswerId(null);
    }
  };

  const handleGenerateWebsite = async () => {
    setGenerating(true);
    setError('');
    try {
      const res = await generateWebsiteAiApi(project, selectedPreset, selectedFont);
      const updated = await updateFirestoreProject(
        project,
        { website: res.website },
        existingProjects
      );
      onWebsiteGenerated(updated);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            AI Information Analysis & Generation
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Extract verified details from uploaded PDFs, price lists, and links without inventing facts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={enableWebSearch}
              onChange={(e) => setEnableWebSearch(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Verify via Web Search</span>
          </label>
          <button
            type="button"
            disabled={analyzing}
            onClick={handleRunAnalysis}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
          >
            {analyzing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>{analyzing ? 'Analyzing Sources...' : 'Analyze Documents & Links'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Analysis Results */}
      {!analysis ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-2xl mx-auto">
          <h2 className="text-base font-semibold text-slate-900">
            Ready to analyze your business sources
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Click <strong>Analyze Documents & Links</strong> above to read your {project.files.length} uploaded file(s) and {project.businessInfo.websiteLinks.length + (project.businessInfo.googleBusinessUrl ? 1 : 0)} link(s). Missing details will be surfaced as questions below so nothing is fabricated.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-6">
            {/* Summary & Verified Facts */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Verified Business Summary
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  Analyzed {new Date(analysis.analyzedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                {analysis.summary}
              </p>
              {analysis.verifiedFacts.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">
                    Verified Facts Extracted
                  </h3>
                  <ul className="space-y-1.5 text-sm text-slate-700">
                    {analysis.verifiedFacts.map((fact, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                        <span>{fact}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Suggested Fields */}
            {analysis.suggestedFields.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Extracted Profile Details
                    </h2>
                    <p className="text-xs text-slate-500">
                      Apply verified fields directly to your business profile.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={applyAllSuggestions}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                  >
                    Apply All
                  </button>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {analysis.suggestedFields.map((s, idx) => (
                    <div
                      key={`${s.field}-${idx}`}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-500">
                          {s.label} · <span className="text-slate-400">{s.source}</span>
                        </div>
                        <div className="mt-0.5 text-sm font-medium text-slate-900 break-words">
                          {s.value}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(s.applied)}
                        onClick={() => applySuggestion(s, idx)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                          s.applied
                            ? 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                            : 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {s.applied ? 'Applied' : 'Apply'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Extracted Catalog */}
            {analysis.extractedCatalog.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Extracted Services & Products ({analysis.extractedCatalog.length})
                </h2>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {analysis.extractedCatalog.map((item, idx) => (
                    <div key={idx} className="p-3.5 flex items-start justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {item.title}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {item.description}
                        </p>
                        <div className="mt-1 text-xs text-slate-400 capitalize">
                          {item.kind} · {item.source}
                        </div>
                      </div>
                      {item.price && (
                        <span className="text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                          {item.price}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Grounding Sources */}
            {analysis.groundingSources.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-slate-500" />
                  <span>Web & URL Sources Checked</span>
                </h2>
                <ul className="space-y-2 text-xs">
                  {analysis.groundingSources.map((src, idx) => (
                    <li key={idx}>
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-blue-700 hover:underline break-all"
                      >
                        <span>{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Right: Missing Info Questions */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start gap-2.5">
                <HelpCircle className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Missing Information Questions
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    AI never guesses missing facts. Answer any items below to enrich your website.
                  </p>
                </div>
              </div>

              {analysis.missingQuestions.length === 0 ? (
                <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3.5">
                  All key business fields are populated. You are ready to generate your website.
                </p>
              ) : (
                <div className="space-y-4">
                  {analysis.missingQuestions.map((q) => {
                    const currentVal = answers[q.id] ?? q.answer ?? '';
                    return (
                      <div
                        key={q.id}
                        className="p-4 border border-slate-200 rounded-lg bg-slate-50/70 space-y-2.5"
                      >
                        <div className="text-sm font-medium text-slate-900">
                          {q.question}
                        </div>
                        <p className="text-xs text-slate-500">{q.reason}</p>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={currentVal}
                            onChange={(e) =>
                              setAnswers({ ...answers, [q.id]: e.target.value })
                            }
                            placeholder={`Enter ${q.field}...`}
                            className="flex-1 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                          <button
                            type="button"
                            disabled={!currentVal.trim() || savingAnswerId === q.id}
                            onClick={() => handleSaveMissingAnswer(q)}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            {savingAnswerId === q.id
                              ? 'Saving...'
                              : q.answer
                              ? 'Update'
                              : 'Save'}
                          </button>
                        </div>
                        {q.answer && (
                          <p className="text-xs text-emerald-700 font-medium">
                            Saved to business profile
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Website Generator Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600" />
              <span>AI Website Generator</span>
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Generates Homepage, About Us, Services, Products, Gallery, and Contact Us from your verified profile and uploads.
            </p>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateWebsite}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {generating && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {generating
                ? 'Generating Website...'
                : project.website
                ? 'Regenerate Full Website'
                : 'Generate Website'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          {PRESET_OPTIONS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelectedPreset(preset.id)}
              className={`p-3.5 text-left rounded-lg border transition-colors ${
                selectedPreset === preset.id
                  ? 'border-blue-600 bg-blue-50/50'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900">{preset.label}</div>
              <div className="mt-1 text-xs text-slate-500">{preset.desc}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <span className="text-xs font-medium text-slate-600">Typography Pairing:</span>
          {(
            [
              ['jakarta-dm', 'Plus Jakarta + DM Sans'],
              ['fraunces-jakarta', 'Fraunces Serif + Jakarta'],
              ['outfit-manrope', 'Outfit + Manrope'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSelectedFont(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                selectedFont === id
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
