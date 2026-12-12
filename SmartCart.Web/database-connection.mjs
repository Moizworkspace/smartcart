import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client/web';

export function openLocalDatabase(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  let queue = Promise.resolve();

  // Keep operations on this connection out of a concurrent async transaction.
  function serialize(action) {
    const operation = queue.then(action);
    queue = operation.catch(() => {});
    return operation;
  }

  function execute(statement) {
    const { sql, args = [] } = typeof statement === 'string' ? { sql: statement } : statement;
    const query = db.prepare(sql);
    return query.columns().length
      ? { rows: query.all(...args), rowsAffected: 0 }
      : { rows: [], rowsAffected: query.run(...args).changes };
  }

  function transaction(action, mode = 'write') {
    return serialize(async () => {
      db.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN');
      try {
        const result = await action(execute);
        db.exec('COMMIT');
        return result;
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    });
  }

  return {
    execute: statement => serialize(() => execute(statement)),
    batch: (statements, mode) => transaction(run => statements.map(run), mode),
    transaction,
    close: () => db.close(),
  };
}

export function openTursoDatabase(url, authToken) {
  const endpoint = new URL(url.replace(/^libsql:/i, 'https:'));
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('TURSO_DATABASE_URL must be a libSQL or HTTPS database URL without embedded credentials.');
  }
  const client = createClient({ url: endpoint.href, authToken });

  return {
    execute: statement => client.execute(statement),
    batch: (statements, mode) => client.batch(statements, mode),
    async transaction(action) {
      const transaction = await client.transaction('write');
      try {
        const result = await action(statement => transaction.execute(statement));
        await transaction.commit();
        return result;
      } finally {
        transaction.close();
      }
    },
    close: () => client.close(),
  };
}
