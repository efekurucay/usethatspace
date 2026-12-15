import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const token = () => randomBytes(32).toString('base64url');
try {
  writeFileSync('.env', 'UTS_OWNER_TOKEN=' + token() + '\nUTS_AGENT_DEFAULT=' + token() + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('Created .env with independent owner and agent credentials. Keep it private.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Existing .env was left intact.');
}
