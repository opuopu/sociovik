import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { HERO_OVERLAP, PageHero, Wrap } from '@/components/marketing/sections';
import { DemoScheduler } from '@/components/marketing/demo-scheduler';

export default function RequestDemoPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main id="main-content" className="pb-20 sm:pb-28">
        <PageHero title="See SocioVik with your own questions" lead="Choose a time. One of us will show you around." compact overlap />
        <Wrap className={HERO_OVERLAP}>
          <DemoScheduler />
        </Wrap>
      </main>
      <Footer />
    </div>
  );
}
