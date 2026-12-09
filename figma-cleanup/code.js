'use strict';
// Applies to the existing v2 page only. Does not create or duplicate screens.
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const texts = n => n.findAll(x => x.type === 'TEXT');
const forbidden = /учебн|демонстрац|тестов|подготовленн|DEMO-|макет|прототип|производственн/i;
function screenOf(node, page) {
  let n = node;
  while (n && n.parent && n.parent !== page) n = n.parent;
  return n && n.parent === page && n.type === 'FRAME' ? n : null;
}
function boundsInScreen(node, owner) {
  const b = node.absoluteBoundingBox;
  const m = owner.absoluteTransform;
  if (!b || !m || b.width <= 0 || b.height <= 0) throw Error('Не определены границы элемента «' + node.name + '».');
  const det = m[0][0]*m[1][1] - m[0][1]*m[1][0];
  if (Math.abs(det) < 0.000001) throw Error('Некорректная геометрия экрана «' + owner.name + '».');
  const points = [[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y]) => {
    const dx=x-m[0][2],dy=y-m[1][2];
    return [(m[1][1]*dx-m[0][1]*dy)/det,(-m[1][0]*dx+m[0][0]*dy)/det];
  });
  const x=Math.max(0,Math.min(...points.map(p=>p[0]))),y=Math.max(0,Math.min(...points.map(p=>p[1])));
  const right=Math.min(owner.width,Math.max(...points.map(p=>p[0]))),bottom=Math.min(owner.height,Math.max(...points.map(p=>p[1])));
  if (right<=x || bottom<=y) throw Error('Элемент вне границ экрана: ' + node.name);
  return {x,y,width:right-x,height:bottom-y};
}
async function hotspotFor(node,owner,target,reactions) {
  // A direct child of the screen avoids instance-level interaction overrides.
  const name='VOSTOK_HOTSPOT::'+node.id;
  const old=owner.children.find(n=>n.type==='FRAME'&&n.name===name);
  const box=boundsInScreen(node,owner);
  const h=old||figma.createFrame();
  if (!old) owner.appendChild(h);
  h.name=name;
  if (owner.layoutMode && owner.layoutMode!=='NONE') h.layoutPositioning='ABSOLUTE';
  h.layoutMode='NONE';h.clipsContent=false;h.fills=[{type:'SOLID',color:{r:1,g:1,b:1},opacity:0}];h.strokes=[];h.effects=[];
  h.resize(box.width,box.height);h.x=box.x;h.y=box.y;
  if (h.parent!==owner || owner.parent!==target.parent || owner===target) throw Error('Некорректная область активной зоны.');
  try { await h.setReactionsAsync(reactions); }
  catch(e) { if(!old)h.remove();throw e; }
  return h;
}
async function improveVisuals(page,frames,families) {
  const template=await figma.getNodeByIdAsync('5:647');
  const sourceApp=template&&template.children.find(n=>n.name==='app'&&n.type==='FRAME');
  const artIds=['2:204','2:226','2:265','2:278','2:293','2:300'];
  const arts=await Promise.all(artIds.map(id=>figma.getNodeByIdAsync(id)));
  if(!sourceApp || arts.some(n=>!n||n.type!=='COMPONENT')) throw Error('Исходная форма или компоненты иллюстраций не найдены. Визуальная правка остановлена.');
  const fontSet=new Map();
  for(const t of [...texts(page),...texts(sourceApp)])for(const font of (t.characters.length?t.getRangeAllFontNames(0,t.characters.length):[t.fontName]))if(font&&font!==figma.mixed)fontSet.set(JSON.stringify(font),font);
  for(const font of fontSet.values())await figma.loadFontAsync(font);
  const first=texts(sourceApp)[0];
  const font=first.getRangeAllFontNames(0,first.characters.length)[0];
  const regular={family:font.family,style:'Regular'};await figma.loadFontAsync(regular);
  const dark={r:32/255,g:40/255,b:35/255},gray={r:89/255,g:99/255,b:92/255},red={r:170/255,g:77/255,b:38/255},green={r:49/255,g:89/255,b:70/255};
  function newText(parent,str,x,y,width,size=16,color=dark){
    const t=figma.createText();parent.appendChild(t);t.fontName=regular;t.fontSize=size;t.lineHeight={unit:'PIXELS',value:size*1.5};t.fills=[{type:'SOLID',color}];t.characters=str;t.textAutoResize='HEIGHT';t.resize(width,Math.max(1,t.height));
    if(parent.layoutMode&&parent.layoutMode!=='NONE')t.layoutPositioning='ABSOLUTE';t.x=x;t.y=y;return t;
  }
  function fieldValue(app,name,value,placeholder=false,error=false){
    const f=app.findAll(n=>n.type==='FRAME'&&n.name===name)[0];
    if(!f)throw Error('В исходной форме не найдено поле '+name);
    let t=texts(f).find(n=>n.name==='Значение');
    if(!t)t=newText(f,value,14,12,Math.max(40,f.width-28),16,placeholder?gray:dark);
    else{t.characters=value;t.textAutoResize='HEIGHT';t.resize(Math.max(40,f.width-28),Math.max(1,t.height));t.fills=[{type:'SOLID',color:placeholder?gray:dark}];}
    t.name='Значение';
    if(error){f.strokes=[{type:'SOLID',color:red}];f.strokeWeight=1;}
    return f;
  }
  for(let pi=0;pi<families.length;pi++){
    const p=families[pi],unit=pi===2?'м²':'шт.';
    const cardApp=p.card.children.find(n=>n.name==='app');
    const illustration=cardApp&&cardApp.findAll(n=>n.type==='INSTANCE'&&(n.name==='Иллюстрация'||n.name.startsWith('Изделие')))[0];
    if(!illustration)throw Error('Не найдена иллюстрация карточки '+p.name);
    const w=illustration.width,h=illustration.height;illustration.swapComponent(arts[pi]);illustration.resize(w,h);
    for(const [state,f] of [['initial',p.initial],['error',p.error],['filled',p.filled]]){
      const existing=f.children.find(n=>n.name==='app'&&n.type==='FRAME');
      if(!existing)throw Error('Не найдено содержимое формы '+f.name);
      if(existing.children.some(n=>n.name==='VOSTOK_FORM_LAYOUT_V1'))continue;
      const app=sourceApp.clone();f.appendChild(app);app.name='app';app.x=sourceApp.x;app.y=sourceApp.y;
      const filled=state==='filled',error=state==='error';
      for(const t of texts(app)){
        const s=norm(t.characters);
        if(s==='Блоки фундаментные')t.characters=p.name;
        else if(s==='2 шт.')t.characters='2 '+unit;
        else if(s.startsWith('Это учебная демонстрация.'))t.characters=error?'Укажите имя, телефон и подтвердите согласие на обработку персональных данных.':'Укажите контактные данные и способ получения.';
        else if(s.startsWith('Подтверждаю использование тестовых данных'))t.characters=filled?'Согласие на обработку персональных данных подтверждено.':'Согласие на обработку персональных данных *';
        else if(s==='Показать результат заявки')t.characters=filled?'Сформировать заявку':error?'Исправить данные':'Проверить форму';
        else if(error&&s==='Получить расчёт стоимости')t.characters='Проверьте обязательные поля';
      }
      const nameField=fieldValue(app,'name',filled?'Екатерина':'Введите имя',!filled,error);
      const phoneField=fieldValue(app,'phone',filled?'+7 900 000-00-00':'+7 (___) ___-__-__',!filled,error);
      fieldValue(app,'organization',filled?'Не указана':'Необязательно',!filled);
      fieldValue(app,'delivery','Самовывоз');fieldValue(app,'payment','По счёту после согласования');
      fieldValue(app,'comment',filled?'Самовывоз':'Марка, размеры, адрес поставки или удобное время связи',!filled);
      const consent=app.findAll(n=>n.type==='FRAME'&&n.name==='consent')[0];
      if(consent){consent.fills=[{type:'SOLID',color:filled?green:{r:1,g:1,b:1}}];consent.strokes=[{type:'SOLID',color:error?red:gray}];consent.strokeWeight=1;}
      if(error){
        newText(nameField.parent,'Укажите имя.',nameField.x,nameField.y+nameField.height+5,nameField.width,14,red);
        newText(phoneField.parent,'Укажите телефон.',phoneField.x,phoneField.y+phoneField.height+5,phoneField.width,14,red);
      }
      const marker=figma.createFrame();app.appendChild(marker);marker.name='VOSTOK_FORM_LAYOUT_V1';marker.visible=false;marker.fills=[];marker.resize(1,1);
      if(app.layoutMode&&app.layoutMode!=='NONE')marker.layoutPositioning='ABSOLUTE';
      existing.remove();
      const footer=f.children.find(n=>n.name==='FOOTER');if(footer)footer.y=app.y+app.height+40;
      f.resize(f.width,footer?footer.y+footer.height:app.y+app.height+60);
    }
  }
  for(const f of frames){
    for(const t of texts(f)){
      const s=norm(t.characters);
      if(s==='all')t.characters='Все категории';
      if(s==='Несколько позиций в общем списке')t.characters='Материал и количество перед оформлением';
      if(s.startsWith('Данные товаров представлены на уровне групп.'))t.characters='В каталоге представлены группы материалов. Марки, размеры, наличие и условия поставки уточняются при согласовании.';
      if(s.startsWith('. Реквизиты предприятия подтверждены'))t.characters='';
      // Keep the text inside its existing column instead of masking overflow.
      const parent=t.parent;
      const available=parent&&'width' in parent?parent.width-t.x:0;
      if(available>=40&&t.width>available+1){t.textAutoResize='HEIGHT';t.resize(available,Math.max(1,t.height));}
    }
  }
}

function replacement(raw) {
  const s = norm(raw);
  if (s.startsWith('Учебный сценарий.')) return 'Укажите контактные данные и способ получения.';
  if (s === 'Подтверждаю использование тестовых данных.') return 'Согласие на обработку персональных данных.';
  if (s.includes('Подтвердите использование тестовых данных.')) return raw.replace('Подтвердите использование тестовых данных.', 'Подтвердите согласие на обработку персональных данных.');
  if (s === 'Исправить тестовый пример') return 'Исправить данные';
  if (s === 'Показать результат заявки') return 'Сформировать заявку';
  if (/^Демонстрационный номер: DEMO-\d+$/.test(s)) return 'Номер заявки: ' + s.match(/DEMO-(\d+)$/)[1];
  if (s.startsWith('Это учебный пример.')) return 'Состав заявки указан выше. Вы можете вернуться к подбору материалов.';
  if (s === 'Учебный прототип') return 'КЫЗЫЛ';
  if (s === 'Заявки и платежи демонстрационные') return 'Строительные материалы';
  if (s.startsWith('Концепция сайта-каталога для учебной практики')) return 'Каталог строительных материалов';
  if (/^(Макет кабинета менеджера|Открыть макет менеджера|Справка по прототипу)$/.test(s)) return 'Помощь';
  if (s === 'Сбросить демонстрацию') return 'На главную';
  if (s === 'Как пользоваться прототипом') return 'Как оформить заявку';
  if (s.startsWith('Выберите материал в каталоге, откройте заявку и пройдите')) return 'Выберите материал в каталоге, добавьте его в заявку и укажите контактные данные. Перед оформлением проверьте состав и количество.';
  if (s.startsWith('По демонстрационному запросу')) return 'По вашему запросу нет подходящих материалов. Измените запрос или вернитесь ко всем категориям.';
  if (s === 'Демонстрационный запрос: плитка') return 'Поиск: плитка';
  if (s === 'Показать пример без результатов') return 'Другой запрос';
  if (s === 'Показать поиск «плитка»') return 'Плитка';
  if (s.startsWith('Интерактивный прототип сайта-каталога')) return 'Каталог строительных материалов ООО «Восток», Кызыл.';
  if (s.startsWith('Учебный проект посвящён подбору')) return 'Выберите строительные материалы и подготовьте заявку на расчёт стоимости.';
  if (s.startsWith('В учебной версии связь с реальным')) return 'Для расчёта укажите выбранные материалы и контактные данные в заявке.';
  if (s.startsWith('Цены и сроки рассчитываются после уточнения')) return 'Цены и сроки рассчитываются после уточнения марки, количества и способа получения.';
  if (s.startsWith('Прототип показывает выбор') || s.startsWith('Учебный проект сайта-каталога')) return 'В каталоге представлены группы строительных материалов. Выберите продукцию, укажите количество и перейдите к оформлению заявки на расчёт.';
  if (s.startsWith('Доступны каталог, поиск')) return 'В каталоге представлены группы строительных материалов. Выберите продукцию, укажите количество и перейдите к оформлению заявки на расчёт.';
  if (s === 'Переключить чёрно-белый макет') return 'Вернуться в каталог';
  if (s.startsWith('Ананьина Е.А., 9-ФТ401')) return 'Цены, наличие и условия поставки уточняются при согласовании.';
  if (s.startsWith('В рабочей версии менеджер подтвердит')) return 'Ассортимент, стоимость и сроки уточняются при согласовании.';
  if (s === 'О проекте') return 'О компании';
  if (s.includes('/ О проекте')) return raw.replace('О проекте', 'О компании');
  return raw;
}

async function run() {
  const page = figma.currentPage;
  if (!['УП · Интерактивный прототип · v2','УП · Итоговый прототип'].includes(page.name)) throw Error('Откройте текущую страницу прототипа из 45 экранов и запустите правку снова.');
  const frames = page.children.filter(n => n.type === 'FRAME');
  if (frames.length !== 45) throw Error('Ожидалось 45 экранов. Правка остановлена до изменений.');
  const empty = frames.find(n => n.name === '10 Пустая заявка');
  const help = frames.find(n => n.name === '12 Справка по прототипу' || n.name === '12 Помощь');
  const home = frames.find(n => n.name === '01 Главная');
  const catalog = frames.find(n => n.name === '02 Каталог');
  const contacts = frames.find(n => n.name === '07 Контакты');
  const order = frames.find(n => n.name === '08 Как заказать');
  const about = frames.find(n => n.name === '09 О проекте');
  const found = frames.find(n => n.name === '13 Результаты поиска');
  const noresult = frames.find(n => n.name === '11 Ничего не найдено');
  if (!empty || !help || !home || !catalog || !contacts || !order || !about || !found || !noresult) throw Error('Не найдены необходимые экраны v2.');
  const names = ['Блоки фундаментные','Камни стеновые','Тротуарная плитка','Бордюры','Плиты перекрытия','Кольца стеновые'];
  const families = names.map(name => ({name,
    card:frames.find(n => n.name === 'Карточка · ' + name),
    cart:frames.find(n => n.name === 'Заявка · ' + name),
    initial:frames.find(n => n.name === name + ' · Оформление'),
    error:frames.find(n => n.name === name + ' · Ошибка формы'),
    filled:frames.find(n => n.name === name + ' · Заполненная форма'),
    result:frames.find(n => n.name === 'Результат · ' + name)
  }));
  if (families.some(p => !p.card || !p.cart || !p.initial || !p.error || !p.filled || !p.result)) throw Error('Не найдены все состояния шести групп материалов.');
  await improveVisuals(page,frames,families);
  const edits = new Map();
  for (const n of texts(page)) {
    const next = replacement(n.characters);
    if (next !== n.characters) edits.set(n, next);
  }
  const rewire = new Map();
  const value = t => norm(edits.has(t) ? edits.get(t) : t.characters);
  function route(node, target) {
    const owner = screenOf(node,page);
    if (!owner || !frames.includes(target) || target.parent !== page) throw Error('Некорректная область перехода: ' + node.name);
    // NAVIGATE must target a different top-level frame on this same page.
    rewire.set(node, owner === target ? null : target);
  }
  function labels(frame, label, target) {
    for (const t of texts(frame)) if (value(t) === label) route(t.parent,target);
  }
  for (const f of frames) {
    const card = f.name.startsWith('Карточка · ');
    const family = families.find(p => [p.card,p.cart,p.initial,p.error,p.filled,p.result].includes(f));
    const filled = !!family && !card;
    const header = f.children.find(n => texts(n).some(t => norm(t.characters) === 'Каталог') && texts(n).some(t => norm(t.characters) === 'Контакты') && texts(n).some(t => norm(t.characters) === 'Заявка'));
    if (header) for (const t of texts(header)) {
      if (/^\d+$/.test(norm(t.characters)) && t.characters !== (filled ? '1' : '0')) edits.set(t, filled ? '1' : '0');
    }
    for (const t of texts(f)) {
      const s = value(t);
      if (s === 'Помощь') route(t.parent,help);
      if (s === 'На главную' || s === 'Главная' || s === 'ВОСТОК') route(t.parent,home);
      if (['Каталог','Вернуться в каталог','Перейти в каталог','Выбрать продукцию','Открыть каталог','Все материалы','Все категории','Сбросить','Сбросить поиск'].includes(s)) route(t.parent,catalog);
      if (s === 'Как заказать') route(t.parent,order);
      if (s === 'Контакты') route(t.parent,contacts);
      if (s === 'О компании') route(t.parent,about);
      if (s === 'Заявка' || (card && s === 'Открыть заявку')) route(t.parent,filled ? family.cart : empty);
      if (f === catalog && ['Плитка','Найти материал','Например, плитка'].includes(s)) route(t.parent,found);
    }
  }
  for (const p of families) {
    labels(p.card,'Добавить в заявку',p.cart);
    labels(p.cart,'Удалить',empty); labels(p.cart,'Продолжить подбор',catalog); labels(p.cart,'Перейти к оформлению',p.initial);
    labels(p.initial,'Проверить форму',p.error); labels(p.error,'Исправить данные',p.filled); labels(p.filled,'Сформировать заявку',p.result);
    for (const f of [p.initial,p.error,p.filled]) labels(f,'Изменить состав',p.cart);
    labels(p.result,'Вернуться к заявке',p.cart);
    for (const f of [home,catalog]) {
      const cards = f.findAll(n => n.type === 'INSTANCE' && texts(n).some(t => value(t) === p.name) && texts(n).some(t => value(t) === 'Подобрать и добавить'));
      for (const cardNode of cards) labels(cardNode,'Подобрать и добавить',p.card);
    }
  }
  labels(found,'Открыть найденный материал',families[2].card);
  labels(found,'Другой запрос',noresult);
  const unknown = texts(page).filter(t => forbidden.test(edits.has(t) ? edits.get(t) : t.characters));
  if (unknown.length) throw Error('Нужна дополнительная проверка текстов: ' + unknown.map(t => norm(t.characters).slice(0,90)).slice(0,5).join(' | '));
  const fonts = new Map();
  for (const [n] of edits) {
    const list = n.characters.length ? n.getRangeAllFontNames(0,n.characters.length) : [n.fontName];
    for (const font of list) if (font && font !== figma.mixed) fonts.set(JSON.stringify(font),font);
  }
  for (const font of fonts.values()) await figma.loadFontAsync(font);
  for (const [n,next] of edits) n.characters = next;
  // Replace only known controls; validate before sending any NAVIGATE action.
  let linked = 0, hotspots = 0;
  for (const [n,target] of rewire) {
    if (target && (screenOf(n,page) === target || target.parent !== page || target.type !== 'FRAME')) throw Error('Некорректное назначение: ' + n.name);
    const reactions = target ? [{trigger:{type:'ON_CLICK'},actions:[{type:'NODE',destinationId:target.id,navigation:'NAVIGATE',transition:null,resetScrollPosition:true}]}] : [];
    try {
      const owner=screenOf(n,page);
      const existing=owner.children.find(c=>c.type==='FRAME'&&c.name==='VOSTOK_HOTSPOT::'+n.id);
      if (existing && target) { await hotspotFor(n,owner,target,reactions);hotspots++; }
      else {
        try { await n.setReactionsAsync(reactions); }
        catch(e) {
          if(!target)throw e;
          await hotspotFor(n,owner,target,reactions);hotspots++;
        }
      }
    }
    catch (e) { throw Error('Переход «' + n.name + '», экран «' + screenOf(n,page).name + '», назначение «' + (target ? target.name : 'без перехода') + '»: ' + (e && e.message ? e.message : String(e))); }
    if (target) linked++;
  }
  help.name = '12 Помощь';
  const remaining = texts(page).filter(t => forbidden.test(t.characters));
  if (remaining.length) throw Error('Остались служебные подписи: ' + remaining.length);
  page.flowStartingPoints = [{nodeId:home.id,name:'Выбор материала и заявка'}];
  page.name='УП · Итоговый прототип';
  figma.showUI('<style>body{font:15px Arial;padding:20px;line-height:1.5}</style><h2>Тексты обновлены</h2><p>Изменено подписей: '+edits.size+'. Экранов: '+frames.length+'. Переходов настроено: '+linked+'. Отдельных активных зон: '+hotspots+'.</p><p>Служебные подписи убраны. Счётчик карточек установлен в 0. Переходы на тот же экран исключены.</p><p>Откройте просмотр заново и проверьте форму и результат.</p>',{width:480,height:330});
}
run().catch(e => {console.error(e);figma.closePlugin('Правка не завершена: ' + (e && e.message ? e.message : String(e)));});
