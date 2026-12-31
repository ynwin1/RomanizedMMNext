/** Keep metadata concise without cutting a Unicode grapheme in half. */
export function metadataText(value: string, maxLength = 160): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  let result = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    if (result.length + segment.length > maxLength - 1) break;
    result += segment;
  }
  const lastSpace = result.lastIndexOf(" ");
  if (lastSpace >= result.length * 0.8) result = result.slice(0, lastSpace);
  return result.trimEnd() + "…";
}
