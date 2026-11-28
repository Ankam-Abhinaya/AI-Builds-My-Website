import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AnalysisResult,
  FontPairId,
  ThemePresetId,
  WebsiteContent,
  WebsiteProject,
  WebsiteSectionId,
  WebsiteTheme,
} from '../src/types.ts';

const MODEL_ID = 'gemini-4-hydrogen';

function loadFirebaseIdentifiers(): { projectId: string; firestoreDatabaseId: string } {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
  if (!parsed.projectId || !parsed.firestoreDatabaseId) {
    throw new Error('Missing Firebase projectId or firestoreDatabaseId in firebase-applet-config.json');
  }
  return {
    projectId: parsed.projectId,
    firestoreDatabaseId: parsed.firestoreDatabaseId,
  };
}

const FIREBASE_IDS = loadFirebaseIdentifiers();

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return false;
}

export function isSafePublicHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return null;
  }
  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return null;
  }
  return parsed.toString();
}

export const THEME_PRESETS: Record<ThemePresetId, WebsiteTheme> = {
  'studio-light': {
    presetId: 'studio-light',
    primaryColor: '#2563EB',
    backgroundColor: '#FFFFFF',
    surfaceColor: '#F8FAFC',
    textColor: '#0F172A',
    fontPair: 'jakarta-dm',
    heroLayout: 'split',
    cardsLayout: 'grid',
  },
  'editorial-warm': {
    presetId: 'editorial-warm',
    primaryColor: '#B45309',
    backgroundColor: '#FAF8F5',
    surfaceColor: '#F3EFEA',
    textColor: '#1C1917',
    fontPair: 'fraunces-jakarta',
    heroLayout: 'centered',
    cardsLayout: 'grid',
  },
  'slate-executive': {
    presetId: 'slate-executive',
    primaryColor: '#0EA5E9',
    backgroundColor: '#0F172A',
    surfaceColor: '#1E293B',
    textColor: '#F8FAFC',
    fontPair: 'outfit-manrope',
    heroLayout: 'split',
    cardsLayout: 'grid',
  },
  'botanical-sage': {
    presetId: 'botanical-sage',
    primaryColor: '#15803D',
    backgroundColor: '#F9FBF9',
    surfaceColor: '#EFF5F0',
    textColor: '#14261C',
    fontPair: 'fraunces-jakarta',
    heroLayout: 'split',
    cardsLayout: 'list',
  },
  'cobalt-modern': {
    presetId: 'cobalt-modern',
    primaryColor: '#1D4ED8',
    backgroundColor: '#F8FAFC',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
    fontPair: 'outfit-manrope',
    heroLayout: 'centered',
    cardsLayout: 'grid',
  },
};

type ContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

function isAllowedStorageDownloadUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'firebasestorage.googleapis.com') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseInternalAssetUrl(raw: string): { projectId: string; assetId: string } | null {
  const match = raw
    .trim()
    .match(/^abmw-asset:\/\/projects\/([a-zA-Z0-9_-]+)\/assets\/([a-zA-Z0-9_-]+)$/);
  if (!match) return null;
  return { projectId: match[1], assetId: match[2] };
}

function isAllowedProjectMediaUrl(raw: string): string | null {
  const httpsUrl = isAllowedStorageDownloadUrl(raw);
  if (httpsUrl) return httpsUrl;
  const internal = parseInternalAssetUrl(raw);
  if (internal) {
    return `abmw-asset://projects/${internal.projectId}/assets/${internal.assetId}`;
  }
  return null;
}

async function fetchFirestoreAssetBuffer(
  projectId: string,
  assetId: string,
  idToken: string
): Promise<Buffer | null> {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_IDS.projectId}/databases/${FIREBASE_IDS.firestoreDatabaseId}/documents`;
  const assetResp = await fetch(`${baseUrl}/projects/${projectId}/assets/${assetId}`, {
    headers: { Authorization: `Bearer ${idToken}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!assetResp.ok) return null;

  const assetJson = (await assetResp.json()) as {
    fields?: { chunkCount?: { integerValue?: string } };
  };
  const chunkCount = Number(assetJson.fields?.chunkCount?.integerValue || 0);
  if (!Number.isFinite(chunkCount) || chunkCount <= 0 || chunkCount > 35) {
    return null;
  }

  const buffers: Buffer[] = [];
  for (let i = 0; i < chunkCount; i += 1) {
    const chunkId = `chk_${String(i).padStart(4, '0')}`;
    const chunkResp = await fetch(
      `${baseUrl}/projects/${projectId}/assets/${assetId}/chunks/${chunkId}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!chunkResp.ok) return null;
    const chunkJson = (await chunkResp.json()) as {
      fields?: { data?: { stringValue?: string } };
    };
    const b64 = chunkJson.fields?.data?.stringValue || '';
    if (!b64) return null;
    buffers.push(Buffer.from(b64, 'base64'));
  }

  return Buffer.concat(buffers);
}

async function buildProjectDocumentParts(
  project: WebsiteProject,
  idToken?: string
): Promise<ContentPart[]> {
  const parts: ContentPart[] = [];
  for (const file of project.files || []) {
    const safeUrl = isAllowedProjectMediaUrl(file.url || '');
    if (file.category === 'photo') {
      if (safeUrl) {
        parts.push({
          text: `Uploaded Business Photo available for website: "${file.originalName}" -> media URL: "${safeUrl}"`,
        });
      }
      continue;
    }

    if (!safeUrl) continue;

    try {
      let buf: Buffer | null = null;
      const internal = parseInternalAssetUrl(safeUrl);
      if (internal) {
        if (internal.projectId === project.id && idToken) {
          buf = await fetchFirestoreAssetBuffer(internal.projectId, internal.assetId, idToken);
        }
      } else {
        const resp = await fetch(safeUrl, { signal: AbortSignal.timeout(20_000) });
        if (resp.ok) {
          buf = Buffer.from(await resp.arrayBuffer());
        }
      }

      if (!buf || buf.length === 0) continue;

      if (file.category === 'pdf' || file.mimeType === 'application/pdf') {
        if (buf.length <= 15 * 1024 * 1024) {
          parts.push({
            text: `Attached PDF Document (${file.category === 'pricelist' ? 'Price List' : 'Business Document'}): "${file.originalName}"`,
          });
          parts.push({
            inlineData: {
              mimeType: 'application/pdf',
              data: buf.toString('base64'),
            },
          });
        }
      } else if (file.category === 'pricelist') {
        const textData = buf.toString('utf8').slice(0, 60000);
        parts.push({
          text: `Attached Price List File "${file.originalName}" (${file.mimeType}):\n---\n${textData}\n---`,
        });
      }
    } catch {
      // Skip unreachable attachment rather than failing entire analysis
    }
  }
  return parts;
}

export async function analyzeBusinessInformation(
  project: WebsiteProject,
  options: { enableWebSearch?: boolean; idToken?: string }
): Promise<AnalysisResult> {
  const ai = getAiClient();

  const candidateUrls: string[] = [];
  if (project.businessInfo.googleBusinessUrl) {
    const safe = isSafePublicHttpUrl(project.businessInfo.googleBusinessUrl);
    if (safe) candidateUrls.push(safe);
  }
  for (const link of project.businessInfo.websiteLinks || []) {
    const safe = isSafePublicHttpUrl(link);
    if (safe && !candidateUrls.includes(safe)) {
      candidateUrls.push(safe);
    }
  }
  if (project.businessInfo.socialLinks?.website) {
    const safe = isSafePublicHttpUrl(project.businessInfo.socialLinks.website);
    if (safe && !candidateUrls.includes(safe)) {
      candidateUrls.push(safe);
    }
  }

  let groundedNotes = '';
  const groundingSources: { title: string; uri: string }[] = [];

  const shouldSearch =
    Boolean(options.enableWebSearch) &&
    Boolean(project.businessInfo.businessName.trim());

  if (candidateUrls.length > 0 || shouldSearch) {
    const tools: Array<{ googleSearch: Record<string, never> } | { urlContext: Record<string, never> }> = [];
    if (shouldSearch) tools.push({ googleSearch: {} });
    if (candidateUrls.length > 0) tools.push({ urlContext: {} });

    const lookupPrompt = [
      'Gather ONLY factually verifiable public business details for the following business.',
      'Do NOT guess, extrapolate, or invent any phone number, address, price, service, or email that you cannot directly observe in the provided URLs or search results.',
      `Business Name: ${project.businessInfo.businessName || '(not provided)'}`,
      `City: ${project.businessInfo.city || '(not provided)'}`,
      `Category: ${project.businessInfo.category || '(not provided)'}`,
      candidateUrls.length > 0
        ? `Accessible URLs to inspect:\n${candidateUrls.map((u) => `- ${u}`).join('\n')}`
        : 'No external website URLs provided.',
      'Return a clear factual summary citing which URL or search result each detail came from. If a URL is inaccessible or no matching public listing is found, state that explicitly.',
    ].join('\n\n');

    try {
      const researchResp = await ai.models.generateContent({
        model: MODEL_ID,
        contents: lookupPrompt,
        config: {
          tools,
        },
      });
      groundedNotes = researchResp.text || '';
      const chunks =
        researchResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const chunk of chunks) {
        const web = chunk.web;
        if (web?.uri) {
          groundingSources.push({
            title: web.title || web.uri,
            uri: web.uri,
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      groundedNotes = `External URL/Search lookup note: ${msg}`;
    }
  }

  const docParts = await buildProjectDocumentParts(project, options.idToken);
  const introText = [
    'You are an exact, zero-hallucination Business Information Analyst.',
    'Analyze the user-provided business form, all attached PDF/price-list documents, and the grounded web/URL findings below.',
    'STRICT RULE: NEVER invent or fabricate business details (never guess phone numbers, emails, street addresses, opening hours, prices, years in business, or services).',
    'Only extract fields and catalog items that are explicitly supported by the user input, attached files, or grounded lookup notes.',
    'For every suggestedField, specify the exact source (e.g., "Uploaded PDF: brochure.pdf", "Price list: menu.csv", or the exact URL). Only suggest fields whose value is currently missing or more complete than the form.',
    'Valid field keys for suggestedFields are: businessName, city, category, description, phone, email, address, hours, googleBusinessUrl, websiteLink.',
    'Identify all important missing information needed for a complete business website (e.g., phone, email, physical address, operating hours, pricing, service descriptions, or business photos) and write clear, polite questions in missingQuestions.',
    '',
    'USER FORM DATA:',
    JSON.stringify(project.businessInfo, null, 2),
    '',
    'UPLOADED PHOTOS COUNT:',
    String(project.files.filter((f) => f.category === 'photo').length),
    '',
    groundedNotes ? `GROUNDED WEB / URL FINDINGS:\n${groundedNotes}` : 'No web lookup performed.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: MODEL_ID,
    contents: {
      parts: [{ text: introText }, ...docParts],
    },
    config: {
      systemInstruction:
        'Extract strictly factual business information from the provided inputs and attachments. Never fabricate details. Return clean JSON matching the schema.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'Concise factual summary of what was found across documents and links.',
          },
          verifiedFacts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'List of verified facts discovered from documents or links.',
          },
          suggestedFields: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                field: { type: Type.STRING },
                label: { type: Type.STRING },
                value: { type: Type.STRING },
                source: { type: Type.STRING },
              },
              required: ['field', 'label', 'value', 'source'],
            },
          },
          extractedCatalog: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                price: { type: Type.STRING },
                kind: { type: Type.STRING },
                source: { type: Type.STRING },
              },
              required: ['title', 'description', 'kind', 'source'],
            },
          },
          missingQuestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                field: { type: Type.STRING },
                question: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ['field', 'question', 'reason'],
            },
          },
        },
        required: [
          'summary',
          'verifiedFacts',
          'suggestedFields',
          'extractedCatalog',
          'missingQuestions',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    summary?: string;
    verifiedFacts?: string[];
    suggestedFields?: Array<{
      field: string;
      label: string;
      value: string;
      source: string;
    }>;
    extractedCatalog?: Array<{
      title: string;
      description: string;
      price?: string;
      kind: string;
      source: string;
    }>;
    missingQuestions?: Array<{
      field: string;
      question: string;
      reason: string;
    }>;
  };

  return {
    analyzedAt: new Date().toISOString(),
    summary: parsed.summary || 'Analysis completed.',
    verifiedFacts: Array.isArray(parsed.verifiedFacts) ? parsed.verifiedFacts : [],
    suggestedFields: Array.isArray(parsed.suggestedFields)
      ? parsed.suggestedFields.map((s) => ({ ...s, applied: false }))
      : [],
    extractedCatalog: Array.isArray(parsed.extractedCatalog)
      ? parsed.extractedCatalog.map((item) => ({
          ...item,
          kind: item.kind === 'product' ? 'product' : 'service',
        }))
      : [],
    missingQuestions: Array.isArray(parsed.missingQuestions)
      ? parsed.missingQuestions.map((q) => ({
          id: `q_${crypto.randomUUID().slice(0, 8)}`,
          field: q.field,
          question: q.question,
          reason: q.reason,
        }))
      : [],
    groundingSources,
  };
}

export async function generateFullWebsite(
  project: WebsiteProject,
  presetId: ThemePresetId = 'studio-light',
  fontPair?: FontPairId,
  idToken?: string
): Promise<WebsiteContent> {
  const ai = getAiClient();
  const baseTheme: WebsiteTheme = {
    ...(THEME_PRESETS[presetId] || THEME_PRESETS['studio-light']),
    ...(fontPair ? { fontPair } : {}),
  };

  const photoFiles = (project.files || []).filter((f) => f.category === 'photo');
  const photoUrls = photoFiles
    .map((f) => ({
      name: f.originalName,
      url: isAllowedProjectMediaUrl(f.url || '') || '',
    }))
    .filter((p) => Boolean(p.url));

  const docParts = await buildProjectDocumentParts(project, idToken);

  const prompt = [
    'Generate complete, high-converting, truthful website copy and structured section content for this real business.',
    'STRICT ANTI-FABRICATION RULES:',
    '1. NEVER invent fake statistics, fake testimonials, fake prices, fake phone numbers, fake email addresses, fake street addresses, or fake product/service names.',
    '2. Use ONLY facts provided in Business Info, Verified AI Analysis, and Attached Documents/Price Lists.',
    '3. For any images (hero.imageUrl, about.imageUrl, products[].imageUrl, gallery.items[].imageUrl), ONLY use the exact public media URLs listed under AVAILABLE UPLOADED PHOTOS below. If no photos were uploaded, leave imageUrl as empty string "" and gallery.items as []. Never invent external image URLs.',
    '4. Generate all 6 sections: hero (Homepage), about (About Us), services (Services), products (Products), gallery (Gallery), and contact (Contact Us).',
    '5. If the business has no products (only services) or vice versa, still provide the section structure with verified offerings or set visible=false if truly empty, and record an explanatory note in aiNotices.',
    '6. Keep copy crisp, natural, human, and free of clichés or hype.',
    '',
    'BUSINESS INFO:',
    JSON.stringify(project.businessInfo, null, 2),
    '',
    'VERIFIED AI ANALYSIS (if available):',
    JSON.stringify(project.analysis || null, null, 2),
    '',
    'AVAILABLE UPLOADED PHOTOS:',
    JSON.stringify(photoUrls, null, 2),
  ].join('\n');

  const response = await ai.models.generateContent({
    model: MODEL_ID,
    contents: {
      parts: [{ text: prompt }, ...docParts],
    },
    config: {
      systemInstruction:
        'You are a senior web copywriter and information architect. Build structured website content strictly grounded in the provided business facts. Never hallucinate details.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          siteTitle: { type: Type.STRING },
          tagline: { type: Type.STRING },
          aiNotices: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          hero: {
            type: Type.OBJECT,
            properties: {
              visible: { type: Type.BOOLEAN },
              eyebrow: { type: Type.STRING },
              headline: { type: Type.STRING },
              subheadline: { type: Type.STRING },
              ctaLabel: { type: Type.STRING },
              ctaHref: { type: Type.STRING },
              highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
              imageUrl: { type: Type.STRING },
            },
            required: ['visible', 'eyebrow', 'headline', 'subheadline', 'ctaLabel', 'ctaHref', 'highlights'],
          },
          about: {
            type: Type.OBJECT,
            properties: {
              visible: { type: Type.BOOLEAN },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              body: { type: Type.STRING },
              facts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                  },
                  required: ['label', 'value'],
                },
              },
              imageUrl: { type: Type.STRING },
            },
            required: ['visible', 'title', 'subtitle', 'body', 'facts'],
          },
          services: {
            type: Type.OBJECT,
            properties: {
              visible: { type: Type.BOOLEAN },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    price: { type: Type.STRING },
                    duration: { type: Type.STRING },
                  },
                  required: ['title', 'description'],
                },
              },
            },
            required: ['visible', 'title', 'subtitle', 'items'],
          },
          products: {
            type: Type.OBJECT,
            properties: {
              visible: { type: Type.BOOLEAN },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    price: { type: Type.STRING },
                    imageUrl: { type: Type.STRING },
                  },
                  required: ['name', 'description'],
                },
              },
            },
            required: ['visible', 'title', 'subtitle', 'items'],
          },
          gallery: {
            type: Type.OBJECT,
            properties: {
              visible: { type: Type.BOOLEAN },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    imageUrl: { type: Type.STRING },
                    caption: { type: Type.STRING },
                    alt: { type: Type.STRING },
                  },
                  required: ['imageUrl', 'caption', 'alt'],
                },
              },
            },
            required: ['visible', 'title', 'subtitle', 'items'],
          },
          contact: {
            type: Type.OBJECT,
            properties: {
              visible: { type: Type.BOOLEAN },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              phone: { type: Type.STRING },
              email: { type: Type.STRING },
              address: { type: Type.STRING },
              hours: { type: Type.STRING },
              googleBusinessUrl: { type: Type.STRING },
              showInquiryForm: { type: Type.BOOLEAN },
            },
            required: ['visible', 'title', 'subtitle', 'phone', 'email', 'address', 'hours', 'googleBusinessUrl', 'showInquiryForm'],
          },
        },
        required: ['siteTitle', 'tagline', 'hero', 'about', 'services', 'products', 'gallery', 'contact'],
      },
    },
  });

  const raw = JSON.parse((response.text ?? '{}').trim()) as Omit<
    WebsiteContent,
    'theme' | 'sectionOrder' | 'generatedAt'
  >;

  const allowedPhotoSet = new Set(photoUrls.map((p) => p.url));
  const sanitizePhoto = (url?: string) => (url && allowedPhotoSet.has(url) ? url : '');

  const galleryItems = (raw.gallery?.items || [])
    .filter((g) => allowedPhotoSet.has(g.imageUrl))
    .map((g) => ({
      id: `gal_${crypto.randomUUID().slice(0, 8)}`,
      imageUrl: g.imageUrl,
      caption: g.caption,
      alt: g.alt,
    }));

  // Ensure all uploaded photos appear in gallery if AI omitted any
  for (const p of photoUrls) {
    if (!galleryItems.some((g) => g.imageUrl === p.url)) {
      galleryItems.push({
        id: `gal_${crypto.randomUUID().slice(0, 8)}`,
        imageUrl: p.url,
        caption: p.name.replace(/\.[^.]+$/, ''),
        alt: p.name,
      });
    }
  }

  return {
    siteTitle: raw.siteTitle || project.businessInfo.businessName || 'Untitled Business',
    tagline: raw.tagline || project.businessInfo.category || '',
    theme: baseTheme,
    sectionOrder: ['hero', 'about', 'services', 'products', 'gallery', 'contact'],
    aiNotices: Array.isArray(raw.aiNotices) ? raw.aiNotices : [],
    generatedAt: new Date().toISOString(),
    hero: {
      visible: raw.hero?.visible ?? true,
      eyebrow: raw.hero?.eyebrow || project.businessInfo.city || '',
      headline: raw.hero?.headline || project.businessInfo.businessName || 'Welcome',
      subheadline: raw.hero?.subheadline || project.businessInfo.description || '',
      ctaLabel: raw.hero?.ctaLabel || 'Contact Us',
      ctaHref: raw.hero?.ctaHref || '#contact',
      highlights: Array.isArray(raw.hero?.highlights) ? raw.hero.highlights : [],
      imageUrl: sanitizePhoto(raw.hero?.imageUrl) || photoUrls[0]?.url || '',
    },
    about: {
      visible: raw.about?.visible ?? true,
      title: raw.about?.title || 'About Us',
      subtitle: raw.about?.subtitle || '',
      body: raw.about?.body || project.businessInfo.description || '',
      facts: Array.isArray(raw.about?.facts) ? raw.about.facts : [],
      imageUrl: sanitizePhoto(raw.about?.imageUrl) || photoUrls[1]?.url || '',
    },
    services: {
      visible: raw.services?.visible ?? true,
      title: raw.services?.title || 'Services',
      subtitle: raw.services?.subtitle || '',
      items: Array.isArray(raw.services?.items)
        ? raw.services.items.map((item) => ({
            id: `srv_${crypto.randomUUID().slice(0, 8)}`,
            title: item.title,
            description: item.description,
            price: item.price || '',
            duration: item.duration || '',
          }))
        : [],
    },
    products: {
      visible: raw.products?.visible ?? (raw.products?.items?.length ? true : false),
      title: raw.products?.title || 'Products',
      subtitle: raw.products?.subtitle || '',
      items: Array.isArray(raw.products?.items)
        ? raw.products.items.map((item) => ({
            id: `prd_${crypto.randomUUID().slice(0, 8)}`,
            name: item.name,
            description: item.description,
            price: item.price || '',
            imageUrl: sanitizePhoto(item.imageUrl),
          }))
        : [],
    },
    gallery: {
      visible: galleryItems.length > 0 ? (raw.gallery?.visible ?? true) : false,
      title: raw.gallery?.title || 'Gallery',
      subtitle: raw.gallery?.subtitle || '',
      items: galleryItems,
    },
    contact: {
      visible: raw.contact?.visible ?? true,
      title: raw.contact?.title || 'Contact Us',
      subtitle: raw.contact?.subtitle || '',
      phone: project.businessInfo.phone || raw.contact?.phone || '',
      email: project.businessInfo.email || raw.contact?.email || '',
      address: project.businessInfo.address || raw.contact?.address || project.businessInfo.city || '',
      hours: project.businessInfo.hours || raw.contact?.hours || '',
      googleBusinessUrl: project.businessInfo.googleBusinessUrl || raw.contact?.googleBusinessUrl || '',
      showInquiryForm: raw.contact?.showInquiryForm ?? true,
    },
  };
}

export async function regenerateWebsiteSection(
  project: WebsiteProject,
  sectionId: WebsiteSectionId,
  instruction: string,
  idToken?: string
): Promise<WebsiteContent> {
  if (!project.website) {
    throw new Error('Generate the website first before regenerating individual sections.');
  }
  const ai = getAiClient();
  const photoFiles = (project.files || []).filter((f) => f.category === 'photo');
  const photoUrls = photoFiles
    .map((f) => ({
      name: f.originalName,
      url: isAllowedProjectMediaUrl(f.url || '') || '',
    }))
    .filter((p) => Boolean(p.url));
  const allowedPhotoSet = new Set(photoUrls.map((p) => p.url));

  const currentSection = project.website[sectionId];
  const prompt = [
    `Regenerate ONLY the "${sectionId}" section for the business website.`,
    `User instruction: ${instruction.trim() || 'Refresh wording for clarity and impact while staying strictly factual.'}`,
    'STRICT RULE: Never invent facts, phone numbers, prices, or external image URLs. Use only verified business info, analysis, and listed uploaded photo URLs.',
    '',
    'BUSINESS INFO:',
    JSON.stringify(project.businessInfo, null, 2),
    '',
    'ANALYSIS:',
    JSON.stringify(project.analysis || null, null, 2),
    '',
    'AVAILABLE UPLOADED PHOTOS:',
    JSON.stringify(photoUrls, null, 2),
    '',
    `CURRENT "${sectionId}" SECTION JSON:`,
    JSON.stringify(currentSection, null, 2),
  ].join('\n');

  const sectionSchemas: Record<WebsiteSectionId, Record<string, unknown>> = {
    hero: {
      type: Type.OBJECT,
      properties: {
        visible: { type: Type.BOOLEAN },
        eyebrow: { type: Type.STRING },
        headline: { type: Type.STRING },
        subheadline: { type: Type.STRING },
        ctaLabel: { type: Type.STRING },
        ctaHref: { type: Type.STRING },
        highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
        imageUrl: { type: Type.STRING },
      },
      required: ['visible', 'eyebrow', 'headline', 'subheadline', 'ctaLabel', 'ctaHref', 'highlights'],
    },
    about: {
      type: Type.OBJECT,
      properties: {
        visible: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        body: { type: Type.STRING },
        facts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              value: { type: Type.STRING },
            },
            required: ['label', 'value'],
          },
        },
        imageUrl: { type: Type.STRING },
      },
      required: ['visible', 'title', 'subtitle', 'body', 'facts'],
    },
    services: {
      type: Type.OBJECT,
      properties: {
        visible: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              price: { type: Type.STRING },
              duration: { type: Type.STRING },
            },
            required: ['title', 'description'],
          },
        },
      },
      required: ['visible', 'title', 'subtitle', 'items'],
    },
    products: {
      type: Type.OBJECT,
      properties: {
        visible: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              description: { type: Type.STRING },
              price: { type: Type.STRING },
              imageUrl: { type: Type.STRING },
            },
            required: ['name', 'description'],
          },
        },
      },
      required: ['visible', 'title', 'subtitle', 'items'],
    },
    gallery: {
      type: Type.OBJECT,
      properties: {
        visible: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              imageUrl: { type: Type.STRING },
              caption: { type: Type.STRING },
              alt: { type: Type.STRING },
            },
            required: ['imageUrl', 'caption', 'alt'],
          },
        },
      },
      required: ['visible', 'title', 'subtitle', 'items'],
    },
    contact: {
      type: Type.OBJECT,
      properties: {
        visible: { type: Type.BOOLEAN },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        phone: { type: Type.STRING },
        email: { type: Type.STRING },
        address: { type: Type.STRING },
        hours: { type: Type.STRING },
        googleBusinessUrl: { type: Type.STRING },
        showInquiryForm: { type: Type.BOOLEAN },
      },
      required: ['visible', 'title', 'subtitle', 'phone', 'email', 'address', 'hours', 'googleBusinessUrl', 'showInquiryForm'],
    },
  };

  const docParts = await buildProjectDocumentParts(project, idToken);
  const response = await ai.models.generateContent({
    model: MODEL_ID,
    contents: {
      parts: [{ text: prompt }, ...docParts],
    },
    config: {
      systemInstruction:
        'Regenerate the requested website section strictly from verified facts. Return valid JSON matching the schema.',
      responseMimeType: 'application/json',
      responseSchema: sectionSchemas[sectionId],
    },
  });

  const nextSection = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
  const updatedWebsite: WebsiteContent = structuredClone(project.website);

  if (sectionId === 'hero') {
    const img = typeof nextSection.imageUrl === 'string' && allowedPhotoSet.has(nextSection.imageUrl)
      ? nextSection.imageUrl
      : updatedWebsite.hero.imageUrl || '';
    updatedWebsite.hero = {
      ...(nextSection as unknown as WebsiteContent['hero']),
      imageUrl: img,
    };
  } else if (sectionId === 'about') {
    const img = typeof nextSection.imageUrl === 'string' && allowedPhotoSet.has(nextSection.imageUrl)
      ? nextSection.imageUrl
      : updatedWebsite.about.imageUrl || '';
    updatedWebsite.about = {
      ...(nextSection as unknown as WebsiteContent['about']),
      imageUrl: img,
    };
  } else if (sectionId === 'services') {
    const srv = nextSection as unknown as WebsiteContent['services'];
    updatedWebsite.services = {
      ...srv,
      items: (srv.items || []).map((it) => ({
        ...it,
        id: it.id || `srv_${crypto.randomUUID().slice(0, 8)}`,
      })),
    };
  } else if (sectionId === 'products') {
    const prd = nextSection as unknown as WebsiteContent['products'];
    updatedWebsite.products = {
      ...prd,
      items: (prd.items || []).map((it) => ({
        ...it,
        id: it.id || `prd_${crypto.randomUUID().slice(0, 8)}`,
        imageUrl: it.imageUrl && allowedPhotoSet.has(it.imageUrl) ? it.imageUrl : '',
      })),
    };
  } else if (sectionId === 'gallery') {
    const gal = nextSection as unknown as WebsiteContent['gallery'];
    updatedWebsite.gallery = {
      ...gal,
      items: (gal.items || [])
        .filter((it) => allowedPhotoSet.has(it.imageUrl))
        .map((it) => ({
          ...it,
          id: it.id || `gal_${crypto.randomUUID().slice(0, 8)}`,
        })),
    };
  } else if (sectionId === 'contact') {
    updatedWebsite.contact = nextSection as unknown as WebsiteContent['contact'];
  }

  return updatedWebsite;
}
