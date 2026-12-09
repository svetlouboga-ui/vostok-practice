# Листинги вспомогательного плагина Figma

Источник: `figma-text-fix/code.js`. Ниже приведены фрагменты; изменены только отступы и переносы строк. Полный плагин выполняется в Figma.

## Д.1. Проверка страницы и состава экранов

```javascript
const page = figma.currentPage;
if (page.name !== 'УП · Итоговый прототип')
  throw Error('Откройте страницу «УП · Итоговый прототип».');
const frames = page.children.filter(n => n.type === 'FRAME');
if (frames.length !== 45)
  throw Error('Ожидалось 45 экранов. Изменения не начаты.');
const home = frames.find(n => n.name === '01 Главная'),
      order = frames.find(n => n.name === '08 Как заказать');
if (!home || !order)
  throw Error('Не найдены главная и порядок заказа.');
```

## Д.2. Загрузка шрифтов и правка заголовка

```javascript
const fonts = new Map();
for (const t of [...heading, ...homeSteps, ...orderSteps])
  for (const f of t.getRangeAllFontNames(0, t.characters.length))
    fonts.set(JSON.stringify(f), f);
for (const f of fonts.values()) await figma.loadFontAsync(f);
const title = heading[0];
title.textAutoResize = 'HEIGHT';
title.characters = 'Каталог продукции';
title.resize(360, Math.max(39, title.height));
if (title.parent.type === 'FRAME')
  title.parent.resize(360, Math.max(39, title.height));
```

