import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  Check,
} from 'lucide-react';
import type {
  BusinessSocialLinks,
  FontPairId,
  WebsiteContent,
  WebsiteSectionId,
} from '../types';
import { SafeMediaImage } from './SafeMediaImage';

interface WebsiteRendererProps {
  website: WebsiteContent;
  socialLinks?: BusinessSocialLinks;
  isPublic?: boolean;
  editable?: boolean;
  selectedSection?: WebsiteSectionId | null;
  onSelectSection?: (section: WebsiteSectionId) => void;
  onSubmitInquiry?: (payload: {
    name: string;
    email: string;
    phone?: string;
    message: string;
  }) => Promise<void>;
}

function safeHref(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getFontFamilies(fontPair: FontPairId): { display: string; body: string } {
  if (fontPair === 'fraunces-jakarta') {
    return {
      display: "'Fraunces', Georgia, serif",
      body: "'Plus Jakarta Sans', sans-serif",
    };
  }
  if (fontPair === 'outfit-manrope') {
    return {
      display: "'Outfit', sans-serif",
      body: "'Manrope', sans-serif",
    };
  }
  return {
    display: "'Plus Jakarta Sans', sans-serif",
    body: "'DM Sans', sans-serif",
  };
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.5;
}

export function WebsiteRenderer({
  website,
  socialLinks,
  isPublic = false,
  editable = false,
  selectedSection = null,
  onSelectSection,
  onSubmitInquiry,
}: WebsiteRendererProps) {
  const { theme } = website;
  const fonts = getFontFamilies(theme.fontPair);
  const dark = isDarkHex(theme.backgroundColor);
  const borderClass = dark ? 'border-slate-700/80' : 'border-slate-200/90';
  const mutedTextClass = dark ? 'text-slate-300' : 'text-slate-600';

  const [inqName, setInqName] = useState('');
  const [inqEmail, setInqEmail] = useState('');
  const [inqPhone, setInqPhone] = useState('');
  const [inqMessage, setInqMessage] = useState('');
  const [inqSending, setInqSending] = useState(false);
  const [inqSuccess, setInqSuccess] = useState(false);
  const [inqError, setInqError] = useState('');

  const handleInquirySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSubmitInquiry) return;
    setInqSending(true);
    setInqError('');
    setInqSuccess(false);
    try {
      await onSubmitInquiry({
        name: inqName,
        email: inqEmail,
        phone: inqPhone || undefined,
        message: inqMessage,
      });
      setInqSuccess(true);
      setInqName('');
      setInqEmail('');
      setInqPhone('');
      setInqMessage('');
    } catch (err) {
      setInqError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setInqSending(false);
    }
  };

  const navItems: Array<{ id: WebsiteSectionId; label: string; visible: boolean }> = (
    [
      { id: 'about', label: 'About', visible: website.about.visible },
      { id: 'services', label: 'Services', visible: website.services.visible },
      { id: 'products', label: 'Products', visible: website.products.visible },
      { id: 'gallery', label: 'Gallery', visible: website.gallery.visible },
      { id: 'contact', label: 'Contact', visible: website.contact.visible },
    ] satisfies Array<{ id: WebsiteSectionId; label: string; visible: boolean }>
  ).filter((item) => item.visible);

  const sectionWrapperProps = (id: WebsiteSectionId) => {
    if (!editable) return {};
    const isSelected = selectedSection === id;
    return {
      onClick: () => onSelectSection?.(id),
      className: `relative transition-shadow cursor-pointer ${
        isSelected ? 'ring-2 ring-blue-600 ring-inset' : 'hover:ring-1 hover:ring-blue-400/70 hover:ring-inset'
      }`,
    };
  };

  const renderSection = (sectionId: WebsiteSectionId) => {
    if (sectionId === 'hero' && website.hero.visible) {
      const hasImage = Boolean(website.hero.imageUrl);
      const split = theme.heroLayout === 'split' && hasImage;
      return (
        <section
          key="hero"
          id="hero"
          {...sectionWrapperProps('hero')}
          style={{ backgroundColor: theme.backgroundColor }}
        >
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-24">
            <div
              className={
                split
                  ? 'grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch'
                  : 'max-w-3xl mx-auto text-center'
              }
            >
              <div className={split ? 'lg:col-span-7 flex flex-col justify-center' : ''}>
                {website.hero.eyebrow && (
                  <p
                    className="text-xs font-semibold tracking-wide mb-3"
                    style={{ color: theme.primaryColor }}
                  >
                    {website.hero.eyebrow}
                  </p>
                )}
                <h1
                  className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.1] text-balance"
                  style={{ fontFamily: fonts.display }}
                >
                  {website.hero.headline}
                </h1>
                {website.hero.subheadline && (
                  <p
                    className={`mt-5 text-base sm:text-lg leading-relaxed ${mutedTextClass} ${
                      split ? 'max-w-xl' : 'mx-auto max-w-2xl'
                    }`}
                  >
                    {website.hero.subheadline}
                  </p>
                )}
                <div
                  className={`mt-8 flex flex-wrap items-center gap-4 ${
                    split ? '' : 'justify-center'
                  }`}
                >
                  <a
                    href={safeHref(website.hero.ctaHref) || '#contact'}
                    onClick={(e) => {
                      if (editable) e.preventDefault();
                    }}
                    className="inline-flex items-center justify-center px-6 py-3 text-sm font-semibold text-white rounded-lg transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                    style={{ backgroundColor: theme.primaryColor }}
                  >
                    {website.hero.ctaLabel || 'Contact Us'}
                  </a>
                </div>
                {website.hero.highlights.length > 0 && (
                  <div
                    className={`mt-8 pt-6 border-t ${borderClass} flex flex-wrap gap-x-6 gap-y-2 text-sm ${mutedTextClass} ${
                      split ? '' : 'justify-center'
                    }`}
                  >
                    {website.hero.highlights.map((item, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1.5">
                        <Check className="w-4 h-4 shrink-0" style={{ color: theme.primaryColor }} />
                        <span>{item}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {split && hasImage && (
                <div className="lg:col-span-5">
                  <div className={`h-72 sm:h-96 lg:h-full w-full overflow-hidden rounded-xl border ${borderClass}`}>
                    <SafeMediaImage
                      src={website.hero.imageUrl}
                      alt={website.siteTitle}
                      isPublic={isPublic}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              )}
            </div>

            {!split && hasImage && (
              <div className={`mt-12 overflow-hidden rounded-xl border ${borderClass} aspect-[16/9]`}>
                <SafeMediaImage
                  src={website.hero.imageUrl}
                  alt={website.siteTitle}
                  isPublic={isPublic}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
          </div>
        </section>
      );
    }

    if (sectionId === 'about' && website.about.visible) {
      const hasImage = Boolean(website.about.imageUrl);
      return (
        <section
          key="about"
          id="about"
          {...sectionWrapperProps('about')}
          style={{ backgroundColor: theme.surfaceColor }}
          className={`border-t ${borderClass} ${sectionWrapperProps('about').className || ''}`}
        >
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
            <div className={`grid grid-cols-1 ${hasImage ? 'lg:grid-cols-12 gap-12 items-stretch' : ''}`}>
              {hasImage && (
                <div className="lg:col-span-5 order-2 lg:order-1">
                  <div className={`h-72 lg:h-full w-full overflow-hidden rounded-xl border ${borderClass}`}>
                    <SafeMediaImage
                      src={website.about.imageUrl}
                      alt={website.about.title}
                      isPublic={isPublic}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              )}
              <div className={hasImage ? 'lg:col-span-7 order-1 lg:order-2 flex flex-col justify-center' : 'max-w-3xl'}>
                <h2
                  className="text-2xl sm:text-3xl font-bold tracking-tight"
                  style={{ fontFamily: fonts.display }}
                >
                  {website.about.title || 'About Us'}
                </h2>
                {website.about.subtitle && (
                  <p className={`mt-2 text-base font-medium ${mutedTextClass}`}>
                    {website.about.subtitle}
                  </p>
                )}
                {website.about.body && (
                  <p className={`mt-5 text-base leading-relaxed whitespace-pre-line ${mutedTextClass}`}>
                    {website.about.body}
                  </p>
                )}
                {website.about.facts.length > 0 && (
                  <dl className={`mt-8 pt-6 border-t ${borderClass} grid grid-cols-2 sm:grid-cols-3 gap-6`}>
                    {website.about.facts.map((fact, idx) => (
                      <div key={idx}>
                        <dt className={`text-xs ${mutedTextClass}`}>{fact.label}</dt>
                        <dd className="mt-1 text-base font-semibold tabular-nums">{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          </div>
        </section>
      );
    }

    if (sectionId === 'services' && website.services.visible) {
      return (
        <section
          key="services"
          id="services"
          {...sectionWrapperProps('services')}
          style={{ backgroundColor: theme.backgroundColor }}
          className={`border-t ${borderClass} ${sectionWrapperProps('services').className || ''}`}
        >
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
            <div className="max-w-2xl">
              <h2
                className="text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ fontFamily: fonts.display }}
              >
                {website.services.title || 'Services'}
              </h2>
              {website.services.subtitle && (
                <p className={`mt-2 text-base ${mutedTextClass}`}>{website.services.subtitle}</p>
              )}
            </div>

            {website.services.items.length === 0 ? (
              <p className={`mt-8 text-sm ${mutedTextClass}`}>
                No services listed yet. Add services in the editor or upload a price list.
              </p>
            ) : theme.cardsLayout === 'list' ? (
              <div className={`mt-10 divide-y ${dark ? 'divide-slate-700/80' : 'divide-slate-200'} border-y ${borderClass}`}>
                {website.services.items.map((srv) => (
                  <div key={srv.id} className="py-5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                    <div className="max-w-2xl">
                      <h3 className="text-lg font-semibold" style={{ fontFamily: fonts.display }}>
                        {srv.title}
                      </h3>
                      <p className={`mt-1 text-sm leading-relaxed ${mutedTextClass}`}>
                        {srv.description}
                      </p>
                    </div>
                    {(srv.price || srv.duration) && (
                      <div className="text-sm font-semibold tabular-nums shrink-0 flex items-center gap-2">
                        {srv.price && <span style={{ color: theme.primaryColor }}>{srv.price}</span>}
                        {srv.price && srv.duration && <span aria-hidden="true">·</span>}
                        {srv.duration && <span className={mutedTextClass}>{srv.duration}</span>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {website.services.items.map((srv) => (
                  <div
                    key={srv.id}
                    style={{ backgroundColor: theme.surfaceColor }}
                    className={`p-6 rounded-xl border ${borderClass} flex flex-col justify-between`}
                  >
                    <div>
                      <h3 className="text-lg font-semibold" style={{ fontFamily: fonts.display }}>
                        {srv.title}
                      </h3>
                      <p className={`mt-2 text-sm leading-relaxed ${mutedTextClass}`}>
                        {srv.description}
                      </p>
                    </div>
                    {(srv.price || srv.duration) && (
                      <div className={`mt-5 pt-4 border-t ${borderClass} flex items-center justify-between text-sm font-medium tabular-nums`}>
                        {srv.price ? (
                          <span className="font-semibold" style={{ color: theme.primaryColor }}>
                            {srv.price}
                          </span>
                        ) : (
                          <span />
                        )}
                        {srv.duration && <span className={mutedTextClass}>{srv.duration}</span>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      );
    }

    if (sectionId === 'products' && website.products.visible) {
      return (
        <section
          key="products"
          id="products"
          {...sectionWrapperProps('products')}
          style={{ backgroundColor: theme.surfaceColor }}
          className={`border-t ${borderClass} ${sectionWrapperProps('products').className || ''}`}
        >
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
            <div className="max-w-2xl">
              <h2
                className="text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ fontFamily: fonts.display }}
              >
                {website.products.title || 'Products'}
              </h2>
              {website.products.subtitle && (
                <p className={`mt-2 text-base ${mutedTextClass}`}>{website.products.subtitle}</p>
              )}
            </div>

            {website.products.items.length === 0 ? (
              <p className={`mt-8 text-sm ${mutedTextClass}`}>
                No products added yet. Add products or packages in the editor.
              </p>
            ) : (
              <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {website.products.items.map((prd) => (
                  <div
                    key={prd.id}
                    style={{ backgroundColor: theme.backgroundColor }}
                    className={`rounded-xl border ${borderClass} overflow-hidden flex flex-col`}
                  >
                    {prd.imageUrl && (
                      <div className="aspect-[4/3] w-full overflow-hidden">
                        <SafeMediaImage
                          src={prd.imageUrl}
                          alt={prd.name}
                          isPublic={isPublic}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="p-6 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-baseline justify-between gap-3">
                          <h3 className="text-lg font-semibold" style={{ fontFamily: fonts.display }}>
                            {prd.name}
                          </h3>
                          {prd.price && (
                            <span
                              className="text-sm font-semibold tabular-nums shrink-0"
                              style={{ color: theme.primaryColor }}
                            >
                              {prd.price}
                            </span>
                          )}
                        </div>
                        <p className={`mt-2 text-sm leading-relaxed ${mutedTextClass}`}>
                          {prd.description}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      );
    }

    if (sectionId === 'gallery' && website.gallery.visible) {
      return (
        <section
          key="gallery"
          id="gallery"
          {...sectionWrapperProps('gallery')}
          style={{ backgroundColor: theme.backgroundColor }}
          className={`border-t ${borderClass} ${sectionWrapperProps('gallery').className || ''}`}
        >
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
            <div className="max-w-2xl">
              <h2
                className="text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ fontFamily: fonts.display }}
              >
                {website.gallery.title || 'Gallery'}
              </h2>
              {website.gallery.subtitle && (
                <p className={`mt-2 text-base ${mutedTextClass}`}>{website.gallery.subtitle}</p>
              )}
            </div>

            {website.gallery.items.length === 0 ? (
              <p className={`mt-8 text-sm ${mutedTextClass}`}>
                Upload business photos to showcase your workspace, team, or products here.
              </p>
            ) : (
              <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {website.gallery.items.map((img) => (
                  <figure
                    key={img.id}
                    className={`rounded-xl border ${borderClass} overflow-hidden`}
                    style={{ backgroundColor: theme.surfaceColor }}
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <SafeMediaImage
                        src={img.imageUrl}
                        alt={img.alt || img.caption}
                        isPublic={isPublic}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    {img.caption && (
                      <figcaption className={`px-4 py-3 text-xs font-medium ${mutedTextClass}`}>
                        {img.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            )}
          </div>
        </section>
      );
    }

    if (sectionId === 'contact' && website.contact.visible) {
      const gbpHref = safeHref(website.contact.googleBusinessUrl);
      const socialEntries = Object.entries(socialLinks || {}).filter(([, val]) =>
        Boolean(safeHref(val))
      );

      return (
        <section
          key="contact"
          id="contact"
          {...sectionWrapperProps('contact')}
          style={{ backgroundColor: theme.surfaceColor }}
          className={`border-t ${borderClass} ${sectionWrapperProps('contact').className || ''}`}
        >
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
              <div className="lg:col-span-5">
                <h2
                  className="text-2xl sm:text-3xl font-bold tracking-tight"
                  style={{ fontFamily: fonts.display }}
                >
                  {website.contact.title || 'Contact Us'}
                </h2>
                {website.contact.subtitle && (
                  <p className={`mt-2 text-base ${mutedTextClass}`}>{website.contact.subtitle}</p>
                )}

                <dl className="mt-8 space-y-4 text-sm">
                  {website.contact.phone && (
                    <div className="flex items-start gap-3">
                      <Phone className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.primaryColor }} />
                      <div>
                        <dt className={`text-xs ${mutedTextClass}`}>Phone</dt>
                        <dd className="font-medium tabular-nums">{website.contact.phone}</dd>
                      </div>
                    </div>
                  )}
                  {website.contact.email && (
                    <div className="flex items-start gap-3">
                      <Mail className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.primaryColor }} />
                      <div>
                        <dt className={`text-xs ${mutedTextClass}`}>Email</dt>
                        <dd className="font-medium break-all">{website.contact.email}</dd>
                      </div>
                    </div>
                  )}
                  {website.contact.address && (
                    <div className="flex items-start gap-3">
                      <MapPin className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.primaryColor }} />
                      <div>
                        <dt className={`text-xs ${mutedTextClass}`}>Location</dt>
                        <dd className="font-medium">{website.contact.address}</dd>
                      </div>
                    </div>
                  )}
                  {website.contact.hours && (
                    <div className="flex items-start gap-3">
                      <Clock className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.primaryColor }} />
                      <div>
                        <dt className={`text-xs ${mutedTextClass}`}>Hours</dt>
                        <dd className="font-medium whitespace-pre-line">{website.contact.hours}</dd>
                      </div>
                    </div>
                  )}
                </dl>

                {(gbpHref || socialEntries.length > 0) && (
                  <div className={`mt-8 pt-6 border-t ${borderClass} flex flex-wrap gap-4 text-sm`}>
                    {gbpHref && (
                      <a
                        href={gbpHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-medium hover:underline"
                        style={{ color: theme.primaryColor }}
                      >
                        <span>Google Business Profile</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {socialEntries.map(([platform, url]) => {
                      const href = safeHref(url);
                      if (!href) return null;
                      return (
                        <a
                          key={platform}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`capitalize hover:underline ${mutedTextClass}`}
                        >
                          {platform}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>

              {website.contact.showInquiryForm && (
                <div className="lg:col-span-7">
                  <form
                    onSubmit={handleInquirySubmit}
                    style={{ backgroundColor: theme.backgroundColor }}
                    className={`p-6 sm:p-8 rounded-xl border ${borderClass} space-y-4`}
                  >
                    <h3 className="text-lg font-semibold" style={{ fontFamily: fonts.display }}>
                      Send an Inquiry
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={`block text-xs font-medium mb-1.5 ${mutedTextClass}`}>
                          Your Name
                        </label>
                        <input
                          type="text"
                          required
                          value={inqName}
                          onChange={(e) => setInqName(e.target.value)}
                          disabled={editable}
                          placeholder="Full name"
                          className={`w-full px-3.5 py-2.5 text-sm rounded-lg border ${borderClass} bg-transparent focus:outline-none focus:ring-2 focus:ring-blue-500`}
                        />
                      </div>
                      <div>
                        <label className={`block text-xs font-medium mb-1.5 ${mutedTextClass}`}>
                          Email Address
                        </label>
                        <input
                          type="email"
                          required
                          value={inqEmail}
                          onChange={(e) => setInqEmail(e.target.value)}
                          disabled={editable}
                          placeholder="you@example.com"
                          className={`w-full px-3.5 py-2.5 text-sm rounded-lg border ${borderClass} bg-transparent focus:outline-none focus:ring-2 focus:ring-blue-500`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={`block text-xs font-medium mb-1.5 ${mutedTextClass}`}>
                        Phone (optional)
                      </label>
                      <input
                        type="tel"
                        value={inqPhone}
                        onChange={(e) => setInqPhone(e.target.value)}
                        disabled={editable}
                        placeholder="+1 (555) 000-0000"
                        className={`w-full px-3.5 py-2.5 text-sm rounded-lg border ${borderClass} bg-transparent focus:outline-none focus:ring-2 focus:ring-blue-500`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-medium mb-1.5 ${mutedTextClass}`}>
                        Message
                      </label>
                      <textarea
                        rows={4}
                        required
                        value={inqMessage}
                        onChange={(e) => setInqMessage(e.target.value)}
                        disabled={editable}
                        placeholder="How can we help?"
                        className={`w-full px-3.5 py-2.5 text-sm rounded-lg border ${borderClass} bg-transparent focus:outline-none focus:ring-2 focus:ring-blue-500`}
                      />
                    </div>

                    {inqError && (
                      <p className="text-sm text-red-600 font-medium">{inqError}</p>
                    )}
                    {inqSuccess && (
                      <p className="text-sm text-emerald-600 font-medium">
                        Thank you. Your inquiry has been received.
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={editable || inqSending}
                      className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                      style={{ backgroundColor: theme.primaryColor }}
                    >
                      {editable ? 'Inquiry Form (Active on Live Site)' : inqSending ? 'Sending...' : 'Send Message'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </section>
      );
    }

    return null;
  };

  return (
    <div
      style={{
        backgroundColor: theme.backgroundColor,
        color: theme.textColor,
        fontFamily: fonts.body,
      }}
      className="min-h-full w-full"
    >
      {/* Top Bar Contract: Brand wordmark — 4-5 concise nav links — 1 primary action */}
      <header
        style={{ backgroundColor: theme.backgroundColor }}
        className={`border-b ${borderClass} sticky top-0 z-20`}
      >
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#hero"
            onClick={(e) => {
              if (editable) e.preventDefault();
            }}
            className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
            style={{ fontFamily: fonts.display }}
          >
            {website.siteTitle}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  if (editable) {
                    e.preventDefault();
                    onSelectSection?.(item.id);
                  }
                }}
                className={`${mutedTextClass} hover:underline underline-offset-4 whitespace-nowrap shrink-0`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <a
            href="#contact"
            onClick={(e) => {
              if (editable) {
                e.preventDefault();
                onSelectSection?.('contact');
              }
            }}
            className="px-4 py-2 text-xs font-semibold text-white rounded-lg transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            style={{ backgroundColor: theme.primaryColor }}
          >
            {website.hero.ctaLabel || 'Get in Touch'}
          </a>
        </div>
      </header>

      <main>{website.sectionOrder.map((id) => renderSection(id))}</main>

      <footer
        style={{ backgroundColor: theme.backgroundColor }}
        className={`border-t ${borderClass}`}
      >
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <span className={mutedTextClass}>
            © {new Date().getFullYear()} {website.siteTitle}. All rights reserved.
          </span>
          <div className={`flex items-center gap-5 ${mutedTextClass}`}>
            {navItems.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  if (editable) e.preventDefault();
                }}
                className="hover:underline whitespace-nowrap"
              >
                {item.label}
              </a>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
