// gen-schema-sql-module.ts — wrap supabase/schema.sql into a bundled TS module
// so the embedded-DB fallback can run the schema WITHOUT prisma CLI at runtime
// (preview deployments have no prisma CLI / no project files beside them).
// Run: bun scripts/gen-schema-sql-module.ts   (after bun run db:schema-sql)
import { readFileSync, writeFileSync, mkdirSync } from 'fs'

const sql = readFileSync('/home/z/my-project/supabase/schema.sql', 'utf8')
if (sql.includes('`') || sql.includes('${')) {
  console.error('FATAL: schema.sql contains backtick or ${ — cannot embed via String.raw')
  process.exit(1)
}
mkdirSync('/home/z/my-project/src/lib/generated', { recursive: true })
writeFileSync(
  '/home/z/my-project/src/lib/generated/schema-sql.ts',
  `// AUTO-GENERATED from supabase/schema.sql — do not edit by hand.
// Regenerate: bun run db:schema-sql && bun scripts/gen-schema-sql-module.ts
export const SCHEMA_SQL = String.raw\`${sql}\`
`,
)
console.log('written src/lib/generated/schema-sql.ts (', sql.length, 'bytes )')
