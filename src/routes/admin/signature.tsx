import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { getCardSignature, saveCardSignature } from "@/lib/pad/api";
import { tx, useLang } from "@/components/pad/lang";
import { AuthoritySignature, DEFAULT_SIGNATURE, resetCardSignatureCache, type CardSignature } from "@/components/pad/card-security";
import { can } from "@/lib/pad/domain";
import { myAccess } from "@/lib/pad/api";
import { rejectedSignatureReason, sniffSignatureMime, type SignatureMime } from "@/lib/pad/signature-image";

export const Route = createFileRoute("/admin/signature")({ component: SignaturePage });

const MAX_BYTES = 400_000;
function toBase64(buf: ArrayBuffer | Uint8Array) {
  let s = "";
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Large scans are reduced in the browser (max 1200 px wide) so they fit the size limit. PNG and WebP stay PNG so transparency survives. */
async function shrink(file: File, sourceMime: SignatureMime): Promise<{ b64: string; mime: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / bmp.width, 600 / bmp.height);
  const c = document.createElement("canvas");
  c.width = Math.max(16, Math.round(bmp.width * scale));
  c.height = Math.max(16, Math.round(bmp.height * scale));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser cannot resize the image.");
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const mime = sourceMime === "image/jpeg" ? "image/jpeg" : "image/png";
  const blob: Blob | null = await new Promise((r) => c.toBlob(r, mime, 0.9));
  if (!blob) throw new Error("This browser cannot resize the image.");
  return { b64: toBase64(await blob.arrayBuffer()), mime };
}

function SignaturePage() {
  const { lang } = useLang();
  const [saved, setSaved] = useState<CardSignature>(DEFAULT_SIGNATURE);
  const [name, setName] = useState("");
  const [titleEn, setTitleEn] = useState(DEFAULT_SIGNATURE.titleEn);
  const [titleFr, setTitleFr] = useState(DEFAULT_SIGNATURE.titleFr);
  const [pending, setPending] = useState<{ b64: string; mime: string; url: string } | null>(null);
  const [remove, setRemove] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  useEffect(() => { myAccess().then((a) => setAllowed(can(a.profile?.role, "settings"))).catch(() => setAllowed(false)); }, []);

  const load = () => getCardSignature().then((s) => {
    setSaved(s); setName(s.name); setTitleEn(s.titleEn); setTitleFr(s.titleFr);
  }).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);

  function clearInputs() {
    if (gallery.current) gallery.current.value = "";
    if (camera.current) camera.current.value = "";
  }

  async function pick(f: File | undefined) {
    setError(""); setMsg("");
    if (!f) return;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const reason = rejectedSignatureReason(bytes);
      if (reason === "svg") return setError(tx(lang, "SVG files are not accepted.", "Les fichiers SVG ne sont pas acceptés."));
      if (reason === "animated") return setError(tx(lang, "Animated images are not accepted.", "Les images animées ne sont pas acceptées."));
      const mime = sniffSignatureMime(bytes);
      if (!mime) return setError(tx(lang, "Use a PNG, JPEG or WebP image.", "Utilisez une image PNG, JPEG ou WebP."));
      let b64: string, outMime: string = mime;
      if (f.size <= MAX_BYTES - 20_000) b64 = toBase64(bytes);
      else ({ b64, mime: outMime } = await shrink(f, mime));
      if (Math.floor((b64.length * 3) / 4) > MAX_BYTES) return setError(tx(lang, "The image is still over 400 KB after resizing. Use a simpler scan.", "L'image dépasse encore 400 Ko après réduction. Utilisez un scan plus simple."));
      setPending({ b64, mime: outMime, url: `data:${outMime};base64,${b64}` });
      setRemove(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function save() {
    setBusy(true); setError(""); setMsg("");
    try {
      await saveCardSignature({ data: { name, titleEn, titleFr, imageBase64: pending?.b64, imageMime: pending ? (pending.mime as "image/png") : undefined, removeImage: remove && !pending ? true : undefined } });
      resetCardSignatureCache();
      setPending(null); setRemove(false);
      clearInputs();
      await load();
      setMsg(tx(lang, "Saved. New and existing cards show it on their back.", "Enregistré. Les cartes nouvelles et existantes l'affichent au verso."));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  const preview: CardSignature = {
    name: name.trim(), titleEn: titleEn.trim() || DEFAULT_SIGNATURE.titleEn, titleFr: titleFr.trim() || DEFAULT_SIGNATURE.titleFr,
    hasImage: !remove && saved.hasImage, v: saved.v, previewUrl: pending ? pending.url : remove ? "" : null,
  };
  if (preview.previewUrl === "") preview.previewUrl = null, preview.hasImage = false;
  const input = "mt-1 w-full rounded-md border border-line bg-card px-3 py-3";
  return (
    <div className="mx-auto max-w-xl p-4" data-testid="signature-admin">
      {allowed === false ? <p className="rounded-md bg-gold/20 px-3 py-2 text-sm" data-testid="signature-forbidden">{tx(lang, "Your role cannot change the card signature. Ask an administrator.", "Votre rôle ne peut pas modifier la signature de la carte. Demandez à un administrateur.")}</p> : null}
        <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Card signature", "Signature de la carte")}</h1>
        <p className="mt-1 text-sm text-muted">{tx(lang, "Shown on the back of every access card, beside the official stamp. The image is kept inside a fixed box.", "Affichée au verso de chaque carte d'accès, à côté du cachet officiel. L'image reste dans un cadre fixe.")}</p>
        {error ? <p className="mt-3 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">{error}</p> : null}
        {msg ? <p className="mt-3 rounded-md bg-success/10 px-3 py-2 text-sm text-success" role="status" data-testid="signature-saved">{msg}</p> : null}

        <div className="mt-4 space-y-3 rounded-card border border-line bg-card p-4">
          <label className="block text-sm">{tx(lang, "Name of the signatory (optional)", "Nom du signataire (facultatif)")}
            <input className={input} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} data-testid="signature-name-input" />
          </label>
          <label className="block text-sm">{tx(lang, "Title, English", "Fonction, anglais")}
            <input className={input} maxLength={80} value={titleEn} onChange={(e) => setTitleEn(e.target.value)} data-testid="signature-title-en" />
          </label>
          <label className="block text-sm">{tx(lang, "Title, French", "Fonction, français")}
            <input className={input} maxLength={80} value={titleFr} onChange={(e) => setTitleFr(e.target.value)} data-testid="signature-title-fr" />
          </label>
          <div className="text-sm">
            <p className="font-medium text-navy">{tx(lang, "Scanned signature (PNG, JPEG or WebP, under 400 KB)", "Signature scannée (PNG, JPEG ou WebP, moins de 400 Ko)")}</p>
            <p className="mt-1 text-xs text-muted">{tx(lang, "Sign in black or blue ink on white paper. Upload a scan from your gallery, or photograph it with the camera. White is removed on the card. Photo details (EXIF) are stripped on upload.", "Signez à l'encre noire ou bleue sur papier blanc. Importez un scan depuis la galerie, ou photographiez-le. Le blanc disparaît sur la carte. Les métadonnées de la photo (EXIF) sont supprimées au téléversement.")}</p>
            {pending ? <p className="mt-2 text-xs font-semibold text-navy" data-testid="signature-file-name">{tx(lang, "Image ready to save.", "Image prête à enregistrer.")}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-card px-3 text-sm font-medium text-navy" onClick={() => gallery.current?.click()} data-testid="signature-upload">
                <ImagePlus className="h-4 w-4" aria-hidden />
                {tx(lang, "Upload signature", "Importer la signature")}
              </button>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-ocean px-3 text-sm font-medium text-card" onClick={() => camera.current?.click()} data-testid="signature-camera">
                <Camera className="h-4 w-4" aria-hidden />
                {tx(lang, "Take a photo", "Prendre une photo")}
              </button>
            </div>
            <input ref={gallery} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" data-testid="signature-file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={camera} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" capture="environment" data-testid="signature-camera-file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            {saved.hasImage || pending ? (
              <button type="button" className="mt-2 text-sm font-semibold text-danger" data-testid="signature-remove" onClick={() => { setPending(null); setRemove(true); clearInputs(); }}>
                {tx(lang, "Remove the image and use the drawn signature", "Retirer l'image et utiliser la signature dessinée")}
              </button>
            ) : null}
          </div>
        </div>

        <h2 className="mt-5 text-sm font-semibold text-navy">{tx(lang, "Preview on the card back", "Aperçu au verso de la carte")}</h2>
        <div className="mt-2 max-w-sm" data-testid="signature-preview">
          <AuthoritySignature issuedAt={new Date().toISOString()} lang={lang} signature={preview} />
        </div>
        <p className="mt-1 text-xs text-muted">{tx(lang, "A box of 160 × 44 px. A wider or taller image is scaled to fit, never cropped past the box or over the stamp.", "Un cadre de 160 × 44 px. Une image plus large ou plus haute est réduite pour y tenir, sans déborder sur le cachet.")}</p>

        <button type="button" disabled={busy || allowed === false} className="mt-4 w-full rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-50" onClick={save} data-testid="signature-save">
          {busy ? tx(lang, "Saving…", "Enregistrement…") : tx(lang, "Save signature", "Enregistrer la signature")}
        </button>
    </div>
  );
}
