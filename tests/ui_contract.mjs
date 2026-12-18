/* Проверка настоящего static/app.js с HTTP API. DOM — минимальный тестовый
   адаптер; визуальный рендеринг и нативная валидация браузера не проверяются. */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const root=path.resolve(import.meta.dirname,'..');
const base=process.argv[2];
const rows=[], trace=[];
const tick=()=>new Promise(r=>setTimeout(r,5));
function client(label) {
  const nodes=new Map(),events={},winEvents={},storage=new Map();let cookie='',inFlight=0;
  const node=id=>nodes.get(id)||nodes.set(id,{hidden:true,_text:'',get textContent(){return this._text;},set textContent(v){this._text=String(v);},innerHTML:'',href:'',className:'',focus(){this.focused=true;}}).get(id);
  const document={querySelector:node,querySelectorAll(){return [...nodes.values()];},addEventListener(name,fn){events[name]=fn;}};
  const context=vm.createContext({document,window:{scrollTo(){},addEventListener(name,fn){winEvents[name]=fn;}},location:{hash:''},crypto:webcrypto,Intl,console,
    sessionStorage:{getItem(k){return storage.get(k)||null;},setItem(k,v){storage.set(k,String(v));}},
    FormData:class {constructor(form){this.data=Object.entries(form.fields);} [Symbol.iterator](){return this.data[Symbol.iterator]();}},
    fetch:async(relative,options={})=>{
      inFlight++;try {const response=await fetch(base+relative,{...options,headers:{...options.headers,...(cookie?{Cookie:cookie}:{})}});
        const next=response.headers.get('set-cookie');if(next)cookie=next.split(';')[0];
        trace.push({client:label,method:options.method||'GET',path:relative.split('?')[0],status:response.status});
        return response;
      } finally {inFlight--;}
    }
  });
  vm.runInContext(fs.readFileSync(path.join(root,'static/app.js'),'utf8'),context,{filename:'static/app.js'});
  return {node,context,
    async ready(){for(let i=0;i<500;i++){if(!inFlight&&node('#view').innerHTML.includes('Материалы')&&node('#cart-count').textContent!=='')return;await tick();}throw Error('Инициализация интерфейса не завершилась');},
    async route(hash){context.location.hash=hash;await winEvents.hashchange();},
    async submit(kind,fields={},dataset={}){const form={dataset:{form:kind,...dataset},fields,querySelector(){return {disabled:false};}};await events.submit({target:{closest(){return form;}},preventDefault(){}});},
    async click(action,dataset={}){const target={dataset:{action,...dataset},disabled:false};await events.click({target:{closest(){return target;}}});},
    async request(p,opts={}){context.__p=p;context.__opts=opts;return vm.runInContext('api(__p,__opts)',context);},
    html(){return node('#view').innerHTML;},message(){return node('#notice').innerHTML;}
  };
}
async function test(name,fn){await fn();rows.push({name,status:'passed'});}
const buyer=client('buyer'),admin=client('admin');
await Promise.all([buyer.ready(),admin.ready()]);
await test('Начальная страница и нулевой счётчик',async()=>{assert.match(buyer.html(),/Каталог продукции/);assert.equal(buyer.node('#cart-count').textContent,'0');});
await test('Поиск и фильтр через обработчик формы',async()=>{await buyer.submit('search',{q:'плитка',category:'Благоустройство'});assert.match(buyer.html(),/Тротуарная плитка/);assert.doesNotMatch(buyer.html(),/Блоки фундаментные/);});
await test('Пустой результат поиска',async()=>{await buyer.submit('search',{q:'zzzz-never',category:''});assert.match(buyer.html(),/Материалы не найдены/);});
await test('Карточка и добавление 2 м²',async()=>{await buyer.route('#/product/3');assert.match(buyer.html(),/step="0.001"/);await buyer.submit('add-item',{quantity:'2'},{id:'3'});assert.equal(buyer.node('#cart-count').textContent,'1');assert.match(buyer.message(),/Количество сохранено/);});
await test('Изменение количества и удаление',async()=>{await buyer.submit('quantity',{quantity:'3.5'},{id:'3'});assert.match(buyer.html(),/value="3.5"/);await buyer.click('remove',{id:'3'});assert.match(buyer.html(),/пока нет материалов/);assert.equal(buyer.node('#cart-count').textContent,'0');});
await test('Корзина сохраняется после регистрации',async()=>{await buyer.submit('add-item',{quantity:'2'},{id:'3'});await buyer.submit('register',{name:'Тестовый покупатель',email:'ui-buyer@example.test',password:'Local-test-only-2026!'});await buyer.route('#/cart');assert.match(buyer.html(),/Тротуарная плитка/);assert.equal(buyer.node('#account-link').textContent,'Тестовый покупатель');assert.equal(buyer.node('#admin-link').hidden,true);});
await test('Форма показывает контактные поля',async()=>{await buyer.route('#/checkout');for(const name of ['phone','name','delivery','address','consent'])assert.match(buyer.html(),new RegExp('name="'+name+'"'));});
const form={name:'Тестовый покупатель',phone:'+79000000000',organization:'',delivery:'pickup',address:'',comment:'',consent:'on'};
await test('Ошибка телефона от API отображается в интерфейсе',async()=>{await buyer.submit('checkout',{...form,phone:'123'});assert.match(buyer.message(),/Проверьте заполнение полей/);assert.match(buyer.message(),/Телефон/);assert.match(buyer.message(),/Введите российский номер/);assert.doesNotMatch(buyer.message(),/String should/);assert.equal((await buyer.request('/cart')).count,1);});
await test('Для доставки требуется адрес',async()=>{await buyer.submit('checkout',{...form,delivery:'delivery'});assert.match(buyer.message(),/Для доставки укажите адрес/);assert.equal((await buyer.request('/orders')).items.length,0);});
let oid;
await test('Оформление и открытие одной сохранённой заявки',async()=>{await buyer.submit('checkout',form);oid=Number(buyer.context.location.hash.split('/').at(-1));assert.ok(oid>0);await buyer.route('#/order/'+oid);assert.match(buyer.html(),/Ожидает расчёта/);assert.match(buyer.html(),/Тротуарная плитка/);assert.equal((await buyer.request('/cart')).count,0);});
await test('Вход администратора и расчёт 1500 рублей',async()=>{await admin.submit('login',{email:'ui-admin@example.test',password:'Local-test-only-2026!'});await admin.route('#/admin');assert.equal(admin.node('#admin-link').hidden,false);await admin.submit('quote',{'price-3':'750'},{id:String(oid),products:'3'});const o=await buyer.request('/orders/'+oid);assert.equal(o.total_kopeks,150000);assert.match(admin.message(),/Расчёт сохранён/);});
await test('Отказ оплаты сохраняет возможность повторить',async()=>{await buyer.route('#/order/'+oid);await buyer.click('pay',{id:String(oid)});const pid=buyer.context.location.hash.split('/').at(-1);await buyer.route(buyer.context.location.hash);assert.match(buyer.html(),/Без списания денег/);await buyer.click('simulate',{id:pid,order:String(oid),result:'failed'});await buyer.route('#/order/'+oid);assert.match(buyer.html(),/Отклонено/);assert.equal((await buyer.request('/orders/'+oid)).status,'awaiting_payment');});
await test('Повторная попытка успешно оплачивается',async()=>{await buyer.click('pay',{id:String(oid)});const pid=buyer.context.location.hash.split('/').at(-1);await buyer.click('simulate',{id:pid,order:String(oid),result:'succeeded'});await buyer.route('#/order/'+oid);assert.match(buyer.html(),/Учебная оплата зафиксирована/);assert.equal((await buyer.request('/orders/'+oid)).status,'paid');});
await test('Администратор завершает заказ, покупатель видит результат',async()=>{await admin.click('status',{id:String(oid),status:'processing'});assert.match(admin.html(),/В работе/);await admin.click('status',{id:String(oid),status:'completed'});await buyer.route('#/order/'+oid);assert.match(buyer.html(),/Завершено/);assert.equal((await buyer.request('/orders/'+oid)).status,'completed');});
await test('Покупателю запрещён административный экран',async()=>{await buyer.route('#/admin');assert.match(buyer.html(),/Требуются права администратора/);});
await test('Штучная единица задаёт целый шаг ввода',async()=>{await buyer.route('#/product/1');assert.match(buyer.html(),/step="1"/);assert.match(buyer.html(),/min="1"/);});
const result={method:'Actual static/app.js in Node V8 VM, minimal DOM adapter, real loopback HTTP API and temporary SQLite. No browser rendering or screenshots.',tests_run:rows.length,failures:0,results:rows,http_trace:trace};
fs.writeFileSync(path.join(root,'docs/testing/ui-contract-results.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify({tests_run:rows.length,failures:0,http_requests:trace.length}));
