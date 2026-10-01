'use client';

import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Package, Download, Globe } from 'lucide-react';

export default function ShippingPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-12 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Legal</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Shipping Policy</h1>
          <p className="text-gray-400 text-sm">Last updated: June 1, 2026</p>
        </div>
      </section>

      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto">
          <div className="bg-blue-50 border border-blue-100 rounded-2xl p-6 mb-8 flex items-start gap-4">
            <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center flex-shrink-0">
              <Package className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="font-semibold text-gray-900 mb-1">SocioVik is a digital service</h3>
              <p className="text-sm text-gray-600">
                SocioVik is a software-as-a-service (SaaS) platform. All products, subscriptions, and features are delivered digitally — there is no physical shipping involved.
              </p>
            </div>
          </div>

          <div className="space-y-8">
            <div>
              <div className="flex items-center gap-3 mb-3">
                <div className="w-8 h-8 bg-green-50 rounded-lg flex items-center justify-center">
                  <Download className="w-4 h-4 text-green-600" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900">Digital Delivery</h2>
              </div>
              <p className="text-gray-500 text-sm leading-relaxed">
                Upon successful payment, your subscription or plan upgrade is activated immediately. Access to premium features, increased token limits, and other paid benefits are available instantly in your account dashboard. No waiting, no shipping fees.
              </p>
            </div>

            <div>
              <div className="flex items-center gap-3 mb-3">
                <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center">
                  <Globe className="w-4 h-4 text-blue-600" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900">Service Availability</h2>
              </div>
              <p className="text-gray-500 text-sm leading-relaxed">
                SocioVik is available globally via web browser at sociovik.com. As a cloud-based platform, the Service is accessible 24/7 from any device with an internet connection. We maintain a 99.9% uptime SLA for all paid plans.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold text-gray-900 mb-3">Confirmation</h2>
              <p className="text-gray-500 text-sm leading-relaxed">
                After a successful purchase, you will receive a confirmation email at your registered email address. This email serves as your receipt and contains details of your subscription. If you do not receive this email within a few minutes, please check your spam folder or contact us at billing@sociovik.com.
              </p>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
