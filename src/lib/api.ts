import { auth } from '../firebase';
import type {
  AnalysisResult,
  FontPairId,
  ThemePresetId,
  WebsiteContent,
  WebsiteProject,
  WebsiteSectionId,
} from '../types';

export interface DashboardStats {
  total: number;
  published: number;
  draft: number;
  totalInquiries: number;
}

async function aiPost<T>(url: string, payload: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with Google to use AI generation.');
  }
  const idToken = await user.getIdToken();

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `AI request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function analyzeProjectAiApi(
  project: WebsiteProject,
  enableWebSearch: boolean
): Promise<{ analysis: AnalysisResult }> {
  return aiPost('/api/ai/analyze', { project, enableWebSearch });
}

export async function generateWebsiteAiApi(
  project: WebsiteProject,
  presetId: ThemePresetId,
  fontPair?: FontPairId
): Promise<{ website: WebsiteContent }> {
  return aiPost('/api/ai/generate', { project, presetId, fontPair });
}

export async function regenerateSectionAiApi(
  project: WebsiteProject,
  sectionId: WebsiteSectionId,
  instruction: string
): Promise<{ website: WebsiteContent }> {
  return aiPost('/api/ai/regenerate-section', { project, sectionId, instruction });
}
