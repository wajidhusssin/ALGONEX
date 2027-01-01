export type SourceEvidenceLine = {
  text: string;
  locator: string;
  sourceLine: number;
};

export type SourceEvidenceParseResult = {
  lines: SourceEvidenceLine[];
  truncated: boolean;
};

const MAX_EVIDENCE_LINES = 500;
const LOCATOR = /(?:\b\d{1,2}:\d{2}(?::\d{2})?\b|\bpage\s+\d+\b|\bchapter\s+[\w.-]+\b|\bsection\s+[\w.-]+\b|\bparagraph\s+\d+\b)/i;
const LOCATOR_ONLY = /^(?:(?:page\s+\d+)|(?:chapter\s+[\w.-]+)|(?:section\s+[\w.-]+)|(?:paragraph\s+\d+)|(?:\d{1,2}:\d{2}(?::\d{2})?))\s*[:.-]?$/i;

export function buildSourceEvidenceLines(source: string): SourceEvidenceParseResult {
  const result: SourceEvidenceLine[] = [];
  let activeLocator = '';
  let truncated = false;
  const physicalLines = source.split(/\r?\n/);

  for (let index = 0; index < physicalLines.length; index += 1) {
    const trimmed = physicalLines[index].trim();
    if (!trimmed) continue;

    const explicit = trimmed.match(LOCATOR)?.[0];
    if (explicit) activeLocator = explicit;
    if (LOCATOR_ONLY.test(trimmed)) continue;

    const locator = explicit || activeLocator || 'line ' + (index + 1);
    const parts = trimmed.length <= 1200
      ? [trimmed]
      : trimmed.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map(part => part.trim()).filter(Boolean);

    for (const text of parts) {
      if (result.length >= MAX_EVIDENCE_LINES) {
        truncated = true;
        break;
      }
      result.push({ text, locator, sourceLine: index + 1 });
    }
    if (truncated) break;
  }

  return { lines: result, truncated };
}
