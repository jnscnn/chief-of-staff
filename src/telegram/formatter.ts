const TELEGRAM_MAX_LENGTH = 4096;
const SOFT_SPLIT_FLOOR = 0.3;

type SplitPattern = {
  pattern: RegExp;
  splitAt: "start" | "end";
};

const PREFERRED_SPLIT_PATTERNS: SplitPattern[] = [
  { pattern: /\n{2,}(?=\S)/g, splitAt: "start" },
  { pattern: /\n(?=#{1,6}\s)/g, splitAt: "start" },
  { pattern: /\n(?=(?:[ \t]*[-*•]\s|[ \t]*\d+[.)]\s))/g, splitAt: "start" },
  { pattern: /[.!?]["')\]]?\s+/g, splitAt: "end" },
];

export interface TelegramFormattedChunk {
  formatted: string;
  fallback: string;
}

function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function normalizeListBullets(text: string): string {
  return text.replace(/^([ \t]*)[-*]\s+/gm, "$1• ");
}

function findLastPatternSplit(text: string, maxLength: number, pattern: SplitPattern): number {
  const sample = text.slice(0, maxLength);
  let last = -1;

  for (const match of sample.matchAll(pattern.pattern)) {
    const index = match.index ?? -1;
    if (index < 0) {
      continue;
    }

    last = pattern.splitAt === "end"
      ? index + match[0].length
      : index;
  }

  return last;
}

function adjustSplitPointForCodeFence(text: string, splitAt: number, maxLength: number): number {
  if (splitAt <= 0 || splitAt >= text.length) {
    return splitAt;
  }

  const beforeSplit = text.slice(0, splitAt);
  const fenceCount = beforeSplit.match(/```/g)?.length ?? 0;
  if (fenceCount % 2 === 0) {
    return splitAt;
  }

  const fenceStart = beforeSplit.lastIndexOf("```");
  const minimumUsefulSplit = Math.max(1, Math.floor(maxLength * SOFT_SPLIT_FLOOR));
  return fenceStart >= minimumUsefulSplit ? fenceStart : splitAt;
}

function findSplitPoint(text: string, maxLength: number): number {
  if (text.length <= maxLength) {
    return text.length;
  }

  const minimumUsefulSplit = Math.max(1, Math.floor(maxLength * SOFT_SPLIT_FLOOR));
  for (const pattern of PREFERRED_SPLIT_PATTERNS) {
    const candidate = findLastPatternSplit(text, maxLength, pattern);
    if (candidate >= minimumUsefulSplit) {
      return adjustSplitPointForCodeFence(text, candidate, maxLength);
    }
  }

  let splitAt = text.lastIndexOf("\n", maxLength);
  if (splitAt < maxLength * SOFT_SPLIT_FLOOR) {
    splitAt = text.lastIndexOf(" ", maxLength);
  }
  if (splitAt < maxLength * SOFT_SPLIT_FLOOR) {
    splitAt = maxLength;
  }

  return adjustSplitPointForCodeFence(text, splitAt, maxLength);
}

export function chunkMessage(text: string): string[] {
  if (text.length <= TELEGRAM_MAX_LENGTH) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    const splitAt = findSplitPoint(remaining, TELEGRAM_MAX_LENGTH);
    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).trimStart();
  }

  return chunks;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function splitTrailingUrlPunctuation(url: string): {
  cleanUrl: string;
  trailing: string;
} {
  let cleanUrl = url;
  let trailing = "";

  while (cleanUrl.length > 0) {
    const last = cleanUrl.at(-1);
    if (!last) {
      break;
    }

    if (/[.,!?;:]/.test(last)) {
      trailing = `${last}${trailing}`;
      cleanUrl = cleanUrl.slice(0, -1);
      continue;
    }
    if (last === ")" && (cleanUrl.match(/\)/g)?.length ?? 0) > (cleanUrl.match(/\(/g)?.length ?? 0)) {
      trailing = `${last}${trailing}`;
      cleanUrl = cleanUrl.slice(0, -1);
      continue;
    }
    break;
  }

  return { cleanUrl, trailing };
}

function buildDisplayLinkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.host.replace(/^www\./i, "");
    const pathSegments = parsed.pathname.split("/").filter(Boolean);
    if (pathSegments.length === 0) {
      return host;
    }

    const shownPath = pathSegments.slice(0, 2).join("/");
    const suffix = pathSegments.length > 2 ? "/..." : "";
    return `${host}/${shownPath}${suffix}`;
  } catch {
    return "link";
  }
}

function renderTelegramLink(url: string, label?: string): string {
  const safeLabel = (label?.trim() || buildDisplayLinkLabel(url)).replace(/\s+/g, " ");
  return `<a href="${escapeHtml(url)}">${escapeHtml(safeLabel)}</a>`;
}

function parseTable(table: string): string[][] {
  const rows = table
    .trim()
    .split("\n")
    .filter((row) => !/^\|[-| :]+\|$/.test(row.trim()));

  return rows.map((row) =>
    row
      .split("|")
      .map((cell) => cell.trim())
      .filter(Boolean)
  );
}

function getTableHeaders(parsed: string[][]): string[] | undefined {
  if (parsed.length <= 1) {
    return undefined;
  }

  const [headerRow, firstDataRow] = parsed;
  if (headerRow.length <= 1 || headerRow.length !== firstDataRow.length) {
    return undefined;
  }

  return headerRow;
}

function convertTableHtml(table: string): string {
  const parsed = parseTable(table);
  if (parsed.length === 0) {
    return "";
  }

  const headers = getTableHeaders(parsed);
  const dataRows = headers ? parsed.slice(1) : parsed;
  const useBlockLayout = Boolean(headers) && dataRows.some((row) => row.length > 2);

  return dataRows
    .map((columns) => {
      if (columns.length === 0) {
        return "";
      }

      const [first, ...rest] = columns;
      if (columns.length === 2) {
        const second = rest[0]?.trim();
        return second
          ? `<b>${escapeHtml(first)}</b>: ${escapeHtml(second)}`
          : `<b>${escapeHtml(first)}</b>`;
      }

      if (headers && columns.length > 2) {
        const renderedDetails = rest
          .map((column, index) => {
            const trimmed = column.trim();
            if (trimmed.length === 0) {
              return "";
            }

            const label = headers[index + 1]?.trim();
            return label
              ? `• <b>${escapeHtml(label)}:</b> ${escapeHtml(trimmed)}`
              : `• ${escapeHtml(trimmed)}`;
          })
          .filter(Boolean)
          .join("\n");

        return renderedDetails.length > 0
          ? `<b>${escapeHtml(first)}</b>\n${renderedDetails}`
          : `<b>${escapeHtml(first)}</b>`;
      }

      const renderedRest = rest
        .map((column) => column.trim())
        .filter(Boolean)
        .map((column) => escapeHtml(column))
        .join(" • ");

      return renderedRest.length > 0
        ? `<b>${escapeHtml(first)}</b> • ${renderedRest}`
        : `<b>${escapeHtml(first)}</b>`;
    })
    .filter(Boolean)
    .join(useBlockLayout ? "\n\n" : "\n");
}

function convertTableText(table: string): string {
  const parsed = parseTable(table);
  if (parsed.length === 0) {
    return "";
  }

  const headers = getTableHeaders(parsed);
  const dataRows = headers ? parsed.slice(1) : parsed;
  const useBlockLayout = Boolean(headers) && dataRows.some((row) => row.length > 2);

  return dataRows
    .map((columns) => {
      if (columns.length === 0) {
        return "";
      }

      const [first, ...rest] = columns;
      if (columns.length === 2) {
        const second = rest[0]?.trim();
        return second ? `${first}: ${second}` : first;
      }

      if (headers && columns.length > 2) {
        const renderedDetails = rest
          .map((column, index) => {
            const trimmed = column.trim();
            if (trimmed.length === 0) {
              return "";
            }

            const label = headers[index + 1]?.trim();
            return label ? `• ${label}: ${trimmed}` : `• ${trimmed}`;
          })
          .filter(Boolean)
          .join("\n");

        return renderedDetails.length > 0
          ? `${first}\n${renderedDetails}`
          : first;
      }

      const renderedRest = rest
        .map((column) => column.trim())
        .filter(Boolean)
        .join(" • ");

      return renderedRest.length > 0 ? `${first} • ${renderedRest}` : first;
    })
    .filter(Boolean)
    .join(useBlockLayout ? "\n\n" : "\n");
}

function sanitizeCodeLanguage(language: string): string | null {
  const cleaned = language.trim().toLowerCase().replace(/[^a-z0-9_+-]/g, "");
  return cleaned.length > 0 ? cleaned : null;
}

function replaceSafeAsteriskItalics(
  text: string,
  replacer: (inner: string) => string,
): string {
  return text.replace(
    /(^|[^A-Za-z0-9*])\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*(?=($|[^A-Za-z0-9*]))/gm,
    (_match, prefix: string, inner: string) => `${prefix}${replacer(inner)}`
  );
}

function replaceSafeUnderscoreItalics(
  text: string,
  replacer: (inner: string) => string,
): string {
  return text.replace(
    /(^|[^A-Za-z0-9_])_([^\s_\n](?:[^_\n]*?[^\s_\n])?)_(?=($|[^A-Za-z0-9_]))/gm,
    (_match, prefix: string, inner: string) => `${prefix}${replacer(inner)}`
  );
}

function stashFormattedSegments(
  text: string,
  replacers: Array<(input: string, stashToken: (value: string) => string) => string>,
): { text: string; stash: string[] } {
  const stash: string[] = [];
  const stashToken = (value: string): string => {
    stash.push(value);
    return `\x00STASH${stash.length - 1}\x00`;
  };

  let out = text;
  for (const replacer of replacers) {
    out = replacer(out, stashToken);
  }

  return { text: out, stash };
}

export function formatTelegramItalic(text: string): string {
  return `<i>${escapeHtml(text)}</i>`;
}

export function toTelegramHtml(text: string): string {
  const normalized = normalizeLineBreaks(text);
  const { text: tokenized, stash } = stashFormattedSegments(normalized, [
    (input, stashToken) =>
      input.replace(/```([a-z0-9_+-]*)\n?([\s\S]*?)```/gi, (_match, language, code) => {
        const safeLanguage = sanitizeCodeLanguage(language);
        const escapedCode = escapeHtml(code.trim());
        return stashToken(
          safeLanguage
            ? `<pre><code class="language-${safeLanguage}">${escapedCode}</code></pre>`
            : `<pre>${escapedCode}</pre>`
        );
      }),
    (input, stashToken) =>
      input.replace(/`([^`\n]+)`/g, (_match, code) => stashToken(`<code>${escapeHtml(code)}</code>`)),
    (input, stashToken) =>
      input.replace(/(?:^\|.+\|[ \t]*$\n?)+/gm, (table) => stashToken(convertTableHtml(table))),
    (input, stashToken) =>
      input.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s]+)\)/g, (_match, label, url) =>
        stashToken(renderTelegramLink(url, label))
      ),
    (input, stashToken) =>
      input.replace(/\bhttps?:\/\/[^\s<]+/g, (match) => {
        const { cleanUrl, trailing } = splitTrailingUrlPunctuation(match);
        if (!cleanUrl) {
          return match;
        }
        return `${stashToken(renderTelegramLink(cleanUrl))}${trailing}`;
      }),
    (input, stashToken) =>
      input.replace(/^#{1,6}\s+(.+)$/gm, (_match, title) => stashToken(`<b>${escapeHtml(title.trim())}</b>\n`)),
    (input, stashToken) =>
      input.replace(/^>\s?(.*)$/gm, (_match, line) => stashToken(`<blockquote>${escapeHtml(line.trim())}</blockquote>`)),
    (input, stashToken) =>
      input.replace(/\*\*([^\n]+?)\*\*/g, (_match, inner) => stashToken(`<b>${escapeHtml(inner)}</b>`)),
    (input, stashToken) =>
      input.replace(/__([^\n]+?)__/g, (_match, inner) => stashToken(`<u>${escapeHtml(inner)}</u>`)),
    (input, stashToken) =>
      input.replace(/~~([^\n]+?)~~/g, (_match, inner) => stashToken(`<s>${escapeHtml(inner)}</s>`)),
    (input, stashToken) =>
      replaceSafeAsteriskItalics(input, (inner) => stashToken(`<i>${escapeHtml(inner)}</i>`)),
    (input, stashToken) =>
      replaceSafeUnderscoreItalics(input, (inner) => stashToken(`<i>${escapeHtml(inner)}</i>`)),
  ]);

  let out = tokenized.replace(/^[-*_]{3,}\s*$/gm, "");
  out = normalizeListBullets(out);
  out = escapeHtml(out);
  out = out.replace(/\x00STASH(\d+)\x00/g, (_match, index) => stash[Number(index)]);
  out = out.replace(/\n{3,}/g, "\n\n");

  return out.trim();
}

export function toTelegramText(text: string): string {
  const normalized = normalizeLineBreaks(text);
  const { text: tokenized, stash } = stashFormattedSegments(normalized, [
    (input, stashToken) =>
      input.replace(/```([a-z0-9_+-]*)\n?([\s\S]*?)```/gi, (_match, language, code) => {
        const safeLanguage = sanitizeCodeLanguage(language);
        const prefix = safeLanguage ? `${safeLanguage}:\n` : "";
        return stashToken(`${prefix}${code.trim()}`);
      }),
  ]);

  let out = tokenized;

  out = out.replace(/`([^`\n]+)`/g, "$1");
  out = out.replace(/(?:^\|.+\|[ \t]*$\n?)+/gm, (table) => convertTableText(table));
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s]+)\)/g, "$1");
  out = out.replace(/\bhttps?:\/\/[^\s<]+/g, (match) => {
    const { cleanUrl, trailing } = splitTrailingUrlPunctuation(match);
    if (!cleanUrl) {
      return match;
    }
    return `${buildDisplayLinkLabel(cleanUrl)}${trailing}`;
  });
  out = out.replace(/^#{1,6}\s+(.+)$/gm, "$1\n");
  out = out.replace(/^>\s?/gm, "");
  out = out.replace(/^[-*_]{3,}\s*$/gm, "");
  out = out.replace(/\*\*([^\n]+?)\*\*/g, "$1");
  out = out.replace(/__([^\n]+?)__/g, "$1");
  out = out.replace(/~~([^\n]+?)~~/g, "$1");
  out = replaceSafeAsteriskItalics(out, (inner) => inner);
  out = replaceSafeUnderscoreItalics(out, (inner) => inner);
  out = normalizeListBullets(out);
  out = out.replace(/\x00STASH(\d+)\x00/g, (_match, index) => stash[Number(index)]);
  out = out.replace(/\n{3,}/g, "\n\n");

  return out.trim();
}

function findMaxRenderablePrefix(
  text: string,
  render: (value: string) => string,
  maxLength: number,
): number {
  let low = 1;
  let high = text.length;
  let best = 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = text.slice(0, mid).trimEnd();
    const rendered = render(candidate.length > 0 ? candidate : text.slice(0, mid));
    if (rendered.length <= maxLength) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

function chunkByRenderedLength(
  text: string,
  render: (value: string) => string,
  maxLength: number,
): string[] {
  if (text.length === 0) {
    return [text];
  }

  if (render(text).length <= maxLength) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (render(remaining).length <= maxLength) {
      chunks.push(remaining);
      break;
    }

    const maxRenderablePrefix = findMaxRenderablePrefix(remaining, render, maxLength);
    const splitAt = maxRenderablePrefix >= remaining.length
      ? remaining.length
      : findSplitPoint(remaining, maxRenderablePrefix);
    const rawChunk = remaining.slice(0, splitAt).trimEnd();
    const chunk = rawChunk.length > 0 ? rawChunk : remaining.slice(0, Math.max(1, maxRenderablePrefix));
    chunks.push(chunk);
    remaining = remaining.slice(chunk.length).trimStart();
  }

  return chunks;
}

const COMPACT_CARD_SOFT_CAP = 1200;

export function formatCompactCard(title: string, bullets: string[], footer?: string): string {
  const lines: string[] = [`**${title}**`];
  let length = lines[0].length;
  for (const bullet of bullets) {
    const line = `• ${bullet}`;
    if (length + line.length + 1 > COMPACT_CARD_SOFT_CAP) {
      break;
    }
    lines.push(line);
    length += line.length + 1;
  }
  if (footer) {
    lines.push("", footer);
  }
  return lines.join("\n");
}

export function formatTelegramMessage(text: string, footer?: string): TelegramFormattedChunk[] {
  const rawChunks = chunkByRenderedLength(text, toTelegramHtml, TELEGRAM_MAX_LENGTH);
  const chunks = rawChunks.map((rawChunk) => ({
    formatted: toTelegramHtml(rawChunk),
    fallback: toTelegramText(rawChunk),
  }));

  if (!footer) {
    return chunks;
  }

  const footerFormatted = `\n\n${formatTelegramItalic(footer)}`;
  const footerFallback = `\n\n${footer}`;
  const lastChunk = chunks.at(-1);

  if (!lastChunk) {
    return [{
      formatted: formatTelegramItalic(footer),
      fallback: footer,
    }];
  }

  if (
    lastChunk.formatted.length + footerFormatted.length <= TELEGRAM_MAX_LENGTH &&
    lastChunk.fallback.length + footerFallback.length <= TELEGRAM_MAX_LENGTH
  ) {
    lastChunk.formatted += footerFormatted;
    lastChunk.fallback += footerFallback;
    return chunks;
  }

  chunks.push({
    formatted: formatTelegramItalic(footer),
    fallback: footer,
  });
  return chunks;
}
