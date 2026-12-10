import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { tx, useLang } from "@/components/pad/lang";

export function QrScanner({ onDetect }: { onDetect: (text: string) => void }) {
  const { lang } = useLang();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [torch, setTorch] = useState(false);

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const video = videoRef.current;
    if (!video || !navigator.mediaDevices?.getUserMedia) {
      setError(tx(lang, "Camera is not available. Enter the reference manually.", "Caméra indisponible. Saisissez la référence."));
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then((s) => {
        stream = s;
        video.srcObject = s;
        return video.play();
      })
      .then(() => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const tick = () => {
          if (stop || !ctx || !video.videoWidth) {
            if (!stop) requestAnimationFrame(tick);
            return;
          }
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(image.data, image.width, image.height);
          if (code?.data) {
            stop = true;
            onDetect(code.data);
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })
      .catch(() => setError(tx(lang, "Camera permission is required to scan.", "L'autorisation de la caméra est nécessaire.")));
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [lang, onDetect]);

  async function toggleTorch() {
    const track = (videoRef.current?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints);
      setTorch(next);
    } catch {
      setError(tx(lang, "Torch is not available on this device.", "La lampe n'est pas disponible."));
    }
  }

  return (
    <div className="relative overflow-hidden bg-navy">
      <video ref={videoRef} className="aspect-[3/4] w-full object-cover" muted playsInline />
      <div className="pointer-events-none absolute inset-8 border-2 border-card/80">
        <span className="absolute left-0 top-0 h-6 w-6 border-l-4 border-t-4 border-ocean" />
        <span className="absolute right-0 top-0 h-6 w-6 border-r-4 border-t-4 border-ocean" />
        <span className="absolute bottom-0 left-0 h-6 w-6 border-b-4 border-l-4 border-ocean" />
        <span className="absolute bottom-0 right-0 h-6 w-6 border-b-4 border-r-4 border-ocean" />
      </div>
      <p className="absolute inset-x-4 bottom-16 rounded-md bg-navy/80 px-3 py-2 text-center text-sm text-card">
        {tx(lang, "Align the QR code within the frame", "Alignez le QR code dans le cadre")}
      </p>
      <button type="button" className="absolute bottom-4 right-4 rounded-md bg-card px-3 py-2 text-sm font-semibold text-navy" onClick={toggleTorch}>
        {tx(lang, "Light", "Lampe")}
      </button>
      {error ? <p className="px-3 py-2 text-sm text-warning">{error}</p> : null}
    </div>
  );
}
