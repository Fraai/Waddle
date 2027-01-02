import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const REQUIRED_TABLES = [
  'users',
  'projects',
  'sections',
  'tasks',
  'push_subscriptions',
];

const SEED_SQL = [
  "INSERT INTO users (id,email,name,created_at) VALUES (1,'owner@example.com','Owner','2026-01-01 00:00:00');",
  "INSERT INTO projects (id,user_id,name,color,is_inbox,position,created_at,type,is_favorite,favorite_position,parent_project_id) VALUES (1,1,'Inbox',NULL,1,0,'2026-01-01 00:00:00','work',0,NULL,NULL),(2,1,'Work','#ff0000',0,1,'2026-01-01 00:00:00','private',1,0,1);",
  "INSERT INTO sections (id,project_id,name,position,created_at) VALUES (1,2,'Today',0,'2026-01-01 00:00:00');",
  "INSERT INTO tasks (id,user_id,project_id,section_id,parent_task_id,title,due_date,priority,done_at,position,created_at,updated_at,description,href,repeat_rule,due_time,notified_at) VALUES (1,1,1,NULL,NULL,'Root task','2026-01-02',2,NULL,0,'2026-01-01 00:00:00','2026-01-01 00:00:00','notes','https://example.com','FREQ=DAILY','09:00:00',NULL),(2,1,2,1,1,'Child task','2026-01-03',1,'2026-01-02 10:00:00',1,'2026-01-01 00:00:00','2026-01-02 10:00:00',NULL,NULL,NULL,'12:00:00','2026-01-02 11:00:00');",
  "INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,created_at) VALUES (1,1,'https://push.example.com/abc','p256','auth','2026-01-01 00:00:00');",
].join('\n');

export function usage() {
  return [
    'Usage: node scripts/d1-backup.mjs export --database <name> --output <file.sql> [--config <wrangler.toml>] [--remote]',
    '       node scripts/d1-backup.mjs restore --dump <file.sql> [--database <name>] [--config <wrangler.toml>] [--remote]',
    '       node scripts/d1-backup.mjs seed --output <file.sql>',
    '       node scripts/d1-backup.mjs roundtrip --output <dir>',
    '       node scripts/d1-backup.mjs inspect [--database <name>] [--config <wrangler.toml>] [--remote]',
    '',
    'export: creates a D1-compatible SQL dump via `wrangler d1 export`.',
    'restore: validates and applies a dump on a freshly migrated local D1 (or specified remote D1).',
    'seed: creates disposable local sample data and exports it (test fixture only).',
    'roundtrip: seeds a source D1, exports, restores into a separate disposable D1, and compares row snapshots.',
    'inspect: prints JSON row snapshots of the five application tables.',
    'Local mode uses a fresh isolated directory under .d1-backup/ and the disposable',
    'database name waddle-stage1-restore-test; remote mode requires --database and --config.',
  ].join('\n');
}

export function parseArgs(argv) {
  const options = { command: '', remote: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--remote') {
      options.remote = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      if (!options.command) options.command = arg;
      else throw new Error(`Unexpected argument: ${arg}`);
      continue;
    }
    const key = arg.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
    options[key] = value;
    index += 1;
  }
  return options;
}

export function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed (exit ${result.status}):\n${result.stdout || ''}\n${result.stderr || ''}`,
    );
  }
  return result.stdout || '';
}

export function wrangler(args, cwd, repoRoot = resolve(import.meta.dirname, '..')) {
  const wranglerBin = join(repoRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  return run(process.execPath, [wranglerBin, ...args], cwd);
}

export function absolutePath(value, base = process.cwd()) {
  return isAbsolute(value) ? value : resolve(base, value);
}

export function createIsolatedWorkspace(repoRoot) {
  const workDir = join(repoRoot, '.d1-backup', randomUUID());
  mkdirSync(workDir, { recursive: true });
  const migrationsDir = join(repoRoot, 'migrations').replace(/\\/g, '/');
  const config = join(workDir, 'wrangler.backup.toml');
  writeFileSync(
    config,
    [
      'name = "waddle-backup-tool"',
      'compatibility_date = "2026-09-01"',
      '',
      '[[d1_databases]]',
      'binding = "DB"',
      'database_name = "waddle-stage1-restore-test"',
      'database_id = "00000000-0000-0000-0000-000000000000"',
      `migrations_dir = "${migrationsDir}"`,
      '',
    ].join('\n'),
  );
  return { workDir, config };
}

export function resolveTarget(options, repoRoot) {
  const database = options.database || 'waddle-stage1-restore-test';
  if (options.remote) {
    if (!options.database || !options.config) {
      throw new Error('Remote mode requires --database and --config');
    }
    return { cwd: repoRoot, config: absolutePath(options.config), database, remote: true };
  }
  const workspace = createIsolatedWorkspace(repoRoot);
  return {
    cwd: workspace.workDir,
    config: 'wrangler.backup.toml',
    database,
    remote: false,
  };
}

export function validateDump(dump, { requireData = false } = {}) {
  const lines = dump.split(/\r?\n/);
  if (!lines.some((line) => line.trim() === 'PRAGMA defer_foreign_keys=TRUE;')) {
    throw new Error('Dump is missing PRAGMA defer_foreign_keys=TRUE;');
  }
  if (/^\s*(DROP|ATTACH|PRAGMA\s+(?!defer_foreign_keys))/im.test(dump)) {
    throw new Error('Dump contains unsupported destructive SQL');
  }
  for (const table of REQUIRED_TABLES) {
    if (!lines.some((line) => line.includes(`CREATE TABLE ${table} (`))) {
      throw new Error(`Dump is missing table schema: ${table}`);
    }
  }
  if (requireData) {
    for (const table of REQUIRED_TABLES) {
      if (!lines.some((line) => line.startsWith(`INSERT INTO "${table}" `))) {
        throw new Error(`Dump is missing data inserts for table: ${table}`);
      }
    }
  }
}

function performExport(options, repoRoot, target) {
  if (!options.output) throw new Error('export requires --output');
  const output = absolutePath(options.output);
  mkdirSync(dirname(output), { recursive: true });
  if (!target.remote) {
    wrangler(['d1', 'migrations', 'apply', target.database, '--local', '-c', target.config], target.cwd);
  }
  wrangler(
    [
      'd1',
      'export',
      target.database,
      target.remote ? '--remote' : '--local',
      '-c',
      target.config,
      '--output',
      output,
    ],
    target.cwd,
  );
  const dump = readFileSync(output, 'utf8');
  validateDump(dump);
  console.log(`Export OK: ${output} (${dump.length} bytes, ${target.remote ? 'remote' : 'local'})`);
  return { target, dump };
}

export function exportDump(options, repoRoot) {
  return performExport(options, repoRoot, resolveTarget(options, repoRoot));
}

export function restoreDump(options, repoRoot) {
  if (!options.dump) throw new Error('restore requires --dump');
  const dumpPath = absolutePath(options.dump);
  validateDump(readFileSync(dumpPath, 'utf8'), { requireData: true });
  const target = resolveTarget(options, repoRoot);
  if (!target.remote) {
    wrangler(['d1', 'migrations', 'apply', target.database, '--local', '-c', target.config], target.cwd);
  }
  const dump = readFileSync(dumpPath, 'utf8');
  const cleanup = join(target.cwd, 'pre-restore-cleanup.sql');
  writeFileSync(
    cleanup,
    [
      'PRAGMA defer_foreign_keys=TRUE;',
      'DROP TABLE IF EXISTS push_subscriptions;',
      'DROP TABLE IF EXISTS tasks;',
      'DROP TABLE IF EXISTS sections;',
      'DROP TABLE IF EXISTS projects;',
      'DROP TABLE IF EXISTS users;',
      'DROP TABLE IF EXISTS d1_migrations;',
    ].join('\n'),
  );
  wrangler(['d1', 'execute', target.database, target.remote ? '--remote' : '--local', '-c', target.config, '--file', cleanup], target.cwd);
  wrangler(
    [
      'd1',
      'execute',
      target.database,
      target.remote ? '--remote' : '--local',
      '-c',
      target.config,
      '--file',
      dumpPath,
    ],
    target.cwd,
  );
  console.log(`Restore OK: ${dumpPath} -> ${target.database} (${target.remote ? 'remote' : 'local'})`);
  return { target };
}

export function inspectRows(target, repoRoot) {
  const statements = REQUIRED_TABLES.map((table) => `SELECT * FROM ${table} ORDER BY id;`).join('\n');
  const output = wrangler(
    [
      'd1',
      'execute',
      target.database,
      target.remote ? '--remote' : '--local',
      '-c',
      target.config,
      '--json',
      '--command',
      statements,
    ],
    target.cwd,
  );
  const parsed = JSON.parse(output.slice(output.indexOf('[')));
  const snapshot = {};
  REQUIRED_TABLES.forEach((table, index) => {
    snapshot[table] = parsed[index]?.results ?? [];
  });
  return snapshot;
}

export function seedDump(options, repoRoot) {
  if (!options.output) throw new Error('seed requires --output');
  const target = resolveTarget(options, repoRoot);
  wrangler(['d1', 'migrations', 'apply', target.database, '--local', '-c', target.config], target.cwd);
  const seedFile = join(target.cwd, 'seed-inserts.sql');
  writeFileSync(seedFile, `${SEED_SQL}\n`);
  wrangler(['d1', 'execute', target.database, '--local', '-c', target.config, '--file', seedFile], target.cwd);
  return performExport(options, repoRoot, target);
}

export function roundtrip(options, repoRoot) {
  if (!options.output) throw new Error('roundtrip requires --output');
  const outputDir = absolutePath(options.output);
  mkdirSync(outputDir, { recursive: true });
  const dumpPath = join(outputDir, 'seed.sql');
  const sourceTarget = seedDump({ ...options, output: dumpPath }, repoRoot).target;
  const source = inspectRows(sourceTarget, repoRoot);
  const restoreTarget = restoreDump({ ...options, dump: dumpPath }, repoRoot).target;
  const restored = inspectRows(restoreTarget, repoRoot);
  if (JSON.stringify(source) !== JSON.stringify(restored)) {
    throw new Error('Round-trip row snapshot mismatch');
  }
  writeFileSync(join(outputDir, 'snapshot.json'), `${JSON.stringify(restored, null, 2)}\n`);
  console.log(`Round-trip OK: ${outputDir} (${REQUIRED_TABLES.length} tables, identical rows)`);
  return { source, restored };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const repoRoot = resolve(import.meta.dirname, '..');
    if (options.command === 'export') exportDump(options, repoRoot);
    else if (options.command === 'restore') restoreDump(options, repoRoot);
    else if (options.command === 'seed') seedDump(options, repoRoot);
    else if (options.command === 'roundtrip') roundtrip(options, repoRoot);
    else if (options.command === 'inspect') console.log(JSON.stringify(inspectRows(resolveTarget(options, repoRoot), repoRoot), null, 2));
    else throw new Error(`Unknown command: ${options.command}\n${usage()}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
