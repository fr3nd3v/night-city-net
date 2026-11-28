import {emitKeypressEvents,createInterface} from 'node:readline';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {z} from 'zod';
import {app} from './app.js';
import {setupAdmin} from './people.js';
import {addresses,password} from './util.js';
import {createBackup} from './backup.js';

function secretInput(prompt:string) {
  const input=process.stdin;
  const output=process.stdout;
  if(!input.isTTY) throw new Error('Откройте start.bat в обычной консоли для создания пароля мастера.');
  const line=createInterface({input,terminal:false});
  emitKeypressEvents(input);
  input.setRawMode(true);
  output.write(prompt);
  return new Promise<string>((resolve,reject)=>{
    let secret='';
    function finish(){
      input.off('keypress',onPress);
      input.setRawMode(false);
      line.close();
      input.pause();
      output.write('\n');
    }
    function onPress(text:string|undefined,key:{name:string;ctrl:boolean}){
      if(key.ctrl&&key.name==='c'){finish();reject(new Error('Настройка прервана.'));return;}
      if(key.name==='return'||key.name==='enter'){finish();resolve(secret);return;}
      if(key.name==='backspace'){if(secret){secret=secret.slice(0,-1);output.write('\b \b');}return;}
      if(!key.ctrl&&text&&Array.from(text).every(char=>char.charCodeAt(0)>=32&&char.charCodeAt(0)!==127)&&secret.length+text.length<=128){
        secret+=text;
        output.write('*'.repeat(text.length));
      }
    }
    input.on('keypress',onPress);
    input.resume();
  });
}
async function main(){
  if(existsSync('.env')) process.loadEnvFile('.env');
  const port=z.coerce.number().int().min(1).max(65535).parse(process.env.PORT||3000);
  const host=process.env.HOST||'0.0.0.0';
  const rt=app(undefined,port,host);
  const {store:s}=rt;
  if(process.argv.includes('--setup')){s.db.close();console.log('Игровая база подготовлена.');return;}
  if(process.argv.includes('--backup')){
    if(!s.get("SELECT 1 FROM users WHERE role='admin'")) throw new Error('Сначала создайте пароль мастера при запуске сервера.');
    try{console.log('Архив сохранён:',await createBackup(s));}finally{s.db.close();}
    return;
  }
  if(!s.get("SELECT 1 FROM users WHERE role='admin'")){
    console.log('Первый запуск NIGHT CITY NET. Создайте пароль мастера.');
    while(true){
      const value=await secretInput('Новый пароль мастера (12–128 символов): ');
      const parsed=password.safeParse(value);
      if(!parsed.success){console.log(parsed.error.issues[0].message);continue;}
      if(value!==await secretInput('Повторите пароль: ')){console.log('Пароли не совпадают.');continue;}
      await setupAdmin(rt,value);
      break;
    }
  }
  rt.http.listen(port,host);
  try{await once(rt.http,'listening');}
  catch(error){
    if((error as NodeJS.ErrnoException).code==='EADDRINUSE') throw new Error(`Порт ${port} занят. Укажите другой PORT в файле .env.`);
    throw error;
  }
  console.log(s.settings().network+' · сервер работает');
  for (const address of addresses(port)) {
    console.log(`  ${address.label} · Игроки: ${address.url} · Мастер: ${address.url}/admin`);
  }
  function close(){void rt.io.close(()=>{s.db.close();});}
  process.once('SIGINT',close);
  process.once('SIGTERM',close);
}
main().catch((error:unknown)=>{
  console.error(error instanceof Error ? error.message : 'Не удалось запустить сервер.');
  process.exitCode=1;
});
