import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  LogIn,
  Mail,
  MessageSquare,
  Send,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAeris } from '@/context/AerisContext';
import {
  CONTACT_CATEGORIES,
  CONTACT_DESTINATION_EMAIL,
  CONTACT_LIMITS,
  type ContactCategory,
} from '../../../shared/contact';
import { cn } from '@/lib/utils';
import { LivePulse, StaggerItem, StaggerSection } from '@/components/ui/motion';
import { Badge, Button, Input, Select, Surface } from '@/components/ui/primitives';

export function ContactModule() {
  const { user, profile, providers } = useAuth();
  const { navigate } = useAeris();

  const [category, setCategory] = useState<ContactCategory>('General Inquiry');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    message: string;
    id: string;
    deliveredAt: string;
    replyTo?: string;
  } | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const accountName = profile?.displayName || user?.fullName || '';
  const accountEmail = user?.email || '';

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(CONTACT_DESTINATION_EMAIL);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Clipboard API unavailable in non-HTTPS contexts
    }
  }

  function validateClientFields(): string | null {
    const trimmedSubject = subject.trim();
    if (
      trimmedSubject.length < CONTACT_LIMITS.subjectMin ||
      trimmedSubject.length > CONTACT_LIMITS.subjectMax
    ) {
      return `Subject must be between ${CONTACT_LIMITS.subjectMin} and ${CONTACT_LIMITS.subjectMax} characters.`;
    }
    const trimmedMessage = message.trim();
    if (
      trimmedMessage.length < CONTACT_LIMITS.messageMin ||
      trimmedMessage.length > CONTACT_LIMITS.messageMax
    ) {
      return `Message must be between ${CONTACT_LIMITS.messageMin} and ${CONTACT_LIMITS.messageMax} characters.`;
    }
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || submitting) return;

    const validationError = validateClientFields();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: accountEmail,
          category,
          subject: subject.trim(),
          message: message.trim(),
          website: honeypot,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        id?: string;
        deliveredAt?: string;
        replyTo?: string;
        message?: string;
        error?: string;
      };

      if (!res.ok || !data.success) {
        throw new Error(data.error || `Unable to deliver message (HTTP ${res.status}).`);
      }

      setSuccessInfo({
        message:
          data.message ||
          'Your message has been sent successfully. Thank you for reaching out to AERIS!',
        id: data.id || '',
        deliveredAt: data.deliveredAt || new Date().toISOString(),
        replyTo: data.replyTo || accountEmail,
      });
      setSubject('');
      setMessage('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not send your message right now. Your form inputs were preserved.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <StaggerSection className="space-y-6">
      <StaggerItem>
        <div className="pb-4 border-b border-[#D3DCE8] flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0284C7] mb-1.5 flex items-center gap-2">
              <LivePulse color="#0EA5E9" />
              Authenticated Support Channel
            </div>
            <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0E1726]">
              Contact AERIS
            </h1>
            <p className="text-sm text-[#334155] mt-1.5 max-w-2xl">
              Report monitoring station or model discrepancies, request capabilities, share feedback,
              or reach out for partnerships.
            </p>
          </div>
          <Badge variant={providers.emailDeliveryEnabled ? 'mint' : 'warning'}>
            {providers.emailDeliveryEnabled ? 'Resend Delivery Active' : 'Mail Server Setup Required'}
          </Badge>
        </div>
      </StaggerItem>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Atmospheric Info & Direct Email Column */}
        <StaggerItem className="lg:col-span-5 space-y-5">
          <Surface variant="elevated" className="p-6 bg-[#0E1726] text-white border-[#0E1726] space-y-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#38BDF8]">
                Maintainer Inbox
              </span>
              <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h2 className="font-[var(--font-display)] text-xl font-bold leading-snug">
                Direct route to the AERIS team
              </h2>
              <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                Authenticated submissions are sent via Resend with your registered account email as{' '}
                <code className="font-mono text-[#7DD3FC]">Reply-To</code> and delivered directly to:
              </p>
            </div>

            <div className="rounded-xl border border-white/15 bg-white/[0.06] p-4 space-y-3">
              <div className="flex items-center gap-2.5 text-sm font-mono font-semibold text-white break-all">
                <Mail className="h-4 w-4 text-[#38BDF8] shrink-0" />
                <span>{CONTACT_DESTINATION_EMAIL}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyEmail()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                >
                  {copiedEmail ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#10B981]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Email
                    </>
                  )}
                </button>
                <a
                  href={`mailto:${CONTACT_DESTINATION_EMAIL}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#1D4ED8] hover:bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white transition"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Mail App
                </a>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2.5 text-xs text-[#CBD5E1]">
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>
                  Sender identity is verified from your active session to prevent spoofing and ensure
                  replies reach your registered inbox.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <MessageSquare className="h-4 w-4 text-[#38BDF8] shrink-0 mt-0.5" />
                <span>
                  For data accuracy reports, include your city or station name and observation time.
                </span>
              </div>
            </div>
          </Surface>

          <Surface variant="solid" className="p-5 space-y-3">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
              Supported Inquiry Categories
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CONTACT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setSuccessInfo(null);
                  }}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer',
                    category === cat
                      ? 'bg-[#E0F2FE] border-[#0284C7] text-[#075985]'
                      : 'bg-[#F7FAFD] border-[#D3DCE8] text-[#334155] hover:border-[#0284C7]'
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
          </Surface>
        </StaggerItem>

        {/* Right Crisp White Contact Form or Sign-In Gate */}
        <StaggerItem className="lg:col-span-7">
          <Surface variant="elevated" className="p-6 sm:p-8">
            {!user ? (
              <div className="py-6 space-y-5">
                <Badge variant="cyan">Sign In Required</Badge>
                <div className="space-y-2">
                  <h2 className="font-[var(--font-display)] text-2xl font-bold text-[#0E1726]">
                    Sign in to send an authenticated inquiry
                  </h2>
                  <p className="text-sm text-[#334155] leading-relaxed">
                    AERIS automatically binds your verified account name and email to contact
                    submissions so replies reach your inbox securely without spoofing.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => navigate('signin', { redirectTo: '/contact' })}
                  >
                    <LogIn className="h-4 w-4" />
                    Sign In to Contact Form
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    onClick={() => navigate('signup')}
                  >
                    <UserPlus className="h-4 w-4" />
                    Create Account
                  </Button>
                </div>
              </div>
            ) : successInfo ? (
              <div className="space-y-5 py-4">
                <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#DCFCE7] border border-[#10B981]/40 text-[#059669]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div className="space-y-2">
                  <Badge variant="mint">Delivered</Badge>
                  <h2 className="font-[var(--font-display)] text-2xl font-bold text-[#0E1726]">
                    Message Delivered
                  </h2>
                  <p className="text-sm text-[#334155] leading-relaxed">{successInfo.message}</p>
                  <p className="text-xs text-[#334155]">
                    Replies will be sent to{' '}
                    <span className="font-mono font-semibold text-[#0E1726]">
                      {successInfo.replyTo}
                    </span>
                    .
                  </p>
                  {successInfo.id && (
                    <p className="font-mono text-[11px] text-[#64748B]">
                      Resend Reference ID: {successInfo.id}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setSuccessInfo(null);
                    setError(null);
                  }}
                >
                  Send Another Message
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-4 py-3 text-xs sm:text-sm text-[#9F1239]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Honeypot anti-spam trap */}
                <div
                  aria-hidden="true"
                  className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden"
                >
                  <label htmlFor="contact-website">Website</label>
                  <input
                    id="contact-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>

                {/* Auto-retrieved Read-Only Authenticated Account Identity */}
                <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#0284C7] flex items-center gap-1.5">
                      <Lock className="h-3 w-3" />
                      Authenticated Sender Identity
                    </span>
                    <Badge variant="mint">Verified Session</Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="contact-full-name"
                        className="block text-xs font-semibold text-[#334155]"
                      >
                        Account Name
                      </label>
                      <Input
                        id="contact-full-name"
                        value={accountName}
                        readOnly
                        aria-readonly="true"
                        className="bg-[#EDF2F8] text-[#0E1726] font-medium cursor-default"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="contact-email"
                        className="block text-xs font-semibold text-[#334155]"
                      >
                        Registered Email (Reply-To)
                      </label>
                      <Input
                        id="contact-email"
                        type="email"
                        value={accountEmail}
                        readOnly
                        aria-readonly="true"
                        className="bg-[#EDF2F8] text-[#0E1726] font-mono text-xs cursor-default"
                      />
                    </div>
                  </div>

                  <p className="text-[11px] text-[#334155]">
                    Replies will be sent directly to{' '}
                    <span className="font-mono font-semibold text-[#0E1726]">{accountEmail}</span>.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="contact-category"
                      className="block text-xs font-semibold text-[#334155]"
                    >
                      Inquiry Category
                    </label>
                    <Select
                      id="contact-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as ContactCategory)}
                    >
                      {CONTACT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="contact-subject"
                        className="block text-xs font-semibold text-[#334155]"
                      >
                        Subject <span className="text-[#E11D48]">*</span>
                      </label>
                      <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                        {subject.length}/{CONTACT_LIMITS.subjectMax}
                      </span>
                    </div>
                    <Input
                      id="contact-subject"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      maxLength={CONTACT_LIMITS.subjectMax}
                      placeholder="Brief summary of your message"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="contact-message"
                      className="block text-xs font-semibold text-[#334155]"
                    >
                      Message <span className="text-[#E11D48]">*</span>
                    </label>
                    <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                      {message.length}/{CONTACT_LIMITS.messageMax}
                    </span>
                  </div>
                  <textarea
                    id="contact-message"
                    rows={6}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    maxLength={CONTACT_LIMITS.messageMax}
                    placeholder="Share details, steps to reproduce, or feedback..."
                    required
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0E1726] placeholder:text-[#64748B] transition focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20 resize-y"
                  />
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-[#64748B]">
                    Minimum {CONTACT_LIMITS.messageMin} characters. Delivered to{' '}
                    <span className="font-mono text-[#334155]">{CONTACT_DESTINATION_EMAIL}</span>.
                  </span>

                  <Button type="submit" size="lg" disabled={submitting}>
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {submitting ? 'Sending Message...' : 'Send Message'}
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        </StaggerItem>
      </div>

      {/* Subtle Editorial Divider */}
      <div className="relative py-2" aria-hidden="true">
        <div className="h-px w-full bg-[var(--aeris-border)]" />
      </div>

      {/* About the Developer Section */}
      <StaggerItem>
        <section aria-labelledby="about-developer-heading">
          <Surface variant="elevated" className="relative overflow-hidden p-6 sm:p-8 lg:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Editorial Identity & Links */}
              <div className="lg:col-span-5 space-y-5">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0284C7]">
                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>ABOUT THE DEVELOPER</span>
                  </div>

                  <h2
                    id="about-developer-heading"
                    className="font-[var(--font-display)] text-2xl sm:text-3xl font-extrabold tracking-tight leading-[1.12] text-[#0E1726]"
                  >
                    Built with curiosity. Designed to make an impact.
                  </h2>
                </div>

                {/* Developer Identity Block */}
                <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-[var(--font-display)] text-base font-bold text-[#0E1726]">
                      Ayush Raj
                    </span>
                    <Badge variant="cyan">Developer</Badge>
                  </div>
                  <p className="text-xs text-[#334155]">
                    Computer Science student &amp; software developer building AERIS
                  </p>
                </div>

                {/* External Profile Links */}
                <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5">
                  <a
                    href="https://www.linkedin.com/in/ayush-raj-abc123/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center justify-between gap-3 rounded-xl border border-[#D3DCE8] bg-white px-4 py-3 text-sm font-semibold text-[#0E1726] transition-all duration-200 hover:border-[#0284C7] hover:bg-[#F7FAFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--aeris-focus-ring)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <svg
                        viewBox="0 0 24 24"
                        className="h-4 w-4 shrink-0 text-[#0284C7]"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                      </svg>
                      <span>LinkedIn</span>
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-[#64748B] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#0284C7]"
                      aria-hidden="true"
                    />
                  </a>

                  <a
                    href="https://github.com/ayushraj123-dev"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center justify-between gap-3 rounded-xl border border-[#D3DCE8] bg-white px-4 py-3 text-sm font-semibold text-[#0E1726] transition-all duration-200 hover:border-[#0284C7] hover:bg-[#F7FAFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--aeris-focus-ring)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <svg
                        viewBox="0 0 24 24"
                        className="h-4 w-4 shrink-0 text-[#0E1726]"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z" />
                      </svg>
                      <span>GitHub</span>
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-[#64748B] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#0284C7]"
                      aria-hidden="true"
                    />
                  </a>
                </div>
              </div>

              {/* Right Developer Biography */}
              <div className="lg:col-span-7 space-y-4 text-sm sm:text-[15px] text-[#334155] leading-relaxed">
                <p>
                  Hi, I&apos;m Ayush Raj — a Computer Science student and software developer
                  interested in building practical technology that solves real-world problems.
                </p>
                <p>
                  My interests lie at the intersection of artificial intelligence, full-stack
                  development, data-driven applications and emerging technologies.
                </p>
                <p>
                  I enjoy taking ideas from concept to working products, experimenting with new
                  tools and building software that makes complex information more accessible and
                  actionable.
                </p>
                <p>
                  AERIS is one such project — an environmental intelligence platform designed to
                  bring together air-quality data, spatial insights, AI-assisted planning and
                  decision-support tools to help people better understand and respond to urban air
                  pollution.
                </p>
              </div>
            </div>

            {/* Subtle Footer */}
            <div className="mt-8 pt-5 border-t border-[#E2EAF3] flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
              <span>AERIS — Atmospheric &amp; Environmental Intelligence</span>
              <span className="font-mono text-[11px]">Built by Ayush Raj</span>
            </div>
          </Surface>
        </section>
      </StaggerItem>
    </StaggerSection>
  );
}
