import {readFileSync} from 'node:fs';
import {bindReader} from '../subscriptions.js';
const migration=readFileSync('supabase/migrations/006_activity_logs.sql','utf8');
process.stdout.write(bindReader(migration,'00000000-0000-0000-0000-000000000007',true));
