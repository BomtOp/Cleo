'use client';
import { useEffect, useRef } from 'react';

/** Uses the browser's own QR reader where it has one (Chrome on Android). Elsewhere, people type the code. */
export function Scanner({ found, fail }: { found: (code: string) => void; fail: (why: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const on = useRef({ found, fail });
  on.current = { found, fail };
  useEffect(() => {
    let stream: MediaStream | undefined;
    let stop = false;
    let last = '';
    (async () => {
      const Reader = (window as any).BarcodeDetector;
      if (!Reader) return on.current.fail("This browser can't read QR codes. Type the code, or use the phone app.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
      } catch { return on.current.fail("Can't open the camera. Allow it in your browser, or type the code."); }
      const reader = new Reader({ formats: ['qr_code'] });
      while (!stop) {
        const [hit] = await reader.detect(video.current!).catch(() => []);
        if (hit && hit.rawValue !== last) { last = hit.rawValue; on.current.found(last); }
        await new Promise((r) => setTimeout(r, 250));
      }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return <video ref={video} className="cam" muted playsInline aria-label="Camera" />;
}
