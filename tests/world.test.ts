import {afterEach,describe,expect,it} from 'vitest';
import {io,type Socket} from 'socket.io-client';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {categories,type Post} from '../shared/model';
import {cid,login,master,opts,pin,pixel,player,realm,testKey,type Auth,type World} from './harness';

let w:World;
afterEach(async()=>{if(w)await w.stop();});
const grant=(boss:Auth,character:number,amount:number,key=testKey())=>w.http.post('/api/admin/bank').set(opts(boss))
  .send({action:'grant',character,amount,memo:'Награда за сцену',key});
const wallet=(auth:Auth)=>w.http.get('/api/wallet').set(opts(auth)).expect(200);
const tx=(auth:Auth)=>w.http.get('/api/transactions').set(opts(auth)).expect(200);
const transfer=(sender:Auth,recipient:number|string,amount:number,key=testKey(),chat?:number)=>w.http.post('/api/wallet/transfer').set(opts(sender)).send({recipient,amount,key,chat});
const direct=(from:Auth,to:Auth)=>w.http.post('/api/chats/direct').set(opts(from)).send({target:cid(to)}).expect(200);
const send=(actor:Auth,chat:number,body:string,image?:string,key=testKey())=>w.http.post('/api/chats/'+chat+'/messages').set(opts(actor)).send({body,image,key});
const getChat=(actor:Auth,chat:number)=>w.http.get('/api/chats/'+chat+'/messages').set(opts(actor));
const post=(actor:Auth,title:string,extra:Record<string,unknown>={})=>w.http.post('/api/news').set(opts(actor)).send({title,body:'Текст '+title,category:categories[0],...extra});
const connect=async (auth:Auth)=>{
  const socket=io(w.origin,{extraHeaders:{Cookie:auth.cookie},auth:{csrf:auth.csrf},transports:['websocket'],reconnection:false,timeout:3000});
  await Promise.race([once(socket,'connect'),once(socket,'connect_error').then(([e])=>Promise.reject(e))]);
  return socket;
};
function waitFor(socket:Socket,kind:string){
  return new Promise<void>((resolve,reject)=>{
    const timeout=setTimeout(()=>{socket.off('refresh',receive);reject(new Error('Нет события '+kind));},2500);
    function receive(tag:string){if(tag===kind){clearTimeout(timeout);socket.off('refresh',receive);resolve();}}
    socket.on('refresh',receive);
  });
}
describe('Учётные записи и полномочия',()=>{
  it('регистрирует игрока, выдаёт NET ID, проверяет PIN, CSRF, профиль и права мастера',async()=>{
    w=await realm();
    const boss=await master(w), a=await player(w,'Ghost');
    expect(a.identity.character?.net_id).toBe('NC-0001');
    expect((await wallet(a)).body.balance).toBe(0);
    await w.http.post('/api/auth/register').send({name:'Дубликат',call_sign:'gHoSt',pin,confirm:pin}).expect(409);
    await w.http.post('/api/auth/login').send({login:'ghost',secret:'000000'}).expect(401);
    const other=await login(w,'NC-0001');
    await login(w,'GHOST');
    await w.http.get('/api/admin/dashboard').set(opts(a)).expect(403);
    await w.http.post('/api/admin/people').set(opts(a)).send({npc:true,name:'Мастер',call_sign:'master'}).expect(403);
    await w.http.patch('/api/profile').set('Cookie',a.cookie).send({about:'Без токена'}).expect(403);
    await w.http.patch('/api/profile').set({...opts(a),Origin:'http://wrong.example'}).send({about:'Другой источник'}).expect(403);
    await w.http.patch('/api/profile').set(opts(a)).send({about:'Оператор',avatar:null,role:'admin',balance:900}).expect(200);
    expect((await wallet(a)).body.balance).toBe(0);
    await w.http.get('/api/people/'+cid(a)).set(opts(boss)).expect(200).expect(({body})=>expect(body.balance).toBeUndefined());
    await w.http.patch('/api/admin/people/'+cid(a)).set(opts(boss)).send({pin:'889700'}).expect(200);
    await w.http.get('/api/me').set(opts(other)).expect(401);
    await login(w,'ghost','889700');
    await w.http.patch('/api/admin/people/'+cid(a)).set(opts(boss)).send({blocked:true}).expect(200);
    await w.http.post('/api/auth/login').send({login:'ghost',secret:'889700'}).expect(403);
    await w.http.patch('/api/admin/people/'+cid(a)).set(opts(boss)).send({blocked:false}).expect(200);
    const b=await login(w,'ghost','889700');
    await w.http.post('/api/admin/people/'+cid(a)+'/revoke').set(opts(boss)).expect(200);
    await w.http.get('/api/me').set(opts(b)).expect(401);
    const again=await login(w,'ghost','889700');
    await w.http.post('/api/auth/logout').set(opts(again)).expect(200);
    await w.http.get('/api/me').set(opts(again)).expect(401);
    await w.http.patch('/api/admin/settings').set(opts(boss)).send({registration:false}).expect(200);
    await w.http.post('/api/auth/register').send({name:'Новый',call_sign:'New',pin,confirm:pin}).expect(403);
  });
  it('регистрирует по имени и PIN, а статус NPC не меняет доступ к аккаунту',async()=>{
    w=await realm();
    const boss=await master(w);
    await w.http.patch('/api/admin/settings').set(opts(boss)).send({startingBalance:30}).expect(200);
    await w.http.post('/api/auth/register').send({name:'Вектор',pin:'12345'}).expect(400);
    const registered=await w.http.post('/api/auth/register').send({name:'Вектор',pin:'0421',npc:true}).expect(200);
    expect(registered.body.character).toMatchObject({name:'Вектор',net_id:'NC-0001',npc:0});
    expect(registered.headers['set-cookie'][0]).toMatch(/Max-Age=.*HttpOnly.*SameSite=Strict/);
    const a=await login(w,'NC-0001','0421'), b=await player(w,'Marshal');
    await w.http.patch('/api/admin/people/'+cid(a)).set(opts(boss)).send({npc:true}).expect(200);
    await w.http.get('/api/admin/dashboard').set(opts(a)).expect(403);
    await w.http.post('/api/admin/actor').set(opts(boss)).send({actor:cid(a)}).expect(403);
    await w.http.patch('/api/profile').set(opts(a)).send({name:'Вектор Норд',call_sign:'North',about:'В порту',npc:false}).expect(200)
      .expect(({body})=>expect(body).toMatchObject({name:'Вектор Норд',call_sign:'North',npc:1}));
    const chat=(await direct(b,a)).body.id;
    await send(a,chat,'На связи').expect(201);
    const dialogs=await w.http.get('/api/chats?q=вектор').set(opts(b)).expect(200);
    expect(dialogs.body.items[0]).toMatchObject({id:chat,peer_npc:1,title:'North',last:'На связи',unread:1});
    expect(dialogs.body.items[0].last_at).toBeGreaterThan(0);
    expect((await getChat(b,chat).expect(200)).body.items[0]).toMatchObject({author:'North',author_npc:1});
    await transfer(a,cid(b),7,testKey(),chat).expect(200);
    expect((await wallet(a)).body.balance).toBe(23);
    expect((await w.http.get('/api/notices').set(opts(a)).expect(200)).body.items).toEqual(expect.arrayContaining([expect.objectContaining({kind:'outgoing'})]));
    await w.http.patch('/api/admin/people/'+cid(a)).set(opts(boss)).send({npc:false}).expect(200);
    await w.http.get('/api/me').set(opts(a)).expect(200).expect(({body})=>expect(body.character.npc).toBe(0));
    await w.http.patch('/api/admin/settings').set(opts(boss)).send({registration:false}).expect(200);
    await w.http.post('/api/auth/register').send({name:'Другой',pin:'1234'}).expect(403);
    await login(w,'North','0421');
  });
  it('ограничивает число неверных попыток одного аккаунта',async()=>{
    w=await realm();
    const a=await player(w,'Volt');
    for(let attempt=0;attempt<8;attempt++)await w.http.post('/api/auth/login').send({login:attempt%2?'Volt':a.identity.character?.net_id,secret:'000000'}).expect(401);
    await w.http.post('/api/auth/login').send({login:'Volt',secret:pin}).expect(429);
  });
});
describe('Игровой банк',()=>{
  it('учитывает начисления, списания, массовые операции, заморозку и компенсации',async()=>{
    w=await realm();
    const boss=await master(w), a=await player(w,'Chalk'), b=await player(w,'Bolt');
    await grant(boss,cid(a),2500).expect(200);
    async function adjust(action:string,input:Record<string,unknown>){
      return w.http.post('/api/admin/bank').set(opts(boss)).send({action,memo:'Проверка мастера',key:testKey(),...input});
    }
    await (await adjust('debit',{character:cid(a),amount:500}));
    expect((await wallet(a)).body.balance).toBe(2000);
    expect((await adjust('set',{character:cid(a),amount:3000})).status).toBe(200);
    expect((await adjust('grant',{characters:[cid(a),cid(a),cid(b)],amount:100})).status).toBe(200);
    expect((await adjust('grant',{all:true,amount:50})).status).toBe(200);
    expect((await wallet(a)).body.balance).toBe(3150);
    expect((await wallet(b)).body.balance).toBe(150);
    expect((await adjust('freeze',{character:cid(a)})).status).toBe(200);
    await transfer(a,cid(b),10).expect(409);
    expect((await adjust('unfreeze',{character:cid(a)})).status).toBe(200);
    const moved=await transfer(a,b.identity.character!.net_id,3000).expect(200);
    expect((await adjust('debit',{character:cid(b),amount:250})).status).toBe(200);
    expect((await adjust('reverse',{transaction:moved.body.id})).status).toBe(409);
    await grant(boss,cid(b),200).expect(200);
    const reverse=await adjust('reverse',{transaction:moved.body.id});
    expect(reverse.status).toBe(200);
    expect(reverse.body.transaction.reversal_of).toBe(moved.body.id);
    expect((await adjust('reverse',{transaction:moved.body.id})).status).toBe(409);
    expect((await tx(a)).body.items.find((entry:{id:number})=>entry.id===moved.body.id).reversed).toBe(1);
    expect((await wallet(a)).body.balance).toBe(3150);
    expect((await adjust('transfer',{character:cid(a),recipient:cid(b),amount:12})).status).toBe(200);
    const audit=(await w.http.get('/api/admin/logs').set(opts(boss)).expect(200)).body.items;
    expect(audit.find((entry:{action:string})=>entry.action==='Банк / adjust').previous).toContain('2000');
  });
  it('отклоняет недопустимые суммы, гонки и изменение исходного запроса',async()=>{
    w=await realm();
    const boss=await master(w), a=await player(w,'Quartz'), b=await player(w,'Pixie'), c=await player(w,'Rhino');
    await grant(boss,cid(a),100).expect(200);
    await transfer(a,cid(b),-1).expect(400);
    await transfer(a,cid(b),0).expect(400);
    await transfer(a,cid(b),1.25).expect(400);
    await transfer(a,cid(a),1).expect(400);
    await transfer(a,cid(b),101).expect(409);
    await w.http.post('/api/wallet/quote').set(opts(a)).send({recipient:'Pixie',amount:25}).expect(200).expect(({body})=>expect(body.balance).toBe(75));
    const key=testKey();
    const responses=await Promise.all([transfer(a,cid(b),70,key),transfer(a,cid(b),70,key),transfer(a,cid(c),70)]);
    expect(responses[0].status).toBe(responses[1].status);
    if(responses[0].status===200){
      expect(responses[0].body.id).toBe(responses[1].body.id);
      await transfer(a,cid(b),1,key).expect(409);
      expect(responses[2].status).toBe(409);
    }else expect(responses[2].status).toBe(200);
    expect((await wallet(a)).body.balance).toBe(30);
    expect((await tx(a)).body.items.filter((row:{kind:string})=>row.kind==='transfer')).toHaveLength(1);
    await w.http.get('/api/qr?mode=pay').set(opts(a)).expect(200).expect('Content-Type',/png/);
    await w.http.get('/api/qr?mode=join').set(opts(a)).expect(403);
    await w.http.get('/api/qr?mode=join').set(opts(boss)).expect(200);
  });
});
describe('Диалоги, присутствие и медиа',()=>{
  it('сохраняет диалог, подтверждённые карточки, непрочитанное и защищает приватные изображения',async()=>{
    w=await realm();
    const boss=await master(w), a=await player(w,'Ruby'), b=await player(w,'Hound'), c=await player(w,'Outsider');
    const client=await connect(b);
    try{
      const chat=(await direct(a,b)).body.id;
      await getChat(c,chat).expect(403);
      const uploaded=await w.http.post('/api/attachments').set(opts(a)).set('Content-Type','application/octet-stream').send(pixel).expect(201);
      const image=uploaded.body.id;
      await w.http.get('/api/attachments/'+image).set(opts(b)).expect(404);
      const live=waitFor(client,'chat');
      const key=testKey();
      const posted=await send(a,chat,'Встретимся в доках',image,key).expect(201);
      await live;
      await send(a,chat,'Встретимся в доках',image,key).expect(201).expect(({body})=>expect(body.id).toBe(posted.body.id));
      await w.http.get('/api/attachments/'+image).set(opts(b)).expect(200).expect('Content-Type',/webp/);
      await w.http.get('/api/attachments/'+image).set(opts(c)).expect(404);
      const over=(await w.http.get('/api/chats').set(opts(b)).expect(200)).body.items;
      expect(over.find((x:{id:number})=>x.id===chat).unread).toBe(1);
      const device=await login(w,'Hound');
      expect((await w.http.get('/api/chats').set(opts(device))).body.items.find((x:{id:number})=>x.id===chat).unread).toBe(1);
      await w.http.patch('/api/chats/'+chat+'/read').set(opts(b)).send({through:posted.body.id}).expect(200);
      await grant(boss,cid(a),100).expect(200);
      const transaction=await transfer(a,cid(b),25,testKey(),chat).expect(200);
      const history=(await getChat(b,chat).expect(200)).body.items;
      expect(history[0].transaction.id).toBe(transaction.body.id);
      expect((await w.http.get('/api/notices').set(opts(b))).body.items.some((n:{kind:string})=>n.kind==='incoming')).toBe(true);
      await w.http.delete('/api/admin/messages/'+posted.body.id).set(opts(boss)).expect(200);
      expect((await getChat(b,chat)).body.items[1].body).toBe('Сообщение удалено мастером');
      expect((await w.http.get('/api/admin/messages?chat='+chat).set(opts(boss))).body.items[1].body).toBe('Встретимся в доках');
      await w.http.get('/api/attachments/'+image).set(opts(b)).expect(404);
      await w.http.post('/api/attachments').set(opts(a)).set('Content-Type','application/octet-stream').send(Buffer.from('<svg onload=alert(1) />')).expect(400);
    }finally{client.disconnect();}
  });
  it('создаёт группу и NPC, принимает общий канал, хранит пропущенные сообщения и снимает доступ после выхода',async()=>{
    w=await realm();
    const boss=await master(w), a=await player(w,'Kite'), b=await player(w,'Razor'), c=await player(w,'Talon');
    const joined=await w.http.post('/api/chats/group').set(opts(a)).send({title:'Ночная бригада',members:[cid(b)]}).expect(201);
    const team=joined.body.id;
    await send(b,team,'Принято').expect(201);
    await getChat(c,team).expect(403);
    await w.http.patch('/api/chats/'+team+'/group').set(opts(a)).send({invite:cid(c)}).expect(200);
    await send(c,team,'Подключился').expect(201);
    await w.http.delete('/api/chats/'+team+'/membership').set(opts(c)).expect(200);
    await getChat(c,team).expect(403);
    const last=(await send(a,1,'Всем привет').expect(201)).body.id;
    const other=(await send(b,1,'Общий канал открыт').expect(201)).body.id;
    expect((await w.http.get('/api/chats/1/messages?after='+last).set(opts(a))).body.items[0].id).toBe(other);
    await w.http.patch('/api/admin/people/'+cid(a)).set(opts(boss)).send({muteMinutes:4}).expect(200);
    await send(a,1,'Ограничено').expect(403);
    const npc=(await w.http.post('/api/admin/people').set(opts(boss)).send({npc:true,name:'Фиксер',call_sign:'Relay'}).expect(201)).body.id;
    await w.http.post('/api/admin/actor').set(opts(a)).send({actor:npc}).expect(403);
    await w.http.post('/api/admin/actor').set(opts(boss)).send({actor:npc}).expect(200);
    expect((await w.http.get('/api/people/'+npc).set(opts(a))).body.online).toBe(true);
    const dm=(await w.http.post('/api/admin/npc/'+npc+'/direct').set(opts(boss)).send({target:cid(a)}).expect(200)).body.id;
    await w.http.post('/api/admin/chats/'+dm+'/messages').set(opts(boss)).send({npc,body:'Есть работа',key:testKey()}).expect(201);
    expect((await getChat(a,dm)).body.items[0].author).toBe('Relay');
    expect((await w.http.get('/api/people/'+npc).set(opts(a))).body.npc).toBe(1);
    await w.http.patch('/api/admin/people/'+npc).set(opts(boss)).send({pin:'0277'}).expect(200);
    const actualNpc=await login(w,'Relay','0277');
    expect(cid(actualNpc)).toBe(npc);
    expect((await getChat(actualNpc,dm)).body.items[0].author).toBe('Relay');
    await w.http.post('/api/admin/actor').set(opts(boss)).send({actor:npc}).expect(403);
    await w.http.post('/api/admin/system').set(opts(boss)).send({text:'Проверка',character:cid(a)}).expect(200);
    expect((await w.http.get('/api/notices').set(opts(a))).body.items.some((n:{body:string})=>n.body==='Проверка')).toBe(true);
  });
});
describe('Лента',()=>{
  it('проверяет авторство, комментарии, NPC, агентства, пины, срочность и восстановление',async()=>{
    w=await realm();
    const boss=await master(w), a=await player(w,'Silver'), b=await player(w,'Flint');
    const normal=(await post(a,'Новости доков').expect(201)).body.id;
    const upload=(await w.http.post('/api/attachments').set(opts(a)).set('Content-Type','application/octet-stream').send(pixel).expect(201)).body.id;
    await w.http.patch('/api/news/'+normal).set(opts(a)).send({title:'Гавань',image:upload}).expect(200);
    await w.http.patch('/api/news/'+normal).set(opts(b)).send({title:'Чужая правка'}).expect(403);
    await post(b,'Фальшивая тревога',{category:categories[8]}).expect(403);
    const comment=(await w.http.post('/api/news/'+normal+'/comments').set(opts(b)).send({body:'Нужен подробный отчёт'}).expect(201)).body.id;
    await w.http.patch('/api/comments/'+comment).set(opts(a)).send({body:'Чужая правка'}).expect(404);
    await w.http.patch('/api/comments/'+comment).set(opts(b)).send({body:'Отчёт готов'}).expect(200);
    await w.http.patch('/api/comments/'+comment).set(opts(boss)).send({body:'Проверено'}).expect(200);
    const npc=(await w.http.post('/api/admin/people').set(opts(boss)).send({npc:true,name:'Ведущий',call_sign:'Echo'}).expect(201)).body.id;
    await post(boss,'Объявление',{author:npc}).expect(201).expect(({body})=>expect(body.name).toBe('Echo'));
    const agency=(await w.http.post('/api/admin/agencies').set(opts(boss)).send({name:'CITY WIRE'}).expect(201)).body.id;
    const client=await connect(a);
    try{
      const live=waitFor(client,'notices');
      const urgent=(await post(boss,'Тревога',{agency,urgent:true,pinned:true}).expect(201)).body.id;
      await live;
      const feed=(await w.http.get('/api/news').set(opts(a)).expect(200)).body.items as Post[];
      expect(feed[0]).toMatchObject({id:urgent,name:'CITY WIRE',urgent:1,pinned:1});
      expect((await w.http.get('/api/notices').set(opts(a))).body.items.filter((n:{kind:string})=>n.kind==='urgent')).toHaveLength(1);
      await w.http.patch('/api/news/'+normal).set(opts(boss)).send({pinned:true}).expect(200).expect(({body})=>expect(body.image).toBe(upload));
      await w.http.delete('/api/news/'+urgent).set(opts(boss)).expect(200);
      await w.http.get('/api/news/'+urgent).set(opts(b)).expect(404);
      await w.http.patch('/api/news/'+urgent).set(opts(boss)).send({deleted:false}).expect(200);
      await w.http.get('/api/news/'+urgent).set(opts(b)).expect(200);
    }finally{client.disconnect();}
  });
});
describe('Производственный режим',()=>{
  it('обслуживает 20 игровых подключений с сохранением состояния после перезапуска',async()=>{
    w=await realm();
    const a=await Promise.all(Array.from({length:20},(_,index)=>player(w,'Terminal-'+index)));
    const clients=await Promise.all(a.map(connect));
    try{
      const boss=await master(w);
      const dashboard=(await w.http.get('/api/admin/dashboard').set(opts(boss)).expect(200)).body;
      expect(dashboard).toMatchObject({players:20,online:20,connections:20});
      await grant(boss,cid(a[0]),700).expect(200);
      await send(a[0],1,'До перезапуска').expect(201);
      await w.http.get('/').expect(200).expect('Content-Type',/html/);
    }finally{for(const socket of clients)socket.disconnect();}
    const path=w.root;
    await w.stop(false);
    w=await realm(path);
    expect((await wallet(a[0])).body.balance).toBe(700);
    expect((await getChat(a[1],1)).body.items[0].body).toBe('До перезапуска');
    const reconnected=await connect(a[1]);
    reconnected.disconnect();
  },15_000);
  it('проверяет архив с изображениями, сброс и восстановление в режиме обслуживания',async()=>{
    w=await realm();
    const a=await player(w,'Archive'), boss=await master(w);
    await grant(boss,cid(a),500).expect(200);
    const uploaded=(await w.http.post('/api/attachments').set(opts(a)).set('Content-Type','application/octet-stream').send(pixel).expect(201)).body.id;
    await w.http.patch('/api/profile').set(opts(a)).send({avatar:uploaded,about:'Был в архиве'}).expect(200);
    const {name}=(await w.http.post('/api/admin/backups').set(opts(boss)).expect(201)).body;
    await w.http.get('/api/admin/backups/'+name).set(opts(boss)).expect(200).expect('Content-Type',/zip/);
    await w.http.post('/api/admin/reset').set(opts(boss)).send({confirm:'yes'}).expect(400);
    await w.http.post('/api/admin/reset').set(opts(boss)).send({confirm:'RESET'}).expect(200);
    await w.http.get('/api/me').set(opts(a)).expect(401);
    const again=await master(w);
    expect((await w.http.get('/api/admin/dashboard').set(opts(again))).body.players).toBe(0);
    await w.http.post('/api/admin/restore?name='+name).set(opts(again)).expect(400);
    await w.http.post('/api/admin/restore').set({...opts(again),'X-NC-Confirm':'RESTORE','Content-Type':'application/zip'}).send(Buffer.from('corrupt')).expect(400);
    const archive=readFileSync(join(w.rt.store.backups,name));
    await w.http.post('/api/admin/restore').set({...opts(again),'X-NC-Confirm':'RESTORE','Content-Type':'application/zip'}).send(archive).expect(200);
    await w.http.get('/api/me').set(opts(again)).expect(401);
    const restored=await login(w,'archive');
    expect((await wallet(restored)).body.balance).toBe(500);
    expect(restored.identity.character?.about).toBe('Был в архиве');
    await w.http.get('/api/attachments/'+uploaded).set(opts(restored)).expect(200);
  },15_000);
});
