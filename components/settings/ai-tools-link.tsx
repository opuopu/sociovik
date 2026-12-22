import Link from 'next/link';
import { Plug } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function AiToolsLink() {
  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
      <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug lg:pt-6">
        <Plug className="h-5 w-5 text-muted-foreground" aria-hidden="true" />AI Tools
      </h2>
      <Card className="lg:col-span-2">
        <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">Connect ChatGPT, Claude, Zapier, n8n and other apps with an access key.</p>
          <Button variant="outline" asChild className="w-full sm:w-auto"><Link href="/settings/ai-tools">AI Tools settings</Link></Button>
        </CardContent>
      </Card>
    </section>
  );
}
