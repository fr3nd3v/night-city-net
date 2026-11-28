import {useRef,useState} from 'react';
import {AlertTriangle,Archive,ArrowDownToLine,ArrowUpRight,Bell,Filter,MessageSquare,Newspaper,Paperclip,Pin,Plus,Radio,Search,Settings2,Trash2,Users} from 'lucide-react';
import {categories,defaults,type Agency,type Chat,type Log,type ManagedCharacter,type Message,type Post,type Settings} from '../shared/model';
import {api,imageUrl,key,message,query,upload,useData,usePage} from './api';
import {AdminPicker,type Manage} from './manage-people';
import {DeletePost,NewsCard,PostDetails,PostEditor,RestoreButton,pinPost} from './news';
import {Action,Avatar,classes,date,Empty,file,Form,ImageField,InlineError,Loading,Modal,More,number,PanelTitle,Section,value} from './ui';

type AdminChat=Chat&{members:number[]};
type AdminChatsProps=Manage&{path:string;npc:ManagedCharacter|null};
export function AdminChats({path,go,rev,toast,npc}:AdminChatsProps){
  const params=new URLSearchParams(path.split('?')[1]);
  const chat=Number(params.get('chat'))||0;
  const character=Number(params.get('character'))||0;
  const [search,setSearch]=useState('');
  const [from,setFrom]=useState('');
  const [until,setUntil]=useState('');
  const [filterCharacter,setFilterCharacter]=useState<number>();
  const [picker,setPicker]=useState<'recipient'|'filter'|'sender'>();
  const [deleting,setDeleting]=useState<Message>();
  const [system,setSystem]=useState(false);
  const [recipient,setRecipient]=useState<ManagedCharacter>();
  const [asNpc,setAsNpc]=useState(true);
  const rooms=usePage<AdminChat>(query('/admin/chats',{character:character||null}),rev('chat')+rev('people'));
  const events=usePage<Message>(query('/admin/messages',{chat:chat||null,character:filterCharacter,q:search,
    from:from?new Date(from+'T00:00:00').getTime():null,until:until?new Date(until+'T00:00:00').getTime()+86400000:null}),rev('chat'));
  const attempt=useRef<{payload:string;image:string|null;fileName:string;key:string}|null>(null);
  const room=rooms.items.find(r=>r.id===chat);
  const canUseNpc=npc&&(!room||room.members.includes(npc.id));
  function navigate(next:number){
    go(query('/admin/chats',{character:character||null,chat:next||null}));
  }
  async function post(d:FormData,form:HTMLFormElement){
    const chosen=file(d);
    const body=value(d,'body'), actor=asNpc&&canUseNpc?npc.id:undefined;
    const payload=JSON.stringify({chat,actor,body});
    if(attempt.current?.payload!==payload||attempt.current.fileName!==(chosen?.name||'')) {
      attempt.current={payload,image:chosen?await upload(chosen):null,fileName:chosen?.name||'',key:key()};
    }
    await api('/admin/chats/'+chat+'/messages','POST',{body,npc:actor,image:attempt.current.image,key:attempt.current.key});
    attempt.current=null;form.reset();events.reload();toast('Сообщение отправлено');
  }
  return <div className="admin-page">
    <Section title="Переписки"><Action onClick={()=>setSystem(true)}><Bell size={17}/> Системное уведомление</Action>
      {npc&&<Action variant="primary" onClick={()=>setPicker('recipient')}><Plus size={17}/> Диалог от {npc.call_sign}</Action>}</Section>
    {!!character&&<div className="filter-strip"><span>Диалоги персонажа NC-{String(character).padStart(4,'0')}</span><Action variant="ghost" onClick={()=>go('/admin/chats')}>Сбросить</Action></div>}
    <div className="admin-chat-grid"><section className="panel"><PanelTitle title="Каналы и диалоги" icon={<MessageSquare size={17}/>}>
      <button className="icon-button" aria-label="Фильтр по участнику" onClick={()=>setPicker('filter')}><Filter size={17}/></button></PanelTitle>
      <InlineError error={rooms.error}/>
      <button className={classes('chat-item',!chat&&'selected')} onClick={()=>navigate(0)}><span><strong>Все сообщения</strong></span></button>
      {rooms.items.map(r=><button key={r.id} className={classes('chat-item',r.id===chat&&'selected')} onClick={()=>navigate(r.id)}><span><strong>{r.title||'Диалог'}</strong><small>#{r.id} · {r.kind==='global'?'Общий':r.kind==='direct'?'Личный':'Группа'}</small></span></button>)}
      <More {...rooms} onClick={()=>void rooms.loadMore()}/>
    </section><section className="panel moderation">
      <PanelTitle title={chat?room?.title||'Диалог #'+chat:'Поиск по сообщениям'} icon={<Search size={17}/>}/>
      <div className="moderation-filters"><label>Текст<input maxLength={150} placeholder="Поиск сообщения" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>С даты<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label>По дату<input type="date" value={until} onChange={e=>setUntil(e.target.value)}/></label>
        <Action onClick={()=>setPicker('sender')}><Users size={16}/>{filterCharacter?'Отправитель #'+filterCharacter:'Отправитель'}</Action>
        {filterCharacter&&<Action variant="ghost" onClick={()=>setFilterCharacter(undefined)}>Снять фильтр</Action>}</div>
      {!!chat&&<div className="moderation-send"><Form key={chat} submit={post} label="Отправить сообщение">
        {canUseNpc&&<label className="check-line"><input type="checkbox" checked={asNpc} onChange={e=>setAsNpc(e.target.checked)}/> Отправить от {npc.call_sign}</label>}
        <label>Сообщение {asNpc&&canUseNpc?'от '+npc.call_sign:'NETWATCH'}<textarea name="body" rows={2} maxLength={3000}/></label><ImageField/>
      </Form></div>}
      <InlineError error={events.error}/>
      {events.loading?<Loading/>:events.items.length?<div className="moderation-messages">{events.items.map(m=><article className={classes('moderation-message',!!m.deleted&&'deleted')} key={m.id}>
        <div><strong>{m.author||'NETWATCH'}</strong><small>Чат #{m.chat_id} · {date(m.created_at)}{m.deleted?' · Удалено':''}</small></div>
        {m.transaction?<p>Перевод #{m.transaction.id} · {number(m.transaction.amount)} €$ · {m.transaction.recipient_name}</p>:<p>{m.body}</p>}
        {m.image&&<a href={imageUrl(m.image)} target="_blank" rel="noreferrer"><img src={imageUrl(m.image)} alt="Изображение в сообщении" loading="lazy"/></a>}
        {!m.deleted&&<button className="icon-button" aria-label={'Удалить сообщение '+m.id} onClick={()=>setDeleting(m)}><Trash2 size={17}/></button>}</article>)}</div>:<Empty icon={<MessageSquare/>} title="Сообщения не найдены"/>}
      <More {...events} onClick={()=>void events.loadMore()}/>
    </section></div>
    {picker&&<AdminPicker close={()=>setPicker(undefined)} exclude={picker==='recipient'?npc?.id:undefined} picked={p=>{
      if(picker==='filter')go(query('/admin/chats',{character:p.id}));
      else if(picker==='sender')setFilterCharacter(p.id);
      else if(npc)void api<{id:number}>('/admin/npc/'+npc.id+'/direct','POST',{target:p.id}).then(r=>{
        setAsNpc(true);go(query('/admin/chats',{character:npc.id,chat:r.id}));
      }).catch(e=>toast(message(e),'bad'));
      setPicker(undefined);
    }}/>}
    {deleting&&<Modal title="Удалить сообщение" close={()=>setDeleting(undefined)}><Form submit={async()=>{
      await api('/admin/messages/'+deleting.id,'DELETE');events.reload();setDeleting(undefined);toast('Сообщение удалено');
    }} label="Удалить сообщение" variant="danger"><p>Сообщение #{deleting.id} будет скрыто от игроков.</p></Form></Modal>}
    {system&&<Modal title="Системное уведомление" close={()=>{setSystem(false);setRecipient(undefined);}}>
      <Form submit={async d=>{
        await api('/admin/system','POST',{text:value(d,'body'),character:recipient?.id});setSystem(false);setRecipient(undefined);toast('Уведомление отправлено');
      }} label="Отправить уведомление"><label>Получатель<input name="recipient" type="number" min={1} placeholder="Всем или числовой NET ID"
        value={recipient?.id||''} onChange={e=>setRecipient(e.target.value?{id:Number(e.target.value)} as ManagedCharacter:undefined)}/></label>
        <label>Текст<textarea name="body" required rows={4} maxLength={1000}/></label></Form></Modal>}
  </div>;
}
function AgencyEditor({old,close,done}:{old?:Agency;close:()=>void;done:()=>void}){
  return <Modal title={old?'Редактировать агентство':'Новое агентство'} close={close}>
    <Form label="Сохранить агентство" submit={async d=>{
      const chosen=file(d,'logo');
      await api('/admin/agencies'+(old?'/'+old.id:''),old?'PATCH':'POST',{name:value(d,'name'),description:value(d,'description'),
        logo:chosen?await upload(chosen):d.has('remove')?null:old?.logo||null});
      done();close();
    }}><label>Название<input name="name" required maxLength={80} defaultValue={old?.name}/></label>
      <label>Описание<textarea name="description" rows={4} maxLength={800} defaultValue={old?.description}/></label>
      <ImageField label="Логотип" field="logo"/>{old?.logo&&<label className="check-line"><input name="remove" type="checkbox"/> Удалить логотип</label>}
    </Form>
  </Modal>;
}
function Agencies({rev,toast}:Manage){
  const rows=usePage<Agency>('/admin/agencies',rev('news'));
  const [edit,setEdit]=useState<Agency|true>();
  const [remove,setRemove]=useState<Agency>();
  return <div className="admin-page"><Section title="Информационные агентства"><Action variant="primary" onClick={()=>setEdit(true)}><Plus size={17}/> Новое агентство</Action></Section>
    <section className="panel"><PanelTitle title="Список агентств" icon={<Radio size={17}/>}/><InlineError error={rows.error}/>
      {rows.loading?<Loading/>:rows.items.length?<div className="agency-list">{rows.items.map(a=><article className="agency" key={a.id}>
        <Avatar name={a.name} src={a.logo}/><div><h3>{a.name}</h3><p>{a.description}</p></div><Action onClick={()=>setEdit(a)}>Редактировать</Action>
        <button className="icon-button" aria-label={'Удалить '+a.name} onClick={()=>setRemove(a)}><Trash2 size={16}/></button></article>)}</div>:<Empty icon={<Radio/>} title="Агентств пока нет"/>}
      <More {...rows} onClick={()=>void rows.loadMore()}/></section>
    {edit&&<AgencyEditor old={edit===true?undefined:edit} close={()=>setEdit(undefined)} done={()=>{toast('Агентство сохранено');rows.reload();}}/>}
    {remove&&<Modal title="Удалить агентство" close={()=>setRemove(undefined)}><Form variant="danger" label="Удалить агентство" submit={async()=>{
      await api('/admin/agencies/'+remove.id,'DELETE');rows.reload();setRemove(undefined);toast('Агентство удалено');
    }}><p>{remove.name}</p></Form></Modal>}</div>;
}
export function AdminNews(props:Manage&{path:string;npc:ManagedCharacter|null}){
  const {path,npc,go,rev,toast}=props;
  const params=new URLSearchParams(path.split('?')[1]);
  const author=Number(params.get('author'))||0;
  const open=Number(params.get('post'))||0;
  const [search,setSearch]=useState('');
  const [category,setCategory]=useState('');
  const [deleted,setDeleted]=useState(false);
  const [editor,setEditor]=useState<Post|true>();
  const [deleting,setDeleting]=useState<Post>();
  const rows=usePage<Post>(query('/news',{q:search,category,author:author||null,deleted:deleted?1:null}),rev('news'));
  if(path.startsWith('/admin/agencies'))return <Agencies {...props}/>;
  const detail=(post?:number)=>go(query('/admin/news',{author:author||null,post:post||null}));
  return <div className="admin-page news-page"><Section title="Редакция новостей"><Action onClick={()=>go('/admin/agencies')}><Radio size={17}/> Агентства</Action>
    <Action variant="primary" onClick={()=>setEditor(true)}><Plus size={17}/> Новая публикация</Action></Section>
    {!!author&&<div className="filter-strip"><span>Персонаж NC-{String(author).padStart(4,'0')}</span><Action variant="ghost" onClick={()=>go('/admin/news')}>Снять фильтр</Action></div>}
    <div className="news-filters"><label>Категория<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Все категории</option>
      {categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Поиск<input maxLength={150} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Заголовок или текст"/></label>
      <label className="check-line"><input type="checkbox" checked={deleted} onChange={e=>setDeleted(e.target.checked)}/> Удалённые</label></div>
    <InlineError error={rows.error}/>
    {rows.loading?<Loading/>:rows.items.length?<div className="news-grid">{rows.items.map(p=><NewsCard key={p.id} post={p}
      open={()=>detail(p.id)} actions={p.deleted?<RestoreButton p={p} toast={toast} reload={rows.reload}/>:<>
        <Action onClick={()=>setEditor(p)}>Редактировать</Action><Action onClick={()=>pinPost(p,toast,rows.reload)} aria-label={p.pinned?'Снять закрепление':'Закрепить'}><Pin size={15}/></Action>
        <Action variant="danger" onClick={()=>setDeleting(p)} aria-label="Удалить публикацию"><Trash2 size={15}/></Action></>}/>)}</div>:
      <section className="panel"><Empty icon={<Newspaper/>} title="Публикаций не найдено"/></section>}
    <More {...rows} onClick={()=>void rows.loadMore()}/>
    {!!open&&!editor&&!deleting&&<PostDetails id={open} admin close={()=>detail()} rev={rev} toast={toast} edit={setEditor} onDelete={setDeleting}/>}
    {editor&&<PostEditor old={editor===true?undefined:editor} admin npc={npc} close={()=>setEditor(undefined)} toast={toast} onDone={p=>{rows.reload();detail(p.id);}}/>}
    {deleting&&<DeletePost post={deleting} close={()=>setDeleting(undefined)} done={()=>{detail();rows.reload();toast('Публикация удалена');}}/>}</div>;
}
const options:Record<keyof Settings,string>={
  network:'Название сети',campaign:'Название кампании',startingBalance:'Стартовый баланс, €$',maxTransfer:'Максимальный перевод, €$',
  registration:'Самостоятельная регистрация',transfers:'Денежные переводы',globalChat:'Общий канал',groups:'Создание групп',
  publishing:'Публикация новостей',comments:'Комментарии',uploadMB:'Размер изображения, МБ',backupMinutes:'Интервал копирования, минут (0 — вручную)'
};
const bounds:Partial<Record<keyof Settings,[number,number]>>={
  startingBalance:[0,1e12],maxTransfer:[1,1e12],uploadMB:[1,12],backupMinutes:[0,10080]
};
export function AdminSettings({rev,toast}:Manage){
  const response=useData<Settings>('/admin/settings',rev('settings'));
  const current=response.data;
  return <div className="admin-page"><Section title="Настройки сети"/>
    <section className="panel settings-panel"><PanelTitle title="Параметры игрового мира" icon={<Settings2 size={18}/>}/>
      <InlineError error={response.error}/>{response.loading&&<Loading/>}
      {current&&<Form key={JSON.stringify(current)} label="Применить настройки" submit={async d=>{
        const data=Object.fromEntries(Object.keys(defaults).map(key=>{
          const original=defaults[key as keyof Settings];
          return [key,typeof original==='boolean'?d.has(key):typeof original==='number'?Number(value(d,key)):value(d,key)];
        }));
        await api('/admin/settings','PATCH',data);response.reload();toast('Настройки применены');
      }}>
        <div className="settings-fields">{(Object.keys(options) as (keyof Settings)[]).filter(key=>typeof current[key]!=='boolean').map(key=><label key={key}>{options[key]}
          <input name={key} defaultValue={String(current[key])} type={bounds[key]?'number':'text'} min={bounds[key]?.[0]} max={bounds[key]?.[1]} maxLength={key==='campaign'?100:80} required={key!=='campaign'}/></label>)}</div>
        <div className="settings-toggles">{(Object.keys(options) as (keyof Settings)[]).filter(key=>typeof current[key]==='boolean').map(key=><label key={key} className="check-line"><input type="checkbox" name={key} defaultChecked={!!current[key]}/> {options[key]}</label>)}</div>
      </Form>}</section></div>;
}
type ArchiveFile={name:string;size:number;time:number};
type Archives={items:ArchiveFile[];maximumMB:number};
export function AdminBackups({toast,onReset}:Manage&{onReset:()=>void}){
  const rows=useData<Archives>('/admin/backups');
  const [operation,setOperation]=useState<'backup'|'restore'|'reset'>();
  const [archive,setArchive]=useState<ArchiveFile>();
  return <div className="admin-page"><Section title="Резервные копии"><Action variant="primary" onClick={()=>setOperation('backup')}><Archive size={18}/> Создать копию</Action></Section>
    <section className="panel"><PanelTitle title="Архивы игрового мира" icon={<Archive size={17}/>}>
      <Action onClick={()=>{setArchive(undefined);setOperation('restore');}}><ArrowUpRight size={17}/> Восстановить из файла</Action></PanelTitle>
      <InlineError error={rows.error}/>
      {rows.loading?<Loading/>:rows.data?.items.length?<div className="archive-list">{rows.data.items.map(a=><article className="archive-row" key={a.name}>
        <Archive size={19}/><div><strong>{a.name}</strong><small>{date(a.time)} · {number(Math.ceil(a.size/1024))} КБ</small></div>
        <a className="action outline" href={'/api/admin/backups/'+encodeURIComponent(a.name)} download><ArrowDownToLine size={17}/> Скачать</a>
        <Action onClick={()=>{setArchive(a);setOperation('restore');}}>Восстановить</Action></article>)}</div>:<Empty icon={<Archive/>} title="Резервных копий пока нет"/>}</section>
    <section className="panel danger-panel"><PanelTitle title="Сброс игрового мира" icon={<AlertTriangle size={18}/>}/>
      <p>Будут сброшены персонажи, переписки, счета, новости и настройки. Пароль мастера сохранится. Перед сбросом сервер создаст архив.</p>
      <Action variant="danger" onClick={()=>setOperation('reset')}><Trash2 size={17}/> Сбросить мир</Action></section>
    {operation&&<Modal title={operation==='backup'?'Резервное копирование':operation==='restore'?'Восстановить игровой мир':'Подтвердить сброс'} close={()=>setOperation(undefined)}>
      <Form variant={operation==='backup'?'primary':'danger'} label={operation==='backup'?'Создать архив':operation==='restore'?'Восстановить мир':'Сбросить мир'} submit={async d=>{
        if(operation==='backup'){
          const a=await api<{name:string}>('/admin/backups','POST');toast('Архив создан: '+a.name);rows.reload();setOperation(undefined);
        }else if(operation==='restore'){
          const selected=file(d,'archive');
          if(!archive&&(!selected||selected.size>(rows.data?.maximumMB||512)*1024*1024))throw new Error('Выберите ZIP в пределах допустимого размера.');
          await api(query('/admin/restore',{name:archive?.name}),'POST',selected||undefined,{'Content-Type':'application/zip','X-NC-Confirm':value(d,'confirm')});
          toast('Игровой мир восстановлен');onReset();
        }else{
          await api('/admin/reset','POST',{confirm:value(d,'confirm')});toast('Игровой мир сброшен');onReset();
        }
      }}>
        {operation==='backup'?<p>Архив включает согласованный снимок базы и изображения.</p>:<>
          <p>{operation==='restore'?'Сервер проверит архив, сохранит текущее состояние и завершит активные сессии.':'Перед удалением игровых данных сервер создаст резервную копию.'}</p>
          {operation==='restore'&&(archive?<p className="badge"><Paperclip size={15}/>{archive.name}</p>:<label>ZIP-архив<input name="archive" type="file" accept=".zip,application/zip" required/></label>)}
          <label>Введите {operation==='restore'?'RESTORE':'RESET'}<input name="confirm" autoComplete="off" required pattern={operation==='restore'?'RESTORE':'RESET'}/></label></>}
      </Form></Modal>}
  </div>;
}
export function LogList({items}:{items:Log[]}){
  return items.length?<div className="logs">{items.map(l=><details key={l.id} className="log-entry">
    <summary><span><strong>{l.action}</strong><small>{l.object}</small></span><time>{date(l.created_at)}</time></summary>
    <div><small>Запись #{l.id} · Мастер #{l.administrator}</small>{l.reason&&<p>{l.reason}</p>}
      {l.previous&&<><strong>Предыдущее значение</strong><pre>{formatted(l.previous)}</pre></>}
      {l.next&&<><strong>Новое значение</strong><pre>{formatted(l.next)}</pre></>}</div>
  </details>)}</div>:<Empty icon={<Search/>} title="Записей нет"/>;
}
function formatted(json:string){
  try{return JSON.stringify(JSON.parse(json),null,2);}catch{return json;}
}
export function AdminLogs({rev}:Manage){
  const [term,setTerm]=useState('');
  const logs=usePage<Log>(query('/admin/logs',{q:term}),['admin','wallet','news','people','chat','settings'].reduce((sum,area)=>sum+rev(area),0));
  return <div className="admin-page"><Section title="Журнал мастера"/><section className="panel"><PanelTitle title="Административные действия" icon={<Search size={18}/>}/>
    <div className="search-box"><Search size={17}/><input placeholder="Действие, объект или причина" aria-label="Фильтр журнала" value={term} maxLength={150} onChange={e=>setTerm(e.target.value)}/></div>
    <InlineError error={logs.error}/>{logs.loading?<Loading/>:<LogList items={logs.items}/>}<More {...logs} onClick={()=>void logs.loadMore()}/></section></div>;
}
