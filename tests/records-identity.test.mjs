import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasLegacyRecordsAttempt, recordsIdentity } from '../records-preview/records-identity.mjs';

const section = { title: 'Top scorers — round 3', kind: 'scorers', league: 'League A', season: '2026/27', date: '2026-12-07' };
const cards = [{ name: 'أحمد', nameEn: 'Ahmed', place: 'Club A', unit: 'هدفًا', n: '9', photoKind: 'match' }];
const make = (s = section, c = cards) => recordsIdentity({ section: s, sectionId: 'scorers', rawSectionId: 'scorers', cardsJson: JSON.stringify(c) });

test('same stats remain locked on another date and after rendering or copy edits', () => {
  const other = make({ ...section, date: '2026-12-21', title: 'Top scorers — round 8' },
    [{ ...cards[0], nameEn: ' Ahmed ', photoKind: 'celebration', talk: 'New text', src: 'Round 8' }]);
  assert.equal(make().id, other.id);
  assert.equal(make().lockKey, other.lockKey);
  assert.notEqual(make().legacyHash, other.legacyHash);
});

test('a real statistic update, different league, or different season gets a new key', () => {
  assert.notEqual(make().id, make(section, [{ ...cards[0], n: '10' }]).id);
  assert.notEqual(make().id, make({ ...section, league: 'League B' }).id);
  assert.notEqual(make().id, make({ ...section, season: '2027/28' }).id);
  assert.throws(() => make(section, []), /Cannot verify uniqueness/);
});

test('deployment respects identical content attempted under any legacy date, with pagination', async () => {
  const { legacyPrefix, legacyHash } = make();
  const list = async ({ Prefix, ContinuationToken }) => {
    assert.equal(Prefix, legacyPrefix);
    return ContinuationToken
      ? { Contents: [{ Key: `${legacyPrefix}2026-11-03-${legacyHash}.json` }] }
      : { IsTruncated: true, NextContinuationToken: 'next', Contents: [{ Key: `${legacyPrefix}invalid-${legacyHash}.json` }] };
  };
  assert.equal(await hasLegacyRecordsAttempt({ list, legacyPrefix, legacyHash }), true);
  assert.equal(await hasLegacyRecordsAttempt({ list: async () => ({}), legacyPrefix, legacyHash }), false);
  await assert.rejects(hasLegacyRecordsAttempt({ list: async () => ({ IsTruncated: true }), legacyPrefix, legacyHash }), /Incomplete/);
});


test('reviewed archive title keeps older locks discoverable without changing the stable ID', () => {
  const old = make({kind:'topic', topic:'same', title:'original title'});
  const revised = make({kind:'topic', topic:'same', title:'new non-spoiler title', legacyTitle:'original title'});
  assert.equal(revised.legacyHash, old.legacyHash);
  assert.equal(revised.id, old.id);
});
