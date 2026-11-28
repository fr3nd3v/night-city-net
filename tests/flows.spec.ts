import {chromium,test,expect,type BrowserContext,type Page} from '@playwright/test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cid,master,masterPassword,opts,pixel,player,realm,testKey,type Auth,type World} from './harness';
let world:World;
test.beforeEach(async()=>{world=await realm();});
test.afterEach(async({context})=>{await context.close();await world.stop();});

async function cookie(context:BrowserContext, auth:Auth){
  await context.addCookies([{name:'nc_session',value:auth.cookie.slice('nc_session='.length),url:world.origin,httpOnly:true,sameSite:'Strict'}]);
}
async function signUp(page:Page,label:string){
  await page.getByRole('button',{name:'СОЗДАТЬ NET ID',exact:true}).click();
  await page.getByLabel('Имя персонажа').fill('Персонаж '+label);
  await page.getByLabel('PIN-код',{exact:true}).fill('0337');
  await page.getByRole('button',{name:'Создать NET ID',exact:true}).click();
  await expect(page.getByRole('heading',{name:'NIGHT CITY BANK'})).toBeVisible();
}
async function fund(boss:Auth,a:Auth,value:number){
  await world.http.post('/api/admin/bank').set(opts(boss)).send({action:'grant',character:cid(a),
    amount:value,key:testKey(),memo:'Подготовка сценария'}).expect(200);
}
async function cleanWidth(page:Page){
  const dimensions=await page.evaluate(()=>{
    const width=document.documentElement.scrollWidth;
    const overflow=[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1)
      .map(e=>e.getAttribute('class')||e.tagName);
    return {width,overflow};
  });
  expect(dimensions.width,dimensions.overflow.join(' · ')).toBeLessThanOrEqual(page.viewportSize()!.width);
}
test('регистрация и основной интерфейс на пяти размерах экрана без внешних запросов',async({page})=>{
  const outside:string[]=[];
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===world.origin)return route.continue();
    outside.push(url.href);
    return route.abort();
  });
  for(const width of [320,375,430,768,1366]){
    await page.setViewportSize({width,height:900});
    await page.goto(world.origin);
    await expect(page.getByRole('button',{name:'ВОЙТИ В СЕТЬ',exact:true})).toBeVisible();
    await cleanWidth(page);
  }
  await page.setViewportSize({width:375,height:812});
  await signUp(page,'Nomad');
  await expect(page.getByText('NC-0001',{exact:true})).toBeVisible();
  await expect(page.getByLabel('NET онлайн')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'NIGHT CITY BANK'})).toBeVisible();
  for(const width of [320,375,430,768,1366]){
    await page.setViewportSize({width,height:790});
    await cleanWidth(page);
    await page.getByRole('button',{name:'PROFILE',exact:true}).click();
    await expect(page.getByRole('heading',{name:'NET ID',exact:true})).toBeVisible();
    await cleanWidth(page);
    await page.getByRole('button',{name:'BANK',exact:true}).click();
  }
  expect(outside).toEqual([]);
});
test('сессия сохраняется после полного перезапуска браузера',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'ncn-browser-'));
  const options={headless:true,executablePath:process.env.NCN_CHROMIUM};
  let profile:BrowserContext|undefined;
  try{
    profile=await chromium.launchPersistentContext(directory,options);
    let page=profile.pages()[0];
    await page.goto(world.origin);
    await signUp(page,'Persistent');
    await profile.close();
    profile=await chromium.launchPersistentContext(directory,options);
    page=profile.pages()[0];
    await page.goto(world.origin);
    await expect(page.getByRole('heading',{name:'NIGHT CITY BANK'})).toBeVisible();
    await expect(page.getByRole('main').getByText('NC-0001',{exact:true})).toBeVisible();
  }finally{
    await profile?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
test('перевод по QR-ссылке с потерянным ответом, безопасный повтор и смена получателя через контакты',async({page,context})=>{
  const boss=await master(world), a=await player(world,'Weaver'), b=await player(world,'Chrome'), c=await player(world,'Drift');
  await fund(boss,a,300);
  await cookie(context,a);
  await page.goto(world.origin+'/bank?pay='+b.identity.character?.net_id);
  await expect(page.getByRole('dialog',{name:'Перевести Эдди'})).toBeVisible();
  await expect(page.getByLabel('Получатель')).toHaveValue(b.identity.character!.net_id);
  await page.getByLabel('Сумма в Эдди').fill('70');
  await expect(page.getByText('Chrome',{exact:true})).toBeVisible();
  await expect(page.getByText('Доступно',{exact:false}).last()).toContainText('300');
  let committed=false;
  await page.route('**/api/wallet/transfer',async route=>{
    if(committed){await route.continue();return;}
    const response=await route.fetch();
    expect(response.ok()).toBeTruthy();
    committed=true;
    await route.abort('connectionreset');
  });
  await page.getByRole('button',{name:'Подтвердить перевод',exact:true}).click();
  await expect(page.getByText('Сервер не подтвердил исход.',{exact:false})).toBeVisible();
  await page.reload();
  await expect(page.getByText('Сервер не подтвердил исход.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Проверить и повторить'}).click();
  await expect(page.getByRole('dialog',{name:'Перевод выполнен'})).toBeVisible();
  await page.getByRole('button',{name:'Готово'}).click();
  await page.getByRole('button',{name:'Перевести По контакту или NET ID'}).click();
  await page.getByRole('button',{name:'Выбрать контакт'}).click();
  await page.getByRole('button',{name:/Drift/}).click();
  await expect(page.getByLabel('Получатель')).toHaveValue(c.identity.character!.net_id);
  await page.getByLabel('Сумма в Эдди').fill('20');
  await page.getByRole('button',{name:'Подтвердить перевод',exact:true}).click();
  await page.getByRole('button',{name:'Готово'}).click();
  const wallet=await world.http.get('/api/wallet').set(opts(a)).expect(200);
  expect(wallet.body.balance).toBe(210);
  expect((await world.http.get('/api/wallet').set(opts(b))).body.balance).toBe(70);
});
test('два браузерных клиента получают сообщения, карточку перевода и срочную новость',async({browser})=>{
  const boss=await master(world), a=await player(world,'Mirror'), b=await player(world,'Switch');
  await fund(boss,a,125);
  const chat=(await world.http.post('/api/chats/direct').set(opts(a)).send({target:cid(b)}).expect(200)).body.id;
  const first=await browser.newContext({viewport:{width:320,height:760}});
  const second=await browser.newContext({viewport:{width:430,height:850}});
  try{
    await cookie(first,a);await cookie(second,b);
    const p=await first.newPage(),q=await second.newPage();
    await Promise.all([p.goto(world.origin+'/net?chat='+chat),q.goto(world.origin+'/net?chat='+chat)]);
    await expect(q.getByRole('main').getByLabel('NET онлайн')).toBeVisible();
    const text='Проверка связи '+ 'длинноесообщение'.repeat(21);
    await p.getByRole('textbox',{name:'Сообщение',exact:true}).fill(text);
    await p.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
    await expect(q.locator('.timeline').getByText(text,{exact:true})).toBeVisible();
    await cleanWidth(p);
    await cleanWidth(q);
    await expect(p.getByRole('navigation',{name:'Основные разделы'})).toBeHidden();
    await p.getByRole('button',{name:'Вложения',exact:true}).click();
    await p.getByRole('button',{name:'Перевести Эдди'}).click();
    await p.getByLabel('Сумма в Эдди').fill('75');
    await p.getByRole('button',{name:'Подтвердить перевод',exact:true}).click();
    await p.getByRole('button',{name:'Готово'}).click();
    await expect(q.getByText('ПЕРЕВОД ВЫПОЛНЕН',{exact:true})).toBeVisible();
    await q.getByRole('button',{name:'К списку чатов'}).click();
    await expect(q.getByRole('navigation',{name:'Основные разделы'})).toBeVisible();
    await world.http.post('/api/news').set(opts(boss)).send({title:'Тревога в порту',body:'Канал открыт.',category:'Городские новости',urgent:true}).expect(201);
    await expect(q.getByText('СРОЧНАЯ НОВОСТЬ',{exact:true})).toBeVisible();
    await q.getByRole('button',{name:'Открыть',exact:true}).click();
    await expect(q.getByRole('heading',{name:'Тревога в порту',exact:true}).last()).toBeVisible();
  }finally{await first.close();await second.close();}
});
test('NETWATCH входит отдельным паролем, начисляет баланс и создаёт резервный архив',async({page})=>{
  const a=await player(world,'Circuit');
  await page.goto(world.origin+'/admin');
  await page.getByLabel('Пароль мастера').fill(masterPassword);
  await page.getByRole('button',{name:'Подключиться'}).click();
  await expect(page.getByRole('heading',{name:'Обзор сети'})).toBeVisible();
  await expect(page.getByAltText('QR-код подключения игроков')).toBeVisible();
  await page.getByRole('button',{name:'Банк',exact:true}).first().click();
  await page.getByRole('button',{name:'Управление балансом'}).click();
  await page.getByLabel('Персонаж',{exact:true}).fill(String(cid(a)));
  await page.getByLabel('Сумма в Эдди').fill('300');
  await page.getByLabel('Причина').fill('Оплата работы');
  await page.getByRole('button',{name:'Выполнить операцию'}).click();
  await expect(page.getByText('Оплата работы',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Резервные копии',exact:true}).click();
  await page.getByRole('button',{name:'Создать копию'}).click();
  await page.getByRole('button',{name:'Создать архив'}).click();
  await expect(page.getByRole('link',{name:'Скачать'})).toBeVisible();
  await page.setViewportSize({width:320,height:800});
  await cleanWidth(page);
});
test('игрок публикует новость и редактирует комментарий',async({page,context})=>{
  const a=await player(world,'Observer');
  await cookie(context,a);
  await page.goto(world.origin+'/news');
  await page.getByRole('button',{name:'Новая публикация'}).click();
  await page.getByLabel('Заголовок').fill('Репортаж из Уотсона');
  await page.getByLabel('Текст публикации').fill('Вопросы по маршруту — в комментариях.');
  await page.getByRole('button',{name:'Предпросмотр'}).click();
  await expect(page.getByRole('heading',{name:'Репортаж из Уотсона'})).toBeVisible();
  await page.getByRole('button',{name:'Продолжить редактирование'}).click();
  await page.getByRole('button',{name:'Опубликовать'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Комментарий',{exact:true}).fill('Обновление маршрута.');
  await dialog.getByRole('button',{name:'Отправить комментарий'}).click();
  await expect(dialog.getByText('Обновление маршрута.')).toBeVisible();
  await dialog.getByRole('button',{name:'Редактировать комментарий'}).click();
  await dialog.getByLabel('Текст комментария').fill('Новый маршрут подтверждён.');
  await dialog.getByRole('button',{name:'Сохранить комментарий'}).click();
  await expect(dialog.getByText('Новый маршрут подтверждён.')).toBeVisible();
});
test('клиент переподключается и догружает сообщения после перерыва',async({page,context})=>{
  const a=await player(world,'Receiver'), b=await player(world,'Courier');
  const chat=(await world.http.post('/api/chats/direct').set(opts(a)).send({target:cid(b)}).expect(200)).body.id;
  await cookie(context,a);
  await page.goto(world.origin+'/net?chat='+chat);
  await expect(page.locator('header').getByLabel('NET онлайн')).toBeVisible();
  world.rt.io.in('person:'+cid(a)).disconnectSockets(true);
  await expect(page.locator('header').getByLabel('Соединение потеряно')).toBeVisible();
  await world.http.post('/api/chats/'+chat+'/messages').set(opts(b)).send({body:'Пакет из буфера',key:testKey()}).expect(201);
  await expect(page.locator('header').getByLabel('NET онлайн')).toBeVisible({timeout:12_000});
  await expect(page.locator('.timeline').getByText('Пакет из буфера')).toBeVisible();
});

test('мобильный NET ищет персонажей и группы, подгружает историю и сохраняет черновик',async({page,context})=>{
  const boss=await master(world), a=await player(world,'Signal'), b=await player(world,'Dune');
  await world.http.patch('/api/admin/people/'+cid(b)).set(opts(boss)).send({npc:true}).expect(200);
  const chat=(await world.http.post('/api/chats/direct').set(opts(a)).send({target:cid(b)}).expect(200)).body.id;
  await world.http.post('/api/chats/group').set(opts(a)).send({title:'Бригада Уотсона'}).expect(201);
  const send=(body:string)=>world.http.post('/api/chats/'+chat+'/messages').set(opts(b)).send({body,key:testKey()}).expect(201);
  for(let i=1;i<=35;i++)await send('Запись '+i);
  await cookie(context,a);
  await page.setViewportSize({width:375,height:760});
  await page.goto(world.origin+'/net');
  const dialogs=page.locator('.chat-item');
  await expect(dialogs.first()).toContainText('Dune');
  await expect(dialogs.first().locator('strong')).toHaveCSS('color','rgb(0, 229, 204)');
  await expect(dialogs.first().getByLabel('35 непрочитанных')).toBeVisible();
  const search=page.getByRole('textbox',{name:'Поиск в NET'});
  await search.fill('уотсона');
  await expect(dialogs).toHaveCount(1);
  await expect(dialogs.first()).toContainText('Бригада Уотсона');
  await search.fill(b.identity.character!.net_id);
  await expect(page.locator('.net-search-person strong')).toHaveCSS('color','rgb(0, 229, 204)');
  await dialogs.first().click();
  await expect(page.getByRole('navigation',{name:'Основные разделы'})).toBeHidden();
  const timeline=page.locator('.timeline');
  const composer=page.getByRole('textbox',{name:'Сообщение',exact:true});
  await expect(timeline.getByText('Запись 35',{exact:true})).toBeInViewport();
  await expect(timeline.getByText('Запись 1',{exact:true})).toHaveCount(0);
  await timeline.evaluate(el=>{el.scrollTop=0;});
  await expect(timeline.getByText('Запись 1',{exact:true})).toHaveCount(1);
  const scrollTop=await timeline.evaluate(el=>el.scrollTop);
  expect(scrollTop).toBeGreaterThan(0);
  await send('Новая запись');
  await expect(timeline.getByText('Новая запись',{exact:true})).toHaveCount(1);
  expect(await timeline.evaluate(el=>el.scrollTop)).toBeCloseTo(scrollTop,0);
  await page.setViewportSize({width:375,height:390});
  await expect(composer).toBeInViewport();
  await composer.fill('Черновик');
  await page.getByRole('button',{name:'К списку чатов'}).click();
  await expect(page.getByRole('navigation',{name:'Основные разделы'})).toBeVisible();
  await dialogs.first().click();
  await expect(composer).toHaveValue('Черновик');
  await page.getByLabel('Файл изображения').setInputFiles({name:'scan.png',mimeType:'image/png',buffer:pixel});
  await page.getByRole('button',{name:'Отправить сообщение'}).click();
  await expect(timeline.getByAltText('Изображение в сообщении')).toBeVisible();
});
