import { encodeCode128 } from "./barcode";

/** Code-128-Strichcode als SVG (für druckbare Etiketten). */
export function Code128Svg({ text, height = 46 }: { text: string; height?: number }) {
  const widths = encodeCode128(text);
  const quiet = 10;
  const total = widths.reduce((a, b) => a + b, 0) + quiet * 2;
  let x = quiet;
  const bars: Array<[number, number]> = [];
  widths.forEach((w, n) => {
    if (n % 2 === 0) bars.push([x, w]);
    x += w;
  });
  return (
    <svg
      className="code128"
      viewBox={`0 0 ${total} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Strichcode ${text}`}
      shapeRendering="crispEdges"
      // Im Druck feste Modulbreite (0,45 mm), damit Scanner die Striche sicher lesen.
      style={{ ["--code-width" as string]: `${(total * 0.45).toFixed(1)}mm` }}
    >
      <rect width={total} height={height} fill="#fff" />
      {bars.map(([bx, bw]) => (
        <rect key={bx} x={bx} y={0} width={bw} height={height} fill="#000" />
      ))}
    </svg>
  );
}
