import {z} from 'zod';
import {maxMoney,type Dashboard,type Log,type Settings,type Transaction} from '../shared/model.js';
import type {Runtime} from './runtime.js';
import {addresses,check,id,name} from './util.js';
import {feed} from './news.js';
import {ledgerQuery} from './bank.js';
import {person} from './people.js';

const settings=z.object({
  network:name,campaign:z.string().trim().max(100),startingBalance:z.number().int().min(0).max(maxMoney),
  maxTransfer:z.number().int().min(1).max(maxMoney),registration:z.boolean(),transfers:z.boolean(),
  globalChat:z.boolean(),groups:z.boolean(),publishing:z.boolean(),comments:z.boolean(),
  uploadMB:z.number().int().min(1).max(12),backupMinutes:z.number().int().min(0).max(10080)
});
export function admin(rt:Runtime) {
  const {app,store:s}=rt;
  app.post('/api/admin/actor',(req,res)=>{
    const session=rt.admin(req);
    const {actor}=z.object({actor:id.nullable()}).parse(req.body);
    if(actor) {
      const p=person(rt,actor,true);
      check(p.npc&&!p.user_id,403,'Выберите персонажа мастера.');
    }
    rt.setActor(session.token,actor);
    res.json({ok:true});
  });
  app.get('/api/admin/dashboard',(req,res)=>{
    rt.admin(req);
    const players=s.all<{id:number}>('SELECT id FROM characters WHERE user_id IS NOT NULL');
    res.json({players:players.length,online:players.filter(p=>rt.isOnline(p.id)).length,
      npcs:s.get<{n:number}>('SELECT count(*) n FROM characters WHERE npc=1')!.n,
      money:s.get<{n:number}>('SELECT COALESCE(sum(balance),0) n FROM wallets')!.n,
      connections:rt.io.engine.clientsCount,uptime:Math.floor(process.uptime()),addresses:addresses(rt.port),
      transactions:s.all<Transaction>(ledgerQuery+' ORDER BY t.id DESC LIMIT 6'),posts:feed(rt,5),
      logs:s.all<Log>('SELECT * FROM admin_logs ORDER BY id DESC LIMIT 5')} satisfies Dashboard);
  });
  app.get('/api/admin/settings',(req,res)=>{
    rt.admin(req);
    res.json(s.settings());
  });
  app.patch('/api/admin/settings',(req,res)=>{
    const session=rt.admin(req);
    const b:Partial<Settings>=settings.partial().parse(req.body);
    const previous=s.settings();
    s.tx(()=>{
      for(const [key,value] of Object.entries(b)) {
        s.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,JSON.stringify(value));
      }
      s.log(session.user,'Изменение настроек','Игровая сеть',
        Object.fromEntries(Object.keys(b).map(key=>[key,previous[key as keyof Settings]])),b);
    });
    rt.invalidate('settings');
    res.json(s.settings());
  });
}
