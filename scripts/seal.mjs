// Encrypts a journey into earth/private.bin, to be opened in the app with its name and password.
//   NAME=... PASSWORD=... node scripts/seal.mjs journey.json
// Keep the journey itself, the name and the password out of the repository.
import { readFileSync, writeFileSync } from 'node:fs';
import { seal, unseal } from '../app/src/vault.ts';

const { NAME, PASSWORD } = process.env, data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (!NAME || !PASSWORD) throw new Error('Set NAME and PASSWORD.');
const shut = await seal(data, NAME, PASSWORD);
if (JSON.stringify(await unseal(shut, NAME, PASSWORD)) !== JSON.stringify(data)) throw new Error('It did not open again.');
writeFileSync(new URL('../earth/private.bin', import.meta.url), shut);
console.log(shut.length, 'bytes');
