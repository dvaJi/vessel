const { createHash } = require('node:crypto');
const token = process.env.NPM_TOKEN || '';
require('node:fs').writeFileSync('built.txt', `greeting=${process.env.GREETING || 'none'}\nsecret=${createHash('sha256').update(token).digest('hex')}\n`);
