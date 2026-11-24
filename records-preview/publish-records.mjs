import { createRequire } from 'node:module';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { publishRecords } from './records-bridge.mjs';

// يستورد التخزين من أي مسار ممكن داخل المستودع (scripts/ أو publish/ أو records-preview/publish/).
async function loadStorage_() {
  const errs = [];
  for (const c of ['../worker/news-storage.mjs', '../../worker/news-storage.mjs', '../news-storage.mjs']) {
    try { return await import(new URL(c, import.meta.url)); } catch (e) { errs.push(c + ': ' + String((e && e.message) || e).slice(0, 120)); }
  }
  throw new Error('تعذر تحميل news-storage.mjs — ' + errs.join(' | '));
}
const { uploadNewsReel } = await loadStorage_();

// This lock is fail-closed: no blind retry after uncertainty or partial publishing.
const require = createRequire(path.resolve('worker/package.json'));
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const need = n => { const x = (process.env[n] || '').trim(); if (!x) throw new Error(`${n} missing`); return x; };
if (process.env.RECORDS_RIGHTS_CONFIRMED !== '1') throw new Error('Publishing disabled: RECORDS_RIGHTS_CONFIRMED is not 1');
const note = need('RECORDS_RIGHTS_NOTE');
const section = JSON.parse(await readFile('records-preview/work/section.json','utf8'));
if (!['stadiums','quotes','tactics','scorers','assists','topics'].includes(section.id)) throw new Error('Invalid section');
const video = 'records-preview/output/korova-preview.mp4';
if ((await stat(video)).size < 10000) throw new Error('Empty or missing video');
const id = `korova-records-v1-${section.id}-${String(section.date || '').slice(0, 10) || new Date().toISOString().slice(0, 10)}`;
const endpoint = new URL(need('AWS_ENDPOINT_URL_S3'));
if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Unsafe S3 endpoint');
const client = new S3Client({ region:need('AWS_REGION'), endpoint:endpoint.toString(), forcePathStyle:true,
 credentials:{accessKeyId:need('AWS_ACCESS_KEY_ID'), secretAccessKey:need('AWS_SECRET_ACCESS_KEY')},
 requestChecksumCalculation:'WHEN_REQUIRED', responseChecksumValidation:'WHEN_REQUIRED' });
const bucket=(process.env.MEDIA_BUCKET || 'korova-reels').trim();
if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid bucket');
try {
 await client.send(new PutObjectCommand({Bucket:bucket, Key:`records-lock/${id}.json`,
  Body:JSON.stringify({id,createdAt:new Date().toISOString()}), ContentType:'application/json', IfNoneMatch:'*'}));
} catch(e) {
 if (e?.$metadata?.httpStatusCode===412 || e?.name==='PreconditionFailed') {
   console.log(`SKIP ${id}: already attempted; check platforms before any manual recovery`); process.exit(0);
 }
 throw new Error(`Publication stopped: atomic lock unavailable (${e.name}); nothing sent to Meta`);
}
console.log('Publication lock acquired:', id);
const stored=await uploadNewsReel(id,video,null);
const caption=`${section.title}\n\nالمصدر: ${section.sourceUrl}\n\n@korova`;
const result=await publishRecords({id,videoUrl:stored.videoUrl,title:section.title,caption,sourceUrl:section.sourceUrl,rightsNote:note});
console.log(JSON.stringify({id,success:true,deduplicated:!!result.deduplicated}));
