import {Fragment,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,ContactRound,Copy,Globe2,ImagePlus,MessageSquare,Paperclip,Plus,Search,Send,Settings2,UserMinus,Users,WalletCards,X} from 'lucide-react';
import {characterLabel,type Character,type Chat,type Message,type Page} from '../shared/model';
import {api,imageUrl,key,message,query,upload,useData,usePage} from './api';
import {ContactPicker,Transfer,WalletHint} from './bank';
import {Action,Avatar,classes,Connection,date,Empty,file,Form,ImageField,InlineError,Loading,Modal,More,number,PanelTitle,Section,time,value,type Go,type Refresh,type Toast} from './ui';

type UserProps={me:Character;path:string;go:Go;rev:Refresh;toast:Toast;connected:boolean};
export async function openDirect(target:number,go:Go){
  const chat=await api<{id:number}>('/chats/direct','POST',{target});
  go('/net?chat='+chat.id);
}
export function PersonModal({target,me,go,close,rev,toast}:{target:number;me:Character;go:Go;close:()=>void;rev:Refresh;toast:Toast}){
  const profile=useData<Character>('/people/'+target,rev('people')+rev('presence'));
  const p=profile.data;
  return <Modal title="Карточка NET ID" close={close}>
    <InlineError error={profile.error}/>{!p&&!profile.error&&<Loading/>}
    {p&&<div className="person-detail"><Avatar name={p.call_sign} src={p.avatar} size="large"/><div><span className="eyebrow">{p.net_id}</span>
      <h3 className={p.npc?'npc-name':undefined}>{characterLabel(p)}</h3>{p.call_sign!==p.net_id&&<p>{p.name}</p>}<small className={classes('presence',p.online&&'active')}><i/>{p.online?'В сети':'Не в сети'}</small></div>
      <div className="person-about"><strong>Описание</strong><p>{p.about||'Персонаж пока не добавил описание.'}</p><small>В сети с {date(p.created_at)}</small></div>
      {p.id!==me.id&&<div className="button-row"><Action variant="primary" onClick={()=>{void openDirect(p.id,go).then(close).catch(e=>toast(message(e),'bad'));}}><MessageSquare size={17}/> Написать</Action>
        <WalletHint initial={p.net_id} go={path=>{close();go(path);}}/></div>}</div>}
  </Modal>;
}
function MemberList({members,remove}:{members:Character[];remove?:(id:number)=>void}){
  return <div className="choice-list">{members.map(p=><div className="choice" key={p.id}><Avatar name={p.call_sign} src={p.avatar} size="small"/><span className={p.npc?'npc-name':undefined}>{characterLabel(p)}</span>
    {remove&&<button type="button" className="icon-button" aria-label={'Удалить '+p.call_sign} onClick={()=>remove(p.id)}><UserMinus size={17}/></button>}</div>)}</div>;
}
function GroupEditor({room,me,close,go,toast,reload}:{room?:Chat&{members:Character[]};me:Character;close:()=>void;go:Go;toast:Toast;reload:()=>void}){
  const [pick,setPick]=useState(false);
  const [people,setPeople]=useState<Character[]>([]);
  const [removed,setRemoved]=useState<number[]>([]);
  const [title,setTitle]=useState(room?.title||'');
  const [avatar,setAvatar]=useState<File|null>(null);
  async function submit(){
    const image=avatar?await upload(avatar):room?.avatar||null;
    if(room){
      await api('/chats/'+room.id+'/group','PATCH',{title,avatar:image,invites:people.map(p=>p.id),removals:removed});
      toast('Группа обновлена');reload();
    }else{
      const made=await api<{id:number}>('/chats/group','POST',{title,avatar:image,members:people.map(x=>x.id)});
      toast('Группа создана');go('/net?chat='+made.id);reload();
    }
    close();
  }
  if(pick)return <ContactPicker exclude={me.id} onClose={()=>setPick(false)} onPick={p=>{setPick(false);setRemoved(prev=>prev.filter(id=>id!==p.id));if(!room?.members.some(m=>m.id===p.id))setPeople(prev=>prev.some(x=>x.id===p.id)?prev:[...prev,p]);}}/>;
  const members=[...(room?.members.filter(x=>!removed.includes(x.id)&&x.id!==me.id)||[]),...people];
  return <Modal title={room?'Участники группы':'Создать группу'} close={close}>
    <Form submit={submit} label={room?'Сохранить группу':'Создать группу'}>
      <label>Название группы<input name="title" value={title} onChange={e=>setTitle(e.target.value)} required maxLength={80}/></label>
      <label>Аватар группы<input type="file" accept="image/*" onChange={e=>setAvatar(e.target.files?.[0]||null)}/>{avatar&&<small>{avatar.name}</small>}</label>
      <div className="button-row"><Action onClick={()=>setPick(true)}><Plus size={16}/> Пригласить участника</Action></div>
      <MemberList members={members} remove={id=>{
        if(room?.members.some(p=>p.id===id))setRemoved(old=>[...old,id]);
        else setPeople(old=>old.filter(p=>p.id!==id));
      }}/>
    </Form>
  </Modal>;
}
function ChatBubble({m,self,showAuthor,author}:{m:Message;self:boolean;showAuthor:boolean;author?:Character}){
  return <div data-message={m.id} className={classes('bubble',self&&'self',m.kind==='system'&&'system-bubble')}>
    <div className="bubble-meta">{showAuthor&&<strong className={(author?.npc??m.author_npc)?'npc-name':undefined}>{author?characterLabel(author):m.author||'NETWATCH'}</strong>}<time title={date(m.created_at)}>{time(m.created_at)}</time></div>
    {m.transaction?<div className="chat-transfer"><WalletCards size={20}/><div><strong>ПЕРЕВОД ВЫПОЛНЕН</strong><b>{number(m.transaction.amount)} €$</b>
      <small>{m.transaction.sender_name} → {m.transaction.recipient_name} · #{m.transaction.id}</small>{m.transaction.memo&&<p>{m.transaction.memo}</p>}</div></div>:
      <>{m.body&&<p>{m.body}</p>}{m.image&&<a href={imageUrl(m.image)} target="_blank" rel="noreferrer"><img className="message-image" src={imageUrl(m.image)} alt="Изображение в сообщении" loading="lazy"/></a>}</>}
  </div>;
}
function Room({chat,me,go,rev,toast,connected,back}:{chat:number;me:Character;go:Go;rev:Refresh;toast:Toast;connected:boolean;back:()=>void}){
  const changed=rev('chat');
  const details=useData<Chat&{members:Character[]}>('/chats/'+chat,changed+rev('presence')+rev('people')+rev('settings'));
  const [records,setRecords]=useState<Message[]>([]);
  const [before,setBefore]=useState<number|null>(null);
  const [waiting,setWaiting]=useState(true);
  const [error,setError]=useState<string>();
  const [older,setOlder]=useState(false);
  const [mode,setMode]=useState<'bank'|'group'|'members'|'leave'|'profile'|null>(null);
  const [local,setLocal]=useState(0);
  const [attachments,setAttachments]=useState(false);
  const roomNode=useRef<HTMLElement>(null);
  const anchor=useRef<{message:HTMLElement;offset:number}|null>(null);
  const paging=useRef(false);
  const draftKey='ncn_draft_'+me.id+'_'+chat;
  const [body,setBody]=useState(()=>{
    try{return sessionStorage.getItem(draftKey)??'';}catch{return '';}
  });
  useEffect(()=>{
    try{
      if(body)sessionStorage.setItem(draftKey,body);
      else sessionStorage.removeItem(draftKey);
    }catch{/* The current composer still retains the text. */}
  },[body,draftKey]);
  const [image,setImage]=useState<File|null>(null);
  const [posting,setPosting]=useState(false);
  const [failed,setFailed]=useState<string>();
  const sendAttempt=useRef<{body:string;file:File|null;image:string|null;key:string}|null>(null);
  const last=useRef(0);
  const read=useRef(0);
  const timeline=useRef<HTMLDivElement>(null);
  const follow=useRef(true);
  const input=useRef<HTMLInputElement>(null);
  const base='/chats/'+chat;
  useEffect(()=>{
    let current=true;
    async function synchronize(){
      try{
        const since=last.current;
        let cursor=since;
        const incoming:Message[]=[];
        let next:number|null=null;
        // Refresh the newest page as well so moderation is reflected on connected screens.
        const top=await api<Page<Message>>(base+'/messages');
        if(since&&top.items.length&&top.items.at(-1)!.id>since){
          do {
            const segment:Page<Message>=await api(query(base+'/messages',{after:cursor}));
            incoming.push(...segment.items);
            cursor=segment.next||0;
          }while(cursor&&current);
        }
        incoming.push(...top.items);
        next=top.next;
        if(!current)return;
        const latest=incoming.reduce((max,x)=>Math.max(max,x.id),since);
        last.current=latest;
        if(!since)setBefore(next);
        const element=timeline.current;
        follow.current=!element||element.scrollHeight-element.scrollTop-element.clientHeight<130;
        setRecords(previous=>[...new Map([...previous,...incoming].map(x=>[x.id,x])).values()].sort((a,b)=>a.id-b.id));
        setError(undefined);setWaiting(false);
      }catch(e){if(current){setError(message(e));setWaiting(false);}}
    }
    void synchronize();
    return ()=>{current=false;};
  },[base,changed,local]);
  useLayoutEffect(()=>{
    const element=timeline.current;
    if(!element)return;
    if(anchor.current){
      const {message,offset}=anchor.current;
      anchor.current=null;
      element.scrollTop+=message.getBoundingClientRect().top-offset;
    }else if(follow.current)element.scrollTop=element.scrollHeight;
  },[records]);
  useEffect(()=>{
    const viewport=window.visualViewport;
    const element=roomNode.current?.closest<HTMLElement>('.conversation-app');
    if(!viewport||!element)return;
    const resize=()=>{
      element.style.setProperty('--room-height',viewport.height+'px');
      if(follow.current&&timeline.current)timeline.current.scrollTop=timeline.current.scrollHeight;
    };
    resize();
    viewport.addEventListener('resize',resize);
    return ()=>{
      viewport.removeEventListener('resize',resize);
      element.style.removeProperty('--room-height');
    };
  },[]);
  useEffect(()=>{
    function visible(){
      const element=timeline.current;
      const through=last.current;
      if(element&&element.scrollHeight-element.scrollTop-element.clientHeight<130 &&
          document.visibilityState==='visible'&&through>read.current){
        read.current=through;
        void api(base+'/read','PATCH',{through}).catch(()=>{if(read.current===through)read.current=0;});
      }
    }
    visible();
    const element=timeline.current;
    element?.addEventListener('scroll',visible);
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      element?.removeEventListener('scroll',visible);
      document.removeEventListener('visibilitychange',visible);
    };
  },[base,records]);
  async function loadOlder(){
    if(!before||paging.current)return;
    paging.current=true;setOlder(true);
    try{
      const data=await api<Page<Message>>(query(base+'/messages',{before}));
      const element=timeline.current;
      if(element){
        const top=element.getBoundingClientRect().top;
        const message=Array.from(element.querySelectorAll<HTMLElement>('[data-message]'))
          .find(item=>item.getBoundingClientRect().bottom>top);
        if(message)anchor.current={message,offset:message.getBoundingClientRect().top};
      }
      follow.current=false;
      setBefore(data.next);
      setRecords(old=>[...new Map([...data.items,...old].map(m=>[m.id,m])).values()].sort((a,b)=>a.id-b.id));
      setError(undefined);
    }catch(e){setError(message(e));}
    finally{paging.current=false;setOlder(false);}
  }
  async function send(){
    if ((!body.trim()&&!image)||posting)return;
    setPosting(true);setFailed(undefined);
    try{
      let attempt=sendAttempt.current;
      if(attempt?.body!==body||attempt.file!==image) {
        attempt={body,file:image,image:image?await upload(image):null,key:key()};
        sendAttempt.current=attempt;
      }
      await api(base+'/messages','POST',{body:attempt.body,image:attempt.image,key:attempt.key});
      sendAttempt.current=null;setBody(current=>current===attempt.body?'':current);setImage(null);
      if(input.current)input.current.value='';
      setLocal(x=>x+1);
    }catch(e){setFailed(message(e));}
    finally{setPosting(false);}
  }
  const room=details.data;
  return <section className="panel room" ref={roomNode}>
    <div className="room-title"><button className="icon-button chat-back" onClick={back} aria-label="К списку чатов"><ArrowLeft size={20}/></button>
      {room?.peer?<button className="room-identity" type="button" onClick={()=>setMode('profile')}>
        <Avatar name={room.title} src={room.avatar}/><span><strong className={room.peer_npc?'npc-name':undefined}>{room.title}</strong><small>{room.online?'В сети':'Не в сети'}</small></span>
      </button>:<div className="room-identity">
        {room?.kind==='global'?<span className="channel-icon"><Globe2 size={21}/></span>:<Avatar name={room?.title||'NET'} src={room?.avatar}/>}
        <span><strong>{room?.title||'Диалог'}</strong><small>{room?.kind==='global'?'Общий канал':room?'Участников: '+room.members.length:''}</small></span>
      </div>}
      <div className="room-tools"><Connection connected={connected}/>
        {room?.kind==='group'&&<><Action onClick={()=>setMode(room.owner===me.id?'group':'members')} aria-label="Участники группы"><Settings2 size={18}/></Action><Action onClick={()=>setMode('leave')} aria-label="Покинуть группу"><ArrowRight size={18}/></Action></>}</div>
    </div>
    <InlineError error={details.error||error}/>
    <div className="timeline" aria-live="polite" ref={timeline} onScroll={event=>{
      const element=event.currentTarget;
      follow.current=element.scrollHeight-element.scrollTop-element.clientHeight<130;
      if(element.scrollTop<96)void loadOlder();
    }}>
      {error&&<More next={before} busy={older} onClick={()=>void loadOlder()} label="Повторить загрузку истории"/>}
      {older&&<div className="history-loading"><Loading/></div>}
      {waiting?<Loading/>:!records.length&&!error&&<Empty icon={<MessageSquare/>} title="Сообщений пока нет" text="Напишите первым."/>}
      {records.map((m,index)=>{
        const day=new Date(m.created_at).toLocaleDateString('ru-RU');
        const previous=index?new Date(records[index-1].created_at).toLocaleDateString('ru-RU'):null;
        return <Fragment key={m.id}>
          {day!==previous&&<div className="chat-date">{day}</div>}
          <ChatBubble m={m} self={m.sender===me.id} showAuthor={room?.kind!=='direct'||m.kind==='system'}
            author={room?.members.find(p=>p.id===m.sender)}/>
        </Fragment>;
      })}
    </div>
    {room&&!details.error&&<form className="composer" onSubmit={e=>{e.preventDefault();void send();}}>
      <InlineError error={failed}/>
      {image&&<div className="attached"><ImagePlus size={15}/>{image.name}<button type="button" className="icon-button" onClick={()=>{setImage(null);if(input.current)input.current.value='';}} disabled={posting} aria-label="Убрать изображение"><X size={15}/></button></div>}
      <div className="composer-line"><input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label="Файл изображения" accept="image/*" onChange={e=>setImage(e.target.files?.[0]||null)}/>
        <Action onClick={()=>setAttachments(open=>!open)} disabled={posting} aria-label="Вложения" aria-expanded={attachments}><Paperclip size={20}/></Action>
        {attachments&&<div className="attachment-menu panel">
          <Action onClick={()=>{input.current?.click();setAttachments(false);}}><ImagePlus size={17}/> Добавить изображение</Action>
          {room.peer_net&&<Action onClick={()=>{setMode('bank');setAttachments(false);}}><WalletCards size={17}/> Перевести Эдди</Action>}
        </div>}
        <textarea rows={1} name="message" aria-label="Сообщение" placeholder="Написать сообщение…" maxLength={3000} value={body} onChange={e=>setBody(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/>
        <Action variant="primary" type="submit" aria-label="Отправить сообщение" disabled={posting||(!body.trim()&&!image)}><Send size={19}/></Action></div>
    </form>}
    {mode==='bank'&&room?.peer_net&&<Transfer rev={rev} initial={room.peer_net} chat={chat} me={me} close={()=>setMode(null)} toast={toast} onDone={()=>setLocal(x=>x+1)}/>}
    {mode==='profile'&&room?.peer&&<PersonModal target={room.peer} me={me} go={go} close={()=>setMode(null)} rev={rev} toast={toast}/>}
    {mode==='group'&&room&&<GroupEditor room={room} me={me} close={()=>setMode(null)} go={go} toast={toast} reload={details.reload}/>}
    {mode==='members'&&room&&<Modal title="Участники группы" close={()=>setMode(null)}><MemberList members={room.members}/></Modal>}
    {mode==='leave'&&<Modal title="Покинуть группу" close={()=>setMode(null)}><Form label="Покинуть группу" variant="danger" submit={async()=>{
      await api(base+'/membership','DELETE');setMode(null);go('/net');toast('Вы покинули группу');
    }}><p>После выхода история группы станет недоступна.</p></Form></Modal>}
  </section>;
}
export function Net({me,path,go,rev,toast,connected}:UserProps){
  const params=new URLSearchParams(path.split('?')[1]);
  const chat=Number(params.get('chat'))||0;
  const [term,setTerm]=useState('');
  const [newGroup,setNewGroup]=useState(false);
  const [target,setTarget]=useState<number>();
  const [create,setCreate]=useState(false);
  const [pick,setPick]=useState(false);
  const searching=!!term.trim()||params.get('tab')==='contacts';
  const peopleRevision=rev('people')+rev('presence');
  const roster=usePage<Character>(searching?query('/people',{q:term}):null,peopleRevision);
  const list=usePage<Chat>(query('/chats',{q:term.trim()}),rev('chat')+peopleRevision+rev('reads')+rev('settings'));
  function open(target:number){
    void openDirect(target,go).catch(e=>toast(message(e),'bad'));
  }
  return <div className="player-page net-page">
    <div className={classes('net-grid',!!chat&&'chat-open')}>
      <section className="panel chat-list">
        <PanelTitle title="NET"><Action aria-label="Новый чат" onClick={()=>setCreate(true)}><Plus size={20}/></Action></PanelTitle>
        <div className="search-box"><Search size={18}/><input aria-label="Поиск в NET" value={term} onChange={e=>setTerm(e.target.value)}
          maxLength={150} placeholder="Имя, позывной, NET ID или чат"/>
          {term&&<button type="button" className="icon-button" aria-label="Очистить поиск" onClick={()=>setTerm('')}><X size={17}/></button>}
        </div>
        <InlineError error={list.error}/>
        {list.loading?<Loading/>:list.items.map(item=><button type="button" key={item.id} className={classes('chat-item',chat===item.id&&'selected')} onClick={()=>go('/net?chat='+item.id)}>
          {item.kind==='global'?<span className="channel-icon"><Globe2 size={20}/></span>:item.kind==='group'&&!item.avatar?<span className="channel-icon"><Users size={19}/></span>:<Avatar name={item.title} src={item.avatar}/>}
          <span className="chat-summary"><strong className={item.peer_npc?'npc-name':undefined}>{item.title}</strong>
            <small>{item.last||(item.kind==='direct'?'Личный диалог':item.kind==='global'?'Общегородской канал':'Группа')}</small></span>
          <span className="chat-activity">{item.last_at&&<time title={date(item.last_at)}>{new Date(item.last_at).toDateString()===new Date().toDateString()?time(item.last_at):new Date(item.last_at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'})}</time>}
            {!!item.unread&&<span className="count" aria-label={item.unread+' непрочитанных'}>{number(item.unread)}</span>}</span>
        </button>)}
        {!searching&&!list.loading&&!list.error&&!list.items.length&&<Empty icon={<MessageSquare/>} title="Диалогов пока нет"/>}
        <More {...list} onClick={()=>void list.loadMore()}/>
        {searching&&<div className="net-search-results">
          <PanelTitle title="Персонажи"/>
          <InlineError error={roster.error}/>
          {roster.loading?<Loading/>:roster.items.length?<div className="choice-list">{roster.items.map(p=><div className="net-search-person" key={p.id}>
            <button className="choice" type="button" onClick={()=>setTarget(p.id)}><Avatar name={characterLabel(p)} src={p.avatar}/>
              <span><strong className={p.npc?'npc-name':undefined}>{characterLabel(p)}</strong><small>{p.call_sign===p.net_id?p.net_id:p.name+' · '+p.net_id}</small></span></button>
            {p.id!==me.id&&<button className="icon-button" aria-label={'Написать '+characterLabel(p)} onClick={()=>open(p.id)}><MessageSquare size={17}/></button>}
          </div>)}</div>:<Empty icon={<ContactRound/>} title="Персонажи не найдены"/>}
          <More {...roster} onClick={()=>void roster.loadMore()}/>
        </div>}
      </section>
      {chat?<Room key={chat} chat={chat} me={me} go={go} rev={rev} toast={toast} connected={connected} back={()=>go('/net',true)}/>:
        <section className="panel room missing-room"><Empty icon={<MessageSquare/>} title="Выберите чат"/></section>}
    </div>
    {create&&<Modal title="Новый чат" close={()=>setCreate(false)}><div className="choice-list">
      <Action onClick={()=>{setCreate(false);setPick(true);}}><MessageSquare size={18}/> Личный диалог</Action>
      <Action onClick={()=>{setCreate(false);setNewGroup(true);}}><Users size={18}/> Создать группу</Action>
    </div></Modal>}
    {pick&&<ContactPicker exclude={me.id} onClose={()=>setPick(false)} onPick={p=>{setPick(false);open(p.id);}}/>}
    {newGroup&&<GroupEditor me={me} close={()=>setNewGroup(false)} go={go} toast={toast} reload={list.reload}/>}
    {!!target&&<PersonModal target={target} me={me} go={go} close={()=>setTarget(undefined)} rev={rev} toast={toast}/>}
  </div>;
}
export function Profile({me,rev,toast,connected,onUpdate,onLogout}:{me:Character;connected:boolean;rev:Refresh;toast:Toast;onUpdate:(p:Character)=>void;onLogout:()=>Promise<void>}){
  const {data}=useData<{balance:number}>('/wallet',rev('wallet'));
  async function copyId(){
    if(navigator.clipboard){
      try{await navigator.clipboard.writeText(me.net_id);toast('NET ID скопирован');return;}catch{/* Fall back to selection over local HTTP. */}
    }
    const field=document.createElement('textarea');
    field.value=me.net_id;field.readOnly=true;field.className='sr-only';
    document.body.append(field);field.select();field.setSelectionRange(0,field.value.length);
    let copied=false;
    try{copied=document.execCommand('copy');}catch{/* Copy can be disabled by the browser. */}finally{field.remove();}
    toast(copied?'NET ID скопирован':'NET ID: '+me.net_id,copied?'good':'bad');
  }
  return <div className="player-page"><Section title="NET ID" code="ПРОФИЛЬ ПЕРСОНАЖА"/>
    <div className="profile-grid"><section className="panel profile-card"><PanelTitle title="Цифровая карточка" icon={<ContactRound size={18}/>}/>
      <div className="profile-identity"><Avatar name={me.call_sign} src={me.avatar} size="large"/><div><button type="button" className="net-id-copy" aria-label="Скопировать NET ID" onClick={()=>void copyId()}>{me.net_id} <Copy size={15}/></button>
        <h2 className={me.npc?'npc-name':undefined}>{characterLabel(me)}</h2>{me.call_sign!==me.net_id&&<p>{me.name}</p>}</div></div>
      <dl className="review"><div><dt>Регистрация</dt><dd>{date(me.created_at)}</dd></div><div><dt>Состояние</dt><dd>{connected&&<Check size={14}/>} {connected?'В сети':'Не в сети'}</dd></div>
        <div><dt>Баланс</dt><dd className="gold">{data?number(data.balance)+' €$':'—'}</dd></div></dl>
    </section>
    <section className="panel profile-edit"><PanelTitle title="Настройки профиля" icon={<Settings2 size={18}/>}/>
      <Form submit={async d=>{
        const selected=file(d,'avatar');
        const avatar=selected?await upload(selected):d.has('remove')?null:undefined;
        const p=await api<Character>('/profile','PATCH',{name:value(d,'name'),call_sign:value(d,'call_sign'),about:value(d,'about'),avatar});
        onUpdate(p);toast('Профиль обновлён');
      }} label="Сохранить профиль">
        <label>Имя персонажа<input name="name" required maxLength={80} defaultValue={me.name}/></label>
        <label>Позывной (необязательно)<input name="call_sign" minLength={2} maxLength={32} defaultValue={me.call_sign===me.net_id?'':me.call_sign}/></label>
        <label>Описание<textarea name="about" rows={5} maxLength={800} defaultValue={me.about}/></label>
        <ImageField label="Новый аватар" field="avatar"/>{me.avatar&&<label className="check-line"><input name="remove" type="checkbox"/> Удалить текущий аватар</label>}
      </Form>
      <div className="profile-logout"><Action variant="danger" onClick={()=>void onLogout().catch(e=>toast(message(e),'bad'))}>Выйти из аккаунта <ArrowRight size={17}/></Action></div>
    </section></div>
  </div>;
}
