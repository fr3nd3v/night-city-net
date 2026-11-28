import {useState,type FormEvent} from 'react';
import {AlertTriangle,ArrowUpRight,Check,Eye,MessageSquare,Newspaper,Pencil,Pin,Plus,Search,Trash2} from 'lucide-react';
import {categories,type Agency,type Character,type Comment,type ManagedCharacter,type Post} from '../shared/model';
import {api,imageUrl,message,query,upload,useData,usePage} from './api';
import {PersonModal} from './net';
import {Action,Avatar,classes,date,Empty,file,Form,ImageField,InlineError,Loading,Modal,More,PanelTitle,Section,value,type Go,type Refresh,type Toast} from './ui';

const fallback=categories[0];
type EditorOpts={old?:Post;admin?:boolean;npc?:ManagedCharacter|null;close:()=>void;toast:Toast;onDone:(post:Post)=>void};
export function PostEditor({old,admin=false,npc,close,toast,onDone}:EditorOpts){
  const [preview,setPreview]=useState<{title:string;body:string;category:string}|null>(null);
  const [formError,setFormError]=useState<string>();
  const [switchAuthor,setSwitchAuthor]=useState(!old);
  const [author,setAuthor]=useState('');
  const cast=usePage<ManagedCharacter>(admin&&switchAuthor?query('/admin/people',{q:author,npc:old?null:1}):null);
  const agencies=usePage<Agency>(admin&&switchAuthor?'/admin/agencies':null);
  const [selected,setSelected]=useState(old?.author?'c'+old.author:old?.agency?'a'+old.agency:npc?'c'+npc.id:'system');
  const [chosen,setChosen]=useState<{id:string;name:string}>();
  async function submit(d:FormData){
    const picked=file(d);
    const image=picked?await upload(picked):d.has('remove')?null:old?.image||null;
    const payload:Record<string,unknown>={title:value(d,'title'),body:value(d,'body'),category:value(d,'category'),image};
    if(admin){
      payload.urgent=d.has('urgent');
      payload.pinned=d.has('pinned');
      if(switchAuthor){
        payload.author=selected[0]==='c'?Number(selected.slice(1)):null;
        payload.agency=selected[0]==='a'?Number(selected.slice(1)):null;
      }
    }
    const saved=await api<Post>(old?'/news/'+old.id:'/news',old?'PATCH':'POST',payload);
    toast(old?'Публикация обновлена':'Новость опубликована');onDone(saved);close();
  }
  function showPreview(e:FormEvent<HTMLButtonElement>){
    const form=e.currentTarget.form;
    if(!form||!form.reportValidity()){setFormError('Заполните заголовок и текст.');return;}
    setFormError(undefined);
    const d=new FormData(form);
    setPreview({title:value(d,'title'),body:value(d,'body'),category:d.has('urgent')?categories[8]:value(d,'category')});
  }
  const authorOptions=[...cast.items.filter(p=>old||p.active&&!p.blocked).map(x=>({id:'c'+x.id,name:x.call_sign})),...agencies.items.map(x=>({id:'a'+x.id,name:x.name})),...(npc?[{id:'c'+npc.id,name:npc.call_sign}]:[])];
  const options=[...new Map([...authorOptions,...(chosen?[chosen]:[])].map(x=>[x.id,x])).values()];
  return <Modal title={old?'Редактировать публикацию':'Новая публикация'} close={close}>
    <div hidden={!!preview}><Form submit={submit} label={old?'Сохранить публикацию':'Опубликовать'} extra={<Action onClick={showPreview}><Eye size={17}/> Предпросмотр</Action>}>
      <InlineError error={formError||cast.error||agencies.error}/>
      <label>Заголовок<input name="title" defaultValue={old?.title} required maxLength={140}/></label>
      <label>Категория<select name="category" defaultValue={old?.urgent?fallback:old?.category||fallback}>{categories.slice(0,8).map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Текст публикации<textarea name="body" defaultValue={old?.body} required rows={6} maxLength={12000}/></label>
      <ImageField/>{old?.image&&<label className="check-line"><input name="remove" type="checkbox"/> Удалить изображение</label>}
      {admin&&<><div className="button-row"><label className="check-line"><input name="pinned" type="checkbox" defaultChecked={!!old?.pinned}/> Закрепить</label>
        <label className="check-line"><input name="urgent" type="checkbox" defaultChecked={!!old?.urgent}/> Срочная новость</label></div>
        {old&&<label className="check-line"><input type="checkbox" checked={switchAuthor} onChange={e=>setSwitchAuthor(e.target.checked)}/> Изменить автора</label>}
        {switchAuthor&&<>
          <label>Поиск персонажа<input maxLength={150} value={author} onChange={e=>setAuthor(e.target.value)}/></label>
          <label>Автор<select value={selected} onChange={e=>{setSelected(e.target.value);setChosen(options.find(x=>x.id===e.target.value));}}>
            <option value="system">NETWATCH</option>{!options.some(x=>x.id===selected)&&selected!=='system'&&<option value={selected}>{old?.name||npc?.call_sign||selected}</option>}
            {options.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <div className="button-row"><More {...cast} onClick={()=>void cast.loadMore()} label="Ещё персонажи"/><More {...agencies} onClick={()=>void agencies.loadMore()} label="Ещё агентства"/></div>
        </>}</>}
    </Form></div>
    {preview&&<article className="news-preview"><span className="eyebrow">{preview.category}</span><h2>{preview.title}</h2><p className="post-body">{preview.body}</p><Action onClick={()=>setPreview(null)}>Продолжить редактирование</Action></article>}
  </Modal>;
}
export function NewsCard({post:p,open,author,actions}:{post:Post;open:()=>void;author?:(id:number)=>void;actions?:React.ReactNode}){
  return <article className={classes('panel','news-card',!!p.urgent&&'urgent-post')}>
    {p.image&&<button className="news-cover" type="button" onClick={open} aria-label={'Открыть '+p.title}><img src={imageUrl(p.image)} alt="" loading="lazy"/></button>}
    <div className="news-card-inner"><div className="news-meta"><span className={classes('badge',!!p.urgent&&'danger')}>{p.urgent?<AlertTriangle size={14}/>:p.pinned?<Pin size={14}/>:<Newspaper size={14}/>} {p.category}</span>{!!p.deleted&&<span className="badge danger">Удалена</span>}<time>{date(p.created_at)}</time></div>
      <button className="news-title" type="button" onClick={open}><h2>{p.title}</h2><ArrowUpRight size={19}/></button>
      <p className="news-excerpt">{p.body}</p>
      <div className="news-bottom"><button type="button" className="news-author" disabled={!p.author||!author} onClick={()=>p.author&&author?.(p.author)}>
        <Avatar name={p.name} src={p.avatar} size="small"/><strong>{p.name}</strong></button>
        <Action variant="ghost" onClick={open} aria-label={'Комментарии: '+p.comments}><MessageSquare size={16}/> {p.comments}</Action></div>
      {actions&&<div className="news-mod">{actions}</div>}</div>
  </article>;
}
export function PostDetails({id,me,admin=false,close,rev,toast,author,edit,onDelete}:{
  id:number;me?:Character;admin?:boolean;close:()=>void;rev:Refresh;toast:Toast;author?:(id:number)=>void;edit:(p:Post)=>void;onDelete:(p:Post)=>void;
}){
  const post=useData<Post>('/news/'+id,rev('news'));
  const comments=usePage<Comment>('/news/'+id+'/comments',rev('news'));
  const [editing,setEditing]=useState<number>();
  const [deleting,setDeleting]=useState<number>();
  const p=post.data;
  const manage=p&&(admin||p.author===me?.id);
  function reload(){post.reload();comments.reload();}
  return <Modal title={p?.category||'Публикация'} close={close}>
    <InlineError error={post.error||comments.error}/>
    {!p&&!post.error&&<Loading/>}
    {p&&<article className="post-detail"><h2>{p.title}</h2><div className="news-meta"><button className="news-author" disabled={!p.author||!author} onClick={()=>p.author&&author?.(p.author)}><Avatar name={p.name} src={p.avatar} size="small"/>{p.name}</button><time>{date(p.created_at)}</time></div>
      {p.image&&<img className="post-image" src={imageUrl(p.image)} alt="Изображение публикации"/>}
      <p className="post-body">{p.body}</p>
      {manage&&<div className="button-row"><Action onClick={()=>edit(p)}><Pencil size={15}/> Редактировать</Action>{!p.deleted&&<Action variant="danger" onClick={()=>onDelete(p)}><Trash2 size={15}/> Удалить</Action>}</div>}
      <PanelTitle title={'Комментарии · '+p.comments} icon={<MessageSquare size={17}/>}/>
      {!p.deleted&&<Form label="Отправить комментарий" submit={async(d,form)=>{await api('/news/'+id+'/comments','POST',{body:value(d,'body')});form.reset();reload();}}>
        <label>Комментарий<textarea name="body" rows={2} maxLength={2000} required/></label></Form>}
      <div className="comment-list">{comments.items.map(c=><div className="comment" key={c.id}>
        <div className="comment-top"><Avatar name={c.name} src={c.avatar} size="small"/><strong>{c.name}</strong><time>{date(c.created_at)}</time>
          {(admin||c.author===me?.id)&&<span className="comment-tools"><button className="icon-button" aria-label="Редактировать комментарий" onClick={()=>setEditing(c.id)}><Pencil size={15}/></button>
            <button className="icon-button" aria-label="Удалить комментарий" onClick={()=>setDeleting(c.id)}><Trash2 size={15}/></button></span>}</div>
        {editing===c.id?<Form label="Сохранить комментарий" extra={<Action onClick={()=>setEditing(undefined)}>Отмена</Action>} submit={async d=>{
          await api('/comments/'+c.id,'PATCH',{body:value(d,'body')});setEditing(undefined);reload();toast('Комментарий сохранён');
        }}><label>Текст комментария<textarea name="body" required rows={2} maxLength={2000} defaultValue={c.body}/></label></Form>:<p>{c.body}</p>}
        {deleting===c.id&&<Form label="Подтвердить удаление" variant="danger" extra={<Action onClick={()=>setDeleting(undefined)}>Отмена</Action>} submit={async()=>{
          await api('/comments/'+c.id,'DELETE');setDeleting(undefined);reload();toast('Комментарий удалён');
        }}/>}
      </div>)}</div>
      <More {...comments} onClick={()=>void comments.loadMore()}/>
    </article>}
  </Modal>;
}
export function News({me,path,go,rev,toast}:{me:Character;path:string;go:Go;rev:Refresh;toast:Toast}){
  const params=new URLSearchParams(path.split('?')[1]);
  const post=Number(params.get('post'))||0;
  const [category,setCategory]=useState('');
  const [search,setSearch]=useState('');
  const [editor,setEditor]=useState<Post|true|null>(null);
  const [target,setTarget]=useState<number>();
  const [deleting,setDeleting]=useState<Post>();
  const rows=usePage<Post>(query('/news',{category,q:search}),rev('news'));
  return <div className="player-page news-page">
    <Section title="NIGHT CITY NEWS" code="ГОРОДСКАЯ ЛЕНТА"><Action variant="primary" onClick={()=>setEditor(true)}><Plus size={17}/> Новая публикация</Action></Section>
    <div className="news-filters"><label>Категория<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Все категории</option>
      {categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Поиск<span className="input-icon"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} maxLength={150} placeholder="Заголовок или текст"/></span></label></div>
    <InlineError error={rows.error}/>
    {rows.loading?<Loading/>:rows.items.length?<div className="news-grid">{rows.items.map(p=><NewsCard key={p.id} post={p}
      open={()=>go('/news?post='+p.id)} author={setTarget}/>)}</div>:<section className="panel"><Empty icon={<Newspaper/>} title="Публикаций пока нет" text="Здесь появятся новости, объявления и слухи."/></section>}
    <More {...rows} onClick={()=>void rows.loadMore()}/>
    {!!post&&!editor&&!deleting&&!target&&<PostDetails key={post} id={post} me={me} close={()=>go('/news')} rev={rev} toast={toast} author={setTarget} edit={setEditor} onDelete={setDeleting}/>}
    {editor&&<PostEditor old={editor===true?undefined:editor} close={()=>setEditor(null)} toast={toast} onDone={p=>{rows.reload();go('/news?post='+p.id);}}/>}
    {target&&<PersonModal target={target} me={me} go={go} close={()=>setTarget(undefined)} rev={rev} toast={toast}/>}
    {deleting&&<DeletePost post={deleting} close={()=>setDeleting(undefined)} done={()=>{go('/news');rows.reload();toast('Публикация удалена');}}/>}
  </div>;
}
export function DeletePost({post,close,done}:{post:Post;close:()=>void;done:()=>void}){
  return <Modal title="Удалить публикацию" close={close}><Form submit={async()=>{await api('/news/'+post.id,'DELETE');done();close();}}
    label="Удалить публикацию" variant="danger"><p>{post.title}</p></Form></Modal>;
}
export function pinPost(p:Post,toast:Toast,reload:()=>void){
  void api('/news/'+p.id,'PATCH',{pinned:!p.pinned}).then(()=>{reload();toast(p.pinned?'Закрепление снято':'Публикация закреплена');}).catch(e=>toast(message(e),'bad'));
}
export function RestoreButton({p,toast,reload}:{p:Post;toast:Toast;reload:()=>void}){
  return <Action onClick={()=>void api('/news/'+p.id,'PATCH',{deleted:false}).then(()=>{reload();toast('Публикация восстановлена');}).catch(e=>toast(message(e),'bad'))}><Check size={15}/> Восстановить</Action>;
}
