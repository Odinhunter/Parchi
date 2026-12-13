/**
 * How tests are grouped on screen, so related tests sit together. Kept apart
 * from the matcher so screens can use it without loading the test catalog.
 */

/** Family-friendly groups, in the order they are shown: related tests sit together. */
export const GROUPS = ["sugar", "kidney", "lipids", "liver", "thyroid", "blood", "vitamins", "hormones", "heart", "urine", "other", "unmatched"] as const;
export type Group = (typeof GROUPS)[number];

const GROUP_OF: Record<string, Group> = {
  "Blood Sugar / Diabetes": "sugar",
  "Metabolic / Diabetes (Advanced)": "sugar",
  "Kidney Function": "kidney",
  Electrolytes: "kidney",
  "Lipid Panel": "lipids",
  "Liver Function": "liver",
  "Liver (Advanced)": "liver",
  Thyroid: "thyroid",
  "Complete Blood Count": "blood",
  "WBC Differential": "blood",
  "Hemoglobin Studies": "blood",
  "Iron Studies": "blood",
  Coagulation: "blood",
  Vitamins: "vitamins",
  "Minerals / Bone": "vitamins",
  Hormones: "hormones",
  "Cardiac Markers": "heart",
  "Urinalysis Markers": "urine",
};

export function groupOf(category: string | null): Group {
  if (category === null) return "unmatched";
  return GROUP_OF[category] ?? "other";
}
