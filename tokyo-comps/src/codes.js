// TSE securities codes. Four characters: digits, or since 2024 an
// alphanumeric form such as 509A. Shared by the UI's deep links.
export const TSE_CODE = /^[0-9][0-9A-Z]{3}$/;

/** "#509a " -> "509A"; anything that isn't a TSE code -> null. */
export function parseCode(raw) {
  const code = String(raw ?? "").trim().replace(/^#/, "").toUpperCase();
  return TSE_CODE.test(code) ? code : null;
}
