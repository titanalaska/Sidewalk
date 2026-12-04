// The snow server's address for the specs, read from lib/config.js (the one place the app keeps it).
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'lib', 'config.js'), 'utf8') + '\n;this.SNOW_CONFIG = SNOW_CONFIG;', ctx);
const SNOW_URL = ctx.SNOW_CONFIG.SNOW_URL;
const EXPECTED_BACKEND = ctx.SNOW_CONFIG.EXPECTED_BACKEND;

const isSnow = (u) => u.href.startsWith(SNOW_URL);

module.exports = { SNOW_URL, EXPECTED_BACKEND, isSnow };
