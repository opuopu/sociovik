'use client';

import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';

const sections = [
  {
    title: '1. Information We Collect',
    content: 'We collect information you provide directly (name, email, profile data), information generated through your use of the Service (content generated, usage logs, token consumption), and technical information (IP address, browser type, device information) automatically when you use SocioVik.',
  },
  {
    title: '2. How We Use Your Information',
    content: 'We use your information to provide and improve the Service, process payments, send transactional communications, and analyze usage patterns to improve our AI models. We do not sell your personal data to third parties.',
  },
  {
    title: '3. AI-Generated Content',
    content: 'Prompts and content you generate through SocioVik may be processed by third-party AI providers (OpenAI, Google, etc.) subject to their respective privacy policies. We do not use your content to train our own models without explicit consent.',
  },
  {
    title: '4. Social Media Connections',
    content: 'When you connect social media accounts, we store OAuth access tokens — not your passwords. These tokens are encrypted and used solely to publish content on your behalf. You can revoke access at any time through the Social Accounts page.',
  },
  {
    title: '5. Data Storage & Security',
    content: 'Your data is stored on Supabase (PostgreSQL) with bank-grade encryption at rest and in transit. We implement industry-standard security measures including row-level security (RLS) to ensure your data is accessible only to you.',
  },
  {
    title: '6. Cookies',
    content: 'SocioVik uses essential cookies for authentication and session management. We also use analytics cookies (with your consent) to understand how the Service is used and to improve user experience.',
  },
  {
    title: '7. Data Retention',
    content: 'We retain your data for as long as your account is active. If you delete your account, we will delete your personal data within 30 days, except where required by law or for legitimate business purposes.',
  },
  {
    title: '8. Your Rights',
    content: 'Under applicable Indian data protection laws and GDPR (where applicable), you have the right to access, correct, delete, or export your personal data. To exercise these rights, contact us at privacy@sociovik.com.',
  },
  {
    title: '9. Third-Party Services',
    content: 'SocioVik integrates with third-party services including Razorpay (payments), Supabase (database), and AI providers. These services have their own privacy policies, and we encourage you to review them.',
  },
  {
    title: '10. Contact',
    content: 'If you have questions about this Privacy Policy or how we handle your data, please contact us at privacy@sociovik.com.',
  },
];

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-12 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Legal</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Privacy Policy</h1>
          <p className="text-gray-400 text-sm">Last updated: June 1, 2026</p>
        </div>
      </section>

      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto space-y-8">
          {sections.map((section) => (
            <div key={section.title}>
              <h2 className="text-lg font-semibold text-gray-900 mb-3">{section.title}</h2>
              <p className="text-gray-500 text-sm leading-relaxed">{section.content}</p>
            </div>
          ))}
        </div>
      </section>

      <Footer />
    </div>
  );
}
