import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const dataDirectory = fileURLToPath(new URL("../", import.meta.url));
const migrationsDirectory = new URL("../migrations/", import.meta.url);
const initialMigrationName = "20260728000100_initial";
const initialMigrationSha256 =
  "34712d097c0b2a8a3dce53436320c6c2742f1e7083306f8081233b9e4fab91e2";
const developmentSeedPath = new URL(
  "../seeds/development.sql",
  import.meta.url,
);

const migrationDirectories = (await readdir(migrationsDirectory, {
  withFileTypes: true,
}))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const developmentSeedSql = await readFile(developmentSeedPath, "utf8");
const database = new PGlite();

async function applyMigrations(targetDatabase) {
  for (const migrationDirectory of migrationDirectories) {
    const migrationSql = await readFile(
      new URL(
        `../migrations/${migrationDirectory}/migration.sql`,
        import.meta.url,
      ),
      "utf8",
    );
    await targetDatabase.exec(migrationSql);
  }
}

try {
  if (!migrationDirectories.includes(initialMigrationName)) {
    throw new Error(`Missing ${initialMigrationName} migration`);
  }

  const initialMigrationSql = await readFile(
    new URL(`../migrations/${initialMigrationName}/migration.sql`, import.meta.url),
    "utf8",
  );
  const normalizedInitialMigration = initialMigrationSql.replace(/\r\n/g, "\n");
  const actualInitialMigrationSha256 = createHash("sha256")
    .update(normalizedInitialMigration)
    .digest("hex");

  if (actualInitialMigrationSha256 !== initialMigrationSha256) {
    throw new Error(
      `${initialMigrationName} checksum changed: ${actualInitialMigrationSha256}`,
    );
  }

  await applyMigrations(database);

  await database.exec(developmentSeedSql);
  await database.exec(developmentSeedSql);

  const foodCount = await database.query(
    'SELECT count(*)::int AS "count" FROM "foods"',
  );
  const attributeCount = await database.query(
    'SELECT count(*)::int AS "count" FROM "food_attributes"',
  );
  const coverage = await database.query(`
    SELECT
      "dimension"::text AS "dimension",
      count(DISTINCT "value")::int AS "valueCount",
      count(DISTINCT "food_id")::int AS "foodCount"
    FROM "food_attributes"
    GROUP BY "dimension"
    ORDER BY "dimension"
  `);

  if (foodCount.rows[0].count !== 24) {
    throw new Error(`Expected 24 foods, found ${foodCount.rows[0].count}`);
  }

  if (attributeCount.rows[0].count !== 172) {
    throw new Error(
      `Expected 172 food attributes, found ${attributeCount.rows[0].count}`,
    );
  }

  if (coverage.rows.length !== 5) {
    throw new Error(
      `Expected all 5 attribute dimensions, found ${coverage.rows.length}`,
    );
  }

  for (const row of coverage.rows) {
    if (row.foodCount !== 24) {
      throw new Error(
        `Expected every food to have ${row.dimension}; found ${row.foodCount}`,
      );
    }
  }

  let negativePriceWasRejected = false;
  try {
    await database.exec(`
      INSERT INTO "foods" (
        "slug",
        "name",
        "category",
        "estimated_price",
        "updated_at"
      )
      VALUES ('invalid-price', 'invalid', 'TEST', -1, CURRENT_TIMESTAMP)
    `);
  } catch {
    negativePriceWasRejected = true;
  }

  if (!negativePriceWasRejected) {
    throw new Error("Expected the negative food price CHECK to reject a row");
  }

  await database.exec(`
    INSERT INTO "actors" ("id", "kind")
    VALUES ('20000000-0000-4000-8000-000000000001', 'GUEST');

    INSERT INTO "guest_access_tokens" (
      "actor_id",
      "token_hash",
      "expires_at"
    )
    VALUES (
      '20000000-0000-4000-8000-000000000001',
      repeat('a', 64),
      CURRENT_TIMESTAMP + INTERVAL '30 days'
    );

    INSERT INTO "idempotency_records" (
      "actor_id",
      "scope_type",
      "scope_hash",
      "idempotency_key_hash",
      "http_method",
      "request_path",
      "request_hash",
      "lease_token",
      "locked_until",
      "expires_at"
    )
    VALUES (
      '20000000-0000-4000-8000-000000000001',
      'ACTOR',
      repeat('b', 64),
      repeat('c', 64),
      'POST',
      '/api/v1/meal-logs',
      repeat('d', 64),
      '20000000-0000-4000-8000-000000000002',
      CURRENT_TIMESTAMP + INTERVAL '30 seconds',
      CURRENT_TIMESTAMP + INTERVAL '24 hours'
    );
  `);

  let invalidIdempotencyStateWasRejected = false;
  try {
    await database.exec(`
      INSERT INTO "idempotency_records" (
        "scope_type",
        "scope_hash",
        "idempotency_key_hash",
        "http_method",
        "request_path",
        "request_hash",
        "status",
        "expires_at",
        "completed_at"
      )
      VALUES (
        'ANONYMOUS',
        repeat('e', 64),
        repeat('f', 64),
        'POST',
        '/api/v1/auth/guest',
        repeat('0', 64),
        'COMPLETED',
        CURRENT_TIMESTAMP + INTERVAL '24 hours',
        CURRENT_TIMESTAMP
      )
    `);
  } catch {
    invalidIdempotencyStateWasRejected = true;
  }

  if (!invalidIdempotencyStateWasRejected) {
    throw new Error(
      "Expected the idempotency state CHECK to reject an incomplete response",
    );
  }

  let duplicateIdempotencyKeyWasRejected = false;
  try {
    await database.exec(`
      INSERT INTO "idempotency_records" (
        "actor_id",
        "scope_type",
        "scope_hash",
        "idempotency_key_hash",
        "http_method",
        "request_path",
        "request_hash",
        "lease_token",
        "locked_until",
        "expires_at"
      )
      VALUES (
        '20000000-0000-4000-8000-000000000001',
        'ACTOR',
        repeat('b', 64),
        repeat('c', 64),
        'POST',
        '/api/v1/meal-logs',
        repeat('e', 64),
        '20000000-0000-4000-8000-000000000003',
        CURRENT_TIMESTAMP + INTERVAL '30 seconds',
        CURRENT_TIMESTAMP + INTERVAL '24 hours'
      )
    `);
  } catch {
    duplicateIdempotencyKeyWasRejected = true;
  }

  if (!duplicateIdempotencyKeyWasRejected) {
    throw new Error("Expected the idempotency scope/key unique index to reject a duplicate");
  }

  const persistenceTables = await database.query(`
    SELECT count(*)::int AS "count"
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('guest_access_tokens', 'idempotency_records')
  `);

  if (persistenceTables.rows[0].count !== 2) {
    throw new Error("Expected both persistence tables to exist");
  }

  const replayDatabase = new PGlite();
  try {
    await applyMigrations(replayDatabase);
    const replayTableCount = await replayDatabase.query(`
      SELECT count(*)::int AS "count"
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'actors',
          'guest_access_tokens',
          'idempotency_records',
          'uploaded_files'
        )
    `);

    if (replayTableCount.rows[0].count !== 4) {
      throw new Error("Expected fresh migration replay to create all key tables");
    }
  } finally {
    await replayDatabase.close();
  }

  console.log(
    JSON.stringify(
      {
        engine: "PGlite PostgreSQL compatibility check",
        dataDirectory,
        migrationCount: migrationDirectories.length,
        initialMigrationChecksum: "passed",
        foodCount: foodCount.rows[0].count,
        attributeCount: attributeCount.rows[0].count,
        coverage: coverage.rows,
        seedRerun: "passed",
        freshMigrationReplay: "passed",
        checkConstraints: "passed",
        persistenceTables: "passed",
      },
      null,
      2,
    ),
  );
} finally {
  await database.close();
}
