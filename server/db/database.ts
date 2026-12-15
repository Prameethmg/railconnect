import 'dotenv/config'
import Database from 'better-sqlite3'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const migrationDirectory = resolve(serverDirectory, 'db', 'migrations')

const configuredDatabasePath = process.env.DATABASE_PATH?.trim()
export const databasePath = configuredDatabasePath === ':memory:'
  ? ':memory:'
  : resolve(configuredDatabasePath || resolve(serverDirectory, 'data', 'railconnect.db'))

if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true })

export const database = new Database(databasePath)

database.pragma('foreign_keys = ON')
database.pragma('journal_mode = WAL')
database.pragma('synchronous = NORMAL')

database.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`)

const migrationFiles = readdirSync(migrationDirectory)
  .filter((name) => /^\d+_.+\.sql$/.test(name))
  .sort((left, right) => Number(left.split('_', 1)[0]) - Number(right.split('_', 1)[0]))

const findMigration = database.prepare<[number], { version: number }>(
  'SELECT version FROM schema_migrations WHERE version = ?',
)
const recordMigration = database.prepare<[number, string]>(
  'INSERT INTO schema_migrations (version, name) VALUES (?, ?)',
)

for (const name of migrationFiles) {
  const version = Number(name.split('_', 1)[0])
  if (!Number.isSafeInteger(version)) {
    throw new Error(`Invalid migration version in ${name}`)
  }
  if (findMigration.get(version)) continue

  const migrationSql = readFileSync(resolve(migrationDirectory, name), 'utf8')
  database.transaction(() => {
    database.exec(migrationSql)
    recordMigration.run(version, name)
  })()
}

export function getDatabaseHealth() {
  database.prepare('SELECT 1').get()
  return {
    connected: database.open,
    foreignKeys: database.pragma('foreign_keys', { simple: true }) === 1,
    journalMode: database.pragma('journal_mode', { simple: true }),
  }
}
