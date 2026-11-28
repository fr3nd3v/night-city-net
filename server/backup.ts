import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream,mkdtempSync,rmSync,statSync,readdirSync,renameSync,copyFileSync,existsSync,constants,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {backup,DatabaseSync} from 'node:sqlite';
import type {Request} from 'express';
import {z} from 'zod';
import {ZipFile} from 'yazl';
import yauzl,{type ZipFile as SourceZip,type Entry} from 'yauzl';
import type {Runtime} from './runtime.js';
import type {Store} from './store.js';
import {check,Problem} from './util.js';
import {initialSchema,schemaVersion} from './schema.js';

const filename=/^NCN-[0-9TZ-]+-[a-f0-9]{8}\.zip$/;
const uploadName=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.webp$/;
const maxArchive=512*1024*1024;
const manifestSchema=z.object({schema:z.literal(schemaVersion), created:z.string(),
  files:z.record(z.string(),z.string().regex(/^[a-f0-9]{64}$/))});
function list(store:Store) {
  return readdirSync(store.backups).filter(f=>filename.test(f)).map(name=>{
    const {size,mtimeMs}=statSync(join(store.backups,name));
    return {name,size,time:mtimeMs};
  }).sort((a,b)=>b.time-a.time);
}
async function checksum(file:string) {
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function filesIn(db:DatabaseSync) {
  return db.prepare('SELECT id FROM attachments ORDER BY id').all().map(({id})=>{
    const file=String(id)+'.webp';
    check(uploadName.test(file),400,'Некорректный идентификатор вложения.');
    return file;
  });
}
export async function createBackup(s:Store) {
  const stamp=new Date().toISOString();
  const name='NCN-'+stamp.replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.zip';
  const work=mkdtempSync(join(s.backups,'.snapshot-'));
  try {
    const snapshot=join(work,'world.sqlite');
    await backup(s.db,snapshot,{rate:512});
    const db=new DatabaseSync(snapshot,{readOnly:true});
    let images:string[];
    try {images=filesIn(db);} finally {db.close();}
    const files=[['world.sqlite',snapshot],...images.map(n=>['uploads/'+n,join(s.uploads,n)])];
    check(files.reduce((total,[,file])=>total+statSync(file).size,0)<=maxArchive,413,'Игровой мир превышает лимит резервного архива 512 МБ.');
    const checksums:Record<string,string>={};
    const zip=new ZipFile();
    for(const [label,file] of files) checksums[label]=await checksum(file);
    for(const [label,file] of files) zip.addFile(file,label);
    zip.addBuffer(Buffer.from(JSON.stringify({schema:schemaVersion,created:stamp,files:checksums})),'manifest.json');
    const writing=pipeline(zip.outputStream,createWriteStream(join(work,'archive.zip')));
    zip.end();
    await writing;
    renameSync(join(work,'archive.zip'),join(s.backups,name));
    return name;
  } finally {rmSync(work,{recursive:true,force:true});}
}
const compiledSchema=(()=>{
  const test=new DatabaseSync(':memory:');
  test.exec(initialSchema);
  const sql=test.prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name").all();
  test.close();
  return JSON.stringify(sql);
})();
function verifyDatabase(db:DatabaseSync) {
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
  const signature=JSON.stringify(db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name").all());
  check(signature===compiledSchema && db.prepare('PRAGMA user_version').get()?.user_version===schemaVersion &&
    db.prepare('PRAGMA integrity_check').all().every(row=>row.integrity_check==='ok') &&
    db.prepare('PRAGMA foreign_key_check').all().length===0 &&
    db.prepare("SELECT count(*) n FROM users WHERE role='admin'").get()?.n===1,
  400,'Архив содержит повреждённую или несовместимую базу данных.');
}
function fromZip(file:string) {
  return new Promise<SourceZip>((resolve,reject)=>yauzl.open(file,{lazyEntries:true,autoClose:false,validateEntrySizes:true},(err,zip)=>err?reject(err):resolve(zip)));
}
function nextEntry(zip:SourceZip) {
  return new Promise<Entry|null>((resolve,reject)=>{
    function cleanup(){zip.off('error',fail);zip.off('entry',receive);zip.off('end',end);}
    function fail(error:Error){cleanup();reject(error);}
    function receive(entry:Entry){cleanup();resolve(entry);}
    function end(){cleanup();resolve(null);}
    zip.once('error',fail).once('entry',receive).once('end',end).readEntry();
  });
}
async function unpack(file:string,work:string) {
  const zip=await fromZip(file);
  const entries=new Map<string,string>();
  let size=0;
  try {
    for(let entry=await nextEntry(zip);entry;entry=await nextEntry(zip)){
      const name=entry.fileName;
      check(name==='world.sqlite'||name==='manifest.json'||(name.startsWith('uploads/')&&uploadName.test(name.slice(8))),400,'Архив содержит недопустимый путь.');
      size+=entry.uncompressedSize;
      check(size<=maxArchive && entries.size<25_000 && !entries.has(name),400,'Архив превышает лимит или содержит дублирующиеся файлы.');
      if(name==='manifest.json') check(entry.uncompressedSize<4_000_000,400,'Манифест архива слишком велик.');
      const output=join(work,name.replace(/^uploads\//,''));
      const input=await new Promise<NodeJS.ReadableStream>((resolve,reject)=>
        zip.openReadStream(entry!, (error,stream)=>error?reject(error):resolve(stream)));
      await pipeline(input,createWriteStream(output,{flags:'wx'}));
      entries.set(name,output);
    }
  } finally {zip.close();}
  check(entries.has('manifest.json')&&entries.has('world.sqlite'),400,'В архиве нет базы или манифеста.');
  const manifest=manifestSchema.parse(JSON.parse(readFileSync(entries.get('manifest.json')!,'utf8')));
  check(Object.keys(manifest.files).length===entries.size-1,400,'Состав архива не совпадает с манифестом.');
  for(const [name,path] of entries) {
    if(name==='manifest.json') continue;
    check(manifest.files[name]===await checksum(path),400,'Контрольная сумма файла не совпадает.');
    if(name.startsWith('uploads/')) {
      const header=readFileSync(path).subarray(0,12);
      check(header.toString('ascii',0,4)==='RIFF'&&header.toString('ascii',8,12)==='WEBP',400,'Архив содержит неверное изображение.');
    }
  }
  return entries;
}
async function restore(s:Store, file:string,work:string) {
  let entries:Map<string,string>;
  let db:DatabaseSync|undefined;
  let images:string[];
  try{
    entries=await unpack(file,work);
    db=new DatabaseSync(entries.get('world.sqlite')!,{readOnly:true});
    verifyDatabase(db);
    images=filesIn(db);
    check(entries.size===images.length+2 && images.every(name=>entries.has('uploads/'+name)),400,'В архиве отсутствуют вложения.');
    for(const name of images) {
      const source=entries.get('uploads/'+name)!;
      const target=join(s.uploads,name);
      if(existsSync(target)) check(await checksum(source)===await checksum(target),409,'Обнаружено несовпадение версии вложения.');
      else copyFileSync(source,target,constants.COPYFILE_EXCL);
    }
  } catch(error) {
    db?.close();
    if(error instanceof Problem) throw error;
    throw new Problem(400,'Не удалось проверить целостность архива.');
  }
  try {await backup(db,s.path,{rate:512});}
  finally {db.close();}
  s.db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=ON;');
}
async function receiveArchive(req:Request,file:string){
  const format=req.is('application/zip');
  const announced=Number(req.get('content-length')||0);
  check(format,400,'Загрузите ZIP-архив.');
  check(announced<=maxArchive,413,'Архив превышает лимит 512 МБ.');
  const output=createWriteStream(file,{flags:'wx'});
  let bytes=0;
  async function* content(){
    for await(const chunk of req.iterator({destroyOnReturn:false})) {
      bytes+=chunk.length;
      if(bytes>maxArchive){req.resume();throw new Problem(413,'Архив превышает лимит 512 МБ.');}
      yield chunk;
    }
  }
  try{await pipeline(content(),output);}
  catch(error){
    if(error instanceof Problem)throw error;
    throw new Problem(400,'Не удалось получить архив. Повторите загрузку.');
  }
  check(bytes>0,400,'Архив пуст.');
}
function confirm(value:unknown,type:'RESTORE'|'RESET') {
  check(value===type,400,`Введите ${type} для подтверждения.`);
}
export function backups(rt:Runtime) {
  const {app,store:s}=rt;
  let busy=false;
  async function exclusive<T>(work:()=>Promise<T>) {
    check(!busy,409,'Резервное копирование или восстановление уже выполняется.');
    busy=true;
    try{return await work();}finally{busy=false;}
  }
  app.get('/api/admin/backups',(req,res)=>{
    rt.admin(req);
    res.json({items:list(s),maximumMB:maxArchive/1024/1024});
  });
  app.get('/api/admin/backups/:name',(req,res)=>{
    rt.admin(req);
    const file=z.string().regex(filename).parse(req.params.name);
    check(existsSync(join(s.backups,file)),404,'Архив не найден.');
    res.download(join(s.backups,file),file);
  });
  app.post('/api/admin/backups',async(req,res)=>{
    const {user}=rt.admin(req);
    const name=await exclusive(()=>createBackup(s));
    s.log(user,'Резервное копирование',name);
    res.status(201).json({name});
  });
  app.post('/api/admin/restore',async(req,res)=>{
    const session=rt.admin(req);
    confirm(req.get('x-nc-confirm'),'RESTORE');
    const name=z.string().regex(filename).optional().parse(req.query.name);
    check(!name||existsSync(join(s.backups,name)),404,'Архив не найден.');
    await exclusive(async()=>{
      const work=mkdtempSync(join(s.backups,'.restore-'));
      try {
        const input=name?join(s.backups,name):join(work,'input.zip');
        if(!name) await receiveArchive(req,input);
        rt.admin(req);
        rt.maintenance=true;
        rt.clearActors();
        rt.io.disconnectSockets(true);
        const snapshot=await createBackup(s);
        await restore(s,input,work);
        s.tx(()=>{
          s.run('DELETE FROM sessions');
          const master=s.get<{id:number}>("SELECT id FROM users WHERE role='admin'")!;
          s.log(master.id,'Восстановление мира',name||'Загруженный архив',null,{snapshot});
        });
        res.clearCookie('nc_session',{path:'/'}).json({ok:true,snapshot});
      } finally {try{rmSync(work,{recursive:true,force:true});}finally{rt.maintenance=false;}}
    });
    rt.disconnectUser(session.user);
  });
  app.post('/api/admin/reset',async(req,res)=>{
    const {user}=rt.admin(req);
    confirm(req.body?.confirm,'RESET');
    await exclusive(async()=>{
      rt.maintenance=true;
      rt.clearActors();
      rt.io.disconnectSockets(true);
      try {
        const snapshot=await createBackup(s);
        s.tx(()=>{
          s.db.exec(`DELETE FROM notifications; DELETE FROM news_comments; DELETE FROM news_posts;
            DELETE FROM news_agencies; DELETE FROM messages; DELETE FROM conversation_members;
            DELETE FROM conversations WHERE id<>1; DELETE FROM requests; DELETE FROM transactions WHERE reversal_of IS NOT NULL;
            DELETE FROM transactions; DELETE FROM admin_logs; DELETE FROM wallets;
            DELETE FROM characters; DELETE FROM attachments; DELETE FROM sessions;
            DELETE FROM users WHERE role='player'; DELETE FROM settings;`);
          s.log(user,'Сброс игрового мира','Игровая сеть',null,{snapshot});
        });
        res.clearCookie('nc_session',{path:'/'}).json({ok:true,snapshot});
      } finally {rt.maintenance=false;}
    });
  });
  const schedule=setInterval(()=>{
    if(busy||rt.maintenance) return;
    rt.expireActors();
    const minutes=s.settings().backupMinutes;
    if(minutes && Date.now()-(list(s)[0]?.time??0)>=minutes*60_000) {
      void exclusive(()=>createBackup(s)).then(name=>{
        const admin=s.get<{id:number}>("SELECT id FROM users WHERE role='admin'");
        if(admin) s.log(admin.id,'Плановое резервное копирование',name);
      }).catch(error=>console.error('Резервное копирование:',error));
    }
    s.run('DELETE FROM sessions WHERE expires<=?',Date.now());
  },60_000).unref();
  rt.http.once('close',()=>clearInterval(schedule));
}
