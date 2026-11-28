import {useEffect,useRef,useState,type ButtonHTMLAttributes,type FormEvent,type ReactNode} from 'react';
import {AlertCircle,ArrowDownLeft,ArrowUpRight,ChevronRight,CircleHelp,Cpu,FileImage,History,Radio,WalletCards,X} from 'lucide-react';
import type {Transaction} from '../shared/model';
import {imageUrl,message} from './api';

export const number=(value:number)=>new Intl.NumberFormat('ru-RU').format(value);
export const date=(value:number)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(value);
export const time=(value:number)=>new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(value);
export type Go=(path:string,replace?:boolean)=>void;
export type Toast=(text:string,kind?:'good'|'bad')=>void;
export type Refresh=(area:string)=>number;
export const classes=(...values:(string|false|undefined|null)[])=>values.filter(Boolean).join(' ');
export function Brand({admin=false,network='NIGHT CITY NET'}:{admin?:boolean;network?:string}){
  return <div className="brand"><span className="brand-icon">{admin?<Radio size={23}/>:<Cpu size={23}/>}</span>
    <span>{admin?'NETWATCH':network}</span><small>v1.1</small></div>;
}
export function Action({children,variant='outline',className,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:'outline'|'primary'|'danger'|'ghost'}){
  return <button type="button" {...props} className={classes('action',variant,className)}>{children}</button>;
}
export function Section({code,title,children}:{code?:string;title:string;children?:ReactNode}){
  return <div className="section-heading"><div>{code&&<div className="eyebrow">{code}</div>}<h1>{title}</h1></div>{children&&<div className="section-actions">{children}</div>}</div>;
}
export function PanelTitle({title,icon,children}:{title:string;icon?:ReactNode;children?:ReactNode}){
  return <div className="panel-title"><h2>{icon}{title}</h2>{children}</div>;
}
export function Avatar({name,src,size='medium'}:{name:string;src?:string|null;size?:'small'|'medium'|'large'}){
  const [invalid,setInvalid]=useState<string>();
  return <span className={'avatar '+size} aria-hidden="true">{src&&invalid!==src?
    <img src={imageUrl(src)} alt="" onError={()=>setInvalid(src)}/>:name.trim().slice(0,2).toUpperCase()}</span>;
}
export function InlineError({error}:{error?:string}){
  return error?<div className="inline-error" role="alert"><AlertCircle size={16}/><span>{error}</span></div>:null;
}
export function Empty({icon=<CircleHelp/>,title,text}:{icon?:ReactNode;title:string;text?:string}){
  return <div className="empty"><span>{icon}</span><strong>{title}</strong>{text&&<p>{text}</p>}</div>;
}
export function Loading(){return <div className="loading" role="status"><span/> Загрузка данных NET…</div>;}
export function More({next,busy,onClick,label='Загрузить ещё'}:{next?:number|null;busy:boolean;onClick:()=>void;label?:string}){
  return next?<Action className="more" disabled={busy} onClick={onClick}>{busy?'Загрузка…':label}<ChevronRight size={16}/></Action>:null;
}
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const node=dialog.current;
    node?.showModal();
    return ()=>node?.close();
  },[]);
  return <dialog ref={dialog} className="dialog panel" aria-label={title} onCancel={event=>{event.preventDefault();close();}}
    onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <div className="dialog-inner"><PanelTitle title={title}><button type="button" className="icon-button" aria-label="Закрыть" onClick={close}><X size={20}/></button></PanelTitle>
      <div className="dialog-body">{children}</div></div>
  </dialog>;
}
export function Form({submit,children,label='Сохранить',pendingLabel='Выполняется…',extra,variant='primary',className,disabled=false}:{
  submit:(data:FormData,form:HTMLFormElement)=>Promise<void>;children?:ReactNode;label?:string;pendingLabel?:string;extra?:ReactNode;
  variant?:'primary'|'outline'|'danger';className?:string;disabled?:boolean;
}){
  const [busy,setBusy]=useState(false);
  const submitting=useRef(false);
  const [error,setError]=useState<string>();
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(submitting.current||disabled)return;
    submitting.current=true;
    const form=event.currentTarget;
    setBusy(true);setError(undefined);
    try{await submit(new FormData(form),form);}
    catch(error){setError(message(error));}
    finally{submitting.current=false;setBusy(false);}
  }
  return <form className={classes('form',className)} onSubmit={event=>void send(event)}>
    {children}<InlineError error={error}/><div className="form-actions">{extra}<Action type="submit" variant={variant} disabled={busy||disabled}>{busy?pendingLabel:label}{!busy&&<ChevronRight size={16}/>}</Action></div>
  </form>;
}
export function ImageField({label='Изображение',required=false,field='image'}:{label?:string;required?:boolean;field?:string}){
  return <label>{label}<span className="file-input"><FileImage size={18}/><input name={field} type="file" required={required} accept="image/jpeg,image/png,image/webp,image/gif,image/heif,image/heic"/></span></label>;
}
export const value=(data:FormData,name:string)=>String(data.get(name)??'');
export const file=(data:FormData,name='image')=>{
  const entry=data.get(name);
  return entry instanceof File&&entry.size?entry:null;
};
export function Connection({connected}:{connected:boolean}){
  return <span className={classes('connection',!connected&&'offline')} aria-label={connected?'NET онлайн':'Соединение потеряно'}><i/>{connected?'СЕТЬ АКТИВНА':'ПЕРЕПОДКЛЮЧЕНИЕ'}</span>;
}
export function TransactionRows({rows,viewer,action}:{rows:Transaction[];viewer?:number;action?:(t:Transaction)=>ReactNode}){
  const labels={transfer:'Перевод',grant:'Начисление',debit:'Списание',adjust:'Корректировка',reversal:'Компенсация'};
  if(!rows.length)return <Empty icon={<History/>} title="Операций пока нет" text="Поступления и списания появятся здесь."/>;
  return <div className="ledger">{rows.map(t=>{
    const incoming=viewer===undefined?!t.sender:t.recipient===viewer;
    const title=viewer===undefined ?
      [t.sender_name,t.recipient_name].filter(Boolean).join(' → ')||labels[t.kind]:
      (incoming?t.sender_name:t.recipient_name)||(t.admin?'NETWATCH':labels[t.kind]);
    return <div className="ledger-row" key={t.id}>
      <span className={classes('ledger-icon',incoming?'green':'gold')}>{t.kind==='transfer'?(incoming?<ArrowDownLeft/>:<ArrowUpRight/>):<WalletCards/>}</span>
      <div className="ledger-text"><strong>{title}</strong><small>{labels[t.kind]} · #{t.id} · {date(t.created_at)}{t.audit_id?(' · Журнал #'+t.audit_id):''}{t.reversed?' · Компенсировано':''}</small>
        {t.memo&&<p>{t.memo}</p>}</div>
      <div className={classes('ledger-amount',incoming?'green':'')}>{viewer===undefined?'':incoming?'+':'−'}{number(t.amount)} <small>€$</small></div>{action?.(t)}
    </div>;
  })}</div>;
}
