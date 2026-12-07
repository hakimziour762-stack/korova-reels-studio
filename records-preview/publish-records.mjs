import { createRequire } from 'node:module';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { appendFile, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { uploadNewsReel } from '../worker/news-storage.mjs';
import { publishRecords } from './records-bridge.mjs';
import { hasLegacyRecordsAttempt, recordsIdentity } from './records-identity.mjs';

const require = createRequire(path.resolve('worker/package.json'));
const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const need = n => { const x = (process.env[n] || '').trim(); if (!x) throw new Error(`${n} missing`); return x; };

const rightsFlag = String(process.env.RECORDS_RIGHTS_CONFIRMED || '').trim().toLowerCase();
if (!['1', 'true', 'yes'].includes(rightsFlag)) {
  throw new Error('Publishing disabled: RECORDS_RIGHTS_CONFIRMED must be 1 or true');
}
const note = need('RECORDS_RIGHTS_NOTE');
const section = JSON.parse(await readFile('records-preview/work/section.json', 'utf8'));
if (!section || typeof section !== 'object' || !String(section.title || '').trim()) {
  throw new Error(`Invalid section.json: missing title (${JSON.stringify(section).slice(0, 200)})`);
}
const rawSectionId = String(
  section.id ?? section.section ?? section.slug ?? section.key ?? section.topic ?? process.env.RECORDS_SECTION ?? ''
).trim().toLowerCase();
let sectionId = rawSectionId.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
if (!sectionId) {
  sectionId = String(process.env.RECORDS_SECTION || 'records')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'records';
}
sectionId = sectionId.slice(0, 48);
console.log('Resolved section:', { rawId: section.id ?? null, sectionId, title: section.title });

const video = 'records-preview/output/korova-preview.mp4';
if ((await stat(video)).size < 10000) throw new Error('Empty or missing video');

const cardsJson = await readFile('records-preview/work/cards.json', 'utf8');
const { cards, id, lockKey, legacyPrefix, legacyHash } = recordsIdentity({ section, sectionId, rawSectionId, cardsJson });

const endpoint = new URL(need('AWS_ENDPOINT_URL_S3'));
if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Unsafe S3 endpoint');
const client = new S3Client({
  region: need('AWS_REGION'),
  endpoint: endpoint.toString(),
  forcePathStyle: true,
  credentials: { accessKeyId: need('AWS_ACCESS_KEY_ID'), secretAccessKey: need('AWS_SECRET_ACCESS_KEY') },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});
const bucket = (process.env.MEDIA_BUCKET || 'korova-reels').trim();
if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid bucket');
let legacyAttempt;
try {
  legacyAttempt = await hasLegacyRecordsAttempt({
    legacyPrefix, legacyHash,
    list: input => client.send(new ListObjectsV2Command({ Bucket: bucket, ...input })),
  });
} catch (error) {
  throw new Error(`Cannot check previous Records locks (${error.name}); verify R2 ListObjects access. Nothing published.`);
}
if (legacyAttempt) {
  console.log(`SKIP ${id}: identical content already attempted under a legacy lock; no replay`);
  process.exit(0);
}

try {
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: lockKey,
    Body: JSON.stringify({ id, createdAt: new Date().toISOString() }),
    ContentType: 'application/json',
    IfNoneMatch: '*',
  }));
} catch (e) {
  if (e?.$metadata?.httpStatusCode === 412 || e?.name === 'PreconditionFailed') {
    console.log(`SKIP ${id}: same facts already attempted, regardless of date; check platforms before manual recovery`);
    process.exit(0);
  }
  throw new Error(`Publication stopped: atomic lock unavailable (${e.name}); nothing sent to Meta`);
}

console.log('Publication lock acquired:', id);
let stored;
try {
  stored = await uploadNewsReel(id, video, null);
} catch (err) {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: lockKey })).catch(() => {});
  throw err;
}

const sourceUrl = String(section.sourceUrl || process.env.PUBLIC_BASE_URL || 'https://korovasa.blogspot.com').trim();
const title = String(section.title).trim();

// بناء وصف مختصر ومفهوم من البطاقات مع الحرص على عدم تكرار العنوان حرفياً داخل caption
// لأن buildReelCaption في korova fb.txt تحذف النص الإضافي إذا احتوى العنوان نفسه.
const badges = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
const summaryLines = cards.slice(0, 5).map((c, idx) => {
  const num = String(c?.n || '').trim();
  const unit = String(c?.unit || '').trim();
  const name = String(c?.name || '').trim();
  const place = String(c?.place || '').trim();
  const head = [name, [num, unit].filter(Boolean).join(' ')].filter(Boolean).join(': ');
  return `${badges[idx] || '•'} ${head}${place ? ` (${place})` : ''}`;
}).filter(Boolean);

const srcHost = (() => {
  try { return new URL(sourceUrl).hostname.replace(/^www\./, ''); } catch { return sourceUrl; }
})();
const footer = `👇 شكون الرقم اللي صدمك أكثر؟ اكتب رأيك في التعليقات!\n\n📌 المصدر: ${srcHost}`;
const budget = Math.max(0, 480 - footer.length - 40);
let keptLines = [];
let used = 0;
for (const line of summaryLines) {
  if (used + line.length + 1 > budget) break;
  keptLines.push(line);
  used += line.length + 1;
}
const captionParts = [];
if (keptLines.length) {
  captionParts.push('أبرز الأرقام الموثّقة في هذا المقطع:\n' + keptLines.join('\n'));
}
captionParts.push(footer);
const caption = captionParts.join('\n\n').slice(0, 480);

const result = await publishRecords({
  id,
  videoUrl: stored.videoUrl,
  title,
  caption,
  sourceUrl,
  rightsNote: note,
});
if (result && result.success === false) {
  throw new Error(`Records bridge publish failed: ${JSON.stringify(result).slice(0, 400)}`);
}
console.log(JSON.stringify({ id, success: true, deduplicated: !!result?.deduplicated, result }));

// Hand off only a newly accepted Meta reel from the scheduled Records workflow.
// The existing atomic lock blocks retries before this point. No backfill or manual dispatch.
if (process.env.RECORDS_TIKTOK_HANDOFF === '1' && process.env.GITHUB_OUTPUT && !result?.deduplicated) {
  const dir = await mkdtemp(path.join(tmpdir(), 'korova-records-buffer-'));
  const file = path.join(dir, 'metadata.json');
  await writeFile(file, JSON.stringify({ title, caption }), { mode: 0o600 });
  await appendFile(process.env.GITHUB_OUTPUT, `buffer_handoff=${file}\n`);
}
