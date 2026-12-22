'use client';

import { useEffect, useState } from 'react';

/** Canva sends the person back here. The code goes to the window that opened this popup. */
export default function CanvaCallback() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const code = q.get('code');
    if (!window.opener || !code) { setFailed(true); return; }
    window.opener.postMessage({ type: 'canva-code', code, state: q.get('state') }, window.location.origin);
    window.close();
  }, []);
  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <p className="text-sm text-muted-foreground">{failed ? 'Canva sign-in did not finish. Close this window and try again.' : 'Connecting to Canva…'}</p>
    </main>
  );
}
