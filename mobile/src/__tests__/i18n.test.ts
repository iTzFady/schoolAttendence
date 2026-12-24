import { ar } from "../i18n/ar";
import { en } from "../i18n/en";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[path] = value;
    else Object.assign(out, flatten(value, path));
  }
  return out;
}

describe("i18n dictionaries", () => {
  const arFlat = flatten(ar as unknown as Tree);
  const enFlat = flatten(en as unknown as Tree);

  it("has identical key sets in Arabic and English", () => {
    expect(Object.keys(enFlat).sort()).toEqual(Object.keys(arFlat).sort());
  });

  it("has no empty strings", () => {
    for (const [key, value] of [
      ...Object.entries(arFlat),
      ...Object.entries(enFlat),
    ]) {
      expect(value.trim().length).toBeGreaterThan(0);
      expect(key).not.toContain("undefined");
    }
  });

  it("keeps Arabic strings actually Arabic (except the app name/English language label)", () => {
    const allowLatin = new Set([
      "common.appName",
      "common.appNameSecondary",
      "more.english",
      "auth.emailPlaceholder",
      "child.whatsapp",
      "radar.distance",
    ]);
    for (const [key, value] of Object.entries(arFlat)) {
      if (allowLatin.has(key)) continue;
      expect(/[\u0600-\u06FF]/.test(value)).toBe(true);
    }
  });

  it("keeps interpolation placeholders in sync between the two languages", () => {
    const placeholders = (s: string): string[] =>
      (s.match(/\{\{\s*\w+\s*\}\}/g) ?? []).sort();
    for (const key of Object.keys(arFlat)) {
      expect({ key, vars: placeholders(enFlat[key] ?? "") }).toEqual({
        key,
        vars: placeholders(arFlat[key]),
      });
    }
  });
});
