import QRCode from "qrcode";

/** Connected paths, no ring. The PAD mark sits in the centre. */
export function StyledQr({ value }: { value: string }) {
  const created = QRCode.create(value, { errorCorrectionLevel: "H" });
  const n = created.modules.size;
  const quiet = 4;
  const cell = 10;
  const span = n + quiet * 2;
  const vb = span * cell;
  const at = (index: number) => (index + quiet) * cell;
  const thick = cell * 0.42;
  const mid = (n - 1) / 2;

  const on = (row: number, col: number) => {
    if (row < 0 || col < 0 || row >= n || col >= n) return false;
    const dx = col - mid;
    const dy = row - mid;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 3.2) return false;
    return Boolean(created.modules.get(row, col));
  };

  const caps: { x: number; y: number }[] = [];
  const bars: { x: number; y: number; w: number; h: number }[] = [];
  for (let row = 0; row < n; row += 1) {
    for (let col = 0; col < n; col += 1) {
      if (!on(row, col)) continue;
      const x = at(col);
      const y = at(row);
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      caps.push({ x: cx, y: cy });
      if (on(row, col + 1)) bars.push({ x: cx, y: cy - thick, w: cell, h: thick * 2 });
      if (on(row + 1, col)) bars.push({ x: cx - thick, y: cy, w: thick * 2, h: cell });
    }
  }

  const cx = at(0) + (n * cell) / 2;
  const cy = cx;
  const logo = cell * 4.4;

  return (
    <svg viewBox={`0 0 ${vb} ${vb}`} className="h-auto w-full" role="img" aria-label="Ticket code">
      <rect width={vb} height={vb} fill="#ffffff" />
      {bars.map((bar) => (
        <rect key={`${bar.x}-${bar.y}-${bar.w}`} x={bar.x} y={bar.y} width={bar.w} height={bar.h} fill="#1a1a1a" />
      ))}
      {caps.map((cap) => (
        <rect key={`${cap.x}-${cap.y}`} x={cap.x - thick} y={cap.y - thick} width={thick * 2} height={thick * 2} rx={thick * 0.45} fill="#1a1a1a" />
      ))}
      <rect x={cx - logo / 2 - 3} y={cy - logo / 2 - 3} width={logo + 6} height={logo + 6} fill="#ffffff" />
      <image href="/brand/pad-logo.png" x={cx - logo / 2} y={cy - logo / 2} width={logo} height={logo} />
    </svg>
  );
}
