#!/usr/bin/env node
'use strict';

// Builds the status page to publish: dashboard/page.html with lib/groupgoals.js inlined, so the page
// and the Sunday text share one set of rules. Usage: build-group-page.js <output.html>

const fs = require('fs');
const path = require('path');

const DIR = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(DIR, 'dashboard', 'page.html'), 'utf8');
const lib = fs.readFileSync(path.join(DIR, 'lib', 'groupgoals.js'), 'utf8');
fs.writeFileSync(process.argv[2], page.replace('/*GOALS_LIB*/', () => lib));
