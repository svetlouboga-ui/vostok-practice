// Вспомогательный плагин Figma. Это не программная реализация сайта.
// Подготовлен 08.12.2026. Фактический результат проверяется после запуска в Figma.
// Все изменения создаются на отдельной странице, исходные экраны сохраняются.
'use strict';
const CORE_IDS=['4:14','5:182','5:462','5:560','5:647','5:752','5:834','5:907','5:977'];
const PRODUCTS=[
 {name:'Блоки фундаментные',category:'СТРОИТЕЛЬСТВО',unit:'шт.',description:'Подбор изделий для устройства сборного фундамента. Марку, размеры и объём поставки согласует менеджер.'},
 {name:'Камни стеновые',category:'СТРОИТЕЛЬСТВО',unit:'шт.',description:'Материалы для возведения стен и перегородок. Исполнение и характеристики подбираются по проекту.'},
 {name:'Тротуарная плитка',category:'БЛАГОУСТРОЙСТВО',unit:'м²',description:'Материалы для пешеходных дорожек и площадок. Рисунок, размеры и объём согласуются отдельно.'},
 {name:'Бордюры',category:'БЛАГОУСТРОЙСТВО',unit:'шт.',description:'Элементы для оформления границ дорожек и площадок. Тип и размеры уточняются по проекту.'},
 {name:'Плиты перекрытия',category:'ЖЕЛЕЗОБЕТОННЫЕ ИЗДЕЛИЯ',unit:'шт.',description:'Изделия для устройства перекрытий. Подбор по нагрузке и проекту выполняется со специалистом.'},
 {name:'Кольца стеновые',category:'ЖЕЛЕЗОБЕТОННЫЕ ИЗДЕЛИЯ',unit:'шт.',description:'Изделия для сборных конструкций по проекту. Диаметр, исполнение и количество уточняются отдельно.'}
];
const INK={r:32/255,g:40/255,b:35/255}, GREEN={r:49/255,g:89/255,b:70/255};
const WHITE={r:1,g:1,b:1}, PALE={r:.94,g:.96,b:.94};
const routes=[];let serial=0;
function allText(n){return n.findAll(x=>x.type==='TEXT');}
function has(n,text){return allText(n).some(t=>t.characters.trim()===text);}
function appOf(f){const a=f.children.find(x=>x.name==='app'&&x.type==='FRAME');if(!a)throw Error('Нет app: '+f.name);return a;}
function control(n,text){return allText(n).filter(t=>t.characters.trim()===text).map(t=>t.parent);}
async function link(from,to,label){
 if(!from||!to)throw Error('Отсутствует узел для перехода '+label);
 await from.setReactionsAsync([{trigger:{type:'ON_CLICK'},actions:[{type:'NODE',destinationId:to.id,navigation:'NAVIGATE',transition:null,resetScrollPosition:true}]}]);
 routes.push({from:from.id,to:to.id,label});
}
async function links(frame,text,to){for(const n of control(frame,text))await link(n,to,text);}
async function setText(n,text){
 const fonts=n.characters.length?n.getRangeAllFontNames(0,n.characters.length):[n.fontName];
 for(const f of fonts)if(f&&f!==figma.mixed)await figma.loadFontAsync(f);
 n.characters=text;
}
function place(f,page){page.appendChild(f);f.x=(serial%5)*1550;f.y=Math.floor(serial/5)*2250;serial++;return f;}
function clone(f,page,name){const c=f.clone();c.name=name;return place(c,page);}
let regular,bold;
function text(parent,str,size=18,strong=false){
 const t=figma.createText();t.fontName=strong?bold:regular;t.fontSize=size;t.fills=[{type:'SOLID',color:INK}];
 t.characters=str;t.textAutoResize='HEIGHT';parent.appendChild(t);t.resize(parent.width-parent.paddingLeft-parent.paddingRight,Math.max(28,t.height));return t;
}
function button(parent,str,secondary=false){
 const f=figma.createFrame();f.name=str;f.layoutMode='HORIZONTAL';f.primaryAxisSizingMode='AUTO';f.counterAxisSizingMode='AUTO';
 f.paddingLeft=f.paddingRight=24;f.paddingTop=f.paddingBottom=16;f.fills=[{type:'SOLID',color:secondary?PALE:GREEN}];parent.appendChild(f);
 const t=figma.createText();t.fontName=bold;t.fontSize=17;t.characters=str;t.fills=[{type:'SOLID',color:secondary?INK:WHITE}];f.appendChild(t);return f;
}
function cleanApp(f){
 const a=appOf(f);for(const c of [...a.children])c.remove();a.layoutMode='VERTICAL';a.primaryAxisSizingMode='AUTO';a.counterAxisSizingMode='FIXED';
 a.paddingLeft=a.paddingRight=68;a.paddingTop=52;a.paddingBottom=56;a.itemSpacing=22;a.fills=[];a.resize(f.width,500);return a;
}
function finish(f,a){const footer=f.children.find(n=>n.name==='FOOTER');if(footer)footer.y=a.y+a.height+40;f.resize(f.width,Math.max(950,footer?footer.y+footer.height:a.y+a.height+60));}
async function formScreen(base,page,product,state){
 const f=clone(base,page,product.name+' · '+state),a=cleanApp(f);
 text(a,state==='Ошибка формы'?'Проверьте обязательные поля':'Получить расчёт стоимости',36,true);
 text(a,'Учебный сценарий. Используются заранее подготовленные значения. Заявка в компанию не отправляется.',17);
 text(a,'Состав заявки: '+product.name+', 2 '+product.unit,22,true);
 if(state==='Заполненная форма'){
  text(a,'Имя: Екатерина\nТелефон: +7 900 000-00-00\nОрганизация: не указана\nПолучение: самовывоз\nОплата: по счёту после согласования',20);
  text(a,'Подтверждаю использование тестовых данных.',18);
 }else if(state==='Ошибка формы'){
  text(a,'Укажите имя.\nУкажите телефон.\nПодтвердите использование тестовых данных.',20);
 }else{
  text(a,'Имя *\nТелефон *\nОрганизация\nСпособ получения\nКомментарий',20);
 }
 const submit=button(a,state==='Заполненная форма'?'Показать результат заявки':state==='Ошибка формы'?'Исправить тестовый пример':'Проверить форму');
 const back=button(a,'Изменить состав',true);finish(f,a);return {f,submit,back};
}
async function run(){
 const originals=await Promise.all(CORE_IDS.map(id=>figma.getNodeByIdAsync(id)));
 if(originals.some(n=>!n||n.type!=='FRAME'))throw Error('Исходные экраны не найдены. Нужен оригинальный файл «Восток».');
 const first=allText(originals[0])[0];const fam=first.fontName===figma.mixed?'Arial':first.fontName.family;
 regular={family:fam,style:'Regular'};bold={family:fam,style:'Bold'};
 await figma.loadFontAsync(regular);try{await figma.loadFontAsync(bold);}catch{bold=regular;}
 const page=figma.createPage();page.name='УП · Интерактивный прототип · v2';
 await figma.setCurrentPageAsync(page);
 const home=clone(originals[0],page,'01 Главная'),catalog=clone(originals[1],page,'02 Каталог');
 const contacts=clone(originals[6],page,'07 Контакты'),order=clone(originals[7],page,'08 Как заказать'),about=clone(originals[8],page,'09 О проекте');
 // Start from a consistent filled example, then provide a separate empty state.
 const empty=clone(originals[3],page,'10 Пустая заявка'),ea=cleanApp(empty);
 for(const n of allText(empty))if(n.characters==='1'&&n.id.includes(';'))await setText(n,'0');
 text(ea,'В заявке пока нет материалов',36,true);text(ea,'Откройте каталог, выберите продукцию и укажите количество.');const choose=button(ea,'Перейти в каталог');finish(empty,ea);await link(choose,catalog,'Пустая заявка: каталог');
 const noresult=clone(originals[1],page,'11 Ничего не найдено'),na=cleanApp(noresult);
 text(na,'Ничего не найдено',36,true);text(na,'По демонстрационному запросу нет подходящих материалов. Измените запрос или вернитесь ко всем категориям.');const reset=button(na,'Сбросить поиск');finish(noresult,na);await link(reset,catalog,'Сброс пустой выдачи');
 const future=clone(originals[8],page,'12 Справка по прототипу'),fa=cleanApp(future);
 text(fa,'Как пользоваться прототипом',36,true);text(fa,'Выберите материал в каталоге, откройте заявку и пройдите демонстрационные состояния формы. Для проверки используются подготовленные значения. Заявка в компанию не отправляется.');const fc=button(fa,'Вернуться в каталог');finish(future,fa);await link(fc,catalog,'Возврат из плана развития');
 const found=clone(originals[1],page,'13 Результаты поиска'),sa=cleanApp(found);
 text(sa,'Результаты поиска',36,true);text(sa,'Демонстрационный запрос: плитка',20);text(sa,'Тротуарная плитка',26,true);text(sa,'Материалы для дорожек и площадок. Единица заявки: м². Цена по запросу.');const foundCard=button(sa,'Открыть найденный материал'),noMatches=button(sa,'Показать пример без результатов',true),allGroups=button(sa,'Все материалы',true);finish(found,sa);await link(noMatches,noresult,'Пример без результатов');await link(allGroups,catalog,'Все материалы');
 const pairs=[],cartByFrame=new Map();
 for(let pi=0;pi<PRODUCTS.length;pi++){
  const p=PRODUCTS[pi],product=clone(originals[2],page,`Карточка · ${p.name}`);
  for(const n of allText(product)){
   const s=n.characters;
   if(s==='Блоки фундаментные')await setText(n,p.name);
   else if(s.includes(' / Блоки фундаментные'))await setText(n,s.replace('Блоки фундаментные',p.name));
   else if(s.startsWith('Подбор изделий для устройства сборного'))await setText(n,p.description);
   else if(s==='СТРОИТЕЛЬСТВО')await setText(n,p.category);
   else if(s==='Количество, шт.')await setText(n,'Количество, '+p.unit);
   else if(s==='шт.')await setText(n,p.unit);
   else if(s==='1'&&!n.id.includes(';'))await setText(n,'2');
  }
  // Reuse the matching editable product illustration from its catalogue card.
  const card=catalog.findAll(n=>n.type==='INSTANCE'&&has(n,p.name)&&has(n,'Подобрать и добавить'))[0];
  const srcArt=card?.findAll(n=>n.type==='INSTANCE'&&n.name.startsWith('Изделие'))[0];
  const dstArt=appOf(product).findAll(n=>n.type==='INSTANCE'&&n.name.startsWith('Изделие'))[0];
  if(srcArt&&dstArt){const component=await srcArt.getMainComponentAsync();if(component)dstArt.swapComponent(component);}
  // If source layers use different names, keep the source illustration explicitly schematic.
  const cart=clone(originals[3],page,'Заявка · '+p.name),ca=cleanApp(cart);
  text(ca,'Ваша заявка на расчёт',36,true);text(ca,p.name,26,true);text(ca,'Количество: 2 '+p.unit,22);text(ca,'Цена по запросу. Спецификация и доставка уточняются с менеджером.');
  const del=button(ca,'Удалить',true),cont=button(ca,'Продолжить подбор',true),checkout=button(ca,'Перейти к оформлению');finish(cart,ca);
  const initial=await formScreen(originals[4],page,p,'Оформление'),error=await formScreen(originals[4],page,p,'Ошибка формы'),filled=await formScreen(originals[4],page,p,'Заполненная форма');
  const confirm=clone(originals[5],page,'Результат · '+p.name),ra=cleanApp(confirm);
  text(ra,'Заявка сформирована',36,true);text(ra,'Демонстрационный номер: DEMO-00'+(pi+1),20);text(ra,p.name+', 2 '+p.unit,24,true);text(ra,'Получение: самовывоз. Имя: Екатерина.');text(ra,'Это учебный пример. Заявка в компанию не передаётся, оплата не выполняется.');const backToCatalog=button(ra,'Вернуться в каталог'),backToRequest=button(ra,'Вернуться к заявке',true);finish(confirm,ra);await link(backToCatalog,catalog,'Каталог после результата');await link(backToRequest,cart,'Просмотр состава после результата');
  for(const frame of [product,cart,initial.f,error.f,filled.f,confirm])cartByFrame.set(frame.id,cart);
  await links(product,'Добавить в заявку',cart);await links(product,'Открыть заявку',cart);
  await link(del,empty,'Удалить '+p.name);await link(cont,catalog,'Продолжить подбор');await link(checkout,initial.f,'Оформление '+p.name);
  await link(initial.submit,error.f,'Пустая форма: ошибка');await link(error.submit,filled.f,'Тестовые данные');await link(filled.submit,confirm,'Результат '+p.name);
  for(const s of [initial,error,filled])await link(s.back,cart,'Изменить состав');
  pairs.push({p,product,cart,initial:initial.f});
  for(const f of [home,catalog]){
   const cards=f.findAll(n=>n.type==='INSTANCE'&&has(n,p.name)&&has(n,'Подобрать и добавить'));
   for(const c of cards)for(const b of control(c,'Подобрать и добавить'))await link(b,product,p.name);
  }
 }
 await link(foundCard,pairs[2].product,'Найденная тротуарная плитка');
 for(const f of page.children.filter(n=>n.type==='FRAME')){
  await links(f,'Каталог',catalog);await links(f,'Главная',home);await links(f,'Как заказать',order);await links(f,'Контакты',contacts);await links(f,'О проекте',about);await links(f,'Заявка',cartByFrame.get(f.id)||empty);
  const header=f.children.find(n=>has(n,'Каталог')&&has(n,'Контакты')&&has(n,'Заявка'));if(header)for(const n of allText(header))if(/^\d+$/.test(n.characters))await setText(n,cartByFrame.has(f.id)?'1':'0');
  for(const label of ['Макет кабинета менеджера','Открыть макет менеджера'])for(const n of allText(f).filter(n=>n.characters===label)){await setText(n,'Справка по прототипу');await link(n.parent,future,'Справка по прототипу');}
  for(const n of allText(f))if(/производственн\w*\s+практик|следующ[а-я]* этап|интеграци[а-я]* модул/i.test(n.characters))await setText(n,'Учебный проект сайта-каталога ООО «Восток». В Figma представлены страницы, навигация и демонстрационные состояния заявки.');
  await links(f,'Вернуться в каталог',catalog);await links(f,'Перейти в каталог',catalog);await links(f,'Выбрать продукцию',catalog);await links(f,'Открыть каталог',catalog);
  for(const n of allText(f))if(n.characters==='ВОСТОК')await link(n.parent,home,'Логотип');
 }
 await links(catalog,'Сбросить',catalog);
 const search=allText(catalog).find(n=>n.characters==='Например, плитка');if(search){await setText(search,'Показать поиск «плитка»');await link(search.parent,found,'Пример поиска по слову плитка');}
 const purpose=allText(catalog).find(n=>n.characters==='all');if(purpose){await setText(purpose,'Все категории');await link(purpose.parent,catalog,'Все категории');}
 const aboutBody=allText(about).find(n=>n.characters.startsWith('Доступны каталог, поиск'));
 if(aboutBody)await setText(aboutBody,'Прототип показывает выбор одной группы продукции, заявку, пример ошибки формы и подтверждение. Значения демонстрационные. Обработка реальных данных, сервер и оплата не подключены.');
 const toggle=allText(about).find(n=>n.characters==='Переключить чёрно-белый макет');if(toggle){await setText(toggle,'Вернуться в каталог');await link(toggle.parent,catalog,'Каталог из описания');}
 page.flowStartingPoints=[{nodeId:home.id,name:'Выбор материала и заявка'}];
 const frameIds=new Set(page.children.filter(n=>n.type==='FRAME').map(n=>n.id));
 const invalid=routes.filter(r=>!frameIds.has(r.to));if(invalid.length)throw Error('Некорректные назначения: '+invalid.length);
 figma.currentPage.selection=[home];figma.viewport.scrollAndZoomIntoView([home]);
 const summary={page:page.name,screens:frameIds.size,links:page.findAll(n=>n.reactions&&n.reactions.length).reduce((s,n)=>s+n.reactions.length,0),invalid:invalid.length,liveRunDate:new Date().toISOString(),status:'Применено. Требуется визуальный проход в Present.'};
 figma.showUI('<style>body{font:14px Arial;padding:16px}pre{white-space:pre-wrap}button{padding:10px}</style><h2>Прототип подготовлен</h2><p>Исходные экраны сохранены на прежней странице. Откройте Present и пройдите сценарий по инструкции.</p><pre>'+JSON.stringify(summary,null,2)+'</pre><p>Не отмечайте пользовательское тестирование или согласование выполненными до фактического проведения.</p>',{width:520,height:420});
 console.log(JSON.stringify({summary,routes}));
}
run().catch(e=>{console.error(e);figma.closePlugin('Не завершено: '+e.message+'. Исходные макеты сохранены; проверьте созданную страницу перед повторным запуском.');});
