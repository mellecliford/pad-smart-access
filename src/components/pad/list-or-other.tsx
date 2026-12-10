import { useState } from "react";
import { listedOrOther } from "@/lib/pad/domain";
import { tx, type Lang } from "@/components/pad/lang";

export function ListOrOther({
  label, value, onChange, options, lang, testId, className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; en: string; fr: string }[];
  lang: Lang;
  testId?: string;
  className?: string;
}) {
  const ids = options.map((o) => o.id);
  const listed = listedOrOther(value, ids);
  const [forced, setForced] = useState(false);
  const showOther = forced || listed.choice === "other";
  const selectValue = showOther ? "other" : listed.choice;
  const typed = listed.choice === "other" ? listed.other : "";
  const box = className ?? "mt-1 w-full rounded-md border border-line bg-card px-3 py-3";
  return (
    <label className="block text-sm">
      {label}
      <select
        data-testid={testId}
        className={box}
        value={selectValue}
        onChange={(e) => {
          const c = e.target.value;
          if (c === "other") {
            setForced(true);
            onChange(listed.choice && listed.choice !== "other" ? "" : typed);
          } else {
            setForced(false);
            onChange(c);
          }
        }}
      >
        <option value="">{tx(lang, "Choose…", "Choisir…")}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{tx(lang, o.en, o.fr)}</option>)}
        <option value="other">{tx(lang, "Other", "Autre")}</option>
      </select>
      {showOther ? (
        <input
          data-testid={testId ? `${testId}-other` : undefined}
          className={`mt-2 w-full rounded-md border border-line bg-card px-3 py-3`}
          value={typed}
          placeholder={tx(lang, "Please specify", "Précisez")}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : null}
    </label>
  );
}
