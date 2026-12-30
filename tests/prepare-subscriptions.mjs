import {readFileSync} from 'node:fs';
import {bindReader} from '../subscriptions.js';
import assert from 'node:assert/strict';
const source=readFileSync('supabase/migrations/005_subscriptions.sql','utf8');
assert.throws(()=>bindReader(source,'invalid'));
process.stdout.write(bindReader(source,'00000000-0000-0000-0000-000000000001'));