import type { Metadata } from 'next';
import { site, addressLine } from '@/config/site';

export const metadata: Metadata = {
  title: 'Privacy Policy & User Data Deletion',
  description:
    'Privacy Policy and User Data Deletion instructions for Vyomi Fitness Club (vyomifitness.in) and official WhatsApp Business automation services.',
  alternates: {
    canonical: 'https://www.vyomifitness.in/privacy-policy',
  },
  openGraph: {
    title: 'Privacy Policy · Vyomi Fitness Club',
    description:
      'Privacy Policy and User Data Deletion instructions for Vyomi Fitness Club and WhatsApp Business messaging.',
    url: 'https://www.vyomifitness.in/privacy-policy',
  },
};

export default function PrivacyPolicyPage() {
  const clubAddress = addressLine() ?? 'Near Sonovision, Patamata, Vijayawada, Andhra Pradesh 520010, IN';

  return (
    <main id="main" className="min-h-screen bg-ink px-pad-x py-14 text-muted md:py-20">
      <article className="mx-auto max-w-3xl space-y-10">
        <header className="border-b border-hairline pb-8">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#B08D57]">
            Legal &amp; Meta Platform Compliance
          </p>
          <h1 className="mt-3 text-3xl font-medium tracking-tight text-heading sm:text-5xl">
            Privacy Policy
          </h1>
          <p className="mt-3 text-sm text-faint">
            Effective Date: December 2, 2026 &middot; {site.name} (www.vyomifitness.in)
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">1. Overview</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            {site.name} (&ldquo;Vyomi&rdquo;, &ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;us&rdquo;) operates the
            website <span className="text-heading">https://www.vyomifitness.in</span> and automated WhatsApp Business
            concierge workflows powered by the Meta WhatsApp Business Platform. This Privacy Policy explains how we
            collect, use, safeguard, and delete personal information submitted through our website, trial bookings,
            membership registrations, and WhatsApp messaging channels.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">2. Information We Collect</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed sm:text-base">
            <li>
              <strong className="text-heading">Contact &amp; Identity Data:</strong> Full name, phone number
              (WhatsApp-enabled), and email address provided during trial enquiries, OTP verification, or membership
              registration.
            </li>
            <li>
              <strong className="text-heading">Membership &amp; Booking Details:</strong> Selected training packages,
              preferred visit dates, registration reference IDs, and attendance/renewal status.
            </li>
            <li>
              <strong className="text-heading">Payment Metadata:</strong> Payment status and transaction reference
              identifiers processed via Razorpay. Vyomi does not store raw credit/debit card numbers or UPI PINs.
            </li>
            <li>
              <strong className="text-heading">WhatsApp Messaging Data:</strong> Messages, delivery statuses, and
              support enquiries exchanged with our official WhatsApp Business number ({site.phone}).
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">3. How We Use Meta &amp; WhatsApp Automation</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            When you register on <span className="text-heading">vyomifitness.in</span>, request a trial pass, or message
            our official WhatsApp desk, we use the Meta WhatsApp Business Cloud API solely to deliver:
          </p>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed sm:text-base">
            <li>One-time verification codes (OTPs) and registration confirmations.</li>
            <li>Digital payment receipts, membership activation notices, and renewal/expiry reminders.</li>
            <li>Automated concierge responses regarding club timings, location, and studio programs.</li>
          </ul>
          <p className="text-sm leading-relaxed sm:text-base">
            We do not sell, rent, or trade your personal details or WhatsApp conversation data to third-party data
            brokers or outside advertisers.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">4. Data Sharing &amp; Storage Security</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            Information is stored on encrypted cloud infrastructure (Supabase and Vercel) and transmitted over HTTPS.
            Access is restricted to authorized {site.name} staff and essential service providers (Meta Platforms for
            WhatsApp delivery, Razorpay for payment settlement, and email/SMS OTP providers) strictly for operating
            the services you requested.
          </p>
        </section>

        <section id="data-deletion" className="scroll-mt-10 space-y-3 border-t border-hairline pt-8">
          <h2 className="text-xl font-medium text-heading">5. User Data Deletion Instructions</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            You may request deletion of your personal data, registration profile, and WhatsApp messaging records at any
            time using either method below:
          </p>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed sm:text-base">
            <li>
              <strong className="text-heading">By Email:</strong> Send an email to{' '}
              <span className="text-heading">{site.email}</span> with the subject line{' '}
              <span className="text-heading">&ldquo;Data Deletion Request&rdquo;</span> and include your registered full
              name and phone number.
            </li>
            <li>
              <strong className="text-heading">Via WhatsApp:</strong> Send{' '}
              <span className="text-heading">&ldquo;DELETE MY DATA&rdquo;</span> from your registered mobile number to
              our official WhatsApp line ({site.phone}).
            </li>
          </ol>
          <p className="text-sm leading-relaxed sm:text-base">
            After verifying ownership of the phone number or email address, we permanently erase your profile and
            automated messaging records from active systems within <strong className="text-heading">7 business days</strong>
            , except for payment invoices required to be retained under applicable Indian tax and accounting laws.
          </p>
        </section>

        <section className="space-y-2 border-t border-hairline pt-8 text-sm leading-relaxed sm:text-base">
          <h2 className="text-xl font-medium text-heading">6. Contact Us</h2>
          <p>{site.name}</p>
          <p>{clubAddress}</p>
          <p>Email: {site.email}</p>
          <p>Phone / WhatsApp: {site.phone}</p>
        </section>
      </article>
    </main>
  );
}
