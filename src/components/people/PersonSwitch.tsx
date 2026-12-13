"use client";

import { t } from "@/i18n";
import type { LanguageCode } from "@/lib/languages";
import { personTone, type Person } from "@/lib/people";
import { both } from "@/components/app/ui";
import { Avatar } from "./Avatar";
import styles from "./switch.module.css";

/**
 * Whose card is open. A row of family members; the selected one is ringed.
 * `large` is the home screen version with names under the faces.
 */
export function PersonSwitch({
  lang,
  people,
  active,
  onPick,
  onAdd,
  large = false,
  label,
}: {
  lang: LanguageCode;
  people: Person[];
  active: Person | null;
  onPick: (id: string) => void;
  onAdd?: () => void;
  large?: boolean;
  label: string;
}) {
  if (!large && people.length < 2) return null;
  return (
    <div className={large ? styles.rowLarge : styles.row} role="radiogroup" aria-label={label}>
      {people.map((p) => {
        const on = active?.id === p.id;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={on ? styles.personOn : styles.person}
            onClick={() => onPick(p.id)}
          >
            <span className={styles.ring}>
              <Avatar name={p.name} tone={personTone(people, p.id)} size={large ? "lg" : "sm"} />
              {large && on && (
                <span className={styles.tick} aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="14" height="14">
                    <path d="m4.5 12 5 5L20 6.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              )}
            </span>
            <span className={styles.name}>{firstName(p.name)}</span>
          </button>
        );
      })}
      {onAdd && (
        <button type="button" className={styles.person} onClick={onAdd} aria-label={both(lang, "addPerson")}>
          <span className={styles.addRing} aria-hidden="true">
            <svg viewBox="0 0 24 24" width={large ? 28 : 18} height={large ? 28 : 18}>
              <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </span>
          <span className={styles.name}>{t(lang, large ? "addShort" : "addPerson")}</span>
        </button>
      )}
    </div>
  );
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
