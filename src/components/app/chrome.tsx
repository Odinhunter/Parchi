"use client";

import type { ReactNode } from "react";
import { t } from "@/i18n";
import type { LanguageCode } from "@/lib/languages";
import styles from "./app.module.css";
import { both, Icon, type IconName } from "./ui";

export type Tab = "home" | "today" | "history" | "doctor";

const TABS: Array<{ id: Tab; icon: IconName; label: "tab.home" | "tab.medicines" | "tab.records" | "tab.doctor" }> = [
  { id: "home", icon: "home", label: "tab.home" },
  { id: "today", icon: "pill", label: "tab.medicines" },
  { id: "history", icon: "visits", label: "tab.records" },
  { id: "doctor", icon: "card", label: "tab.doctor" },
];

/** Back button and screen title, for screens that are not tabs or that go deeper. */
export function AppHeader({
  lang,
  title,
  onBack,
  large = false,
  person = null,
}: {
  lang: LanguageCode;
  title: string | null;
  onBack: (() => void) | null;
  /** Tab screens: a large title at the left, no back button. */
  large?: boolean;
  /** Whose card is open (the person chip), at the right of a large title. */
  person?: ReactNode;
}) {
  if (large && title) {
    return (
      <header className={styles.topLarge}>
        <h1 className={styles.topLargeTitle}>{title}</h1>
        {person}
      </header>
    );
  }
  return (
    <header className={styles.top}>
      {onBack ? (
        <button type="button" className={styles.iconBtn} onClick={onBack} aria-label={both(lang, "back")}>
          <Icon name="back" />
        </button>
      ) : (
        <span className={styles.topSpacer} />
      )}
      {title && <h1 className={styles.topTitle}>{title}</h1>}
      <span className={styles.topSpacer} />
    </header>
  );
}

/** The four places the app keeps: home, medicines, visits and the doctor card. */
export function TabBar({ lang, current, onSelect }: { lang: LanguageCode; current: Tab; onSelect: (tab: Tab) => void }) {
  return (
    <nav className={styles.tabBar} aria-label="Main">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className={current === tab.id ? styles.tabOn : styles.tab}
          aria-current={current === tab.id ? "page" : undefined}
          onClick={() => onSelect(tab.id)}
        >
          <span className={styles.tabIcon}>
            <Icon name={tab.icon} size={23} />
          </span>
          <span className={styles.tabLabel}>{t(lang, tab.label)}</span>
        </button>
      ))}
    </nav>
  );
}
