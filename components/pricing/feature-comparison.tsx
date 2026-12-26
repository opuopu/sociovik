'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Minus } from 'lucide-react';
import { GST_NOTE } from '@/lib/gst';
import { FEATURE_GROUPS, type FeatureValue } from '@/lib/plan-features';
import { formatRupees, PLAN_NAMES, priceView, type BillingInterval, type PlanLimits } from '@/lib/pricing';
import { cn } from '@/lib/utils';

const ENTERPRISE = 'enterprise';
const slugOf = (plan: PlanLimits) => PLAN_NAMES[plan.plan_key].toLowerCase();

function Value({ value }: { value: FeatureValue }) {
  if (typeof value === 'string') return <span className="tabular-nums">{value}</span>;
  const Icon = value ? Check : Minus;
  return (
    <>
      <Icon className={cn('mx-auto h-5 w-5', value ? 'text-success' : 'text-muted-foreground')} aria-hidden="true" />
      <span className="sr-only">{value ? 'Included' : 'Not included'}</span>
    </>
  );
}

/** Every feature per plan. /pricing#<plan> lands here with that plan's column marked. */
export function FeatureComparison({ plans, interval }: { plans: PlanLimits[]; interval: BillingInterval }) {
  const [closed, setClosed] = React.useState<string[]>([]);
  const [marked, setMarked] = React.useState('professional');
  const columns = [...plans.map(slugOf), ENTERPRISE];

  React.useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1);
      if (['essential', 'professional', 'agency', ENTERPRISE].includes(hash)) setMarked(hash);
    };
    // Links of Next.js change the hash without a hashchange event, so clicks are read too.
    const later = () => { window.setTimeout(read, 100); };
    read();
    window.addEventListener('hashchange', read);
    document.addEventListener('click', later, true);
    return () => {
      window.removeEventListener('hashchange', read);
      document.removeEventListener('click', later, true);
    };
  }, []);

  const toggle = (id: string) =>
    setClosed((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const tint = (slug: string) => (slug === marked ? 'bg-accent text-accent-foreground' : 'bg-background text-foreground');
  const head = 'border-b px-2 py-4 text-center align-top md:sticky md:top-[100px] md:z-10';
  const cell = 'border-b px-2 py-3 text-center';

  return (
    <section id="compare" aria-labelledby="compare-title" className="mt-20 scroll-mt-[116px]">
      {columns.map((slug) => <span key={slug} id={slug} className="block scroll-mt-[116px]" />)}
      <h2 id="compare-title" className="mb-8 text-3xl font-bold text-foreground sm:text-4xl">Compare all features</h2>
      {/* The sticky header needs no scroll box, so only phones scroll sideways. */}
      <div className="relative overflow-x-auto md:overflow-visible">
        <table className="w-full min-w-[40rem] table-fixed border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Features and limits of each SocioVik plan</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(head, 'w-[28%] bg-background text-left font-medium text-muted-foreground')}>Feature</th>
              {plans.map((plan) => (
                <th key={plan.plan_key} scope="col" className={cn(head, tint(slugOf(plan)))}>
                  <span className="block text-base font-bold">{plan.display_name}</span>
                  <span className="mt-1 block text-xs font-normal tabular-nums">
                    {formatRupees(priceView(plan, interval).perMonth)}/month {GST_NOTE}
                  </span>
                </th>
              ))}
              <th scope="col" className={cn(head, tint(ENTERPRISE))}>
                <span className="block text-base font-bold">Enterprise</span>
                <Link href="/request-demo" className="mt-1 block text-xs font-normal underline underline-offset-4">Request a demo</Link>
              </th>
            </tr>
          </thead>
          {FEATURE_GROUPS.map((group) => {
            const open = !closed.includes(group.id);
            return (
              <React.Fragment key={group.id}>
                <tbody>
                  <tr>
                    <th scope="colgroup" colSpan={columns.length + 1} className="border-b pt-4 text-left">
                      <button
                        type="button"
                        onClick={() => toggle(group.id)}
                        aria-expanded={open}
                        aria-controls={`compare-${group.id}`}
                        className="flex w-full items-center justify-between rounded px-1 py-3 text-base font-bold text-foreground"
                      >
                        {group.title}
                        <ChevronDown className={cn('h-5 w-5 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
                      </button>
                    </th>
                  </tr>
                </tbody>
                <tbody id={`compare-${group.id}`} hidden={!open}>
                  {group.rows.map((row) => (
                    <tr key={row.label}>
                      <th scope="row" className="border-b py-3 pr-3 text-left font-normal text-muted-foreground">{row.label}</th>
                      {plans.map((plan) => (
                        <td key={plan.plan_key} className={cn(cell, tint(slugOf(plan)))}><Value value={row.value(plan)} /></td>
                      ))}
                      <td className={cn(cell, tint(ENTERPRISE))}><Value value={row.enterprise} /></td>
                    </tr>
                  ))}
                </tbody>
              </React.Fragment>
            );
          })}
        </table>
      </div>
    </section>
  );
}
