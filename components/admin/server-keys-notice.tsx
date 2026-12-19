import { Server } from 'lucide-react';

export function ServerKeysNotice() {
  return (
    <div className="mb-6 flex items-start gap-3 rounded-xl bg-info-soft p-4 sm:p-5">
      <Server className="mt-0.5 h-5 w-5 flex-shrink-0 text-info" aria-hidden="true" />
      <div className="max-w-[70ch] text-sm leading-relaxed text-foreground">
        <p className="font-semibold">AI keys and models are set on the server</p>
        <p className="mt-1">
          Text generation uses one language model service. Images, video and audio use fal.ai.
          The keys are server secrets, so they cannot be viewed or changed in this panel.
        </p>
      </div>
    </div>
  );
}
