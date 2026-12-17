#!/usr/bin/env node
// 生成控制面板用的 RSA 密钥对：私钥留在本地（keys/private.pem），公钥配置到后端
import crypto from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(ROOT, process.argv[2] || 'keys');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, 'private.pem'), privateKey, { mode: 0o600 });
await writeFile(path.join(outDir, 'public.pem'), publicKey, { mode: 0o644 });

const fingerprint = crypto.createHash('sha256').update(publicKey).digest('hex').slice(0, 16);
console.log('私钥: ' + path.join(outDir, 'private.pem') + '  （只保存在本机，不要上传）');
console.log('公钥: ' + path.join(outDir, 'public.pem') + '  （配置到后端）');
console.log('指纹: ' + fingerprint);
