import {z} from 'zod';
import {categories,type Agency,type Comment,type Post} from '../shared/model.js';
import type {Runtime,Session} from './runtime.js';
import {notify} from './events.js';
import {imagePermission,person} from './people.js';
import {attachment,before,check,id,labelSql,like,name,paged,search} from './util.js';

const postQuery=`SELECT p.*, COALESCE(a.name,${labelSql('c')},'NETWATCH') name, COALESCE(a.logo,c.avatar) avatar,
  (SELECT count(*) FROM news_comments n WHERE n.post=p.id) comments FROM news_posts p
  LEFT JOIN characters c ON c.id=p.author LEFT JOIN news_agencies a ON a.id=p.agency`;
const commentQuery=`SELECT n.*,COALESCE(${labelSql('c')},'NETWATCH') name,c.avatar
  FROM news_comments n LEFT JOIN characters c ON c.id=n.author`;
const postFields=z.object({
  title:z.string().trim().min(1).max(140),body:z.string().trim().min(1).max(12_000),
  category:z.enum(categories),image:attachment
});
const masters=z.object({author:id.nullable().optional(),agency:id.nullable().optional(),
  urgent:z.boolean().optional(),pinned:z.boolean().optional(),deleted:z.boolean().optional()});
const commentInput=z.object({body:z.string().trim().min(1).max(2000)});
export function feed(rt:Runtime, limit=10) {
  return rt.store.all<Post>(postQuery+' WHERE p.deleted=0 ORDER BY p.urgent DESC,p.pinned DESC,p.id DESC LIMIT ?',limit);
}
function post(rt:Runtime, value:number, admin=false) {
  const p=rt.store.get<Post>(postQuery+' WHERE p.id=?',value);
  check(p&&(admin||!p.deleted),404,'Публикация недоступна.');
  return p;
}
function permitted(rt:Runtime, session:Session, feature:'publishing'|'comments') {
  if (session.role==='admin') return;
  check(rt.store.settings()[feature],403,feature==='publishing'?'Публикации временно отключены.':'Комментарии временно отключены.');
  check(person(rt,session.character!,true).news_until<=Date.now(),403,'Мастер временно ограничил публикации и комментарии.');
}
function validateAuthor(rt:Runtime, session:Session, author:number|null, agency:number|null, updating:boolean) {
  if (session.role!=='admin') return;
  check(!(author&&agency),400,'Выберите персонажа или агентство.');
  if(author) {
    const p=person(rt,author);
    check(updating||(p.npc&&!p.user_id&&p.active&&!p.blocked),400,'Для новой публикации выберите доступного NPC.');
  }
  if(agency) check(rt.store.get('SELECT 1 FROM news_agencies WHERE id=?',agency),400,'Агентство не найдено.');
}
function urgent(rt:Runtime,p:Post) {
  const s=rt.store;
  const targets=s.all<{id:number}>('SELECT id FROM characters WHERE user_id IS NOT NULL AND active=1 AND blocked=0').map(x=>x.id);
  for(const target of targets) notify(s,target,'urgent',p.title,p.body.slice(0,240),`/news?post=${p.id}`);
  return targets;
}
export function news(rt:Runtime) {
  const {app,store:s}=rt;
  app.get('/api/news',(req,res)=>{
    const session=rt.session(req);
    const admin=session.role==='admin';
    const filter=req.query.category===undefined?null:z.enum(categories).parse(req.query.category);
    const deleted=admin&&req.query.deleted==='1';
    const target=admin&&req.query.author!==undefined?id.parse(req.query.author):null;
    const query=like(search(req.query.q));
    const cursor=req.query.before===undefined?null:post(rt,before(req),true);
    const rows=s.all<Post>(postQuery+` WHERE p.deleted=? AND (? IS NULL OR p.category=?)
      AND (? IS NULL OR p.author=?) AND (p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\')
      AND (p.urgent,p.pinned,p.id)<(?,?,?) ORDER BY p.urgent DESC,p.pinned DESC,p.id DESC LIMIT 13`,
      Number(deleted),filter,filter,target,target,query,query,cursor?.urgent??2,cursor?.pinned??2,cursor?.id??Number.MAX_SAFE_INTEGER);
    paged(res,rows,12);
  });
  app.get('/api/news/:id',(req,res)=>{
    const session=rt.session(req);
    res.json(post(rt,id.parse(req.params.id),session.role==='admin'));
  });
  app.post('/api/news',(req,res)=>{
    const session=rt.session(req);
    permitted(rt,session,'publishing');
    const b=postFields.extend({image:attachment.default(null)}).parse(req.body);
    const isAdmin=session.role==='admin';
    const privilege=isAdmin?masters.parse(req.body):{};
    check(isAdmin||b.category!==categories.at(-1),403,'Срочные новости публикует мастер.');
    imagePermission(rt,session,b.image);
    const author=isAdmin?privilege.author??null:session.character;
    const agency=privilege.agency??null;
    validateAuthor(rt,session,author,agency,false);
    const category=privilege.urgent?categories[8]:b.category;
    const isUrgent=Number(category===categories[8]);
    const result=s.tx(()=>{
      const key=s.insert(`INSERT INTO news_posts(author,agency,title,body,category,image,pinned,urgent,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`,author,agency,b.title,b.body,category,b.image,Number(!!privilege.pinned),isUrgent,Date.now());
      const result=post(rt,key,true);
      if(isAdmin) s.log(session.user,'Публикация новости',`Новость #${key}`,null,result);
      return {post:result,notified:isUrgent?urgent(rt,result):[]};
    });
    rt.invalidate('news');
    if(result.notified.length) rt.invalidate('notices',result.notified);
    res.status(201).json(result.post);
  });
  app.patch('/api/news/:id',(req,res)=>{
    const session=rt.session(req);
    permitted(rt,session,'publishing');
    const isAdmin=session.role==='admin';
    const old=post(rt,id.parse(req.params.id),isAdmin);
    check(isAdmin||old.author===session.character,403,'Можно изменять только свои публикации.');
    const b=postFields.partial().parse(req.body);
    const privilege=isAdmin?masters.parse(req.body):{};
    check(isAdmin||(b.category!==categories[8]&&!old.urgent),403,'Срочные новости редактирует мастер.');
    imagePermission(rt,session,b.image);
    const author=privilege.author===undefined?old.author:privilege.author;
    const agency=privilege.agency===undefined?old.agency:privilege.agency;
    validateAuthor(rt,session,author,agency,true);
    const fallback=b.category??old.category;
    const category=privilege.urgent===true?categories[8]:privilege.urgent===false&&fallback===categories[8]?categories[0]:fallback;
    const isUrgent=Number(category===categories[8]);
    const result=s.tx(()=>{
      s.run('UPDATE news_posts SET author=?,agency=?,title=?,body=?,category=?,image=?,pinned=?,urgent=?,deleted=? WHERE id=?',
        author,agency,b.title??old.title,b.body??old.body,category,b.image===undefined?old.image:b.image,Number(privilege.pinned??old.pinned),isUrgent,Number(privilege.deleted??old.deleted),old.id);
      const published=post(rt,old.id,true);
      if(isAdmin) s.log(session.user,old.deleted&&!published.deleted?'Восстановление новости':'Редактирование новости',`Новость #${old.id}`,old,published);
      return {post:published,notified:isUrgent&&!published.deleted&&(!old.urgent||old.deleted)?urgent(rt,published):[]};
    });
    rt.invalidate('news');
    if(result.notified.length) rt.invalidate('notices',result.notified);
    res.json(result.post);
  });
  app.delete('/api/news/:id',(req,res)=>{
    const session=rt.session(req);
    const isAdmin=session.role==='admin';
    const old=post(rt,id.parse(req.params.id),isAdmin);
    check(isAdmin||old.author===session.character,403,'Можно удалить только свою публикацию.');
    s.tx(()=>{
      s.run('UPDATE news_posts SET deleted=1 WHERE id=?',old.id);
      if(isAdmin) s.log(session.user,'Удаление новости',`Новость #${old.id}`,old,{deleted:true});
    });
    rt.invalidate('news');
    res.json({ok:true});
  });
  app.get('/api/news/:id/comments',(req,res)=>{
    const session=rt.session(req);
    const parent=post(rt,id.parse(req.params.id),session.role==='admin');
    paged(res,s.all<Comment>(commentQuery+' WHERE n.post=? AND n.id<? ORDER BY n.id DESC LIMIT 31',parent.id,before(req)));
  });
  app.post('/api/news/:id/comments',(req,res)=>{
    const session=rt.session(req);
    permitted(rt,session,'comments');
    const parent=post(rt,id.parse(req.params.id));
    const b=commentInput.parse(req.body);
    const target=parent.author!==session.character?parent.author:null;
    const key=s.tx(()=>{
      const key=s.insert('INSERT INTO news_comments(post,author,body,created_at) VALUES(?,?,?,?)',parent.id,session.character,b.body,Date.now());
      if(target) notify(s,target,'comment','Новый комментарий',parent.title,`/news?post=${parent.id}`);
      if(session.role==='admin') s.log(session.user,'Комментарий NETWATCH',`Комментарий #${key}`,null,b);
      return key;
    });
    rt.invalidate('news');
    if(target) rt.invalidate('notices',[target]);
    res.status(201).json(s.get<Comment>(commentQuery+' WHERE n.id=?',key));
  });
  function comment(value:number,session:Session) {
    const c=s.get<Comment>(commentQuery+' WHERE n.id=?',value);
    check(c && (session.role==='admin'||c.author===session.character),404,'Комментарий недоступен.');
    post(rt,c.post,session.role==='admin');
    return c;
  }
  app.patch('/api/comments/:id',(req,res)=>{
    const session=rt.session(req);
    permitted(rt,session,'comments');
    const c=comment(id.parse(req.params.id),session);
    const b=commentInput.parse(req.body);
    s.tx(()=>{
      s.run('UPDATE news_comments SET body=? WHERE id=?',b.body,c.id);
      if(session.role==='admin') s.log(session.user,'Редактирование комментария',`Комментарий #${c.id}`,c,b);
    });
    rt.invalidate('news');
    res.json({ok:true});
  });
  app.delete('/api/comments/:id',(req,res)=>{
    const session=rt.session(req);
    const c=comment(id.parse(req.params.id),session);
    s.tx(()=>{
      s.run('DELETE FROM news_comments WHERE id=?',c.id);
      if(session.role==='admin') s.log(session.user,'Удаление комментария',`Комментарий #${c.id}`,c);
    });
    rt.invalidate('news');
    res.json({ok:true});
  });
  app.get('/api/admin/agencies',(req,res)=>{
    rt.admin(req);
    paged(res,s.all<Agency>('SELECT * FROM news_agencies WHERE id<? ORDER BY id DESC LIMIT 31',before(req)));
  });
  const agencyForm=z.object({name,logo:attachment.default(null),description:z.string().trim().max(800).default('')});
  app.post('/api/admin/agencies',(req,res)=>{
    const session=rt.admin(req);
    const b=agencyForm.parse(req.body);
    imagePermission(rt,session,b.logo);
    const key=s.tx(()=>{
      check(!s.get('SELECT 1 FROM news_agencies WHERE name=?',b.name),409,'Агентство с таким именем уже есть.');
      const key=s.insert('INSERT INTO news_agencies(name,logo,description) VALUES(?,?,?)',b.name,b.logo,b.description);
      s.log(session.user,'Создание агентства',`Агентство #${key}`,null,b);
      return key;
    });
    rt.invalidate('news');
    res.status(201).json({id:key});
  });
  app.patch('/api/admin/agencies/:id',(req,res)=>{
    const session=rt.admin(req);
    const key=id.parse(req.params.id);
    const old=s.get<Agency>('SELECT * FROM news_agencies WHERE id=?',key);
    check(old,404,'Агентство не найдено.');
    const b=agencyForm.parse(req.body);
    imagePermission(rt,session,b.logo===old.logo?null:b.logo);
    s.tx(()=>{
      check(!s.get('SELECT 1 FROM news_agencies WHERE name=? AND id<>?',b.name,key),409,'Агентство с таким именем уже есть.');
      s.run('UPDATE news_agencies SET name=?,logo=?,description=? WHERE id=?',b.name,b.logo,b.description,key);
      s.log(session.user,'Изменение агентства',`Агентство #${key}`,old,b);
    });
    rt.invalidate('news');
    res.json({ok:true});
  });
  app.delete('/api/admin/agencies/:id',(req,res)=>{
    const session=rt.admin(req);
    const key=id.parse(req.params.id);
    const old=s.get<Agency>('SELECT * FROM news_agencies WHERE id=?',key);
    check(old,404,'Агентство не найдено.');
    check(!s.get('SELECT 1 FROM news_posts WHERE agency=?',key),409,'Сначала измените автора публикаций этого агентства.');
    s.tx(()=>{
      s.run('DELETE FROM news_agencies WHERE id=?',key);
      s.log(session.user,'Удаление агентства',`Агентство #${key}`,old);
    });
    rt.invalidate('news');
    res.json({ok:true});
  });
}
