/* Клиент работает с HTTP API. Права, цены и статусы проверяет сервер. */
const view = document.querySelector('#view');
const notice = document.querySelector('#notice');
let state = {csrf_token: '', user: null};
let products = [];
let busy = false;
function setBusy(value) {
  busy=value;
  document.querySelectorAll('button').forEach(control=>{control.disabled=value;});
}
const labels = {awaiting_quote:'Ожидает расчёта', awaiting_payment:'Ожидает оплаты', paid:'Оплачено', processing:'В работе', completed:'Завершено', cancelled:'Отменено', pending:'Ожидает результата', succeeded:'Успешно', failed:'Отклонено'};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value => value == null ? 'Цена по запросу' : new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(value/100);
const qty = value => (value/1000).toLocaleString('ru-RU',{maximumFractionDigits:3});
const status = value => `<span class="status ${esc(value)}">${esc(labels[value]||value)}</span>`;
const art = slug => `/static/products/${['foundation','wall','paving','curb','slab','ring'].includes(slug) ? slug : 'foundation'}.svg`;
const idkey = () => crypto.randomUUID();
let submissionKey = sessionStorage.getItem('submission-key') || idkey();
sessionStorage.setItem('submission-key', submissionKey);
function newSubmission() {submissionKey=idkey();sessionStorage.setItem('submission-key', submissionKey);}
function message(text, error=false, fields=[]) {
  notice.hidden=false;notice.className=error?'error':'';
  const fieldNames={name:'Имя',phone:'Телефон',email:'Электронная почта',password:'Пароль',organization:'Организация',delivery:'Способ получения',address:'Адрес доставки',comment:'Комментарий',consent:'Согласие',quantity:'Количество',unit_price_kopeks:'Цена за единицу',category:'Категория',description:'Описание',unit:'Единица',slug:'Код материала'};
  notice.innerHTML=esc(text)+(fields.length?`<ul>${fields.map(f=>`<li>${esc(fieldNames[f.field]||'Форма')}: ${esc(f.message)}</li>`).join('')}</ul>`:'');
  if(error)notice.focus();
}
function clearEditedError(event) {
  if(notice.className==='error'&&event.target.closest('[data-form]'))notice.hidden=true;
}
document.addEventListener('input',clearEditedError);
document.addEventListener('change',clearEditedError);
async function api(path, options={}) {
  const response=await fetch('/api'+path,{credentials:'same-origin',...options,headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf_token,...options.headers}});
  const data=await response.json();
  if(!response.ok){const error=new Error(data.error?.message||'Не удалось выполнить запрос');error.fields=data.error?.fields||[];error.status=response.status;throw error;}
  return data;
}
async function updateHeader() {
  const cart=await api('/cart');document.querySelector('#cart-count').textContent=cart.count;
  document.querySelector('#account-link').textContent=state.user?state.user.name:'Войти';
  document.querySelector('#account-link').href=state.user?'#/orders':'#/login';
  document.querySelector('#admin-link').hidden=state.user?.role!=='admin';
  document.querySelector('#logout').hidden=!state.user;
}
const button=(href,text,secondary=false)=>`<a class="btn${secondary?' secondary':''}" href="${href}">${text}</a>`;
function productCards(items) {
  return items.length?`<div class="grid">${items.map(p=>`<article class="card"><a class="card-art" href="#/product/${p.id}" aria-label="${esc(p.name)}"><img src="${art(p.slug)}" alt=""></a><div class="card-body"><span class="meta">${esc(p.category)} · ${esc(p.unit)}</span><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p><p><strong>Цена по запросу</strong></p>${button('#/product/'+p.id,'Подробнее')}</div></article>`).join('')}</div>`:'<div class="empty"><h2>Материалы не найдены</h2><p>Попробуйте изменить запрос или категорию.</p></div>';
}
function home() {
  view.innerHTML=`<section class="hero"><div><span class="eyebrow">Кызыл · Строительство и благоустройство</span><h1>Материалы<br>для вашего<br>проекта</h1><p class="lead">Подберите строительные материалы и отправьте заявку на расчёт. Уточним характеристики, стоимость и условия получения.</p><div class="actions">${button('#/catalog','Открыть каталог')}${button('#/orders','Мои заявки',true)}</div></div><div class="hero-art"><img src="/static/products/foundation.svg" alt="Схематичное изображение бетонных блоков"></div></section><section class="section"><h2>Каталог продукции</h2>${productCards(products)}</section><section class="section"><span class="eyebrow">Простой порядок</span><h2>От выбора до получения</h2><div class="steps"><div><span class="step-no">01 / ВЫБОР</span><h3>Добавьте материалы</h3><p class="muted">Выберите продукцию и укажите нужное количество.</p></div><div><span class="step-no">02 / РАСЧЁТ</span><h3>Отправьте заявку</h3><p class="muted">Менеджер уточнит цены и подготовит расчёт в личном кабинете.</p></div><div><span class="step-no">03 / ЗАКАЗ</span><h3>Подтвердите заказ</h3><p class="muted">После согласования цены доступен следующий этап оформления.</p></div></div></section>`;
}
async function catalog(query='',category='') {
  const result=await api('/products?q='+encodeURIComponent(query)+'&category='+encodeURIComponent(category));
  view.innerHTML=`<span class="eyebrow">Продукция</span><h1>Каталог материалов</h1><p class="lead">Выберите группу продукции. Цены, размеры и условия поставки рассчитываются по заявке.</p><form class="toolbar" data-form="search"><label>Поиск по каталогу<input name="q" type="search" maxlength="100" value="${esc(query)}" placeholder="Например, плитка"></label><label>Категория<select name="category"><option value="">Все материалы</option>${['Строительство','Благоустройство'].map(c=>`<option ${c===category?'selected':''}>${c}</option>`).join('')}</select></label><button class="btn">Найти</button></form>${productCards(result.items)}`;
}
function product(id) {
  const p=products.find(p=>p.id===Number(id));if(!p)throw new Error('Материал недоступен. Вернитесь в каталог.');
  view.innerHTML=`<div class="breadcrumbs"><a href="#/catalog">Каталог</a> / ${esc(p.name)}</div><section class="product"><div class="product-art"><img src="${art(p.slug)}" alt="${esc(p.name)}"></div><div><span class="eyebrow">${esc(p.category)}</span><h1>${esc(p.name)}</h1><p class="lead">${esc(p.description)}</p><dl class="spec"><div><dt>Стоимость</dt><dd>Цена по запросу</dd></div><div><dt>Единица заявки</dt><dd>${esc(p.unit)}</dd></div><div><dt>Характеристики</dt><dd>По спецификации заказчика</dd></div><div><dt>Получение</dt><dd>Самовывоз или доставка по согласованию</dd></div></dl><form data-form="add-item" data-id="${p.id}" class="qty-row"><label>Количество, ${esc(p.unit)}<input name="quantity" type="number" min="${p.unit==='шт'?'1':'0.001'}" max="100000" step="${p.unit==='шт'?'1':'0.001'}" value="2" required></label><button class="btn">Добавить в заявку</button></form><div class="actions">${button('#/cart','Открыть заявку',true)}</div><p class="muted">Изображение схематичное. Конкретные размеры и исполнение уточняются при расчёте.</p></div></section>`;
}
async function showCart() {
  const c=await api('/cart');view.innerHTML=`<span class="eyebrow">Ваш выбор</span><h1>Заявка на расчёт</h1>`+(c.items.length?`<div class="panel">${c.items.map(p=>`<div class="line-item"><div><h3>${esc(p.name)}</h3><span class="muted">${esc(p.unit)} · цена по запросу${p.active?'':' · материал недоступен'}</span></div><form data-form="quantity" data-id="${p.product_id}"><label>Количество<input name="quantity" type="number" value="${esc(p.quantity)}" min="${p.unit==='шт'?'1':'0.001'}" step="${p.unit==='шт'?'1':'0.001'}" max="100000" required></label><button class="text-button">Сохранить</button></form><button class="text-button" data-action="remove" data-id="${p.product_id}">Удалить</button></div>`).join('')}<p class="muted">Стоимость будет доступна после расчёта менеджером. Отправка заявки не требует предварительной оплаты.</p><div class="actions">${button('#/checkout','Перейти к оформлению')}${button('#/catalog','Продолжить подбор',true)}</div></div>`:`<div class="empty"><h2>В заявке пока нет материалов</h2><p>Добавьте нужные позиции из каталога.</p>${button('#/catalog','Перейти в каталог')}</div>`);
}
function auth(register=false) {
  view.innerHTML=`<div class="narrow"><span class="eyebrow">Личный кабинет</span><h1>${register?'Создать аккаунт':'Вход в аккаунт'}</h1><p class="muted">В личном кабинете хранятся ваши заявки, согласованные цены и статусы заказов.</p><form class="panel" data-form="${register?'register':'login'}">${register?'<label>Имя<input name="name" minlength="2" maxlength="100" autocomplete="name" required></label>':''}<label>Электронная почта<input name="email" type="email" maxlength="254" autocomplete="email" required></label><label>Пароль<input name="password" type="password" minlength="10" maxlength="128" autocomplete="${register?'new-password':'current-password'}" required><small>Не менее 10 символов</small></label><button class="btn">${register?'Зарегистрироваться':'Войти'}</button></form><p>${register?'Уже есть аккаунт? <a href="#/login">Войти</a>':'Нет аккаунта? <a href="#/register">Зарегистрироваться</a>'}</p></div>`;
}
async function checkout() {
  if(!state.user){auth();message('Для оформления войдите или создайте аккаунт. Выбранные материалы сохранятся.');return;}
  const c=await api('/cart');if(!c.items.length){await showCart();return;}
  view.innerHTML=`<span class="eyebrow">Контактные данные</span><h1>Получить расчёт стоимости</h1><div class="panel"><h3>Состав заявки</h3><p>${c.items.map(p=>`${esc(p.name)} — ${esc(p.quantity)} ${esc(p.unit)}`).join('<br>')}</p></div><form class="panel narrow" data-form="checkout"><div class="form-grid"><label>Имя *<input name="name" minlength="2" maxlength="100" autocomplete="name" value="${esc(state.user.name)}" required></label><label>Телефон *<input name="phone" type="tel" maxlength="25" autocomplete="tel" placeholder="+7 900 000-00-00" required></label><label class="full">Организация<input name="organization" maxlength="150" autocomplete="organization"></label><label>Способ получения<select name="delivery"><option value="pickup">Самовывоз</option><option value="delivery">Доставка</option></select></label><label>Адрес доставки<input name="address" maxlength="250" autocomplete="street-address"><small>Обязателен при выборе доставки</small></label><label class="full">Комментарий<textarea name="comment" maxlength="1500" placeholder="Укажите размеры, марку и пожелания к поставке"></textarea></label><label class="check full"><input type="checkbox" name="consent" required><span>Согласен на использование указанных контактных данных для обработки этой заявки.</span></label></div><div class="actions"><button class="btn">Отправить заявку</button>${button('#/cart','Изменить состав',true)}</div></form>`;
}
function orderTable(o,quote=false) {
  return `<div class="table-scroll"><table><thead><tr><th>Материал</th><th>Количество</th><th>Цена за единицу</th><th>Сумма</th></tr></thead><tbody>${o.items.map(p=>`<tr><td>${esc(p.name)}</td><td>${qty(p.quantity_milli)} ${esc(p.unit)}</td><td>${quote?`<label>Цена, ₽<input name="price-${p.product_id}" type="number" min="0.01" max="10000000" step="0.01" value="${p.unit_price_kopeks==null?'':(p.unit_price_kopeks/100).toFixed(2)}" required></label>`:money(p.unit_price_kopeks)}</td><td>${money(p.line_total_kopeks)}</td></tr>`).join('')}</tbody></table></div>${o.total_kopeks==null?'':`<div class="total">Итого: ${money(o.total_kopeks)}</div>`}`;
}
async function orderPage(id) {
  const o=await api('/orders/'+id);
  view.innerHTML=`<span class="eyebrow">Личный кабинет</span><h1>Заявка ${esc(o.number)}</h1>${status(o.status)}<div class="panel">${orderTable(o)}<div class="order-summary"><p><strong>Контакт:</strong><br>${esc(o.customer_name)} · ${esc(o.phone)}</p><p><strong>Получение:</strong><br>${o.delivery==='pickup'?'Самовывоз':esc(o.address)}</p></div>${o.comment?`<p class="muted">Комментарий: ${esc(o.comment)}</p>`:''}<p>${o.status==='awaiting_quote'?'Заявка сохранена. Менеджер подготовит расчёт. После согласования цена появится на этой странице.':o.status==='paid'?'Учебная оплата зафиксирована. Банковские операции не выполнялись.':''}</p><div class="actions">${o.status==='awaiting_payment'?`<button class="btn" data-action="pay" data-id="${o.id}">Перейти к учебной оплате</button>`:''}${['awaiting_quote','awaiting_payment'].includes(o.status)?`<button class="btn secondary" data-action="cancel" data-id="${o.id}">Отменить заявку</button>`:''}${button('#/orders','Все мои заявки',true)}</div></div>${o.payments.length?`<section class="panel"><h2>История оплаты</h2>${o.payments.map(p=>`<p>${status(p.status)} ${money(p.amount_kopeks)} <span class="muted">Локальный учебный провайдер</span></p>`).join('')}</section>`:''}`;
}
async function orders(admin=false) {
  if(!state.user){auth();message('Войдите, чтобы увидеть свои заявки.');return;}
  const result=await api(admin?'/admin/orders':'/orders');
  view.innerHTML=`<span class="eyebrow">${admin?'Управление':'Личный кабинет'}</span><h1>${admin?'Заявки покупателей':'Мои заявки'}</h1>${admin?'<div class="tabs"><a href="#/admin">Заявки</a><a href="#/admin/products">Материалы</a></div>':''}`;
  if(!result.items.length){view.innerHTML+='<div class="empty"><h2>Заявок пока нет</h2><p>Оформленные заявки появятся здесь.</p>'+button('#/catalog','Перейти в каталог')+'</div>';return;}
  view.innerHTML+=result.items.map(o=>admin?`<article class="panel"><div class="order-top"><div><h2>${esc(o.number)}</h2><p>${esc(o.customer_name)} · ${esc(o.phone)}</p><p class="muted">${o.delivery==='pickup'?'Самовывоз':esc(o.address)}</p>${o.comment?`<p>${esc(o.comment)}</p>`:''}</div>${status(o.status)}</div>${['awaiting_quote','awaiting_payment'].includes(o.status)?`<form data-form="quote" data-id="${o.id}" data-products="${o.items.map(p=>p.product_id).join(',')}">${orderTable(o,true)}<div class="actions"><button class="btn">Сохранить расчёт</button></div></form>`:orderTable(o)}${o.status==='paid'?`<div class="actions"><button class="btn" data-action="status" data-status="processing" data-id="${o.id}">Взять в работу</button></div>`:''}${o.status==='processing'?`<div class="actions"><button class="btn" data-action="status" data-status="completed" data-id="${o.id}">Завершить заказ</button></div>`:''}</article>`:`<article class="panel"><div class="order-top"><div><h2>${esc(o.number)}</h2><p>${o.items.map(p=>`${esc(p.name)} — ${qty(p.quantity_milli)} ${esc(p.unit)}`).join('<br>')}</p><p><strong>${money(o.total_kopeks)}</strong></p></div>${status(o.status)}</div><div class="actions">${button('#/order/'+o.id,'Открыть заявку')}</div></article>`).join('');
}
async function paymentPage(oid,pid) {
  const o=await api('/orders/'+oid),p=o.payments.find(p=>p.id===pid);
  if(!p)throw new Error('Попытка оплаты не найдена');
  view.innerHTML=`<div class="narrow"><span class="eyebrow">Проверка интеграции</span><h1>Учебная оплата</h1><div class="sandbox"><h3>Без списания денег</h3><p>Работает локальный имитатор платёжного сервиса. Банковские реквизиты не вводятся. Выберите результат для проверки обработки заказа.</p></div><div class="panel"><h2>${esc(o.number)}</h2><p class="total">${money(p.amount_kopeks)}</p><p>${status(p.status)}</p>${p.status==='pending'?`<div class="actions"><button class="btn" data-action="simulate" data-id="${pid}" data-order="${o.id}" data-result="succeeded">Успешная оплата</button><button class="btn secondary" data-action="simulate" data-id="${pid}" data-order="${o.id}" data-result="failed">Отказ оплаты</button></div>`:''}<div class="actions">${button('#/order/'+o.id,'Вернуться к заявке',true)}</div></div></div>`;
}
function productForm(p={}) {
  return `<form class="panel" data-form="product" data-id="${p.id||''}"><h3>${p.id?'Материал № '+p.id:'Новый материал'}</h3><div class="form-grid"><label>Название<input name="name" minlength="2" maxlength="100" value="${esc(p.name)}" required></label><label>Код<input name="slug" pattern="[a-z0-9-]{2,40}" value="${esc(p.slug)}" required></label><label>Категория<select name="category">${['Строительство','Благоустройство'].map(c=>`<option ${p.category===c?'selected':''}>${c}</option>`).join('')}</select></label><label>Единица<select name="unit">${['шт','м²'].map(u=>`<option ${p.unit===u?'selected':''}>${u}</option>`).join('')}</select></label><label class="full">Описание<textarea name="description" minlength="10" maxlength="500" required>${esc(p.description)}</textarea></label><label class="check full"><input name="active" type="checkbox" ${p.active===0?'':'checked'}><span>Показывать в каталоге</span></label></div><button class="btn">${p.id?'Сохранить материал':'Добавить материал'}</button></form>`;
}
async function adminProducts() {
  const result=await api('/admin/products');view.innerHTML='<span class="eyebrow">Управление</span><h1>Материалы каталога</h1><div class="tabs"><a href="#/admin">Заявки</a><a href="#/admin/products">Материалы</a></div>'+productForm()+result.items.map(productForm).join('');
}
async function render() {
  notice.hidden=true;
  const path=(location.hash.slice(1)||'/').split('/').filter(Boolean);
  try {
    products=(await api('/products')).items;
    if(!path.length)home();
    else if(path[0]==='catalog')await catalog();
    else if(path[0]==='product')product(path[1]);
    else if(path[0]==='cart')await showCart();
    else if(path[0]==='checkout')await checkout();
    else if(path[0]==='login'||path[0]==='register')auth(path[0]==='register');
    else if(path[0]==='orders')await orders();
    else if(path[0]==='order')await orderPage(path[1]);
    else if(path[0]==='payment')await paymentPage(path[1],path[2]);
    else if(path[0]==='admin'&&path[1]==='products')await adminProducts();
    else if(path[0]==='admin')await orders(true);
    else throw new Error('Страница не найдена');
    await updateHeader();window.scrollTo(0,0);
  }catch(error){view.innerHTML=`<h1>Не удалось открыть страницу</h1><p>${esc(error.message)}</p>${button('#/catalog','Вернуться в каталог')}`;}
}
function kopeks(text) {
  if(!/^\d+(\.\d{1,2})?$/.test(text))throw new Error('Укажите цену с точностью до копеек');
  const [rub,cents='']=text.split('.');return Number(rub)*100+Number(cents.padEnd(2,'0'));
}
document.addEventListener('submit',async event=>{
  const form=event.target.closest('[data-form]');if(!form)return;event.preventDefault();if(busy)return;
  const data=Object.fromEntries(new FormData(form));setBusy(true);const submit=form.querySelector('button');if(submit)submit.disabled=true;
  try {
    switch(form.dataset.form){
      case 'search':await catalog(data.q,data.category);break;
      case 'add-item':case 'quantity':await api('/cart/items',{method:'PUT',body:JSON.stringify({product_id:Number(form.dataset.id),quantity:data.quantity})});newSubmission();await updateHeader();if(form.dataset.form==='quantity')await showCart();message('Количество сохранено в заявке.');break;
      case 'login':case 'register':state=await api('/auth/'+form.dataset.form,{method:'POST',body:JSON.stringify(data)});await updateHeader();location.hash='#/cart';break;
      case 'checkout':{const o=await api('/orders',{method:'POST',body:JSON.stringify({...data,consent:!!data.consent,submission_key:submissionKey})});newSubmission();location.hash='#/order/'+o.id;break;}
      case 'quote':{const items=form.dataset.products.split(',').map(id=>({product_id:Number(id),unit_price_kopeks:kopeks(data['price-'+id])}));await api('/admin/orders/'+form.dataset.id+'/quote',{method:'POST',body:JSON.stringify({items})});await orders(true);message('Расчёт сохранён. Покупатель может перейти к учебной оплате.');break;}
      case 'product':{const body=JSON.stringify({...data,active:!!data.active});await api('/admin/products'+(form.dataset.id?'/'+form.dataset.id:''),{method:form.dataset.id?'PUT':'POST',body});await adminProducts();message('Материал сохранён.');break;}
    }
  }catch(error){message(error.message,true,error.fields);}
  finally{setBusy(false);if(submit)submit.disabled=false;}
});
document.addEventListener('click',async event=>{
  const target=event.target.closest('[data-action],#logout');if(!target||busy)return;setBusy(true);target.disabled=true;
  try {
    const action=target.dataset.action,id=target.dataset.id;
    if(target.id==='logout'){state=await api('/auth/logout',{method:'POST'});location.hash='#/';await render();}
    if(action==='remove'){await api('/cart/items/'+id,{method:'DELETE'});newSubmission();await showCart();await updateHeader();message('Материал удалён из заявки.');}
    if(action==='cancel'){await api('/orders/'+id+'/cancel',{method:'POST'});await orderPage(id);message('Заявка отменена.');}
    if(action==='pay'){const p=await api('/orders/'+id+'/payments',{method:'POST',body:JSON.stringify({idempotency_key:idkey()})});location.hash='#/payment/'+id+'/'+p.id;}
    if(action==='simulate'){await api('/payments/'+id+'/simulate',{method:'POST',body:JSON.stringify({result:target.dataset.result})});location.hash='#/order/'+target.dataset.order;}
    if(action==='status'){await api('/admin/orders/'+id+'/status',{method:'POST',body:JSON.stringify({status:target.dataset.status})});await orders(true);message('Статус заказа обновлён.');}
  }catch(error){message(error.message,true,error.fields);}
  finally{setBusy(false);target.disabled=false;}
});
window.addEventListener('hashchange',render);
(async()=>{try{state=await api('/session');await render();}catch(error){view.innerHTML='<h1>Сервис недоступен</h1><p>Проверьте, запущен ли локальный сервер, и обновите страницу.</p>';}})();
