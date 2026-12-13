import { useState } from "react";
import { relationKey } from "@/lib/relations";
import { t } from "@/i18n";
import { Avatar } from "@/components/people/Avatar";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { downloadRecords } from "@/lib/client/records-io";
import { personTone, type Person } from "@/lib/people";
import styles from "../app.module.css";
import { ImportRecordsButton } from "../ImportRecordsButton";
import { both, Icon } from "../ui";
import type { CloudStatus } from "../useCloud";
import type { ApiErrorCode } from "@/lib/api-errors";
import type { SignInMode } from "@/lib/client/cloud";
import type { Consent } from "@/lib/cloud/protocol";
import { CloudSection } from "./CloudSection";

/** Screen language, the family, and removing data. */
export function SettingsView({
  lang,
  people,
  sampleFamily,
  onLanguage,
  onEditPerson,
  onAddPerson,
  onDropSample,
  onClearEverything,
  onSignOutAndClear,
  onDeleteAccount,
  cloud,
}: {
  lang: LanguageCode;
  people: Person[];
  sampleFamily: boolean;
  onLanguage: (code: LanguageCode) => void;
  onEditPerson: (id: string) => void;
  onAddPerson: () => void;
  onDropSample: () => void;
  onClearEverything: () => void;
  onSignOutAndClear: () => Promise<ApiErrorCode | null>;
  onDeleteAccount: () => Promise<ApiErrorCode | null>;
  cloud: {
    status: CloudStatus;
    mediaWaiting: number | null;
    signIn: (mode: SignInMode, email: string, password: string, consent: Consent | null, resetCode?: string) => Promise<ApiErrorCode | null>;
    syncNow: () => Promise<void>;
    replaceWithBackup: () => Promise<void>;
    signOut: () => Promise<void>;
    agree: (consent: Consent) => Promise<ApiErrorCode | null>;
  };
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [recordsMessage, setRecordsMessage] = useState<string | null>(null);
  return (
    <div className={styles.body}>
      <section aria-labelledby="set-family">
        <h2 id="set-family" className={styles.sectionHead}>
          {t(lang, "family")}
        </h2>
        <ul className={styles.group}>
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" className={styles.listItem} onClick={() => onEditPerson(p.id)}>
                <Avatar name={p.name} tone={personTone(people, p.id)} />
                <span className={styles.listText}>
                  <span className={styles.listTitle}>{p.name}</span>
                  <span className={styles.listSub}>
                    {t(lang, relationKey(p.relation, p.sex))}
                  </span>
                </span>
                <Icon name="chevron" className={styles.chev} />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className={styles.listItem} onClick={onAddPerson}>
              <span className={styles.addCircle} aria-hidden="true">
                <Icon name="plus" size={22} />
              </span>
              <span className={styles.listTitleBrand}>{t(lang, "addPerson")}</span>
            </button>
          </li>
        </ul>
      </section>

      <section aria-labelledby="set-lang">
        <h2 id="set-lang" className={styles.sectionHead}>
          {t(lang, "appLanguage")}
        </h2>
        <div className={styles.langChips}>
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              className={lang === l.code ? styles.langChipOn : styles.langChip}
              aria-pressed={lang === l.code}
              onClick={() => onLanguage(l.code)}
            >
              <span lang={l.html}>{l.native}</span>
            </button>
          ))}
        </div>
      </section>

      <CloudSection
        lang={lang}
        status={cloud.status}
        mediaWaiting={cloud.mediaWaiting}
        onSignIn={cloud.signIn}
        onSyncNow={() => void cloud.syncNow()}
        onReplace={() => void cloud.replaceWithBackup()}
        onSignOut={() => void cloud.signOut()}
        onSignOutAndClear={onSignOutAndClear}
        onDeleteAccount={onDeleteAccount}
        onAgree={cloud.agree}
      />

      {cloud.status.name === "off" ? (
        // No cloud backup on this server: moving phones works by PDF file.
        <section aria-labelledby="set-records" className={styles.recordsActions}>
          <h2 id="set-records" className={styles.sectionHead}>
            {t(lang, "records.title")}
          </h2>
          <p className={styles.recordsNote}>{t(lang, "records.note")}</p>
          <button type="button" className={styles.secondaryBtn} onClick={() => void downloadRecords()}>
            {t(lang, "records.download")}
          </button>
          <ImportRecordsButton
            lang={lang}
            className={styles.ghostBtn}
            label={t(lang, "records.import")}
            onMessage={setRecordsMessage}
            // Reload so every screen shows the added records.
            onImported={() => window.setTimeout(() => window.location.reload(), 1500)}
          />
          {recordsMessage && (
            <p className={styles.footNote} role="status">
              {recordsMessage}
            </p>
          )}
        </section>
      ) : (
        // With cloud backup, the PDF is only a copy to keep or print for a doctor.
        <button type="button" className={styles.ghostBtn} onClick={() => void downloadRecords()}>
          {t(lang, "records.copy")}
        </button>
      )}

      <section className={styles.dangerZone}>
        {sampleFamily && (
          <button type="button" className={styles.secondaryBtn} onClick={onDropSample} aria-label={both(lang, "removeSampleFamily")}>
            {t(lang, "removeSampleFamily")}
          </button>
        )}
        <button
          type="button"
          className={styles.dangerBtn}
          onClick={() => (confirmClear ? onClearEverything() : setConfirmClear(true))}
        >
          {confirmClear ? t(lang, "clearConfirm") : t(lang, "clearData")}
        </button>
        <p className={styles.footNote}>{t(lang, "translationsNote")}</p>
      </section>
    </div>
  );
}
