import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const clean = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function recordsIdentity({ section, sectionId, rawSectionId, cardsJson }) {
  const cards = JSON.parse(cardsJson);
  if (!Array.isArray(cards) || !cards.length || cards.some(card => !clean(card?.name) || !clean(card?.n) || !clean(card?.unit))) {
    throw new Error('Cannot verify uniqueness: Records cards must include names, values and units. Nothing published.');
  }
  const kind = clean(section.kind || sectionId);
  const scope = kind === 'topic'
    ? clean(section.topic || section.title)
    : [clean(section.league || section.sourceUrl || sectionId), clean(section.season)];
  // Ranked order and displayed facts matter. Round labels, dates, captions and art don't.
  const facts = cards.map(card => [clean(card.nameEn || card.name), clean(card.place), clean(card.n), clean(card.unit)]);
  const hash = digest(JSON.stringify([kind, scope, facts]));
  const id = `korova-records-${sectionId}-v2-${hash.slice(0, 32)}`;
  return {
    cards, id, lockKey: `records-lock-v2/${id}.json`,
    legacyPrefix: `records-lock/korova-records-${sectionId}-`,
    legacyHash: digest(`${rawSectionId || sectionId}|${section.legacyTitle || section.title || ''}|${cardsJson}`).slice(0, 10),
  };
}

// Legacy locks carry the exact old payload hash, not the underlying facts.
export async function hasLegacyRecordsAttempt({ list, legacyPrefix, legacyHash }) {
  let cursor;
  const cursors = new Set();
  do {
    const page = await list({ Prefix: legacyPrefix, ContinuationToken: cursor });
    if ((page.Contents ?? []).some(({ Key }) => {
      if (typeof Key !== 'string' || !Key.startsWith(legacyPrefix)) return false;
      const tail = Key.slice(legacyPrefix.length);
      return /^\d{4}-\d{2}-\d{2}-[0-9a-f]{10}\.json$/.test(tail) && tail.endsWith(`-${legacyHash}.json`);
    })) return true;
    if (!page.IsTruncated) return false;
    cursor = page.NextContinuationToken;
    if (!cursor || cursors.has(cursor)) throw new Error('Incomplete legacy Records lock listing');
    cursors.add(cursor);
  } while (cursor);
}
