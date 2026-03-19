const TELEGRAM_MAX_LENGTH = 4096;
const SOFT_SPLIT_FLOOR = 0.3;

export interface TelegramFormattedChunk {
  formatted: string;
  fallback: string;
}

function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function findSplitPoint(text: string, maxLength: number): number {
  if (text.length <= maxLength) {
    return text.length;
  }

  let splitAt = text.lastIndexOf("\n", maxLength);
  if (splitAt < maxLength * SOFT_SPLIT_FLOOR) {
    splitAt = text.lastIndexOf(" ", maxLength);
  }
  if (splitAt < maxLength * SOFT_SPLIT_FLOOR) {
    splitAt = maxLength;
  }

  return splitAt;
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

function convertTableHtml(table: string): string {
  const parsed = parseTable(table);
  if (parsed.length === 0) {
    return "";
  }

  const dataRows = parsed.length > 1 ? parsed.slice(1) : parsed;
  return dataRows
    .map((columns) => {
      if (columns.length === 0) {
        return "";
      }

      const [first, ...rest] = columns;
      const renderedRest = rest.map((column) => escapeHtml(column)).join(" - ");
      return renderedRest.length > 0
        ? `<b>${escapeHtml(first)}</b> - ${renderedRest}`
        : `<b>${escapeHtml(first)}</b>`;
    })
    .join("\n");
}

function convertTableText(table: string): string {
  const parsed = parseTable(table);
  if (parsed.length === 0) {
    return "";
  }

  const dataRows = parsed.length > 1 ? parsed.slice(1) : parsed;
  return dataRows
    .map((columns) => columns.filter(Boolean).join(" - "))
    .filter(Boolean)
    .join("\n");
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
        stashToken(`${escapeHtml(label)} - ${escapeHtml(url)}`)
      ),
    (input, stashToken) =>
      input.replace(/^#{1,6}\s+(.+)$/gm, (_match, title) => stashToken(`<b>${escapeHtml(title.trim())}</b>`)),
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
  out = escapeHtml(out);
  out = out.replace(/\x00STASH(\d+)\x00/g, (_match, index) => stash[Number(index)]);
  out = out.replace(/\n{3,}/g, "\n\n");

  return out.trim();
}

export function toTelegramText(text: string): string {
  let out = normalizeLineBreaks(text);

  out = out.replace(/```([a-z0-9_+-]*)\n?([\s\S]*?)```/gi, (_match, language, code) => {
    const safeLanguage = sanitizeCodeLanguage(language);
    const prefix = safeLanguage ? `${safeLanguage}:\n` : "";
    return `${prefix}${code.trim()}`;
  });
  out = out.replace(/`([^`\n]+)`/g, "$1");
  out = out.replace(/(?:^\|.+\|[ \t]*$\n?)+/gm, (table) => convertTableText(table));
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s]+)\)/g, "$1 - $2");
  out = out.replace(/^#{1,6}\s+(.+)$/gm, "$1");
  out = out.replace(/^>\s?/gm, "");
  out = out.replace(/^[-*_]{3,}\s*$/gm, "");
  out = out.replace(/\*\*([^\n]+?)\*\*/g, "$1");
  out = out.replace(/__([^\n]+?)__/g, "$1");
  out = out.replace(/~~([^\n]+?)~~/g, "$1");
  out = replaceSafeAsteriskItalics(out, (inner) => inner);
  out = replaceSafeUnderscoreItalics(out, (inner) => inner);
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
