import {createHash, randomBytes, scrypt as hashWithScrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {networkInterfaces} from 'node:os';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {maxMoney} from '../shared/model.js';
import type {Store} from './store.js';

export class Problem extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function check(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new Problem(status,message);
}
const scrypt = promisify(hashWithScrypt);
export const random = () => randomBytes(32).toString('hex');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export async function hash(secret: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(secret,salt,64) as Buffer).toString('hex');
}
export async function verify(secret: string, stored: string) {
  const [salt,expected] = stored.split(':');
  const actual = await scrypt(secret,salt,64) as Buffer;
  return timingSafeEqual(actual,Buffer.from(expected,'hex'));
}
export const pin = z.string().regex(/^(?:\d{4}|\d{6,12})$/, 'Введите 4 цифры или PIN старого формата (6–12 цифр).');
export const password = z.string().min(12,'Пароль мастера должен содержать не менее 12 символов.').max(128);
export const name = z.string().trim().min(1).max(80);
export const callSign = z.string().trim().regex(/^[\p{L}\p{N}_-]{2,32}$/u,'Позывной должен содержать 2–32 буквы, цифры, дефиса или знака подчёркивания.');
export const callKey = (value: string) => value.normalize('NFKC').toLowerCase();
export const netId = (id:number) => 'NC-' + String(id).padStart(4,'0');
export const labelSql = (alias:'c'|'sender'|'recipient') =>
  `COALESCE(NULLIF(${alias}.call_sign,printf('NC-%04d',${alias}.id)),${alias}.name)`;
export const account = (id:number) => 'NCB-' + String(id).padStart(8,'0');
export const id = z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const money = z.number().int().min(0).max(maxMoney);
export const amount = money.min(1,'Введите целое положительное число Эдди.');
export const attachment = z.string().uuid().nullable();
export const memo = z.string().trim().max(500);
export const requestKey = z.string().regex(/^[A-Za-z0-9-]{16,100}$/);
export const before = (request: Request) => request.query.before === undefined ? Number.MAX_SAFE_INTEGER : id.parse(request.query.before);
export const search = (value: unknown) => z.string().trim().max(150).optional().parse(value) || '';
export const like = (value: string) => '%' + value.replace(/[\\%_]/g,'\\$&') + '%';
export function page<T extends {id:number}>(rows:T[], size:number) {
  const items = rows.slice(0,size);
  return {items,next:rows.length>size ? items.at(-1)!.id : null};
}
export function paged<T extends {id:number}>(response:Response, rows:T[], size=30) {
  response.json(page(rows,size));
}
export function once(store: Store, scope:string, key:string, payload:unknown) {
  const fingerprint = digest(JSON.stringify(payload));
  const old = store.get<{result:number;fingerprint:string}>('SELECT result,fingerprint FROM requests WHERE scope=? AND key=?',scope,key);
  if (old) check(old.fingerprint===fingerprint,409,'Этот ключ уже использовался для другой операции.');
  return {old:old?.result,save(result:number) {
    store.run('INSERT INTO requests(scope,key,fingerprint,result) VALUES(?,?,?,?)',scope,key,fingerprint,result);
    return result;
  }};
}
export function addresses(port:number, host='127.0.0.1') {
  const entries = Object.entries(networkInterfaces()).flatMap(([label, info]) =>
    (info || []).filter(item => item.family==='IPv4' && !item.internal)
      .map(item => ({label,url:`http://${item.address}:${port}`})));
  return [...entries,{label:'Этот компьютер',url:`http://${host}:${port}`}];
}
