import {z} from 'zod';
import type {Transaction,Wallet} from '../shared/model.js';
import {maxMoney} from '../shared/model.js';
import type {Runtime,Session} from './runtime.js';
import {notify} from './events.js';
import {paymentRecipient, person, recipientSchema} from './people.js';
import {account,amount,before,check,id,labelSql,memo,money,netId,once,paged,requestKey} from './util.js';

export const ledgerQuery = `SELECT t.*, ${labelSql('sender')} sender_name, ${labelSql('recipient')} recipient_name,
  EXISTS(SELECT 1 FROM transactions r WHERE r.reversal_of=t.id) reversed
  FROM transactions t LEFT JOIN characters sender ON sender.id=t.sender LEFT JOIN characters recipient ON recipient.id=t.recipient`;
type Entry = Pick<Transaction,'kind'|'sender'|'recipient'|'amount'|'memo'|'admin'|'reversal_of'>;
type FundForm = {recipient:number|string;amount:number;memo:string;chat?:number;key:string};
export function ledger(rt:Runtime, transfer:number) {
  return rt.store.get<Transaction>(ledgerQuery+' WHERE t.id=?',transfer)!;
}
function balances(rt:Runtime, entry:Entry, frozenMatters=true) {
  const from=entry.sender?person(rt,entry.sender):null;
  const to=entry.recipient?person(rt,entry.recipient):null;
  check(!from || from.id!==to?.id,400,'Нельзя перевести Эдди самому себе.');
  if (frozenMatters) check(!(from?.frozen || to?.frozen),409,'Банковский счёт заблокирован.');
  check(!from || from.balance>=entry.amount,409,'Недостаточно Эдди на счёте.');
  check(!to || to.balance+entry.amount<=maxMoney,409,'Достигнут максимальный баланс получателя.');
  return {from,to};
}
function record(rt:Runtime, entry:Entry, frozenMatters=true) {
  const s=rt.store;
  const {from,to}=balances(rt,entry,frozenMatters);
  const previous:Record<string,number>={}, next:Record<string,number>={};
  for (const [p,delta] of [[from,-entry.amount],[to,entry.amount]] as const) {
    if(!p) continue;
    previous[netId(p.id)]=p.balance;
    next[netId(p.id)]=p.balance+delta;
    s.run('UPDATE wallets SET balance=? WHERE character=?',p.balance+delta,p.id);
  }
  const tx=s.insert(`INSERT INTO transactions(kind,sender,recipient,amount,memo,admin,reversal_of,created_at)
    VALUES(?,?,?,?,?,?,?,?)`,entry.kind,entry.sender,entry.recipient,entry.amount,entry.memo,entry.admin,entry.reversal_of,Date.now());
  if (entry.admin) {
    const log=s.log(entry.admin,`Банк / ${entry.kind}`,`Транзакция #${tx}`,previous,next,entry.memo);
    s.run('UPDATE transactions SET audit_id=? WHERE id=?',log,tx);
  }
  if(from) notify(s,from.id,entry.admin?'debit':'outgoing',entry.admin?'Списание Эдди':'Перевод выполнен',`−${entry.amount} €$ · ${entry.memo||to?.call_sign||'NETWATCH'}`,'/bank?history=1');
  if(to) notify(s,to.id,entry.admin?'grant':'incoming',entry.admin?'Начисление Эдди':'Входящий перевод',`+${entry.amount} €$ · ${entry.memo||from?.call_sign||'NETWATCH'}`,'/bank?history=1');
  return tx;
}
function canTransfer(rt:Runtime, from:number, to:number, value:number, chat?:number, asAdmin=false) {
  const s=rt.store;
  check(asAdmin || s.settings().transfers,403,'Переводы временно отключены.');
  check(asAdmin || value<=s.settings().maxTransfer,400,'Сумма превышает лимит одного перевода.');
  if (chat) check(s.get(`SELECT 1 FROM conversations c JOIN conversation_members a ON a.chat_id=c.id
    JOIN conversation_members b ON b.chat_id=c.id WHERE c.id=? AND c.kind='direct' AND a.character=? AND b.character=?`,chat,from,to),403,'Перевод недоступен в этом диалоге.');
}
function broadcast(rt:Runtime, ids:number[]) {
  rt.invalidate('wallet',ids);
  rt.invalidate('notices',ids);
}
const transferInput=z.object({recipient:recipientSchema,amount,memo:memo.default(''),chat:id.optional()});
function transfer(rt:Runtime, session:Session, sender:number, b:FundForm) {
  const s=rt.store;
  const result=s.tx(()=>{
    const request=once(s,`transfer:${session.user}:${sender}`,b.key,b);
    if (request.old) return {id:request.old, fresh:false};
    person(rt,sender,true);
    const receiver=paymentRecipient(rt,b.recipient);
    canTransfer(rt,sender,receiver.id,b.amount,b.chat,session.role==='admin');
    const tx=record(rt,{kind:'transfer',sender,recipient:receiver.id,amount:b.amount,memo:b.memo,
      admin:session.role==='admin'?session.user:null,reversal_of:null});
    if(b.chat) s.run("INSERT INTO messages(chat_id,sender,kind,transaction_id,created_at) VALUES(?,?,'transfer',?,?)",b.chat,sender,tx,Date.now());
    return {id:request.save(tx),fresh:true};
  });
  const entry=ledger(rt,result.id);
  if(result.fresh) {
    broadcast(rt,[entry.sender!,entry.recipient!]);
    if(b.chat) rt.invalidate('chat',[entry.sender!,entry.recipient!]);
  }
  return entry;
}
const adjustment=z.object({
  action:z.enum(['grant','debit','set','transfer','reverse','freeze','unfreeze']), character:id.optional(),
  recipient:id.optional(),characters:z.array(id).max(1000).optional(), all:z.boolean().optional(),
  transaction:id.optional(), amount:money.optional(), memo:memo.min(1,'Укажите причину операции.'),key:requestKey
});
export function bank(rt:Runtime) {
  const {app,store:s}=rt;
  app.get('/api/wallet',(req,res)=>{
    const {character}=rt.player(req);
    const p=person(rt,character);
    res.json({balance:p.balance,frozen:p.frozen,account:account(p.id),net_id:netId(p.id)} satisfies Wallet);
  });
  app.get('/api/transactions',(req,res)=>{
    const {character}=rt.player(req);
    paged(res,s.all<Transaction>(ledgerQuery+' WHERE (t.sender=? OR t.recipient=?) AND t.id<? ORDER BY t.id DESC LIMIT 31',character,character,before(req)));
  });
  app.post('/api/wallet/quote',(req,res)=>{
    const {character}=rt.player(req);
    const b=transferInput.parse(req.body);
    const receiver=paymentRecipient(rt,b.recipient);
    canTransfer(rt,character,receiver.id,b.amount,b.chat);
    const {from}=balances(rt,{kind:'transfer',sender:character,recipient:receiver.id,amount:b.amount,memo:b.memo,admin:null,reversal_of:null});
    res.json({name:receiver.name,call_sign:receiver.call_sign,net_id:netId(receiver.id),id:receiver.id,balance:from!.balance-b.amount});
  });
  app.post('/api/wallet/transfer',(req,res)=>{
    const session=rt.player(req);
    const b=transferInput.extend({key:requestKey}).parse(req.body);
    res.json(transfer(rt,session,session.character,b));
  });
  app.post('/api/admin/npc/:id/transfer',(req,res)=>{
    const session=rt.admin(req);
    const npc=person(rt,id.parse(req.params.id),true);
    const b=transferInput.extend({key:requestKey}).parse(req.body);
    check(npc.npc&&!npc.user_id,403,'Выберите персонажа мастера.');
    res.json(transfer(rt,session,npc.id,b));
  });
  app.get('/api/admin/transactions',(req,res)=>{
    rt.admin(req);
    const target=req.query.character===undefined?null:id.parse(req.query.character);
    paged(res,s.all<Transaction>(ledgerQuery+' WHERE t.id<? AND (? IS NULL OR t.sender=? OR t.recipient=?) ORDER BY t.id DESC LIMIT 31',before(req),target,target,target));
  });
  app.post('/api/admin/bank',(req,res)=>{
    const {user}=rt.admin(req);
    const b=adjustment.parse(req.body);
    const targets=new Set<number>();
    const result=s.tx(()=>{
      const request=once(s,`admin-bank:${user}`,b.key,b);
      if(request.old!==undefined) return request.old;
      const entry={memo:b.memo,admin:user,reversal_of:null};
      const value=b.amount??0;
      if(b.action==='reverse'){
        const old=b.transaction?ledger(rt,b.transaction):undefined;
        check(old && !old.reversed && old.kind!=='reversal',409,'Операция недоступна для отмены.');
        if(old.sender) targets.add(old.sender);
        if(old.recipient) targets.add(old.recipient);
        return request.save(record(rt,{...entry,kind:'reversal',sender:old.recipient,recipient:old.sender,amount:old.amount,reversal_of:old.id},false));
      }
      if(b.action==='grant'){
        const ids = b.all?s.all<{id:number}>('SELECT id FROM characters WHERE active=1 AND user_id IS NOT NULL AND blocked=0').map(x=>x.id):
          [...new Set(b.characters??(b.character?[b.character]:[]))];
        check(ids.length && value>0,400,'Укажите получателей и положительную сумму.');
        let last=0;
        for(const target of ids){
          person(rt,target);
          targets.add(target);
          last=record(rt,{...entry,kind:'grant',sender:null,recipient:target,amount:value},false);
        }
        return request.save(last);
      }
      check(b.character,400,'Выберите персонажа.');
      const p=person(rt,b.character);
      targets.add(p.id);
      if(b.action==='freeze'||b.action==='unfreeze'){
        const frozen=Number(b.action==='freeze');
        s.run('UPDATE wallets SET frozen=? WHERE character=?',frozen,p.id);
        s.log(user,'Состояние счёта',netId(p.id),{frozen:p.frozen},{frozen},b.memo);
        return request.save(0);
      }
      if(b.action==='transfer'){
        check(b.recipient && value>0,400,'Укажите получателя и положительную сумму.');
        person(rt,p.id,true);
        const receiver=paymentRecipient(rt,b.recipient);
        targets.add(receiver.id);
        return request.save(record(rt,{...entry,kind:'transfer',sender:p.id,recipient:receiver.id,amount:value}));
      }
      check(b.amount!==undefined && (b.action==='set'||value>0),400,'Введите допустимую сумму.');
      const delta=b.action==='set'?value-p.balance:-value;
      if(!delta) {
        s.log(user,'Проверка итогового баланса',netId(p.id),{balance:p.balance},{balance:p.balance},b.memo);
        return request.save(0);
      }
      return request.save(record(rt,{...entry,kind:b.action==='set'?'adjust':'debit',
        sender:delta<0?p.id:null,recipient:delta>0?p.id:null,amount:Math.abs(delta)},false));
    });
    broadcast(rt,[...targets]);rt.invalidate('admin',[]);
    res.json({ok:true,transaction:result?ledger(rt,result):null});
  });
}
