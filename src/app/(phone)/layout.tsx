import Link from "next/link";
import { isSarvamConfigured } from "@/lib/server/config";
import styles from "./phone.module.css";

/**
 * A drawing of a phone's status bar (time, Dynamic Island, signal, Wi-Fi,
 * battery), shown only in the laptop frame. A real phone shows its own.
 */
function StatusBar() {
  return (
    <div className={styles.statusBar} aria-hidden="true">
      <span className={styles.clock}>9:41</span>
      <span className={styles.island} />
      <span className={styles.sysIcons}>
        <svg viewBox="0 0 18 12" width="18" height="12">
          <rect x="0" y="8" width="3" height="4" rx="0.8" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" />
          <rect x="10" y="3" width="3" height="9" rx="0.8" />
          <rect x="15" y="0" width="3" height="12" rx="0.8" />
        </svg>
        <svg viewBox="0 0 16 12" width="16" height="12">
          <path d="M8 2.2c2.4 0 4.6.9 6.3 2.5l1.2-1.3A10.6 10.6 0 0 0 8 .4C5.2.4 2.5 1.5.5 3.4l1.2 1.3A9 9 0 0 1 8 2.2Z" />
          <path d="M8 5.7c1.5 0 2.8.5 3.9 1.5l1.2-1.3A7.4 7.4 0 0 0 8 3.9c-1.9 0-3.7.7-5.1 2l1.2 1.3c1.1-1 2.4-1.5 3.9-1.5Z" />
          <path d="M8 9.2c.6 0 1.1.2 1.5.6L8 11.5 6.5 9.8c.4-.4.9-.6 1.5-.6Z" />
        </svg>
        <span className={styles.battery}>
          <span className={styles.batteryFill} />
        </span>
      </span>
    </div>
  );
}

/**
 * Onboarding and the app are made for a phone. On a phone they fill the
 * screen; on a laptop they sit in a phone frame with a short guide beside it.
 */
export default function PhoneLayout({ children }: { children: React.ReactNode }) {
  const live = isSarvamConfigured();
  return (
    <div className={styles.stage}>
      <aside className={styles.about} aria-label="About this prototype">
        <Link href="/" className={styles.back}>
          ← Parchi
        </Link>
        <h2 className={styles.title}>Try it like a patient would</h2>
        <ol className={styles.steps}>
          <li>Set up a family, or tap “Try with a sample family”.</li>
          <li>Pick who the visit is for, then press Record a visit.</li>
          <li>Listen to the read-back in that person’s language, and say yes.</li>
          <li>Open Medicines for reminders, or Doctor card for the next doctor.</li>
          <li>Add a health history once (Home, bottom row): illnesses, medicines, allergies, by voice or by tapping.</li>
          <li>Add photos or PDFs of old papers there too; after the family checks them, the Doctor card shows them under From reports.</li>
        </ol>
        <p className={live ? styles.live : styles.sample} role="status">
          {live
            ? "Live mode: a Sarvam key is set, so the microphone uses real speech recognition."
            : "Sample mode: no API key is set. Record a visit plays a recorded sample consultation. Add a key in .env to speak live."}
        </p>
        <p className={styles.note}>
          Built for a phone; shown here in a frame. Family details and visits stay in this browser. The app only
          repeats what was said and never gives medical advice. Translations are machine-made and not yet checked by
          native speakers.
        </p>
      </aside>
      <div className={styles.device}>
        <div className={styles.screen}>
          <StatusBar />
          <div className={styles.content}>{children}</div>
        </div>
      </div>
    </div>
  );
}
