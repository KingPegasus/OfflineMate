export type Segment = {
  text: string;
  bold: boolean;
};

/**
 * Splits text at `**bold**`. The bold part can't start with "*". Otherwise a long run of "*" becomes a
 * bold "*" for every five characters. A looping reply made hundreds of nested texts that way, which froze
 * Chat, including Stop (found testing 0.15.0).
 */
export function parseBoldSegments(input: string): Segment[] {
  if (!input) return [{ text: "", bold: false }];

  const segments: Segment[] = [];
  const pattern = /\*\*(?!\*)(.+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: input.slice(lastIndex, match.index), bold: false });
    }
    segments.push({ text: match[1], bold: true });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    segments.push({ text: input.slice(lastIndex), bold: false });
  }

  return segments.length > 0 ? segments : [{ text: input, bold: false }];
}
