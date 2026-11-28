import {DatabaseSync, type SQLInputValue} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {defaults, type Settings} from '../shared/model.js';
import {initialSchema, schemaVersion} from './schema.js';

export class Store {
  db: DatabaseSync;
  readonly path: string;
  readonly uploads: string;
  readonly backups: string;
  constructor(data = process.env.DATA_DIR || 'data', uploads = process.env.UPLOAD_DIR || 'uploads', backups = process.env.BACKUP_DIR || 'backups') {
    mkdirSync(data, {recursive:true});
    this.path = resolve(data, 'world.sqlite');
    this.uploads = resolve(uploads);
    this.backups = resolve(backups);
    mkdirSync(this.uploads, {recursive:true});
    mkdirSync(this.backups, {recursive:true});
    this.db = this.open();
  }
  open() {
    const db = new DatabaseSync(this.path);
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (version > schemaVersion) {
      db.close();
      throw new Error('Версия базы новее версии приложения.');
    }
    if (version === 0) {
      db.exec(`BEGIN IMMEDIATE; ${initialSchema} PRAGMA user_version=${schemaVersion}; COMMIT;`);
    }
    return db;
  }
  get<T>(sql: string, ...parameters: SQLInputValue[]) {
    return this.db.prepare(sql).get(...parameters) as T|undefined;
  }
  all<T>(sql: string, ...parameters: SQLInputValue[]) {
    return this.db.prepare(sql).all(...parameters) as T[];
  }
  run(sql: string, ...parameters: SQLInputValue[]) {
    return this.db.prepare(sql).run(...parameters);
  }
  insert(sql: string, ...parameters: SQLInputValue[]) {
    return Number(this.run(sql,...parameters).lastInsertRowid);
  }
  tx<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  settings(): Settings {
    const settings = {...defaults};
    for (const {key,value} of this.all<{key:string;value:string}>('SELECT * FROM settings')) {
      if (Object.hasOwn(defaults,key)) Object.assign(settings,{[key]:JSON.parse(value)});
    }
    return settings;
  }
  log(admin: number, action: string, object: string, previous: unknown = null, next: unknown = null, reason = '') {
    return this.insert('INSERT INTO admin_logs(administrator,action,object,previous,next,reason,created_at) VALUES(?,?,?,?,?,?,?)',
      admin,action,object,previous===null?null:JSON.stringify(previous),next===null?null:JSON.stringify(next),reason,Date.now());
  }
}
