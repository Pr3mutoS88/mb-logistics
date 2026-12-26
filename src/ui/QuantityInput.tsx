import { useEffect, useState } from "react";
import { formatQuantityInput, parseQuantity } from "../quantity";

/**
 * Mengenfeld für Komma und Punkt (auch auf iPhone/iPad).
 * Hält den getippten Text, solange er unvollständig ist ("1," oder ""), und meldet nur gültige Werte ≥ 0.
 */
export function QuantityInput({
  value,
  onChange,
  ...rest
}: { value: number; onChange: (value: number) => void } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type"
>) {
  const [text, setText] = useState(() => formatQuantityInput(value));
  useEffect(() => {
    // Von außen geänderte Werte übernehmen, ohne eine laufende Eingabe zu überschreiben.
    setText((current) => (parseQuantity(current) === value ? current : formatQuantityInput(value)));
  }, [value]);
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      lang="de-DE"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parseQuantity(e.target.value);
        if (Number.isFinite(parsed) && parsed >= 0) onChange(parsed);
      }}
      onBlur={(e) => {
        const parsed = parseQuantity(text);
        if (!Number.isFinite(parsed) || parsed < 0) setText(formatQuantityInput(value));
        rest.onBlur?.(e);
      }}
    />
  );
}
