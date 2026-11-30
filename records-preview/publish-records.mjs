import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { uploadNewsReel } from '../worker/news-storage.mjs';
import { publishRecords } from './records-bridge.mjs';

const require = createRequire(path.resolve('worker/package.json'));
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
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

let cardsHashInput = '';
try { cardsHashInput = await readFile('records-preview/work/cards.json', 'utf8'); } catch {}
const day = new Date().toISOString().slice(0, 10);
const contentHash = createHash('sha256')
  .update(`${rawSectionId || sectionId}|${section.title || ''}|${cardsHashInput}`)
  .digest('hex')
  .slice(0, 10);
// Unique per section + day + card content so new days/renders are never permanently locked after v1.
const id = `korova-records-${sectionId}-${day}-${contentHash}`;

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
const lockKey = `records-lock/${id}.json`;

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
    console.log(`SKIP ${id}: already attempted today with same content; check platforms before manual recovery`);
    process.exit(0);
  }
  throw new Error(`Publication stopped: atomic lock unavailable (${e.name}); nothing sent to Meta`);
}

console.log('Publication lock acquired:', id);
let stored;
try {
  stored = await uploadNewsReel(id, video, null);
} catch (err) {
  // Nothing reached Meta yet if S3 video upload failed — release the lock so retry can succeed.
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: lockKey })).catch(() => {});
  throw err;
}

const sourceUrl = String(section.sourceUrl || process.env.PUBLIC_BASE_URL || 'https://korovasa.blogspot.com').trim();
const caption = `${section.title}\n\nالمصدر: ${sourceUrl}\n\n@korova`;
const result = await publishRecords({
  id,
  videoUrl: stored.videoUrl,
  title: section.title,
  caption,
  sourceUrl,
  rightsNote: note,
});
if (result && result.success === false) {
  throw new Error(`Records bridge publish failed: ${JSON.stringify(result).slice(0, 400)}`);
}
console.log(JSON.stringify({ id, success: true, deduplicated: !!result?.deduplicated, result }));
