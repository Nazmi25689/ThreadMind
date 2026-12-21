const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

// Wait for Electron to release its SQLite and Chromium files before removing this run only.
const packaged = process.argv[2]
const exe = packaged || require('electron')
const args = packaged ? ['--self-test'] : ['desktop/main.cjs', '--self-test']
const parent = fs.realpathSync(path.resolve(__dirname, '..', 'node_modules'))
const temp = fs.mkdtempSync(path.join(parent, 'threadmind-test-'))
try {
  const result = spawnSync(exe, args, {
    cwd: path.dirname(parent), windowsHide: true, encoding: 'utf8',
    env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, THREADMIND_TEST_TEMP: temp },
  })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  if (result.status !== 0 || !result.stdout.includes('Desktop SQLite reopen')) {
    throw Error('Desktop self-test incomplete')
  }
} finally {
  if (fs.realpathSync(temp) !== temp || path.dirname(temp) !== parent) {
    throw Error('Unexpected self-test path')
  }
  fs.rmSync(temp, { recursive: true, maxRetries: 5, retryDelay: 250 })
}
