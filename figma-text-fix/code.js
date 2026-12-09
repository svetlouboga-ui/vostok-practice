'use strict';
const normalize=s=>String(s).replace(/\s+/g,' ').trim();
const allText=n=>n.findAll(x=>x.type==='TEXT');
const sentence='Ассортимент, стоимость и сроки уточняются при согласовании.';
async function run(){
 const page=figma.currentPage;
 if(page.name!=='УП · Итоговый прототип')throw Error('Откройте страницу «УП · Итоговый прототип».');
 const frames=page.children.filter(n=>n.type==='FRAME');
 if(frames.length!==45)throw Error('Ожидалось 45 экранов. Изменения не начаты.');
 const home=frames.find(n=>n.name==='01 Главная'),order=frames.find(n=>n.name==='08 Как заказать');
 if(!home||!order)throw Error('Не найдены главная и порядок заказа.');
 const heading=allText(home).filter(t=>normalize(t.characters)==='Каталог продукции');
 const homeSteps=allText(home).filter(t=>normalize(t.characters)===sentence);
 const orderSteps=allText(order).filter(t=>normalize(t.characters)===sentence);
 if(heading.length!==1||homeSteps.length!==1||orderSteps.length!==1)throw Error('Не найдены ровно три ожидаемые подписи. Изменения не начаты.');
 const fonts=new Map();
 for(const t of [...heading,...homeSteps,...orderSteps])for(const f of t.getRangeAllFontNames(0,t.characters.length))fonts.set(JSON.stringify(f),f);
 for(const f of fonts.values())await figma.loadFontAsync(f);
 const title=heading[0];title.textAutoResize='HEIGHT';title.characters='Каталог продукции';title.resize(360,Math.max(39,title.height));
 if(title.parent.type==='FRAME')title.parent.resize(360,Math.max(39,title.height));
 for(const [owner,original] of [[home,homeSteps[0]],[order,orderSteps[0]]]){
  let t=original,ancestor=t.parent,instance=null;
  while(ancestor&&ancestor!==owner){if(ancestor.type==='INSTANCE'){instance=ancestor;break;}ancestor=ancestor.parent;}
  // Detach only the small step block, leaving shared headers and all navigation intact.
  if(instance){
   if(instance.width>600||instance.height>300)throw Error('Неожиданный размер блока шага.');
   const block=instance.detachInstance();
   const candidates=allText(block).filter(n=>normalize(n.characters)===sentence);
   if(candidates.length!==1)throw Error('Подпись шага после отсоединения не найдена.');
   t=candidates[0];
  }
  t.textAutoResize='HEIGHT';t.characters='Ассортимент, стоимость и сроки\nуточняются при согласовании.';t.resize(360,Math.max(52,t.height));
  if(t.parent.type==='FRAME')t.parent.resize(360,Math.max(52,t.height));
 }
 figma.showUI('<style>body{font:16px Arial;padding:20px;line-height:1.5}</style><h2>Три подписи исправлены</h2><p>Заголовок каталога размещён в одну строку. Два пояснения о согласовании перенесены в пределах колонок.</p><p>Экраны и переходы сохранены.</p>',{width:470,height:250});
}
run().catch(e=>figma.closePlugin('Подписи не исправлены: '+(e&&e.message?e.message:String(e))));
