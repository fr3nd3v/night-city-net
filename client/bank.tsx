import {useRef,useState} from 'react';
import {ArrowDownLeft,ArrowLeft,ArrowUpRight,Check,Clock3,ContactRound,CreditCard,Fingerprint,History,Landmark,QrCode,ScanLine,ShieldAlert,WalletCards} from 'lucide-react';
import {characterLabel,type Character,type Transaction,type Wallet} from '../shared/model';
import {ApiError,api,key,query,useData,usePage} from './api';
import {Action,Avatar,Empty,Form,InlineError,Loading,Modal,More,PanelTitle,Section,TransactionRows,number,type Go,type Refresh,type Toast} from './ui';
import {sound} from './sound';

type ContactPickerProps={onPick:(p:Character)=>void;exclude?:number;onClose:()=>void};
export function ContactPicker({onPick,exclude,onClose}:ContactPickerProps){
  const [term,setTerm]=useState('');
  const list=usePage<Character>(query('/people',{q:term}));
  return <Modal title="Выбрать контакт" close={onClose}>
    <label>Поиск<input value={term} onChange={e=>setTerm(e.target.value)} placeholder="Имя, позывной или NET ID" maxLength={150}/></label>
    <InlineError error={list.error}/>
    {list.loading?<Loading/>:<div className="choice-list">{list.items.filter(x=>x.id!==exclude).map(p=><button className="choice" key={p.id} onClick={()=>onPick(p)}><Avatar name={characterLabel(p)} src={p.avatar}/><span><strong className={p.npc?'npc-name':undefined}>{characterLabel(p)}</strong><small>{p.call_sign===p.net_id?p.net_id:p.name+' · '+p.net_id}</small></span></button>)}
      {!list.items.some(p=>p.id!==exclude)&&<Empty icon={<ContactRound/>} title="Контакты не найдены"/>}</div>}
    <More {...list} onClick={()=>void list.loadMore()}/>
  </Modal>;
}
type Payee=Pick<Character,'id'|'name'|'call_sign'|'net_id'|'avatar'>;
type Order={recipient:number;amount:number;memo:string;chat?:number;key:string};
type Review={quote:Payee;order:Order};
function pendingTransfer(player:number) {
  try{return JSON.parse(sessionStorage.getItem('ncn_pending_'+player)||'null') as Review|null;}
  catch{return null;}
}
function savePending(player:number,review:Review|null) {
  try{
    if(review)sessionStorage.setItem('ncn_pending_'+player,JSON.stringify(review));
    else sessionStorage.removeItem('ncn_pending_'+player);
  }catch{/* The active confirmation still retains its key. */}
}
export function Transfer({initial='',chat,me,close,rev,toast,onDone}:{
  initial?:string;chat?:number;me:Character;close:()=>void;rev:Refresh;toast:Toast;onDone:()=>void
}){
  const [recipient,setRecipient]=useState(initial);
  const [amount,setAmount]=useState('');
  const [memo,setMemo]=useState('');
  const [select,setSelect]=useState(false);
  const [review,setReview]=useState<Review|null>(()=>pendingTransfer(me.id));
  const [done,setDone]=useState<Transaction>();
  const lookup=useData<Character>(!review&&recipient.trim()?query('/recipient',{name:recipient.trim()}):null,rev('people'));
  const wallet=useData<Wallet>('/wallet',rev('wallet'));
  const payee=review?.quote??lookup.data;
  async function submit(){
    const previous=pendingTransfer(me.id)??review;
    const payment=previous??(payee?{quote:payee,order:{recipient:payee.id,amount:Number(amount),memo,chat,key:key()}}:null);
    if(!payment)return;
    savePending(me.id,payment);
    try{
      const result=await api<Transaction>('/wallet/transfer','POST',payment.order,{},AbortSignal.timeout(15_000));
      savePending(me.id,null);
      setDone(result);setReview(null);onDone();sound('success');toast('Перевод выполнен');
    }catch(error){
      if(error instanceof ApiError&&(error.status===0||error.status>=500||error.status===401||error.status===403&&!!previous)){
        setReview(payment);
      }else{
        savePending(me.id,null);
        if(review){
          setRecipient(payment.quote.net_id);setAmount(String(payment.order.amount));setMemo(payment.order.memo);
        }
        setReview(null);
      }
      sound('error');
      throw error;
    }
  }
  if(select)return <ContactPicker exclude={me.id} onClose={()=>setSelect(false)} onPick={p=>{setRecipient(p.net_id);setSelect(false);}}/>;
  const self=payee?.id===me.id;
  const validAmount=/^\d+$/.test(amount)&&Number.isSafeInteger(Number(amount))&&Number(amount)>0;
  return <Modal title={done?'Перевод выполнен':'Перевести Эдди'} close={close}>
    {done?<div className="payment-success"><Check size={42}/><p>{number(done.amount)} €$ → {done.recipient_name}</p><small>Транзакция #{done.id}</small><Action onClick={close} variant="primary">Готово</Action></div>:
      <Form submit={submit} label={review?'Проверить и повторить':'Подтвердить перевод'}
        disabled={!review&&(!payee||self||!validAmount)}>
        {!review&&!chat&&<label>Получатель<span className="inline-field">
          <input name="recipient" value={recipient} onChange={e=>setRecipient(e.target.value)} required maxLength={80} placeholder="NET ID или позывной"/>
          <Action onClick={()=>setSelect(true)} aria-label="Выбрать контакт"><ContactRound size={19}/></Action>
        </span></label>}
        {payee&&<div className="transfer-payee"><Avatar name={characterLabel(payee)} src={payee.avatar}/>
          <div><strong>{characterLabel(payee)}</strong><small>{payee.net_id}</small></div></div>}
        {lookup.loading&&<Loading/>}
        <InlineError error={self?'Нельзя перевести Эдди самому себе.':lookup.error||wallet.error}/>
        {review?<><dl className="review">
          <div><dt>Сумма</dt><dd className="gold">{number(review.order.amount)} €$</dd></div>
          {review.order.memo&&<div><dt>Комментарий</dt><dd>{review.order.memo}</dd></div>}
        </dl><p className="privacy-note"><ShieldAlert size={17}/> Сервер не подтвердил исход. Повтор использует тот же идентификатор перевода.</p></>:
        <><p className="transfer-balance">Доступно <strong>{wallet.data?number(wallet.data.balance)+' €$':'—'}</strong></p>
          <label>Сумма в Эдди<input className="transfer-amount" name="amount" type="text" inputMode="numeric" pattern="[0-9]+" maxLength={13}
            required value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0"/></label>
          <label>Комментарий (необязательно)<input name="memo" value={memo} onChange={e=>setMemo(e.target.value)} maxLength={500}/></label>
        </>}
      </Form>}
  </Modal>;
}
export function Bank({me,path,go,rev,toast}:{me:Character;path:string;go:Go;rev:Refresh;toast:Toast}){
  const params=new URLSearchParams(path.split('?')[1]);
  const full=params.has('history');
  const pay=params.get('pay');
  const [mode,setMode]=useState<'transfer'|'receive'|null>(()=>pendingTransfer(me.id)?'transfer':null);
  const wallet=useData<Wallet>('/wallet',rev('wallet'));
  const ledger=usePage<Transaction>('/transactions',rev('wallet'));
  const qr=useRef(location.origin+'/bank?pay='+me.net_id);
  const [copied,setCopied]=useState(false);
  async function copy(){
    if(navigator.clipboard) {
      try {await navigator.clipboard.writeText(qr.current);setCopied(true);return;} catch { /* select below */ }
    }
    const input=document.getElementById('pay-link') as HTMLInputElement|null;
    input?.select();
    if(document.execCommand('copy'))setCopied(true);
    else toast('Ссылка выделена. Скопируйте её вручную.','bad');
  }
  function close(){
    setMode(null);
    if(pay)go('/bank',true);
  }
  return <div className="player-page bank-page">
    <Section title={full?'История операций':'NIGHT CITY BANK'} code="ФИНАНСОВЫЙ ТЕРМИНАЛ">
      {full&&<Action onClick={()=>go('/bank')}><ArrowLeft size={16}/> К счёту</Action>}
    </Section>
    <InlineError error={wallet.error||ledger.error}/>
    {!full&&<>
      <div className="bank-grid">
        <section className="bank-hero panel">
          <div className="bank-card-top"><span><Landmark size={20}/> NIGHT CITY BANK</span><CreditCard size={28}/></div>
          <div className="bank-balance"><p>ДОСТУПНЫЙ БАЛАНС</p>
            <strong>{wallet.data?number(wallet.data.balance):'—'} <em>€$</em></strong>
            {wallet.data?.frozen?<span className="badge danger"><ShieldAlert size={14}/> Счёт заморожен</span>:<span className="bank-units">Евродоллары / Эдди</span>}
          </div>
          <div className="bank-card-bottom"><span><small>БАНКОВСКИЙ СЧЁТ</small><b>{wallet.data?.account||me.account}</b></span><span><small>NET ID</small><b>{me.net_id}</b></span><Fingerprint size={32}/></div>
        </section>
        <section className="panel bank-actions"><PanelTitle title="Быстрые действия" icon={<ScanLine size={19}/>}/>
          <button className="shortcut primary-shortcut" onClick={()=>setMode('transfer')}><span><ArrowUpRight/></span><div><strong>Перевести</strong><small>По контакту или NET ID</small></div><ArrowUpRight size={17}/></button>
          <button className="shortcut" onClick={()=>setMode('receive')}><span><QrCode/></span><div><strong>Получить</strong><small>Персональный QR-код</small></div><ArrowDownLeft size={17}/></button>
          <button className="shortcut" onClick={()=>go('/bank?history=1')}><span><History/></span><div><strong>История</strong><small>Все операции по счёту</small></div><ArrowUpRight size={17}/></button>
        </section>
      </div>
    </>}
    <section className="panel ledger-panel"><PanelTitle title={full?'Все операции':'Последние операции'} icon={<Clock3 size={18}/>}>
      {!full&&<Action variant="ghost" onClick={()=>go('/bank?history=1')}>Вся история <ArrowUpRight size={15}/></Action>}</PanelTitle>
      {ledger.loading?<Loading/>:<TransactionRows rows={full?ledger.items:ledger.items.slice(0,5)} viewer={me.id}/>}
      {full&&<More {...ledger} onClick={()=>void ledger.loadMore()}/>}
    </section>
    {(mode==='transfer'||!!pay)&&<Transfer key={pay||'manual'} me={me} rev={rev} initial={pay||''} close={close} toast={toast} onDone={()=>{wallet.reload();ledger.reload();}}/>}
    {mode==='receive'&&<Modal title="Получить Эдди" close={close}>
      <div className="qr-card"><img src="/api/qr?mode=pay" alt={'QR для перевода '+me.net_id}/><strong>{me.call_sign} · {me.net_id}</strong>
        <p>Откройте ссылку камерой телефона, подключённого к той же игровой сети.</p>
        <input id="pay-link" readOnly aria-label="Ссылка для перевода" value={qr.current}/><Action onClick={()=>void copy()}><WalletCards size={17}/>{copied?'Скопировано':'Скопировать ссылку'}</Action></div>
    </Modal>}
  </div>;
}
export function WalletHint({initial,go}:{initial:string;go:Go}){
  return <Action onClick={()=>go(query('/bank',{pay:initial}))}><ArrowUpRight size={17}/> Перевести</Action>;
}
