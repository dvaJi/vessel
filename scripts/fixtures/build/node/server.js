const built = require('node:fs').readFileSync('built.txt', 'utf8');
require('node:http').createServer((_, res) => res.end(built + `runtime=${process.env.RUNTIME_ONLY || ''}\nbuild-secret-at-runtime=${process.env.NPM_TOKEN ? 'visible' : 'hidden'}\n`)).listen(process.env.PORT);
