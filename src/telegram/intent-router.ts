import { getContacts } from "../store/work-context.js";

export interface RoutedIntent {
  intent: string;
  entities: Record<string, string>;
  confidence: number;
  fastPath: boolean;
}

interface ContactMatch {
  id: number;
  name: string;
  confidence: number;
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a.length === 0) {
    return b.length;
  }
  if (b.length === 0) {
    return a.length;
  }

  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  const current = new Array<number>(b.length + 1);

  for (let i = 0; i < a.length; i++) {
    current[0] = i + 1;
    for (let j = 0; j < b.length; j++) {
      const cost = a[i] === b[j] ? 0 : 1;
      current[j + 1] = Math.min(
        current[j] + 1,
        previous[j + 1] + 1,
        previous[j] + cost,
      );
    }
    for (let j = 0; j <= b.length; j++) {
      previous[j] = current[j];
    }
  }

  return previous[b.length];
}

function matchContact(fragment: string): ContactMatch | null {
  const cleaned = normalizeText(fragment);
  if (!cleaned) {
    return null;
  }

  const contacts = getContacts({ limit: 250 });
  let best: ContactMatch | null = null;

  for (const contact of contacts) {
    const fullName = normalizeText(contact.name);
    if (!fullName) {
      continue;
    }

    const parts = fullName.split(" ");
    const directSubstring = fullName.includes(cleaned) || cleaned.includes(fullName);
    const partialSubstring = parts.some((part) => part.startsWith(cleaned) || cleaned.startsWith(part));
    const distance = Math.min(
      levenshtein(cleaned, fullName),
      ...parts.map((part) => levenshtein(cleaned, part)),
    );

    let confidence = 0;
    if (directSubstring) {
      confidence = cleaned === fullName ? 0.97 : 0.9;
    } else if (partialSubstring) {
      confidence = 0.82;
    } else if (distance <= 2) {
      confidence = 0.74 - (distance * 0.05);
    }

    if (!best || confidence > best.confidence) {
      best = confidence > 0
        ? { id: contact.id, name: contact.name, confidence }
        : best;
    }
  }

  return best;
}

export function classifyIntent(text: string, sessionContext?: string): RoutedIntent | null {
  const normalized = normalizeText(text);
  if (!normalized) {
    return null;
  }

  const meetingMatch = normalized.match(/(?:prep for|brief me on)\s+(.+)$/i);
  if (meetingMatch?.[1]) {
    return {
      intent: "meeting_prep",
      entities: { meeting: meetingMatch[1].trim() },
      confidence: 0.84,
      fastPath: false,
    };
  }

  if (/\b(?:tell me more|expand|details?)\b/i.test(normalized)) {
    return {
      intent: "follow_up",
      entities: {},
      confidence: sessionContext?.trim() ? 0.78 : 0.45,
      fastPath: false,
    };
  }

  const healthMatch = normalized.match(/^(?:how(?:'s| is)\s+(.+)|(.+)\s+health)$/i);
  if (healthMatch) {
    const person = (healthMatch[1] ?? healthMatch[2] ?? "").trim();
    const match = matchContact(person);
    if (match) {
      return {
        intent: "relationship_health",
        entities: {
          person: match.name,
          contactId: String(match.id),
        },
        confidence: match.confidence,
        fastPath: match.confidence >= 0.7,
      };
    }

    return {
      intent: "relationship_health",
      entities: person ? { person } : {},
      confidence: 0.62,
      fastPath: false,
    };
  }

  if (/\b(?:my tasks|what'?s due|what is due|tasks?)\b/i.test(normalized)) {
    return {
      intent: "task_query",
      entities: {},
      confidence: 0.9,
      fastPath: true,
    };
  }

  if (/\b(?:what needs approval|proposals?|pending)\b/i.test(normalized)) {
    return {
      intent: "proposal_query",
      entities: {},
      confidence: 0.87,
      fastPath: true,
    };
  }

  if (/\b(?:how(?:'s| is)\s+max|system health|status)\b/i.test(normalized)) {
    return {
      intent: "system_status",
      entities: {},
      confidence: 0.88,
      fastPath: true,
    };
  }

  if (/^(?:today|my day)$/.test(normalized) || /\bwhat'?s today\b/i.test(normalized)) {
    return {
      intent: "today_summary",
      entities: {},
      confidence: 0.86,
      fastPath: true,
    };
  }

  return null;
}
