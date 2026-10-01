'use client';

import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';

const sections = [
  {
    title: '1. Acceptance of Terms',
    content: 'By accessing or using SocioVik ("Service"), you agree to be bound by these Terms and Conditions. If you do not agree to these terms, please do not use our Service. These terms apply to all visitors, users, and others who access the Service.',
  },
  {
    title: '2. Description of Service',
    content: 'SocioVik provides an AI-powered social media management platform that includes content generation, scheduling, publishing, and analytics tools. We reserve the right to modify, suspend, or discontinue any aspect of the Service at any time.',
  },
  {
    title: '3. User Accounts',
    content: 'You are responsible for maintaining the confidentiality of your account credentials. You agree to notify us immediately of any unauthorized use of your account. SocioVik is not liable for any loss resulting from unauthorized use of your credentials.',
  },
  {
    title: '4. Acceptable Use',
    content: 'You agree not to use the Service to generate or publish content that is illegal, harmful, defamatory, or violates the terms of any third-party social media platform. SocioVik reserves the right to terminate accounts that violate these policies.',
  },
  {
    title: '5. Intellectual Property',
    content: 'Content generated using SocioVik\'s AI tools is owned by you, the user. SocioVik retains ownership of the platform, its code, branding, and underlying AI systems. You grant SocioVik a limited license to process your content solely to provide the Service.',
  },
  {
    title: '6. Payments & Subscriptions',
    content: 'Paid plans are billed in advance on a monthly or annual basis. All payments are processed securely through Razorpay. Prices are subject to change with 30 days\' notice. Subscriptions automatically renew unless cancelled before the renewal date.',
  },
  {
    title: '7. Limitation of Liability',
    content: 'To the maximum extent permitted by law, SocioVik shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of the Service, including but not limited to loss of revenue, loss of data, or service interruptions.',
  },
  {
    title: '8. Governing Law',
    content: 'These Terms are governed by the laws of India. Any disputes arising from or related to these Terms shall be subject to the exclusive jurisdiction of the courts in Bengaluru, Karnataka, India.',
  },
  {
    title: '9. Changes to Terms',
    content: 'We reserve the right to update these Terms at any time. We will notify you of significant changes via email or in-app notification. Continued use of the Service after changes constitutes acceptance of the new Terms.',
  },
  {
    title: '10. Contact',
    content: 'If you have questions about these Terms, please contact us at legal@sociovik.com or through our Contact page.',
  },
];

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-12 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Legal</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Terms & Conditions</h1>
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
