import Link from 'next/link';
import { Bell } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function NotificationsLink() {
  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
      <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug lg:pt-6">
        <Bell className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Notifications
      </h2>
      <Card className="lg:col-span-2">
        <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">Choose what you hear about, how often, and whether by email or in the app.</p>
          <Button variant="outline" asChild className="w-full sm:w-auto"><Link href="/settings/notifications">Notification settings</Link></Button>
        </CardContent>
      </Card>
    </section>
  );
}
