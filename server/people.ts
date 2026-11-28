import {z} from 'zod';
import type {Character, ManagedCharacter} from '../shared/model.js';
import type {Runtime, Session} from './runtime.js';
import {account, attachment, before, callKey, callSign, check, hash, id, like, name, netId, paged, password, pin, random, search, verify} from './util.js';
import {notify} from './events.js';

export type Person = Omit<ManagedCharacter,'net_id'|'online'|'account'|'has_account'> & {user_id:number|null};
export const personQuery = 'SELECT c.*, w.balance, w.frozen FROM characters c JOIN wallets w ON w.character=c.id';
export function formatPerson(rt:Runtime, p:Person):Character {
  return {id:p.id,net_id:netId(p.id),name:p.name,call_sign:p.call_sign,about:p.about,
    avatar:p.avatar,npc:p.npc,created_at:p.created_at,online:rt.isOnline(p.id),account:account(p.id)};
}
export function findPerson(rt:Runtime, value:string) {
  const match = /^NC-(\d+)$/i.exec(value.trim());
  const number = match ? Number(match[1]) : 0;
  return (Number.isSafeInteger(number) && number>0 && rt.store.get<Person>(personQuery+' WHERE c.id=?',number)) ||
    rt.store.get<Person>(personQuery+' WHERE c.call_key=?',callKey(value.trim()));
}
export function person(rt:Runtime, value:number, available=false) {
  const p = rt.store.get<Person>(personQuery+' WHERE c.id=?',value);
  check(p && (!available || (p.active && !p.blocked)),404,'Персонаж недоступен.');
  return p;
}
const profile = z.object({name,call_sign:callSign,about:z.string().trim().max(800).default(''),avatar:attachment.default(null)});
const registration = z.union([
  z.object({name,pin:z.string().regex(/^\d{4}$/, 'Введите четырёхзначный PIN.'),call_sign:z.undefined().optional()}),
  profile.extend({pin,confirm:pin}).refine(b=>b.pin===b.confirm,{message:'PIN-коды не совпадают.'})
]);
const profileEdit = profile.pick({name:true,about:true,avatar:true}).partial().extend({
  call_sign:z.union([callSign,z.literal('')]).optional()
});
function updateSign(rt:Runtime, target:number, requested:string) {
  const generated=netId(target);
  const sign=requested||generated;
  check(sign===generated||!/^NC-\d+$/i.test(sign),400,'Формат NET ID зарезервирован.');
  check(!rt.store.get('SELECT 1 FROM characters WHERE call_key=? AND id<>?',callKey(sign),target),409,'Этот позывной уже занят.');
  return sign;
}
const editable = profile.pick({name:true,call_sign:true}).partial().extend({
  about:z.string().trim().max(800).optional(), avatar:attachment.optional(),
  pin:pin.optional(), npc:z.boolean().optional(), active:z.boolean().optional(), blocked:z.boolean().optional(),
  muteMinutes:z.number().int().min(0).max(10080).optional(), newsMinutes:z.number().int().min(0).max(10080).optional()
});
export function imagePermission(rt:Runtime, session:Session, image?:string|null) {
  if (image) check(rt.store.get('SELECT 1 FROM attachments WHERE id=? AND (owner=? OR ?=1)',image,session.user,Number(session.role==='admin')),400,'Изображение недоступно.');
}
function create(rt:Runtime, input:z.infer<typeof profile>, secret:string|null, admin?:number, npc=!secret) {
  const s = rt.store;
  return s.tx(() => {
    check(admin || s.settings().registration,403,'Регистрация временно закрыта.');
    check(!/^NC-\d+$/i.test(input.call_sign),400,'Формат NET ID зарезервирован.');
    check(!s.get('SELECT 1 FROM characters WHERE call_key=?',callKey(input.call_sign)),409,'Этот позывной уже занят.');
    const user = secret ? s.insert("INSERT INTO users(role,secret) VALUES('player',?)",secret) : null;
    const character = s.insert('INSERT INTO characters(user_id,name,call_sign,call_key,about,avatar,npc,created_at) VALUES(?,?,?,?,?,?,?,?)',
      user,input.name,input.call_sign,callKey(input.call_sign),input.about,input.avatar,Number(npc),Date.now());
    if (!input.call_sign) {
      const generated=netId(character);
      s.run('UPDATE characters SET call_sign=?,call_key=? WHERE id=?',generated,callKey(generated),character);
    }
    const initial = secret ? s.settings().startingBalance : 0;
    s.run('INSERT INTO wallets(character,balance) VALUES(?,?)',character,initial);
    s.run('INSERT INTO conversation_members(chat_id,character) VALUES(1,?)',character);
    if (admin) s.log(admin,npc?'Создание NPC':'Создание игрока',netId(character),null,{name:input.name,call_sign:input.call_sign});
    if (initial) s.run("INSERT INTO transactions(kind,recipient,amount,memo,created_at) VALUES('grant',?,?,?,?)",character,initial,'Стартовый баланс',Date.now());
    return {user,character};
  });
}
export function people(rt:Runtime) {
  const {app,store:s}=rt;
  const dummyHash = hash(random());
  app.get('/api/public',(_,res)=>{
    const {network,campaign,registration}=s.settings();
    res.json({network,campaign,registration,ready:!!s.get("SELECT 1 FROM users WHERE role='admin'")});
  });
  app.get('/api/me',(req,res)=>{
    const session=rt.session(req);
    res.json({role:session.role,character:session.character ? formatPerson(rt,person(rt,session.character)):null,csrf:session.csrf});
  });
  app.post('/api/auth/register',async(req,res)=>{
    rt.limit('register:' + req.ip,20,10*60_000);
    check(s.get("SELECT 1 FROM users WHERE role='admin'"),503,'Мастер ещё настраивает сеть.');
    check(s.settings().registration,403,'Регистрация временно закрыта.');
    const b=registration.parse(req.body);
    if ('avatar' in b) check(b.avatar===null,400,'Добавьте аватар после регистрации.');
    const secret=await hash(b.pin);
    rt.writable();
    const {user,character}=create(rt,{name:b.name,call_sign:b.call_sign??'',about:'about' in b?b.about:'',avatar:null},secret);
    rt.issue(res,user!,'player',formatPerson(rt,person(rt,character)));
    rt.invalidate('people');
  });
  app.post('/api/auth/login',async(req,res)=>{
    const b=z.object({login:z.string().trim().max(80).default(''),secret:z.string().min(1).max(128),admin:z.boolean().default(false)}).parse(req.body);
    check(b.admin || b.login,400,'Введите позывной или NET ID.');
    const p=b.admin?undefined:findPerson(rt,b.login);
    const target=b.admin?'master':p?.id||callKey(b.login);
    const keys=[`login:host:${req.ip}:${b.admin}`,`login:target:${target}`];
    rt.limit(keys[0],40,5*60_000);
    rt.limit(keys[1],8,5*60_000);
    const user = b.admin ? s.get<{id:number;secret:string}>("SELECT id,secret FROM users WHERE role='admin'") :
      (p?.user_id ? s.get<{id:number;secret:string}>('SELECT id,secret FROM users WHERE id=?',p.user_id):undefined);
    const ok=await verify(b.secret,user?.secret ?? await dummyHash);
    rt.writable();
    check(user && ok,401,b.admin?'Неверный пароль мастера.':'Неверный позывной, NET ID или PIN-код.');
    const current = s.get<{secret:string}>('SELECT secret FROM users WHERE id=?',user.id);
    check(current?.secret===user.secret,401,'Данные входа изменились. Повторите вход.');
    const updated=p?person(rt,p.id):null;
    check(!updated || (updated.active&&!updated.blocked),403,'Аккаунт заблокирован или деактивирован.');
    for (const key of keys) rt.clearLimit(key);
    rt.issue(res,user.id,b.admin?'admin':'player',updated?formatPerson(rt,updated):null);
  });
  app.post('/api/auth/logout',(req,res)=>{
    const session=rt.session(req);
    s.run('DELETE FROM sessions WHERE token=?',session.token);
    rt.disconnectSession(session.token);
    res.clearCookie('nc_session',{path:'/'}).json({ok:true});
  });
  app.get('/api/people',(req,res)=>{
    rt.session(req);
    const term=callKey(search(req.query.q));
    const rows=s.all<Person>(personQuery+' WHERE c.active=1 AND c.blocked=0 AND c.id < ? ORDER BY c.id DESC',before(req))
      .filter(p=> !term || [p.name,p.call_sign,netId(p.id)].some(value=>callKey(value).includes(term))).slice(0,31);
    paged(res,rows.map(p=>formatPerson(rt,p)));
  });
  app.get('/api/people/:id',(req,res)=>{
    const session=rt.session(req);
    const p=person(rt,id.parse(req.params.id));
    check(p.active || session.role==='admin' || !!s.get(`SELECT 1 FROM conversations c JOIN conversation_members a ON a.chat_id=c.id
      JOIN conversation_members b ON b.chat_id=c.id WHERE c.kind='direct' AND a.character=? AND b.character=?`,session.character,p.id),404,'Персонаж недоступен.');
    res.json(formatPerson(rt,p));
  });
  app.get('/api/recipient',(req,res)=>{
    rt.session(req);
    const p=findPerson(rt,name.parse(req.query.name));
    check(p?.active && !p.blocked,404,'Получатель не найден.');
    res.json(formatPerson(rt,p));
  });
  app.patch('/api/profile',(req,res)=>{
    const session=rt.player(req);
    const b=profileEdit.parse(req.body);
    imagePermission(rt,session,b.avatar);
    const p=person(rt,session.character);
    const sign=b.call_sign===undefined?p.call_sign:updateSign(rt,p.id,b.call_sign);
    s.run('UPDATE characters SET name=?,call_sign=?,call_key=?,avatar=?,about=? WHERE id=?',
      b.name??p.name,sign,callKey(sign),b.avatar===undefined?p.avatar:b.avatar,b.about??p.about,p.id);
    res.json(formatPerson(rt,person(rt,session.character)));
    rt.invalidate('people');
  });
  app.get('/api/admin/people',(req,res)=>{
    rt.admin(req);
    const term=callKey(search(req.query.q));
    const filter=z.object({npc:z.enum(['0','1']).transform(Number).optional(),account:z.enum(['0','1']).transform(Number).optional()}).parse(req.query);
    const npc=filter.npc??null;
    const hasAccount=filter.account??null;
    const rows=s.all<Person>(personQuery+' WHERE c.id<? AND (? IS NULL OR c.npc=?) AND (? IS NULL OR (c.user_id IS NOT NULL)=?) ORDER BY c.id DESC',
      before(req),npc,npc,hasAccount,hasAccount)
      .filter(p=>!term || [p.name,p.call_sign,netId(p.id)].some(value=>callKey(value).includes(term))).slice(0,31)
      .map(p=>({...formatPerson(rt,p),balance:p.balance,frozen:p.frozen,active:p.active,blocked:p.blocked,has_account:p.user_id!==null,muted_until:p.muted_until,news_until:p.news_until}));
    paged(res,rows);
  });
  app.post('/api/admin/people',async(req,res)=>{
    const session=rt.admin(req);
    const b=profile.extend({pin:pin.optional(),npc:z.boolean().default(false)}).parse(req.body);
    check(b.npc || b.pin,400,'Введите PIN игрока.');
    const secret=b.pin?await hash(b.pin):null;
    rt.writable();
    rt.admin(req);
    imagePermission(rt,session,b.avatar);
    const result=create(rt,b,secret,session.user,b.npc);
    res.status(201).json(formatPerson(rt,person(rt,result.character)));
    rt.invalidate('people');
    rt.invalidate('admin');
  });
  app.patch('/api/admin/people/:id',async(req,res)=>{
    const session=rt.admin(req);
    const target=id.parse(req.params.id);
    const b=editable.parse(req.body);
    const secret=b.pin ? await hash(b.pin):null;
    rt.writable();
    rt.admin(req);
    imagePermission(rt,session,b.avatar);
    const result=s.tx(()=>{
      const p=person(rt,target);
      const sign=b.call_sign===undefined?p.call_sign:updateSign(rt,p.id,b.call_sign);
      check(p.user_id || secret || b.npc!==false,400,'Задайте PIN, чтобы персонаж получил аккаунт.');
      const user=p.user_id??(secret?s.insert("INSERT INTO users(role,secret) VALUES('player',?)",secret):null);
      const now=Date.now();
      const state={npc:b.npc===undefined?p.npc:Number(b.npc),name:b.name??p.name,call_sign:sign,about:b.about??p.about,avatar:b.avatar===undefined?p.avatar:b.avatar,
        active:b.active===undefined?p.active:Number(b.active), blocked:b.blocked===undefined?p.blocked:Number(b.blocked),
        muted_until:b.muteMinutes===undefined?p.muted_until:(b.muteMinutes?now+b.muteMinutes*60_000:0),
        news_until:b.newsMinutes===undefined?p.news_until:(b.newsMinutes?now+b.newsMinutes*60_000:0)};
      const previous=Object.fromEntries(Object.keys(state).map(key=>[key,p[key as keyof Person]]));
      s.run('UPDATE characters SET name=?,call_sign=?,call_key=?,about=?,avatar=?,active=?,blocked=?,muted_until=?,news_until=?,npc=?,user_id=? WHERE id=?',
        state.name,state.call_sign,callKey(sign),state.about,state.avatar,state.active,state.blocked,state.muted_until,state.news_until,state.npc,user,target);
      if (secret && p.user_id) s.run('UPDATE users SET secret=? WHERE id=?',secret,p.user_id);
      const revoke=!!p.user_id && (!!secret||!state.active||!!state.blocked);
      if (revoke) s.run('DELETE FROM sessions WHERE user_id=?',p.user_id);
      s.log(session.user,secret?'Изменение персонажа и сброс PIN':'Изменение персонажа',netId(target),previous,state);
      return {revoke,user:p.user_id,retireActor:!!user&&!p.user_id};
    });
    if(result.revoke) rt.disconnectUser(result.user!);
    if(result.retireActor) rt.clearActor(target);
    res.json(formatPerson(rt,person(rt,target)));
    rt.invalidate('people'); rt.invalidate('admin');
  });
  app.post('/api/admin/people/:id/revoke',(req,res)=>{
    const session=rt.admin(req);
    const p=person(rt,id.parse(req.params.id));
    check(p.user_id,400,'Для NPC нет отдельных сессий.');
    s.tx(()=>{
      const result=s.run('DELETE FROM sessions WHERE user_id=?',p.user_id);
      s.log(session.user,'Завершение сессий',netId(p.id),{sessions:Number(result.changes)},{sessions:0});
    });
    rt.disconnectUser(p.user_id);
    res.json({ok:true});
  });
  app.get('/api/notices',(req,res)=>{
    const session=rt.player(req);
    const rows=s.all<{id:number}>('SELECT id,kind,title,body,href,seen,created_at FROM notifications WHERE character=? AND id<? ORDER BY id DESC LIMIT 31',session.character,before(req));
    res.json({...((rows.length>30)?{items:rows.slice(0,30),next:rows[29].id}:{items:rows,next:null}),
      unread:s.get<{n:number}>('SELECT count(*) n FROM notifications WHERE character=? AND seen=0',session.character)?.n});
  });
  app.patch('/api/notices',(req,res)=>{
    const session=rt.player(req);
    const b=z.object({id:id.optional()}).parse(req.body);
    s.run('UPDATE notifications SET seen=1 WHERE character=? AND (? IS NULL OR id=?)',session.character,b.id??null,b.id??null);
    res.json({ok:true});
    rt.invalidate('notices',[session.character]);
  });
  app.post('/api/admin/system',(req,res)=>{
    const session=rt.admin(req);
    const b=z.object({text:z.string().trim().min(1).max(1000),character:id.optional()}).parse(req.body);
    if (b.character) person(rt,b.character,true);
    const targets=b.character?[b.character]:s.all<{id:number}>('SELECT id FROM characters WHERE active=1 AND user_id IS NOT NULL').map(x=>x.id);
    s.tx(()=>{
      for (const target of targets) notify(s,target,'system','Сообщение NETWATCH',b.text,'/profile');
      s.log(session.user,'Системное уведомление',b.character?netId(b.character):'Все игроки',null,b.text);
    });
    rt.invalidate('notices',targets);
    res.json({ok:true});
  });
  app.get('/api/admin/logs',(req,res)=>{
    rt.admin(req);
    const query=like(search(req.query.q));
    paged(res,s.all<{id:number}>(`SELECT * FROM admin_logs WHERE id<? AND (action LIKE ? ESCAPE '\\' OR object LIKE ? ESCAPE '\\' OR reason LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT 31`,before(req),query,query,query));
  });
}
export async function setupAdmin(rt:Runtime, value:string) {
  const secret=await hash(password.parse(value));
  rt.store.tx(()=>{
    check(!rt.store.get("SELECT 1 FROM users WHERE role='admin'"),409,'Пароль мастера уже настроен.');
    rt.store.run("INSERT INTO users(role,secret) VALUES('admin',?)",secret);
  });
}
export function paymentRecipient(rt:Runtime, value:number|string) {
  const p=typeof value==='number'?person(rt,value):findPerson(rt,value);
  check(p?.active && !p.blocked,404,'Получатель не найден.');
  return p;
}
export const recipientSchema=z.union([z.number().int().positive(),name]);
