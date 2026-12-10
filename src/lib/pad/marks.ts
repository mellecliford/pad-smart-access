/** Shared marks so the screen badge and the PDF use the same checks. */

export function controlMark(reference: string) {
  let n = 2166136261;
  for (const char of reference) n = Math.imul(n ^ char.charCodeAt(0), 16777619);
  return (n >>> 0).toString(36).toUpperCase().padStart(6, "0").slice(0, 6);
}

export function verifyKit(reference: string) {
  const control = controlMark(reference);
  const cut = Math.ceil(reference.length / 2);
  const sum = [...control].reduce((total, char) => total + char.charCodeAt(0), 0);
  return {
    control,
    letters: control.split(""),
    waves: (sum % 4) + 3,
    leftSerial: reference.slice(0, cut),
    rightSerial: reference.slice(cut),
  };
}

export function guillochePaths(seed: string) {
  let n = 2166136261;
  for (const char of seed) n = Math.imul(n ^ char.charCodeAt(0), 16777619);
  const paths: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const amp = 3 + ((n >>> (i * 3)) & 5);
    const phase = ((n >>> i) & 15) / 3;
    let d = "";
    for (let x = 0; x <= 360; x += 6) {
      const y = 16 + i * 7 + Math.sin(x / 22 + phase + i) * amp;
      d += `${x === 0 ? "M" : "L"}${x} ${y.toFixed(1)} `;
    }
    paths.push(d);
  }
  return paths;
}
