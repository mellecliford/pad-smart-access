declare module "jsqr" {
  export default function jsQR(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options?: unknown,
  ): { data: string } | null;
}

declare module "qrcode" {
  const QR: {
    toDataURL(text: string, options?: Record<string, unknown>): Promise<string>;
    create(
      text: string,
      options?: { errorCorrectionLevel?: "L" | "M" | "Q" | "H" },
    ): { modules: { size: number; get: (row: number, col: number) => boolean } };
  };
  export default QR;
}
