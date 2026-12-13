import type { Paper } from "./papers/schema";
import { SAMPLE_ELDER_ID, SAMPLE_OWNER_ID } from "./sample-family";

export const SAMPLE_PAPER_ID = "sample-paper-lab";
export const SAMPLE_OWNER_PAPER_ID = "sample-paper-lab-lakshmi";
export const SAMPLE_OWNER_JUN_PAPER_ID = "sample-paper-lab-lakshmi-jun";
export const SAMPLE_OWNER_MAR_PAPER_ID = "sample-paper-lab-lakshmi-mar";

/**
 * Made-up lab reports for Ramesh and Lakshmi, already read and checked by the
 * family, so the Doctor card shows "From reports" with no connection at all.
 * Lakshmi has three, from two labs that print test names differently, so her
 * tests show over time. The values are made up and tell no story.
 * The images are bundled (public/sample/); each reading matches its image,
 * with high/low as the code works it out from the printed ranges.
 */
export function samplePapers(now: number): Paper[] {
  const at = now - 2 * 24 * 60 * 60 * 1000;
  return [
    {
      id: SAMPLE_PAPER_ID,
      personId: SAMPLE_ELDER_ID,
      addedAt: at,
      pages: 1,
      pageReadings: [
        {
          kind: "lab",
          dateText: "18/10/2026",
          date: "2026-10-18",
          facility: "Sample Diagnostics Lab, Jaipur",
          doctor: "Dr. S. Mehta",
          patientName: "Mr. Ramesh Sharma",
          tests: [
            { name: "HbA1c", value: "7.8", unit: "%", range: "4.0 - 5.6", flag: "high", outside: "high", unclear: false },
            { name: "Glucose, Fasting", value: "142", unit: "mg/dL", range: "70 - 100", flag: "high", outside: "high", unclear: false },
            { name: "Creatinine, Serum", value: "1.1", unit: "mg/dL", range: "0.7 - 1.3", flag: null, outside: null, unclear: false },
            { name: "Cholesterol, Total", value: "186", unit: "mg/dL", range: "< 200", flag: null, outside: null, unclear: false },
            { name: "Potassium", value: "4.6", unit: "mmol/L", range: "3.5 - 5.1", flag: null, outside: null, unclear: false },
          ],
          diagnoses: ["Type 2 diabetes mellitus, not well controlled"],
          medicines: [],
          procedures: [],
        },
      ],
      status: "confirmed",
      failures: 0,
      error: null,
      kind: "lab",
      date: "2026-10-18",
      nameConfirmed: true,
      confirmedAt: at,
      sample: true,
      imageUrl: "/sample/lab-report.svg",
    },
    {
      id: SAMPLE_OWNER_PAPER_ID,
      personId: SAMPLE_OWNER_ID,
      addedAt: at - 60_000,
      pages: 1,
      pageReadings: [
        {
          kind: "lab",
          dateText: "02/09/2026",
          date: "2026-09-02",
          facility: "Sample Diagnostics Lab, Jaipur",
          doctor: "Dr. A. K. Verma",
          patientName: "Mrs. Lakshmi Sharma",
          tests: [
            { name: "HbA1c", value: "7.1", unit: "%", range: "4.0 - 5.6", flag: "high", outside: "high", unclear: false },
            { name: "Glucose, Fasting", value: "131", unit: "mg/dL", range: "70 - 100", flag: "high", outside: "high", unclear: false },
            { name: "Haemoglobin", value: "11.4", unit: "g/dL", range: "12.0 - 15.5", flag: "low", outside: "low", unclear: false },
            { name: "LDL Cholesterol", value: "128", unit: "mg/dL", range: "< 100", flag: "high", outside: "high", unclear: false },
            { name: "TSH", value: "2.8", unit: "µIU/mL", range: "0.4 - 4.5", flag: null, outside: null, unclear: false },
          ],
          diagnoses: ["Type 2 diabetes mellitus", "Mild anaemia"],
          medicines: [],
          procedures: [],
        },
      ],
      status: "confirmed",
      failures: 0,
      error: null,
      kind: "lab",
      date: "2026-09-02",
      nameConfirmed: true,
      confirmedAt: at,
      sample: true,
      imageUrl: "/sample/lab-report-lakshmi.svg",
    },
    {
      id: SAMPLE_OWNER_JUN_PAPER_ID,
      personId: SAMPLE_OWNER_ID,
      addedAt: at - 120_000,
      pages: 1,
      pageReadings: [
        {
          kind: "lab",
          dateText: "20/06/2026",
          date: "2026-06-20",
          facility: "Sample Diagnostics Lab, Jaipur",
          doctor: "Dr. A. K. Verma",
          patientName: "Mrs. Lakshmi Sharma",
          tests: [
            { name: "HbA1c", value: "7.3", unit: "%", range: "4.0 - 5.6", flag: "high", outside: "high", unclear: false },
            { name: "Glucose, Fasting", value: "138", unit: "mg/dL", range: "70 - 100", flag: "high", outside: "high", unclear: false },
            { name: "Haemoglobin", value: "11.8", unit: "g/dL", range: "12.0 - 15.5", flag: "low", outside: "low", unclear: false },
            { name: "LDL Cholesterol", value: "121", unit: "mg/dL", range: "< 100", flag: "high", outside: "high", unclear: false },
            { name: "TSH", value: "3.1", unit: "µIU/mL", range: "0.4 - 4.5", flag: null, outside: null, unclear: false },
          ],
          diagnoses: ["Type 2 diabetes mellitus"],
          medicines: [],
          procedures: [],
        },
      ],
      status: "confirmed",
      failures: 0,
      error: null,
      kind: "lab",
      date: "2026-06-20",
      nameConfirmed: true,
      confirmedAt: at,
      sample: true,
      imageUrl: "/sample/lab-report-lakshmi-jun.svg",
    },
    {
      id: SAMPLE_OWNER_MAR_PAPER_ID,
      personId: SAMPLE_OWNER_ID,
      addedAt: at - 180_000,
      pages: 1,
      pageReadings: [
        {
          kind: "lab",
          dateText: "14-03-2026",
          date: "2026-03-14",
          facility: "City Care Pathology, Jaipur",
          doctor: "Dr. A. K. Verma",
          patientName: "Smt. Lakshmi Sharma",
          tests: [
            { name: "Glycosylated Haemoglobin", value: "6.8", unit: "%", range: "4.0-5.6", flag: "high", outside: "high", unclear: false },
            { name: "Fasting Blood Sugar", value: "124", unit: "mg/dl", range: "70-110", flag: "high", outside: "high", unclear: false },
            { name: "Hb", value: "11.9", unit: "gm/dl", range: "12.0-15.0", flag: "low", outside: "low", unclear: false },
            { name: "S. Creatinine", value: "0.9", unit: "mg/dl", range: "0.6-1.2", flag: null, outside: null, unclear: false },
            { name: "TSH", value: "3.4", unit: "µIU/ml", range: "0.35-5.50", flag: null, outside: null, unclear: false },
          ],
          diagnoses: [],
          medicines: [],
          procedures: [],
        },
      ],
      status: "confirmed",
      failures: 0,
      error: null,
      kind: "lab",
      date: "2026-03-14",
      nameConfirmed: true,
      confirmedAt: at,
      sample: true,
      imageUrl: "/sample/lab-report-lakshmi-mar.svg",
    },
  ];
}
