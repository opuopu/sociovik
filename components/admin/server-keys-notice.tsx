import { Server } from 'lucide-react';

export function ServerKeysNotice() {
  return (
    <div className="mb-6 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
      <Server className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
      <div className="text-sm text-blue-900">
        <p className="font-semibold">AI keys and models are set on the server</p>
        <p className="mt-1">
          Text generation uses one language model service. Images, video and audio use fal.ai.
          The keys are server secrets, so they cannot be viewed or changed in this panel.
        </p>
      </div>
    </div>
  );
}
