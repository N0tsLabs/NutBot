const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = process.env.HOME || os.tmpdir();
const lines = [
  `node ${process.version}`,
  `platform ${process.platform} ${process.arch}`,
  `home ${home}`,
  `cwd ${process.cwd()}`,
  `execPath ${process.execPath}`,
  `time ${new Date().toISOString()}`,
];
fs.writeFileSync(path.join(home, 'node-test.log'), lines.join('\n') + '\n');
console.log(lines.join(' | '));
