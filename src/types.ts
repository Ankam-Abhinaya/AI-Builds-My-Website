export type BusinessSocialLinks = {
  instagram?: string;
  facebook?: string;
  linkedin?: string;
  x?: string;
  youtube?: string;
  website?: string;
};

export interface BusinessInfo {
  businessName: string;
  city: string;
  category: string;
  description: string;
  phone: string;
  email: string;
  address: string;
  hours: string;
  googleBusinessUrl: string;
  websiteLinks: string[];
  socialLinks: BusinessSocialLinks;
  customNotes: string;
}

export type UploadedFileCategory = 'pdf' | 'pricelist' | 'photo';

export interface UploadedFileRecord {
  id: string;
  originalName: string;
  category: UploadedFileCategory;
  mimeType: string;
  sizeBytes: number;
  storedFilename: string;
  storagePath?: string;
  url: string;
  uploadedAt: string;
}

export interface ExtractedFieldSuggestion {
  field: string;
  label: string;
  value: string;
  source: string;
  applied?: boolean;
}

export interface ExtractedCatalogItem {
  title: string;
  description: string;
  price?: string;
  kind: 'service' | 'product';
  source: string;
}

export interface MissingInfoQuestion {
  id: string;
  field: string;
  question: string;
  reason: string;
  answer?: string;
}

export interface AnalysisResult {
  analyzedAt: string;
  summary: string;
  verifiedFacts: string[];
  suggestedFields: ExtractedFieldSuggestion[];
  extractedCatalog: ExtractedCatalogItem[];
  missingQuestions: MissingInfoQuestion[];
  groundingSources: { title: string; uri: string }[];
}

export type WebsiteSectionId =
  | 'hero'
  | 'about'
  | 'services'
  | 'products'
  | 'gallery'
  | 'contact';

export type ThemePresetId =
  | 'studio-light'
  | 'editorial-warm'
  | 'slate-executive'
  | 'botanical-sage'
  | 'cobalt-modern';

export type FontPairId = 'jakarta-dm' | 'fraunces-jakarta' | 'outfit-manrope';

export interface WebsiteTheme {
  presetId: ThemePresetId;
  primaryColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  fontPair: FontPairId;
  heroLayout: 'split' | 'centered';
  cardsLayout: 'grid' | 'list';
}

export interface HeroSectionData {
  visible: boolean;
  eyebrow: string;
  headline: string;
  subheadline: string;
  ctaLabel: string;
  ctaHref: string;
  highlights: string[];
  imageUrl?: string;
}

export interface AboutSectionData {
  visible: boolean;
  title: string;
  subtitle: string;
  body: string;
  facts: { label: string; value: string }[];
  imageUrl?: string;
}

export interface ServiceItem {
  id: string;
  title: string;
  description: string;
  price?: string;
  duration?: string;
}

export interface ServicesSectionData {
  visible: boolean;
  title: string;
  subtitle: string;
  items: ServiceItem[];
}

export interface ProductItem {
  id: string;
  name: string;
  description: string;
  price?: string;
  imageUrl?: string;
}

export interface ProductsSectionData {
  visible: boolean;
  title: string;
  subtitle: string;
  items: ProductItem[];
}

export interface GalleryItem {
  id: string;
  imageUrl: string;
  caption: string;
  alt: string;
}

export interface GallerySectionData {
  visible: boolean;
  title: string;
  subtitle: string;
  items: GalleryItem[];
}

export interface ContactSectionData {
  visible: boolean;
  title: string;
  subtitle: string;
  phone: string;
  email: string;
  address: string;
  hours: string;
  googleBusinessUrl: string;
  showInquiryForm: boolean;
}

export interface WebsiteContent {
  siteTitle: string;
  tagline: string;
  theme: WebsiteTheme;
  sectionOrder: WebsiteSectionId[];
  hero: HeroSectionData;
  about: AboutSectionData;
  services: ServicesSectionData;
  products: ProductsSectionData;
  gallery: GallerySectionData;
  contact: ContactSectionData;
  generatedAt?: string;
  aiNotices?: string[];
}

export interface SiteInquiry {
  id: string;
  ownerId?: string;
  name: string;
  email: string;
  phone?: string;
  message: string;
  createdAt: string;
}

export type ProjectStatus = 'draft' | 'published';

export interface WebsiteProject {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  slug: string;
  status: ProjectStatus;
  publishedUrl: string;
  businessInfo: BusinessInfo;
  files: UploadedFileRecord[];
  analysis: AnalysisResult | null;
  website: WebsiteContent | null;
  publishedSnapshot: WebsiteContent | null;
  inquiries: SiteInquiry[];
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  isGuestWorkspace: boolean;
}
