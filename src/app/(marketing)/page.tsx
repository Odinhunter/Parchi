import type { Metadata } from "next";
import Link from "next/link";
import { LiquidType } from "@/components/landing/LiquidType";
import { Nav } from "@/components/landing/Nav";
import { DoctorPreview, FamilyPreview, ReadbackPreview } from "@/components/landing/Previews";
import { TrySample } from "@/components/landing/StartButtons";
import { VisitCard } from "@/components/landing/VisitCard";
import styles from "@/components/landing/landing.module.css";
import { t } from "@/i18n";
import { LANGUAGES } from "@/lib/languages";
import { withBase } from "@/lib/base-path";

/*
 * Front page. Every section sits on the same frame: words on one side, a
 * lit gradient stage on the other, holding a real piece of the app. The
 * stages take the family colours (teal, blue, rose) and amber only where the
 * section is about doubt. Hindi on this page comes from the app's own
 * strings, which are marked for native-speaker review in src/i18n.
 */

export const metadata: Metadata = {
  title: "Parchi · voice health records for Indian families",
  description:
    "Your family's health record, built by voice. The doctor speaks a short summary of each consultation into your phone, you hear it back in your language, and every visit is kept for the next doctor.",
  other: { "page-type": "software", "site-kind": "software" },
};

const FAQ = [
  {
    q: "Where is my family's information kept?",
    a: "On your phone, in the browser, with no account needed. If you choose to turn on cloud backup in Settings, a copy of the records (not recordings or photos) is kept on our server in Mumbai so you can open them on another phone. In live mode, speech and prescription photos pass through our server to Sarvam to be turned into text; our server keeps none of it.",
  },
  {
    q: "Does it give medical advice?",
    a: "No. It only repeats what the doctor said, and marks anything unclear for you to check with the doctor or the chemist.",
  },
  {
    q: "Can I see it working without setting anything up?",
    a: "Yes. The sample family opens the app with a made-up family, a saved visit and a recorded consultation in Hindi. No key or account is needed.",
  },
  {
    q: "Are the translations checked?",
    a: "Not yet. The screen text in each language was made by machine and still needs review by native speakers.",
  },
];

/** A spoken-voice waveform drawn once on the server: bar heights from two sine waves. */
const WAVE = Array.from({ length: 64 }, (_, i) => {
  const h = 0.25 + 0.75 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11 + 0.6));
  return Math.round(h * 100);
});

function Wave() {
  return (
    <svg className={styles.wave} viewBox="0 0 640 120" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="wave-g" x1="0" x2="640" y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0e7c86" />
          <stop offset="0.5" stopColor="#1d4ed8" />
          <stop offset="1" stopColor="#be185d" />
        </linearGradient>
      </defs>
      {WAVE.map((h, i) => (
        <rect key={i} x={i * 10 + 3} y={60 - (h * 0.55)} width="4" height={h * 1.1} rx="2" fill="url(#wave-g)" />
      ))}
    </svg>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className={styles.tick}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export default function LandingPage() {
  return (
    <div className={styles.canvas}>
      <div className={styles.ambient} aria-hidden="true" />
      <Nav />
      <main>
        {/* ---------- Hero ---------- */}
        <section className={styles.hero} aria-labelledby="hero-h">
          <div className={styles.heroDots} aria-hidden="true" />
          <div className={`${styles.wrap} ${styles.heroGrid}`}>
            <div className={styles.heroText}>
              <p className={styles.badge}>
                <span className={styles.badgeDot} aria-hidden="true" />
                A voice health card for Indian families
              </p>
              <h1 id="hero-h" className={styles.h1}>
                Your family&rsquo;s health record, <span className={styles.h1Accent}>built by voice</span>
              </h1>
              <p className={styles.lead}>
                Every doctor visit ends with a slip that gets lost and forgotten. With Parchi, the doctor speaks a short
                summary into your phone, you hear it back in your language and confirm it, and every visit is kept for the
                next doctor.
              </p>
              <div className={styles.btnRow}>
                <TrySample size="lg" secondary />
              </div>
              <ul className={styles.proofRow} aria-label="At a glance">
                <li>
                  <Check /> Eight Indian languages
                </li>
                <li>
                  <Check /> No account needed
                </li>
                <li>
                  <Check /> On your phone first
                </li>
              </ul>
            </div>
            <div
              className={`${styles.stage} ${styles.gTeal} ${styles.heroArt}`}
              role="img"
              aria-label="The app reading a consultation summary back in Hindi, with Lakshmi's visit saved"
            >
              <div className={`${styles.phone} ${styles.phoneSm}`}>
                <div className={styles.phoneScreen}>
                  <ReadbackPreview />
                </div>
              </div>
              <p className={styles.floatPill} aria-hidden="true">
                <span className={styles.bars}>
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
                <span lang="hi">हिन्दी</span> read-back
              </p>
              <VisitCard />
            </div>
          </div>
        </section>

        {/* ---------- How it works ---------- */}
        <section className={styles.section} id="how" aria-labelledby="how-h">
          <div className={styles.wrap}>
            <header className={styles.head}>
              <h2 id="how-h" className={styles.h2}>
                A visit in three steps
              </h2>
              <p className={styles.sub}>About a minute at the end of the visit. The doctor only holds the phone for the first.</p>
            </header>
            <ol className={styles.steps}>
              <li className={styles.howStep}>
                <div className={`${styles.stage} ${styles.gTeal} ${styles.stepArt}`} aria-hidden="true">
                  <div className={styles.mic}>
                    <span className={styles.micRing} />
                    <span className={styles.micRing} />
                    <span className={styles.micCore}>
                      <svg viewBox="0 0 24 24" width="30" height="30">
                        <rect x="9" y="3" width="6" height="12" rx="3" />
                        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
                      </svg>
                    </span>
                  </div>
                  <span className={styles.timer}>0:21</span>
                </div>
                <p className={styles.stepNum}>1</p>
                <h3 className={styles.h3}>The doctor sums up the visit</h3>
                <p>Hand over the phone. In about 20 seconds the doctor says the problem, the medicines and the next step.</p>
              </li>
              <li className={styles.howStep}>
                <div className={`${styles.stage} ${styles.gBlue} ${styles.stepArt}`} aria-hidden="true">
                  <div className={styles.bubble}>
                    <p className={styles.bubbleQ} lang="hi">
                      {t("hi-IN", "isThisRight")}
                    </p>
                    <p className={styles.bubbleMed}>
                      Amlodipine <span>5 mg</span>
                    </p>
                    <span className={styles.bubbleYes} lang="hi">
                      {t("hi-IN", "yesCorrect")}
                    </span>
                  </div>
                </div>
                <p className={styles.stepNum}>2</p>
                <h3 className={styles.h3}>You hear it in your language</h3>
                <p>The summary is read aloud and you say yes. Nothing is saved until you do, and you can correct it by voice.</p>
              </li>
              <li className={styles.howStep}>
                <div className={`${styles.stage} ${styles.gRose} ${styles.stepArt}`} aria-hidden="true">
                  <div className={styles.mini}>
                    <p className={styles.miniHead}>Lakshmi Sharma · 58</p>
                    <p className={styles.miniLabel}>Taking now</p>
                    <p className={styles.miniRow}>
                      Amlodipine 5 mg <span>Night</span>
                    </p>
                    <p className={styles.miniRow}>
                      Metformin 500 mg <span>Morning, night</span>
                    </p>
                  </div>
                </div>
                <p className={styles.stepNum}>3</p>
                <h3 className={styles.h3}>The next doctor reads it</h3>
                <p>One screen in English: what you take now, what you reported, and every earlier visit.</p>
              </li>
            </ol>
          </div>
        </section>

        {/* ---------- Doctor card ---------- */}
        <section className={styles.section} id="doctor" aria-labelledby="doctor-h">
          <div className={`${styles.wrap} ${styles.split} ${styles.splitFlip}`}>
            <div className={styles.splitText}>
              <h2 id="doctor-h" className={styles.h2}>
                A doctor card that reads in ten seconds
              </h2>
              <p className={styles.sub}>
                Show it at any clinic. It is in English, whatever language the family speaks at home.
              </p>
              <ul className={styles.points}>
                <li>
                  <Check /> Every medicine taken now, with its timing and day of the course
                </li>
                <li>
                  <Check /> Where each line came from: the doctor, or the family
                </li>
                <li>
                  <Check /> Unclear names marked for checking, never guessed
                </li>
              </ul>
            </div>
            <div className={`${styles.stage} ${styles.gTeal} ${styles.stageTall}`}>
              <div
                className={`${styles.phone} ${styles.phoneSm}`}
                role="img"
                aria-label="The doctor card: medicines taken now, with an unclear name flagged"
              >
                <div className={styles.phoneScreen}>
                  <DoctorPreview />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ---------- Family ---------- */}
        <section className={styles.section} id="family" aria-labelledby="family-h">
          <div className={`${styles.wrap} ${styles.split}`}>
            <div className={styles.splitText}>
              <h2 id="family-h" className={styles.h2}>
                One phone for the whole family
              </h2>
              <p className={styles.sub}>
                Add parents and children once. Each person keeps their own card, all in the language you chose for this
                phone.
              </p>
              <ul className={styles.points}>
                <li>
                  <Check /> Pick who the visit is for with one tap
                </li>
                <li>
                  <Check /> Today&apos;s medicines for each person
                </li>
              </ul>
            </div>
            <div className={`${styles.stage} ${styles.gBlue} ${styles.stagePad}`}>
              <FamilyPreview />
            </div>
          </div>
        </section>

        {/* ---------- Languages ---------- */}
        <section className={styles.statement} id="languages" aria-labelledby="lang-h">
          <div className={styles.wrap}>
            <LiquidType id="lang-h">
              Heard in your <span className={styles.accent}>own language</span>
            </LiquidType>
            <Wave />
            <ul className={styles.langRow} aria-label="Languages">
              {LANGUAGES.map((l) => (
                <li key={l.code} lang={l.html}>
                  {l.native}
                </li>
              ))}
            </ul>
            <p className={styles.statementNote}>
              Read-backs are spoken in all eight by Sarvam voices. The screen text is machine-translated and still needs
              checking by native speakers.
            </p>
          </div>
        </section>

        {/* ---------- Checks ---------- */}
        <section className={styles.section} id="checks" aria-labelledby="checks-h">
          <div className={styles.wrap}>
            <header className={styles.head}>
              <h2 id="checks-h" className={styles.h2}>
                Shows doubt instead of guessing
              </h2>
              <p className={styles.sub}>A wrong dose is worse than a blank one, so the card says what it does not know.</p>
            </header>
            <div className={styles.cards}>
              <article className={styles.card}>
                <div className={`${styles.stage} ${styles.gTeal} ${styles.cardArt}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- next/image adds an inline style the CSP blocks */}
                  <img src={withBase("/sample/prescription.svg")} alt="A made-up prescription with one illegible line" className={styles.rx} />
                </div>
                <div className={styles.cardBody}>
                  <h3 className={styles.h3}>Checks names against the prescription</h3>
                  <p>Take a photo of the paper. The names the doctor said are matched to the printed ones.</p>
                </div>
              </article>
              <article className={styles.card}>
                <div className={`${styles.stage} ${styles.gSand} ${styles.cardArt}`} aria-hidden="true">
                  <div className={styles.flagCard}>
                    <p className={styles.uiMed}>
                      Metformin <span>500 mg</span>
                    </p>
                    <p className={styles.uiChips}>
                      <span className={styles.uiFlag}>Please check</span>
                      <span className={styles.uiMissing}>days not said</span>
                      <span className={styles.uiChip}>After food</span>
                    </p>
                  </div>
                </div>
                <div className={styles.cardBody}>
                  <h3 className={styles.h3}>Never fills in a missing dose</h3>
                  <p>If the doctor did not say how long, the card says &ldquo;not said&rdquo; and asks you to check.</p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ---------- FAQ ---------- */}
        <section className={styles.section} id="faq" aria-labelledby="faq-h">
          <div className={`${styles.wrap} ${styles.split}`}>
            <div className={styles.splitText}>
              <h2 id="faq-h" className={styles.h2}>
                Questions families ask
              </h2>
              <p className={styles.sub}>
                Still unsure? Open the sample family and try a whole visit. Nothing you do there is kept anywhere but this
                browser.
              </p>
            </div>
            <div className={styles.faq}>
              {FAQ.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.closing} id="contact">
        <div className={styles.wrap}>
          <div className={styles.closeCard}>
            <div className={styles.closeText}>
              <h2 className={styles.closeTitle}>See a whole visit before you set up</h2>
              <p className={styles.closeSub}>The sample family has a saved visit and a recorded consultation in Hindi.</p>
              <div className={styles.btnRow}>
                <TrySample size="lg" />
                <Link href="/start" className={styles.btnGhost}>
                  Set up my family
                </Link>
              </div>
            </div>
            <div className={styles.closeArt} aria-hidden="true">
              <div className={`${styles.mic} ${styles.micLg}`}>
                <span className={styles.micRing} />
                <span className={styles.micRing} />
                <span className={styles.micRing} />
                <span className={styles.micCore}>
                  <svg viewBox="0 0 24 24" width="40" height="40">
                    <rect x="9" y="3" width="6" height="12" rx="3" />
                    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
                  </svg>
                </span>
              </div>
            </div>
          </div>
          <div className={styles.footRow}>
            <p className={styles.footBrand}>
              <span className={styles.mark} aria-hidden="true">
                P
              </span>
              Parchi
            </p>
            <nav className={styles.footLinks} aria-label="Footer">
              <a href="#how">How it works</a>
              <a href="#family">Families</a>
              <a href="#faq">Questions</a>
            </nav>
            <p className={styles.legal}>
              © 2026 Parchi · Built for Scaler × Wispr Flow, India Runs on Voice · Not medical advice
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
