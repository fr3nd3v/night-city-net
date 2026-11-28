import {useMemo,useRef,useState} from 'react';
import {ArrowUpRight,Bot,ContactRound,Filter,LockKeyhole,Plus,Search,UserRound,Users,WalletCards} from 'lucide-react';
import type {ManagedCharacter,Transaction} from '../shared/model';
import {api,key,message,query,upload,usePage} from './api';
import {Action,Avatar,classes,date,Empty,file,Form,ImageField,InlineError,Loading,Modal,More,number,PanelTitle,Section,TransactionRows,value,type Go,type Refresh,type Toast} from './ui';

export type Manage={go:Go;rev:Refresh;toast:Toast};
type Picker={picked:(p:ManagedCharacter)=>void;close:()=>void;npc?:boolean;exclude?:number};
export function AdminPicker({picked,close,npc,exclude}:Picker){
  const [term,setTerm]=useState('');
  const rows=usePage<ManagedCharacter>(query('/admin/people',{q:term,account:npc===undefined?null:Number(!npc)}));
  return <Modal title={npc?'Выбрать NPC':'Выбрать персонажа'} close={close}>
    <label>Поиск<input value={term} onChange={e=>setTerm(e.target.value)} maxLength={150} placeholder="Имя, позывной или NET ID"/></label><InlineError error={rows.error}/>
    {rows.loading?<Loading/>:<div className="choice-list">{rows.items.filter(c=>c.id!==exclude).map(p=><button className="choice" key={p.id} onClick={()=>picked(p)}>
      <Avatar name={p.call_sign} src={p.avatar}/><span><strong className={p.npc?'npc-name':undefined}>{p.call_sign}</strong><small>{p.name} · {p.net_id}</small></span></button>)}</div>}
    {!rows.loading&&!rows.items.some(c=>c.id!==exclude)&&<Empty icon={<Users/>} title="Персонажи не найдены"/>}
    <More {...rows} onClick={()=>void rows.loadMore()}/>
  </Modal>;
}
function CharacterEditor({old,npc,close,reload,toast}:{old?:ManagedCharacter;npc:boolean;close:()=>void;reload:()=>void;toast:Toast}){
  async function submit(d:FormData){
    const chosen=file(d,'avatar');
    const avatar=chosen?await upload(chosen):d.has('remove')?null:old?.avatar||null;
    const secret=value(d,'pin');
    const b={name:value(d,'name'),call_sign:value(d,'call_sign'),about:value(d,'about'),avatar,npc:old?d.has('npc'):npc,
      pin:secret||undefined,active:old?d.has('active'):undefined,blocked:old?d.has('blocked'):undefined,
      muteMinutes:d.has('changeMute')?Number(value(d,'muteMinutes')):undefined,
      newsMinutes:d.has('changeNews')?Number(value(d,'newsMinutes')):undefined};
    await api(old?'/admin/people/'+old.id:'/admin/people',old?'PATCH':'POST',b);
    toast(old?'Карточка сохранена':npc?'NPC создан':'Персонаж создан');reload();close();
  }
  return <Modal title={old?'Управление · '+old.call_sign:npc?'Создать NPC':'Создать игрока'} close={close}>
    <Form submit={submit} label={old?'Сохранить персонажа':'Создать персонажа'}>
      <div className="fields-two"><label>Имя персонажа<input name="name" required maxLength={80} defaultValue={old?.name}/></label>
      <label>Позывной<input name="call_sign" required minLength={2} maxLength={32} defaultValue={old?.call_sign}/></label></div>
      <label>{old?.has_account?'Новый PIN (необязательно)':npc?'PIN для самостоятельного входа (необязательно)':'PIN-код'}<input name="pin" required={!old&&!npc} type="password" inputMode="numeric" pattern="[0-9]{4}|[0-9]{6,12}" autoComplete="new-password" placeholder="4 цифры"/></label>
      <label>Описание<textarea name="about" rows={3} maxLength={800} defaultValue={old?.about}/></label>
      <ImageField label="Аватар" field="avatar"/>
      {old?.avatar&&<label className="check-line"><input name="remove" type="checkbox"/> Удалить аватар</label>}
      {old&&<>
        <div className="button-row"><label className="check-line"><input name="npc" type="checkbox" defaultChecked={!!old.npc}/> Статус NPC</label>
          <label className="check-line"><input name="active"  type="checkbox" defaultChecked={!!old.active}/> Активный персонаж</label>
          {!npc&&<label className="check-line"><input name="blocked" type="checkbox" defaultChecked={!!old.blocked}/> Заблокировать аккаунт</label>}</div>
        {!npc&&<div className="fields-two"><div><label className="check-line"><input name="changeMute" type="checkbox"/> Задать ограничение чата</label><label>Минуты (0 для снятия)<input name="muteMinutes" type="number" min={0} max={10080} defaultValue={Math.max(0,Math.ceil((old.muted_until-Date.now())/60000))}/></label></div>
          <div><label className="check-line"><input name="changeNews" type="checkbox"/> Ограничить публикации</label><label>Минуты (0 для снятия)<input name="newsMinutes" type="number" min={0} max={10080} defaultValue={Math.max(0,Math.ceil((old.news_until-Date.now())/60000))}/></label></div></div>}</>}
    </Form>
  </Modal>;
}
export function AdminPeople({go,rev,toast,npc,selectNpc}:{npc:boolean;selectNpc:(p:ManagedCharacter)=>void}&Manage){
  const [term,setTerm]=useState('');
  const [edit,setEdit]=useState<ManagedCharacter|true>();
  const [revoke,setRevoke]=useState<ManagedCharacter>();
  const rows=usePage<ManagedCharacter>(query('/admin/people',{q:term,account:Number(!npc)}),rev('people')+rev('presence')+rev('wallet')+rev('admin'));
  return <div className="admin-page">
    <Section title={npc?'Управление NPC':'Игроки'} code={npc?'УПРАВЛЯЕМЫЕ ПЕРСОНАЖИ':undefined}><Action variant="primary" onClick={()=>setEdit(true)}><Plus size={17}/>{npc?'Создать NPC':'Создать игрока'}</Action></Section>
    <section className="panel">
      <PanelTitle title={npc?'Персонажи мастера':'Реестр игроков'} icon={npc?<Bot size={18}/>:<Users size={18}/>}/>
      <div className="search-box"><Search size={17}/><input aria-label="Поиск персонажей" placeholder="Имя, позывной или NET ID" maxLength={150} value={term} onChange={e=>setTerm(e.target.value)}/></div>
      <InlineError error={rows.error}/>
      {rows.loading?<Loading/>:rows.items.length?<div className="managed-list">{rows.items.map(p=><div className="managed-row" key={p.id}>
        <div className="managed-identity"><Avatar name={p.call_sign} src={p.avatar}/><div><strong className={p.npc?'npc-name':undefined}>{p.call_sign}</strong><small>{p.name} · {p.net_id}</small></div></div>
        <div className="managed-status"><small className={classes('presence',p.online&&'active')}><i/>{!p.active?'Неактивен':p.blocked?'Заблокирован':p.online?'Онлайн':'Офлайн'}</small><small>{date(p.created_at)}</small></div>
        <div className="managed-funds"><strong className="gold">{number(p.balance)} €$</strong>{!!p.frozen&&<small>Счёт заморожен</small>}</div>
        <div className="managed-actions"><Action onClick={()=>setEdit(p)}>Редактировать</Action>
          <Action onClick={()=>go(query('/admin/bank',{character:p.id}))} aria-label={'Банк '+p.call_sign}><WalletCards size={17}/></Action>
          <Action onClick={()=>go(query('/admin/chats',{character:p.id}))} aria-label={'Переписка '+p.call_sign}><ContactRound size={17}/></Action>
          <Action onClick={()=>go(query('/admin/news',{author:p.id}))} aria-label={'Публикации '+p.call_sign}><ArrowUpRight size={17}/></Action>
          {npc?<Action onClick={()=>selectNpc(p)} disabled={!p.active||!!p.blocked}>Выбрать NPC</Action>:<Action onClick={()=>setRevoke(p)} aria-label={'Завершить сессии '+p.call_sign}><LockKeyhole size={16}/></Action>}</div>
      </div>)}</div>:<Empty icon={npc?<Bot/>:<UserRound/>} title={npc?'NPC пока нет':'Игроки не найдены'}/>}
      <More {...rows} onClick={()=>void rows.loadMore()}/>
    </section>
    {edit&&<CharacterEditor old={edit===true?undefined:edit} npc={npc} close={()=>setEdit(undefined)} reload={rows.reload} toast={toast}/>}
    {revoke&&<Modal title="Завершить активные сессии" close={()=>setRevoke(undefined)}><Form label="Завершить сессии" variant="danger" submit={async()=>{
      await api('/admin/people/'+revoke.id+'/revoke','POST');toast('Сессии завершены');setRevoke(undefined);
    }}><p>{revoke.call_sign} потребуется повторный вход.</p></Form></Modal>}
  </div>;
}
const operations={
  grant:'Начислить',debit:'Списать',set:'Установить баланс',transfer:'Перевести между персонажами',
  freeze:'Заморозить счёт',unfreeze:'Разморозить счёт',reverse:'Компенсировать операцию'
} as const;
type Operation=keyof typeof operations;
function BankEditor({fixed,old,close,done}:{fixed?:number;old?:Transaction;close:()=>void;done:()=>void}){
  const [operation,setOperation]=useState<Operation>(old?'reverse':'grant');
  const [target,setTarget]=useState(fixed?String(fixed):'');
  const [recipient,setRecipient]=useState('');
  const [members,setMembers]=useState<ManagedCharacter[]>([]);
  const [all,setAll]=useState(false);
  const [choose,setChoose]=useState<'character'|'recipient'|'bulk'>();
  const [amount,setAmount]=useState('');
  const [why,setWhy]=useState('');
  const [targetName,setTargetName]=useState('');
  const [receiverName,setReceiverName]=useState('');
  const attempt=useRef({payload:'',key:''});
  const needsAmount=!['freeze','unfreeze','reverse'].includes(operation);
  const single=!old&&(operation!=='grant'||(!all&&!members.length));
  async function send(){
    const b={action:operation,character:target?Number(target):undefined,recipient:recipient?Number(recipient):undefined,
      characters:members.length?members.map(x=>x.id):undefined,all,transaction:old?.id,amount:needsAmount?Number(amount):undefined,memo:why};
    const payload=JSON.stringify(b);
    if(attempt.current.payload!==payload)attempt.current={payload,key:key()};
    await api('/admin/bank','POST',{...b,key:attempt.current.key});
    done();close();
  }
  if(choose)return <AdminPicker close={()=>setChoose(undefined)} picked={p=>{
    if(choose==='recipient'){setRecipient(String(p.id));setReceiverName(p.call_sign);}
    else if(choose==='character'){setTarget(String(p.id));setTargetName(p.call_sign);}
    else setMembers(before=>before.some(x=>x.id===p.id)?before:[...before,p]);
    setChoose(undefined);
  }}/>;
  return <Modal title={old?'Компенсировать операцию #'+old.id:'Управление балансом'} close={close}>
    <Form submit={send} label={old?'Подтвердить компенсацию':'Выполнить операцию'} variant={old?'danger':'primary'}>
      {!old&&<label>Операция<select value={operation} onChange={e=>setOperation(e.target.value as Operation)}>
        {Object.entries(operations).filter(([key])=>key!=='reverse').map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
      {old&&<p>Будет создана встречная запись на {number(old.amount)} €$. Исходная операция останется в истории.</p>}
      {operation==='grant'&&<><label className="check-line"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> Всем активным игрокам</label>
        {!all&&<><Action onClick={()=>setChoose('bulk')}><Plus size={17}/> Добавить получателя для начисления</Action>
          {!!members.length&&<div className="button-row">{members.map(p=><Action key={p.id} onClick={()=>setMembers(old=>old.filter(x=>x.id!==p.id))}>{p.call_sign} ×</Action>)}</div>}</>}</>}
      {single&&<label>Персонаж<span className="inline-field"><input name="character" required type="number" min="1" value={target} onChange={e=>{setTarget(e.target.value);setTargetName('');}} placeholder="Числовая часть NET ID"/>
        <Action onClick={()=>setChoose('character')} aria-label="Выбрать персонажа"><Users size={18}/></Action></span>{targetName&&<small>{targetName}</small>}</label>}
      {operation==='transfer'&&<label>Получатель<span className="inline-field"><input name="recipient" required type="number" min="1" value={recipient} onChange={e=>{setRecipient(e.target.value);setReceiverName('');}}/>
        <Action onClick={()=>setChoose('recipient')} aria-label="Выбрать получателя"><Users size={18}/></Action></span>{receiverName&&<small>{receiverName}</small>}</label>}
      {needsAmount&&<label>{operation==='set'?'Итоговый баланс':'Сумма в Эдди'}<input type="number" name="amount" required min={operation==='set'?0:1} step="1" max={1e12} value={amount} onChange={e=>setAmount(e.target.value)}/></label>}
      <label>Причина<textarea name="memo" rows={3} required maxLength={500} value={why} onChange={e=>setWhy(e.target.value)}/></label>
    </Form>
  </Modal>;
}
export function AdminBank({path,go,rev,toast}:Manage&{path:string}){
  const filter=Number(new URLSearchParams(path.split('?')[1]).get('character'))||0;
  const rows=usePage<Transaction>(query('/admin/transactions',{character:filter||null}),rev('wallet')+rev('admin'));
  const [operation,setOperation]=useState<Transaction|true>();
  const [picker,setPicker]=useState(false);
  const filterName=useMemo(()=>filter?'NC-'+String(filter).padStart(4,'0'):'', [filter]);
  return <div className="admin-page"><Section title="Банковские операции"><Action onClick={()=>setPicker(true)}><Filter size={16}/> Персонаж</Action>
    <Action variant="primary" onClick={()=>setOperation(true)}><WalletCards size={17}/> Управление балансом</Action></Section>
    {!!filter&&<div className="filter-strip"><span>История счёта {filterName}</span><Action variant="ghost" onClick={()=>go('/admin/bank')}>Сбросить фильтр</Action></div>}
    <section className="panel ledger-panel"><PanelTitle title="Журнал транзакций" icon={<WalletCards size={18}/>}/><InlineError error={rows.error}/>
      {rows.loading?<Loading/>:<TransactionRows rows={rows.items} action={t=>!t.reversed&&t.kind!=='reversal'?<Action className="compensate" onClick={()=>setOperation(t)}>Компенсировать</Action>:null}/>}
      <More {...rows} onClick={()=>void rows.loadMore()}/></section>
    {operation&&<BankEditor fixed={filter||undefined} old={operation===true?undefined:operation} close={()=>setOperation(undefined)} done={()=>{toast('Операция завершена');rows.reload();}}/>}
    {picker&&<AdminPicker close={()=>setPicker(false)} picked={p=>{setPicker(false);go(query('/admin/bank',{character:p.id}));}}/>}
  </div>;
}
export function npcTransfer(npc:ManagedCharacter,toast:Toast,close:()=>void){
  return <NpcTransfer npc={npc} toast={toast} close={close}/>;
}
function NpcTransfer({npc,toast,close}:{npc:ManagedCharacter;toast:Toast;close:()=>void}){
  const attempt=useRef({payload:'',key:''});
  return <Modal title={'Перевод от '+npc.call_sign} close={close}>
    <Form label="Перевести Эдди" submit={async d=>{
      const b={recipient:value(d,'recipient'),amount:Number(value(d,'amount')),memo:value(d,'memo')};
      const payload=JSON.stringify(b);
      if(attempt.current.payload!==payload)attempt.current={payload,key:key()};
      try{await api('/admin/npc/'+npc.id+'/transfer','POST',{...b,key:attempt.current.key});}
      catch(error){throw new Error(message(error));}
      toast('Перевод NPC выполнен');close();
    }}><label>NET ID или позывной получателя<input name="recipient" required maxLength={80}/></label>
      <label>Сумма<input name="amount" type="number" min={1} max={1e12} required/></label><label>Комментарий<input name="memo" maxLength={500}/></label></Form>
  </Modal>;
}
