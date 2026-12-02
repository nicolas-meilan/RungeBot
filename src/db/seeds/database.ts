import db from '../index';

export const run = (query: string, params: unknown[] = []): Promise<{ lastID: number; changes: number }> => new Promise((resolve, reject) => {
  db.run(query, params, function (error) {
    if (error) {
      reject(error);
      return;
    }
    resolve({ lastID: this.lastID, changes: this.changes });
  });
});

export const all = <T>(query: string, params: unknown[] = []): Promise<T[]> => new Promise((resolve, reject) => {
  db.all<T>(query, params, (error, rows) => {
    if (error) {
      reject(error);
      return;
    }
    resolve(rows);
  });
});
