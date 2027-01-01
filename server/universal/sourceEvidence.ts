export type SourceEvidenceLine = {
  text: string;
  locator: string;
  sourceLine: number;
};

const LOCATOR = /(?:\b\d{1,2}:\d{2}(?::\d{2})?\b|\bpage\s+\d+\b|\bchapter\s+[\w.-]+\b|\bsection\s+[\w.-]+\b)/i;
const LOCATOR_ONLY = /^(?:(?:page\s+\d+)|(?:chapter\s+[\w.-]+)|(?:section\s+[\w.-]+)|(?:\d{1,2}:\d{2}(?::\d{2})?))\s*[:.-]?$/i;

export function buildSourceEvidenceLines(source: string): SourceEvidenceLine[] {
  const result: SourceEvidenceLine[] = [];
  let activeLocator = '';
  const physicalLines = source.split(/\r?\n/);

  physicalLines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    const explicit = trimmed.match(LOCATOR)?.[0];
    if (explicit) activeLocator = explicit;
    if (LOCATOR_ONLY.test(trimmed)) return;

    const locator = explicit || activeLocator || 'line ' + (index + 1);
    const parts = trimmed.length <= 1200
      ? [trimmed]
      : trimmed.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map(part => part.trim()).filter(Boolean);

    for (const text of parts) {
      result.push({ text, locator, sourceLine: index + 1 });
      if (result.length >= 500) return;
    }
  });

  return result;
}
