import { credentialPayload } from "@/lib/pad/domain";

type NdefRecord = { recordType: string; data?: DataView; encoding?: string };
type NdefEvent = { message?: { records?: NdefRecord[] } };
type NdefReader = {
  scan: (options?: { signal?: AbortSignal }) => Promise<void>;
  write: (message: { records: { recordType: string; data: string }[] }) => Promise<void>;
  onreading: ((event: NdefEvent) => void) | null;
  onreadingerror: (() => void) | null;
};

function ctor(): (new () => NdefReader) | null {
  if (typeof window === "undefined") return null;
  const reader = (window as unknown as { NDEFReader?: new () => NdefReader }).NDEFReader;
  return reader ?? null;
}

export function nfcAvailable() {
  return ctor() != null;
}

/** Writes the same text a QR carries. A phone cannot broadcast this itself. */
export async function writeTicketTag(reference: string, url: string) {
  const Reader = ctor();
  if (!Reader) throw new Error("unsupported");
  const tag = new Reader();
  await tag.write({
    records: [
      { recordType: "text", data: credentialPayload(reference) },
      { recordType: "url", data: url },
    ],
  });
}

export async function readNfcTag() {
  const Reader = ctor();
  if (!Reader) throw new Error("unsupported");
  const tag = new Reader();
  return new Promise<string>((resolve, reject) => {
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      abort.abort();
      reject(new Error("timeout"));
    }, 20000);
    tag.onreading = (event) => {
      window.clearTimeout(timer);
      const text = recordsText(event.message?.records ?? []);
      if (!text) reject(new Error("empty"));
      else resolve(text);
    };
    tag.onreadingerror = () => {
      window.clearTimeout(timer);
      reject(new Error("read"));
    };
    tag.scan({ signal: abort.signal }).catch((error: unknown) => {
      window.clearTimeout(timer);
      reject(error instanceof Error ? error : new Error("unsupported"));
    });
  });
}

function recordsText(records: NdefRecord[]) {
  const parts: string[] = [];
  for (const record of records) {
    if (!record.data) continue;
    const encoding = record.encoding || "utf-8";
    try {
      parts.push(new TextDecoder(encoding).decode(record.data));
    } catch {
      parts.push(new TextDecoder().decode(record.data));
    }
  }
  return parts.join("\n").trim();
}
