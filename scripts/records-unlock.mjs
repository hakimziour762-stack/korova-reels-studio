// records-unlock.mjs — وضع الاستعادة (recover): يحيد القفل اليومي قبل إعادة النشر.
// آمن ضد النشر المزدوج: الجسر كيمنع التكرار بـ external_id — حتى إذا كان النشر
// السابق وقع فعلاً، كيرجع deduplicated وما كيعاودش ينشر.
// كيتستعمل من records-auto.yml بـ mode=recover برك (ماشي تلقائي — التصميم fail-closed).
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve('worker/package.json'));
const { S3Client, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const need = n => { const x = (process.env[n] || '').trim(); if (!x) throw new Error(`${n} missing`); return x; };

if (process.env.RECORDS_RIGHTS_CONFIRMED !== '1') throw new Error('RECORDS_RIGHTS_CONFIRMED is not 1');
const section = JSON.parse(await readFile('records-preview/work/section.json', 'utf8'));
if (!['stadiums', 'quotes', 'tactics', 'scorers', 'assists', 'topics'].includes(section.id)) throw new Error('Invalid section');
const id = `korova-records-v1-${section.id}-${String(section.date || '').slice(0, 10) || new Date().toISOString().slice(0, 10)}`;

const endpoint = new URL(need('AWS_ENDPOINT_URL_S3'));
if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Unsafe S3 endpoint');
const client = new S3Client({
  region: need('AWS_REGION'), endpoint: endpoint.toString(), forcePathStyle: true,
  credentials: { accessKeyId: need('AWS_ACCESS_KEY_ID'), secretAccessKey: need('AWS_SECRET_ACCESS_KEY') },
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED'
});
const bucket = (process.env.MEDIA_BUCKET || 'korova-reels').trim();
if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid bucket');

await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: `records-lock/${id}.json` }));
console.log('Lock cleared (إن كان موجود):', id);
