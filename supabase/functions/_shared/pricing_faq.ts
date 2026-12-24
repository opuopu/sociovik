// Questions and answers under the plans on the pricing page. The support assistant answers from
// the same text. Shared by the app and the server, so keep this file free of imports.
export const PRICING_FAQS: { q: string; a: string }[] = [
  {
    q: 'How does the free trial work?',
    a: 'Every new account gets 14 days free on the plan you pick, with no credit card. When the trial ends you choose a plan to keep publishing and using AI. Your posts, accounts and data are kept.',
  },
  {
    q: 'Do prices include GST?',
    a: 'Yes. All plan prices include 18% GST, so you pay exactly the price shown. The checkout shows the total and the GST included in it before you pay.',
  },
  {
    q: 'How much do I save with yearly billing?',
    a: 'Yearly billing costs 20% less than paying month by month. You pay for the full year at once.',
  },
  {
    q: 'What are AI tokens?',
    a: 'AI tokens pay for AI captions, images and videos. Each plan adds its monthly tokens to your token bank, and unused tokens carry over up to the bank limit.',
  },
  {
    q: 'Can I change my plan?',
    a: 'Yes, you can move to a higher plan at any time and it takes effect immediately. Moving to a lower plan is not available online yet. Please contact us.',
  },
  {
    q: 'What payment methods are accepted?',
    a: 'All major credit and debit cards, UPI, net banking and wallets, through Razorpay.',
  },
];
