import type { Metadata } from 'next';
import { site, addressLine } from '@/config/site';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms of Service governing website access, membership registration, payments, and WhatsApp Business automated communications for Vyomi Fitness Club.',
  alternates: {
    canonical: 'https://www.vyomifitness.in/terms',
  },
  openGraph: {
    title: 'Terms of Service · Vyomi Fitness Club',
    description:
      'Terms of Service for Vyomi Fitness Club (vyomifitness.in) and official WhatsApp concierge communications.',
    url: 'https://www.vyomifitness.in/terms',
  },
};

export default function TermsPage() {
  const clubAddress = addressLine() ?? 'Near Sonovision, Patamata, Vijayawada, Andhra Pradesh 520010, IN';

  return (
    <main id="main" className="min-h-screen bg-ink px-pad-x py-14 text-muted md:py-20">
      <article className="mx-auto max-w-3xl space-y-10">
        <header className="border-b border-hairline pb-8">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#B08D57]">
            Legal &amp; Membership Terms
          </p>
          <h1 className="mt-3 text-3xl font-medium tracking-tight text-heading sm:text-5xl">
            Terms of Service
          </h1>
          <p className="mt-3 text-sm text-faint">
            Effective Date: December 2, 2026 &middot; {site.name} (www.vyomifitness.in)
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">1. Acceptance of Terms</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            By accessing <span className="text-heading">https://www.vyomifitness.in</span>, booking a trial pass,
            registering for a membership, or interacting with {site.name}&rsquo;s automated WhatsApp Business service,
            you agree to comply with these Terms of Service and our Privacy Policy.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">2. Memberships, Trials &amp; Club Conduct</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed sm:text-base">
            <li>
              All registration details (name, phone number, email, and package selection) must be accurate and belong to
              you.
            </li>
            <li>
              Memberships and trial passes are strictly personal and non-transferable unless approved in writing by{' '}
              {site.name} management.
            </li>
            <li>
              Members must follow trainer safety guidance, equipment care standards, and club etiquette while using
              strength, HYROX, Reformer Pilates, and recovery facilities.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">3. Payments, Receipts &amp; Refunds</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            Membership fees and package bookings are processed through authorized payment gateways (such as Razorpay) or
            at the club reception desk. Digital receipts and registration references are issued upon successful
            confirmation. Any refund or package freeze request is governed by the membership agreement signed or
            accepted at registration and reviewed by club administration.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">4. Automated WhatsApp Notifications</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            By providing your WhatsApp-enabled phone number during registration or initiating a conversation with{' '}
            {site.phone}, you consent to receive transactional notifications (such as OTP codes, receipts, trial
            confirmations, and renewal notices) via the Meta WhatsApp Business Platform. You may opt out of automated
            messages at any time by replying <span className="text-heading">&ldquo;STOP&rdquo;</span> or emailing{' '}
            <span className="text-heading">{site.email}</span>.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">5. Health Readiness &amp; Limitation of Liability</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            Physical exercise carries inherent risk. By participating in gym sessions, conditioning blocks, or studio
            classes, you confirm that you are medically fit for physical training or have consulted a physician. To the
            maximum extent permitted by applicable law, {site.name} is not liable for indirect or incidental damages
            arising from misuse of equipment or failure to follow coaching instructions.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-medium text-heading">6. Governing Law &amp; Updates</h2>
          <p className="text-sm leading-relaxed sm:text-base">
            These Terms are governed by the laws of India, with exclusive jurisdiction in the courts of Vijayawada,
            Andhra Pradesh. We may update these Terms from time to time by posting the revised version at this URL.
          </p>
        </section>

        <section className="space-y-2 border-t border-hairline pt-8 text-sm leading-relaxed sm:text-base">
          <h2 className="text-xl font-medium text-heading">7. Contact Details</h2>
          <p>{site.name}</p>
          <p>{clubAddress}</p>
          <p>Email: {site.email}</p>
          <p>Phone / WhatsApp: {site.phone}</p>
        </section>
      </article>
    </main>
  );
}
