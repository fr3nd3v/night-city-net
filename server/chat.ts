import {z} from 'zod';
import {characterLabel,type Chat,type Message} from '../shared/model.js';
import type {Runtime,Session} from './runtime.js';
import {formatPerson,imagePermission,person} from './people.js';
import {attachment,before,callKey,check,id,labelSql,like,name,netId,once,paged,requestKey,search} from './util.js';
import {ledger} from './bank.js';
import {notify} from './events.js';

type Room={id:number;kind:Chat['kind'];title:string;avatar:string|null;owner:number|null};
type MessageRow=Omit<Message,'transaction'> & {transaction_id:number|null};
const body=z.string().trim().max(3000);
const messageQuery=`SELECT m.id,m.chat_id,m.sender,${labelSql('c')} author,c.npc author_npc,c.avatar,m.kind,m.body,m.image,m.created_at,m.deleted,m.transaction_id
  FROM messages m LEFT JOIN characters c ON c.id=m.sender`;
function room(rt:Runtime, chat:number) {
  const value=rt.store.get<Room>('SELECT * FROM conversations WHERE id=?',chat);
  check(value,404,'Чат недоступен.');
  return value;
}
function maintainRoom(rt:Runtime, join:Room, character:number) {
  check(rt.store.get('SELECT 1 FROM conversation_members WHERE chat_id=? AND character=?',join.id,character),403,'Нет доступа к чату.');
  check(join.kind!=='global'||rt.store.settings().globalChat,403,'Общий канал временно закрыт.');
}
function members(rt:Runtime, chat:number) {
  return rt.store.all<{character:number}>('SELECT character FROM conversation_members WHERE chat_id=?',chat).map(x=>x.character);
}
export function direct(rt:Runtime, sender:number, target:number) {
  check(sender!==target,400,'Нельзя открыть диалог с собой.');
  person(rt,target,true);
  const pair=[sender,target].sort((a,b)=>a-b).join(':');
  return rt.store.tx(()=>{
    const old=rt.store.get<{id:number}>('SELECT id FROM conversations WHERE pair=?',pair);
    if(old) return old.id;
    const chat=rt.store.insert("INSERT INTO conversations(kind,title,pair,created_at) VALUES('direct','',?,?)",pair,Date.now());
    rt.store.run('INSERT INTO conversation_members(chat_id,character) VALUES(?,?),(?,?)',chat,sender,chat,target);
    return chat;
  });
}
function displayRoom(rt:Runtime, chat:Room, character?:number):Chat {
  const s=rt.store;
  const peerId=chat.kind==='direct' && character ? members(rt,chat.id).find(x=>x!==character):null;
  const peer=peerId?person(rt,peerId):null;
  const last=s.get<{body:string;kind:Message['kind'];image:string|null;created_at:number}>(`SELECT body,kind,image,created_at FROM messages
    WHERE chat_id=? AND deleted=0 ORDER BY id DESC LIMIT 1`,chat.id);
  const label=chat.kind==='direct'&&!peer?members(rt,chat.id).map(x=>person(rt,x).call_sign).join(' / '):chat.title;
  return {...chat,title:peer?characterLabel(formatPerson(rt,peer)):label,avatar:peer?.avatar??chat.avatar, peer:peer?.id??null,
    peer_npc:peer?.npc??0,last_at:last?.created_at??null,peer_net:peer?netId(peer.id):null,online:peer ? rt.isOnline(peer.id):false,
    unread:character?(s.get<{n:number}>(`SELECT count(*) n FROM messages m JOIN conversation_members cm ON cm.chat_id=m.chat_id
      WHERE m.chat_id=? AND cm.character=? AND m.id>cm.read_through AND m.deleted=0 AND (m.sender IS NULL OR m.sender<>?)`,
      chat.id,character,character)?.n??0):0,
    last:last?(last.kind==='transfer'?'Перевод Эдди':last.body || 'Изображение'):null};
}
function displayMessage(rt:Runtime,row:MessageRow,admin=false):Message {
  const {transaction_id,...value}=row;
  if(value.deleted&&!admin) return {...value,body:'Сообщение удалено мастером',image:null,kind:'text'};
  return {...value,transaction:transaction_id?ledger(rt,transaction_id):undefined};
}
const message=z.object({body:body.default(''),image:attachment.default(null),key:requestKey}).refine(b=>!!(b.body||b.image),{message:'Введите сообщение или добавьте изображение.'});
function send(rt:Runtime,session:Session,chat:Room,as:number|null,b:z.infer<typeof message>) {
  const s=rt.store;
  if(as) {
    maintainRoom(rt,chat,as);
    const p=person(rt,as,true);
    check(session.role==='admin'||chat.kind!=='global'||p.muted_until<=Date.now(),403,'Мастер временно ограничил отправку сообщений в общем канале.');
    if (chat.kind==='direct') for (const peer of members(rt,chat.id)) if(peer!==as) person(rt,peer,true);
  }
  imagePermission(rt,session,b.image);
  const targets=members(rt,chat.id);
  const result=s.tx(()=>{
    const request=once(s,`chat:${session.user}:${as}`,b.key,{chat:chat.id,...b});
    if (request.old) return {id:request.old,fresh:false};
    const msg=s.insert('INSERT INTO messages(chat_id,sender,kind,body,image,created_at) VALUES(?,?,?,?,?,?)',chat.id,as,as?'text':'system',b.body,b.image,Date.now());
    if(chat.kind!=='global'||!as){
      const author=as?person(rt,as).call_sign:'NETWATCH';
      for (const target of targets) {
        if(target!==as) notify(s,target,as?'message':'system',chat.kind==='group'?chat.title:author,b.body||'Изображение',`/net?chat=${chat.id}`);
      }
    }
    if(session.role==='admin') s.log(session.user,as?'Сообщение от NPC':'Системное сообщение',`Чат #${chat.id} / #${msg}`,null,{author:as,body:b.body,image:b.image});
    return {id:request.save(msg),fresh:true};
  });
  if(result.fresh) {
    rt.invalidate('chat',targets);
    if(chat.kind!=='global'||!as) rt.invalidate('notices',targets);
  }
  return displayMessage(rt,s.get<MessageRow>(messageQuery+' WHERE m.id=?',result.id)!);
}
export function chats(rt:Runtime) {
  const {app,store:s}=rt;
  app.get('/api/chats',(req,res)=>{
    const {character}=rt.player(req);
    const term=callKey(search(req.query.q));
    const cursor=before(req);
    const rooms=s.all<Room&{peer_name:string|null;peer_sign:string|null;peer_id:number|null}>(`
      SELECT c.*,p.name peer_name,p.call_sign peer_sign,p.id peer_id FROM conversations c
      JOIN conversation_members cm ON cm.chat_id=c.id AND cm.character=?
      LEFT JOIN conversation_members dm ON c.kind='direct' AND dm.chat_id=c.id AND dm.character<>cm.character
      LEFT JOIN characters p ON p.id=dm.character
      LEFT JOIN messages m ON m.id=(SELECT id FROM messages WHERE chat_id=c.id AND deleted=0 ORDER BY id DESC LIMIT 1)
      WHERE c.kind<>'global' OR ?=1
      ORDER BY m.created_at DESC,m.id DESC,c.id DESC`,character,Number(s.settings().globalChat))
      .filter(r=>!term||[r.title,r.peer_name,r.peer_sign,r.peer_id?netId(r.peer_id):null]
        .some(value=>value&&callKey(value).includes(term)));
    const start=rooms.findIndex(r=>r.id===cursor)+1;
    paged(res,rooms.slice(start,start+31).map(r=>displayRoom(rt,r,character)));
  });
  app.get('/api/chats/:id',(req,res)=>{
    const {character}=rt.player(req);
    const chat=room(rt,id.parse(req.params.id)); maintainRoom(rt,chat,character);
    res.json({...displayRoom(rt,chat,character),members:members(rt,chat.id).map(x=>formatPerson(rt,person(rt,x)))});
  });
  app.post('/api/chats/direct',(req,res)=>{
    const {character}=rt.player(req);
    const {target}=z.object({target:id}).parse(req.body);
    const chat=direct(rt,character,target);
    rt.invalidate('chat',[character,target]);
    res.json({id:chat});
  });
  app.post('/api/chats/group',(req,res)=>{
    const session=rt.player(req);
    check(s.settings().groups,403,'Создание групп временно отключено.');
    const b=z.object({title:name,avatar:attachment.default(null),members:z.array(id).max(100).default([])}).parse(req.body);
    imagePermission(rt,session,b.avatar);
    const targets=[...new Set([session.character,...b.members])];
    const chat=s.tx(()=>{
      const chat=s.insert("INSERT INTO conversations(kind,title,avatar,owner,created_at) VALUES('group',?,?,?,?)",b.title,b.avatar,session.character,Date.now());
      for(const member of targets) {
        person(rt,member,true);
        s.run('INSERT INTO conversation_members(chat_id,character) VALUES(?,?)',chat,member);
      }
      return chat;
    });
    rt.invalidate('chat',targets);
    res.status(201).json({id:chat});
  });
  app.patch('/api/chats/:id/group',(req,res)=>{
    const session=rt.player(req);
    const chat=room(rt,id.parse(req.params.id));
    maintainRoom(rt,chat,session.character);
    check(chat.kind==='group' && chat.owner===session.character,403,'Группой управляет её создатель.');
    const b=z.object({title:name.optional(),avatar:attachment.optional(),invite:id.optional(),remove:id.optional(),invites:z.array(id).max(100).default([]),removals:z.array(id).max(100).default([])}).parse(req.body);
    imagePermission(rt,session,b.avatar);
    const invites=new Set([...b.invites,...(b.invite?[b.invite]:[])]);
    const removals=new Set([...b.removals,...(b.remove?[b.remove]:[])]);
    check(!removals.has(session.character),400,'Для выхода используйте кнопку «Покинуть группу».');
    s.tx(()=>{
      for(const invited of invites) {
        person(rt,invited,true);
        s.run('INSERT OR IGNORE INTO conversation_members(chat_id,character,read_through) VALUES(?,?,COALESCE((SELECT max(id) FROM messages WHERE chat_id=?),0))',chat.id,invited,chat.id);
      }
      for(const removed of removals) s.run('DELETE FROM conversation_members WHERE chat_id=? AND character=?',chat.id,removed);
      s.run('UPDATE conversations SET title=?,avatar=? WHERE id=?',b.title??chat.title,b.avatar===undefined?chat.avatar:b.avatar,chat.id);
    });
    rt.invalidate('chat',[...members(rt,chat.id),...removals]);
    res.json({ok:true});
  });
  app.delete('/api/chats/:id/membership',(req,res)=>{
    const {character}=rt.player(req);
    const chat=room(rt,id.parse(req.params.id));
    maintainRoom(rt,chat,character);
    check(chat.kind==='group',400,'Покинуть можно только группу.');
    s.tx(()=>{
      s.run('DELETE FROM conversation_members WHERE chat_id=? AND character=?',chat.id,character);
      if(character===chat.owner) s.run('UPDATE conversations SET owner=(SELECT min(character) FROM conversation_members WHERE chat_id=?) WHERE id=?',chat.id,chat.id);
    });
    rt.invalidate('chat',[character,...members(rt,chat.id)]);
    res.json({ok:true});
  });
  app.get('/api/chats/:id/messages',(req,res)=>{
    const {character}=rt.player(req);
    const chat=room(rt,id.parse(req.params.id)); maintainRoom(rt,chat,character);
    const after=req.query.after===undefined?null:id.parse(req.query.after);
    const query=after===null?' AND m.id<? ORDER BY m.id DESC':' AND m.id>? ORDER BY m.id ASC';
    const rows=s.all<MessageRow>(messageQuery+' WHERE m.chat_id=?'+query+' LIMIT 31',chat.id,after??before(req));
    paged(res,rows.map(row=>displayMessage(rt,row)));
  });
  app.patch('/api/chats/:id/read',(req,res)=>{
    const {character}=rt.player(req);
    const chat=room(rt,id.parse(req.params.id)); maintainRoom(rt,chat,character);
    const b=z.object({through:id}).parse(req.body);
    check(s.get('SELECT 1 FROM messages WHERE id=? AND chat_id=?',b.through,chat.id),400,'Сообщение недоступно.');
    const updated=s.run('UPDATE conversation_members SET read_through=? WHERE chat_id=? AND character=? AND read_through<?',b.through,chat.id,character,b.through);
    if(updated.changes) rt.invalidate('reads',[character]);
    res.json({ok:true});
  });
  app.post('/api/chats/:id/messages',(req,res)=>{
    const session=rt.player(req);
    res.status(201).json(send(rt,session,room(rt,id.parse(req.params.id)),session.character,message.parse(req.body)));
  });
  app.post('/api/admin/npc/:id/direct',(req,res)=>{
    const session=rt.admin(req);
    const npc=person(rt,id.parse(req.params.id),true);
    check(npc.npc&&!npc.user_id,403,'Выберите персонажа мастера.');
    const {target}=z.object({target:id}).parse(req.body);
    const chat=direct(rt,npc.id,target);
    s.log(session.user,'Диалог от NPC',`Чат #${chat}`,null,{npc:npc.id,target});
    rt.invalidate('chat',[npc.id,target]);
    res.json({id:chat});
  });
  app.get('/api/admin/chats',(req,res)=>{
    rt.admin(req);
    const character=req.query.character===undefined?null:id.parse(req.query.character);
    const rooms=s.all<Room>(`SELECT c.* FROM conversations c WHERE c.id<? AND (? IS NULL OR EXISTS
      (SELECT 1 FROM conversation_members cm WHERE cm.chat_id=c.id AND cm.character=?)) ORDER BY c.id DESC LIMIT 31`,before(req),character,character);
    paged(res,rooms.map(r=>({...displayRoom(rt,r,character??undefined),members:members(rt,r.id)})));
  });
  app.get('/api/admin/messages',(req,res)=>{
    rt.admin(req);
    const chat=req.query.chat===undefined?null:id.parse(req.query.chat);
    const char=req.query.character===undefined?null:id.parse(req.query.character);
    const date=req.query.from===undefined?null:z.coerce.number().int().nonnegative().parse(req.query.from);
    const until=req.query.until===undefined?null:z.coerce.number().int().nonnegative().parse(req.query.until);
    const term=like(search(req.query.q));
    paged(res,s.all<MessageRow>(messageQuery+` WHERE m.id<? AND (? IS NULL OR m.chat_id=?) AND (? IS NULL OR m.sender=?)
      AND (? IS NULL OR m.created_at>=?) AND (? IS NULL OR m.created_at<?) AND m.body LIKE ? ESCAPE '\\'
      ORDER BY m.id DESC LIMIT 31`,before(req),chat,chat,char,char,date,date,until,until,term).map(row=>displayMessage(rt,row,true)));
  });
  app.post('/api/admin/chats/:id/messages',(req,res)=>{
    const session=rt.admin(req);
    const b=z.intersection(message,z.object({npc:id.optional()})).parse(req.body);
    if(b.npc) {
      const actor=person(rt,b.npc,true);
      check(actor.npc&&!actor.user_id,403,'Выберите персонажа мастера.');
    }
    res.status(201).json(send(rt,session,room(rt,id.parse(req.params.id)),b.npc??null,b));
  });
  app.delete('/api/admin/messages/:id',(req,res)=>{
    const session=rt.admin(req);
    const value=id.parse(req.params.id);
    const row=s.get<MessageRow>(messageQuery+' WHERE m.id=?',value);
    check(row,404,'Сообщение недоступно.');
    s.tx(()=>{
      if(!row.deleted) {
        s.run('UPDATE messages SET deleted=1 WHERE id=?',value);
        s.log(session.user,'Удаление сообщения',`Сообщение #${value}`,{chat:row.chat_id,body:row.body,image:row.image},{deleted:true});
      }
    });
    rt.invalidate('chat',members(rt,row.chat_id));
    res.json({ok:true});
  });
}
