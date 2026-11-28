import type {Store} from './store.js';

export function notify(s:Store, character:number, kind:string, title:string, body:string, href:string) {
  s.run(`INSERT INTO notifications(character,kind,title,body,href,created_at)
    SELECT id,?,?,?,?,? FROM characters WHERE id=? AND user_id IS NOT NULL AND active=1`,
    kind,title,body,href,Date.now(),character);
}
