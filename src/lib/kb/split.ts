/**
 * Splits the Knowledge Base the way it is organised, not every N characters:
 *  - one heading makes one chunk, because each answer sits under one heading
 *  - a table row is never cut, and keeps its column names, so a fee stays next to its plan
 *  - the curriculum table is split by week
 *  - at most MAX_TOKENS per chunk, cut only between bullets, rows or paragraphs
 *  - every chunk starts with its heading path, so it makes sense alone and needs no overlap
 */
export type Chunk = { id: string; position: number; path: string; body: string };

export const MAX_TOKENS = 300;
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

type Section = { path: string[]; blocks: string[]; oneChunkPerBlock: boolean };

const clean = (s: string) =>
  s
    .replace(/\\([^\w\s])/g, "$1") // markdown escapes such as \+ and \|
    .replace(/\*\*|\*(?=\S)|(?<=\S)\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

const splitRow = (line: string) =>
  line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(clean);

/** Turns table lines into one self-contained sentence per row. */
function tableToBlocks(lines: string[], heading: string): string[] {
  const [head, align, ...rows] = lines;
  const header = splitRow(head);
  const isFactBox = header.length === 1 || /^\|\s*:-+:/.test(align.trim());
  if (isFactBox) return [header, ...rows.map(splitRow)].map((r) => r.filter(Boolean).join(". "));

  // The contact table has no header: its first row is already data.
  if (heading === "Contact") return [header, ...rows.map(splitRow)].map((r) => `${r[0]}: ${r[1]}`);

  const named = header.some((h, i) => i > 0 && h);
  return rows.map((line) => {
    const cells = splitRow(line);
    if (!named) return cells.filter(Boolean).join(": ");
    if (!header[0]) {
      // Comparison table: the row name is the feature, each column is a plan.
      return `${cells[0]}: ${header.slice(1).map((h, i) => `${h}: ${cells[i + 1]}`).join("; ")}`;
    }
    return cells.map((c, i) => (c ? `${header[i]}: ${c}` : "")).filter(Boolean).join(". ");
  });
}

function parseSections(markdown: string): Section[] {
  const sections: Section[] = [];
  const path: string[] = [];
  let current: Section | null = null;
  const lines = markdown.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      path.length = level - 1;
      path[level - 1] = clean(heading[2]);
      current = { path: path.filter(Boolean), blocks: [], oneChunkPerBlock: /week by week/i.test(heading[2]) };
      sections.push(current);
      continue;
    }
    if (!current || !line.trim()) continue; // text before the first heading is the cover page

    if (line.startsWith("|")) {
      const table = [line];
      while (lines[i + 1]?.startsWith("|")) table.push(lines[++i]);
      current.blocks.push(...tableToBlocks(table, current.path.at(-1)!));
    } else if (/^\s*[*-]\s/.test(line)) {
      current.blocks.push(`- ${clean(line.replace(/^\s*[*-]\s+/, ""))}`);
    } else {
      // "**Name**   Role, Company" keeps a comma, so the name and role can still be told apart.
      const text = clean(line.replace(/^\*\*([^*]+)\*\*\s{2,}(?=\S)/, "$1, "));
      // A quote belongs to the person named on the line above it.
      if (/^[“"]/.test(text) && current.blocks.length) current.blocks[current.blocks.length - 1] += ` said: ${text}`;
      else current.blocks.push(text);
    }
  }
  return sections;
}

export function splitKnowledgeBase(markdown: string): Chunk[] {
  const chunks: Chunk[] = [];
  const push = (path: string, blocks: string[]) => {
    const position = chunks.length + 1;
    chunks.push({ id: `c${position}`, position, path, body: blocks.join("\n") });
  };

  for (const section of parseSections(markdown)) {
    const path = section.path.join(" > ");
    const room = MAX_TOKENS - estimateTokens(path);
    let open: string[] = [];
    for (const block of section.blocks) {
      const isRow = section.oneChunkPerBlock && /^Week: /.test(block);
      const tooBig = open.length > 0 && estimateTokens([...open, block].join("\n")) > room;
      if (open.length && (isRow || tooBig)) {
        push(path, open);
        open = [];
      }
      open.push(block);
      if (isRow) {
        push(path, open);
        open = [];
      }
    }
    if (open.length) push(path, open);
  }
  return chunks;
}

/** What the model reads and what gets embedded. */
export const chunkText = (c: Pick<Chunk, "path" | "body">) => `${c.path}\n${c.body}`;
