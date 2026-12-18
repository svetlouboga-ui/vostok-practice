"""Браузерный проход реального приложения ПП. Снимки создаёт Chromium.
Запускать из распакованного комплекта с Python >= 3.12 и Playwright.
Рабочая БД пользователя не используется. Банковских операций нет.
"""
from pathlib import Path
from datetime import datetime, timezone
import json, os, re, secrets, socket, sys, tempfile, threading, time, traceback, zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import uvicorn
from playwright.sync_api import sync_playwright, expect
from vostok.app import create_app
from vostok.db import initialize, transaction
from vostok.security import create_user

OUT = ROOT / 'docs' / 'testing' / ('browser-run-' + datetime.now().strftime('%Y%m%d-%H%M%S'))
OUT.mkdir(exist_ok=False)
report = {'method': 'Chromium, actual DOM/CSS and real FastAPI/SQLite; temporary database',
          'started_at_utc': datetime.now(timezone.utc).isoformat(),
          'checks': [], 'screenshots': [], 'page_errors': [], 'status': 'running',
          'mobile_note': 'Viewport emulation 390x844; not a physical phone test.'}

def passed(title):
    report['checks'].append({'step': len(report['checks']) + 1, 'title': title, 'status': 'passed'})
    print('OK:', title, flush=True)

def shot(page, name, caption):
    page.evaluate('document.fonts.ready')
    page.screenshot(path=str(OUT / (name + '.png')), full_page=True, animations='disabled')
    report['screenshots'].append({'file': name + '.png', 'caption': caption, 'url': page.url,
                                  'viewport': page.viewport_size})

def route(page, base, path, heading):
    page.goto(base + '/#/' + path)
    expect(page.locator('#view h1')).to_have_text(heading)
    expect(page.locator('#view h1')).to_be_visible()

def no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Горизонтальная обрезка страницы'

def run():
    with tempfile.TemporaryDirectory(prefix='vostok-browser-') as tmp:
        db = Path(tmp) / 'visual.sqlite3'
        initialize(db)
        password = secrets.token_urlsafe(24)
        with transaction(db, True) as con:
            create_user(con, 'visual-admin@example.test', 'Тестовый администратор', password, 'admin')
        sock = socket.socket()
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(('127.0.0.1', 0))
        base = 'http://127.0.0.1:' + str(sock.getsockname()[1])
        server = uvicorn.Server(uvicorn.Config(create_app(db), log_level='warning'))
        thread = threading.Thread(target=server.run, kwargs={'sockets': [sock]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 15
            while not server.started:
                if time.monotonic() > deadline:
                    raise RuntimeError('Сервер не запустился')
                time.sleep(.03)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True, executable_path=os.getenv('CHROMIUM_EXECUTABLE'), args=['--disable-dev-shm-usage'])
                report['browser_version'] = browser.version
                report['desktop_viewport'] = {'width': 1366, 'height': 900}
                buyer = browser.new_context(viewport={'width': 1366, 'height': 900}, locale='ru-RU')
                admin_context = browser.new_context(viewport={'width': 1366, 'height': 900}, locale='ru-RU')
                page = buyer.new_page()
                admin = admin_context.new_page()
                for pg in (page, admin):
                    pg.on('pageerror', lambda error: report['page_errors'].append(str(error)))
                    pg.set_default_timeout(15000)
                try:
                    route(page, base, '', 'Материалыдля вашегопроекта')
                    expect(page.locator('#cart-count')).to_have_text('0')
                    no_overflow(page)
                    shot(page, '01-home', 'Главная страница работающей реализации ПП')
                    passed('Главная страница, нулевой счётчик и отсутствие горизонтальной обрезки')

                    page.get_by_role('link', name='Каталог', exact=True).first.click()
                    expect(page.locator('#view h1')).to_have_text('Каталог материалов')
                    expect(page.locator('.card')).to_have_count(6)
                    shot(page, '02-catalog', 'Каталог: шесть групп продукции')
                    links = page.locator('.card-art').evaluate_all('(els) => els.map(e => ({href:e.getAttribute("href"),name:e.getAttribute("aria-label")}))')
                    for item in links:
                        route(page, base, item['href'][2:], item['name'])
                        expect(page.locator('form[data-form="add-item"]')).to_be_visible()
                        assert page.locator('.product-art img').evaluate('(e) => e.complete && e.naturalWidth > 0')
                        passed('Карточка материала: ' + item['name'])

                    route(page, base, 'catalog', 'Каталог материалов')
                    page.get_by_label('Поиск по каталогу').fill('плитка')
                    page.locator('select[name="category"]').select_option(label='Благоустройство')
                    page.get_by_role('button', name='Найти', exact=True).click()
                    expect(page.locator('.card')).to_have_count(1)
                    expect(page.locator('.card h3')).to_have_text('Тротуарная плитка')
                    shot(page, '03-search', 'Поиск и фильтрация: тротуарная плитка')
                    passed('Совместная работа поиска и категории')
                    page.get_by_label('Поиск по каталогу').fill('нет-такого-материала')
                    page.get_by_role('button', name='Найти', exact=True).click()
                    expect(page.get_by_role('heading', name='Материалы не найдены')).to_be_visible()
                    shot(page, '04-empty-search', 'Сообщение при отсутствии результатов поиска')
                    passed('Пустой результат поиска и пояснение пользователю')

                    route(page, base, 'product/3', 'Тротуарная плитка')
                    page.get_by_label('Количество, м²').fill('2')
                    page.get_by_role('button', name='Добавить в заявку').click()
                    expect(page.locator('#cart-count')).to_have_text('1')
                    shot(page, '05-product', 'Карточка плитки: добавление 2 м² в заявку')
                    page.get_by_role('link', name='Открыть заявку', exact=True).click()
                    expect(page.locator('#view h1')).to_have_text('Заявка на расчёт')
                    page.get_by_label('Количество', exact=True).fill('3')
                    page.get_by_role('button', name='Сохранить', exact=True).click()
                    expect(page.get_by_label('Количество', exact=True)).to_have_value('3')
                    page.get_by_role('button', name='Удалить', exact=True).click()
                    expect(page.get_by_role('heading', name='В заявке пока нет материалов')).to_be_visible()
                    expect(page.locator('#cart-count')).to_have_text('0')
                    shot(page, '06-empty-cart', 'Заявка после удаления материала')
                    passed('Изменение количества и удаление материала')
                    route(page, base, 'product/3', 'Тротуарная плитка')
                    page.get_by_role('button', name='Добавить в заявку').click()
                    expect(page.locator('#cart-count')).to_have_text('1')
                    route(page, base, 'cart', 'Заявка на расчёт')
                    shot(page, '07-cart', 'Заявка на расчёт: 2 м² плитки')
                    page.get_by_role('link', name='Перейти к оформлению').click()
                    expect(page.get_by_role('heading', name='Вход в аккаунт')).to_be_visible()
                    passed('Неавторизованный пользователь направлен к входу')
                    page.get_by_role('link', name='Зарегистрироваться', exact=True).click()
                    expect(page.get_by_role('heading', name='Создать аккаунт')).to_be_visible()
                    page.get_by_label('Имя', exact=True).fill('Тестовый покупатель')
                    page.get_by_label('Электронная почта', exact=True).fill('visual-buyer@example.test')
                    page.locator('input[name="password"]').fill(password)
                    page.get_by_role('button', name='Зарегистрироваться', exact=True).click()
                    expect(page.locator('#view h1')).to_have_text('Заявка на расчёт')
                    expect(page.get_by_label('Количество', exact=True)).to_have_value('2')
                    passed('Регистрация через интерфейс сохраняет корзину')

                    page.get_by_role('link', name='Перейти к оформлению').click()
                    expect(page.locator('#view h1')).to_have_text('Получить расчёт стоимости')
                    page.get_by_label('Телефон *', exact=True).fill('123')
                    page.get_by_role('checkbox').check()
                    page.get_by_role('button', name='Отправить заявку').click()
                    expect(page.locator('#notice')).to_contain_text('Введите российский номер')
                    shot(page, '08-form-error', 'Ошибка валидации телефона при оформлении')
                    passed('Ошибочный телефон отклонён; форма остаётся доступна')
                    page.get_by_label('Телефон *', exact=True).fill('+7 900 000-00-00')
                    page.locator('select[name="delivery"]').select_option('delivery')
                    page.get_by_role('button', name='Отправить заявку').click()
                    expect(page.locator('#notice')).to_contain_text('Для доставки укажите адрес')
                    passed('Для доставки требуется адрес')
                    page.locator('select[name="delivery"]').select_option('pickup')
                    expect(page.locator('#notice')).to_be_hidden()
                    passed('Изменение ошибочного поля убирает устаревшее сообщение')
                    page.get_by_label('Комментарий').fill('Автоматический браузерный тест. Тестовые данные.')
                    shot(page, '09-filled-form', 'Заполненная форма перед отправкой; тестовые контактные данные')
                    page.get_by_role('button', name='Отправить заявку').click()
                    expect(page.locator('.status.awaiting_quote')).to_be_visible()
                    order_url = page.url
                    expect(page.locator('#cart-count')).to_have_text('0')
                    shot(page, '10-created-order', 'Заявка сохранена в БД и ожидает расчёта')
                    passed('Создание заявки, очистка корзины и статус ожидания расчёта')

                    route(admin, base, 'login', 'Вход в аккаунт')
                    admin.get_by_label('Электронная почта').fill('visual-admin@example.test')
                    admin.locator('input[name="password"]').fill(password)
                    admin.get_by_role('button', name='Войти', exact=True).click()
                    expect(admin.locator('#view h1')).to_have_text('Заявка на расчёт')
                    admin.get_by_role('link', name='Управление', exact=True).click()
                    expect(admin.locator('#view h1')).to_have_text('Заявки покупателей')
                    admin.get_by_label('Цена, ₽').fill('750')
                    admin.get_by_role('button', name='Сохранить расчёт').click()
                    expect(admin.locator('.status.awaiting_payment')).to_be_visible()
                    shot(admin, '11-admin-quote', 'Администратор: расчёт тестовой цены 750 ₽/м², итог 1500 ₽')
                    passed('Вход администратора и сохранение расчёта')
                    page.reload()
                    expect(page.locator('.status.awaiting_payment')).to_be_visible()
                    expect(page.locator('.total')).to_contain_text(re.compile(r'1[\s\u00a0\u202f]?500[,.]00'))
                    shot(page, '12-buyer-quote', 'Покупатель видит рассчитанную сумму своей заявки')
                    page.get_by_role('button', name='Перейти к учебной оплате').click()
                    expect(page.locator('#view h1')).to_have_text('Учебная оплата')
                    shot(page, '13-sandbox', 'Локальный имитатор оплаты; банковских операций нет')
                    page.get_by_role('button', name='Отказ оплаты', exact=True).click()
                    expect(page.locator('.status.failed')).to_be_visible()
                    expect(page.get_by_role('button', name='Перейти к учебной оплате')).to_be_visible()
                    shot(page, '14-declined', 'Отказ учебной оплаты; доступен повтор')
                    passed('Отказ локального платежа сохраняет возможность повтора')
                    page.get_by_role('button', name='Перейти к учебной оплате').click()
                    expect(page.get_by_role('button', name='Успешная оплата')).to_be_visible()
                    page.get_by_role('button', name='Успешная оплата', exact=True).click()
                    expect(page.locator('.status.paid')).to_be_visible()
                    shot(page, '15-paid', 'Успешная учебная оплата связана с той же заявкой')
                    passed('Повтор оплаты успешно меняет статус заявки')
                    admin.reload()
                    expect(admin.get_by_role('button', name='Взять в работу')).to_be_visible()
                    admin.get_by_role('button', name='Взять в работу').click()
                    expect(admin.locator('.status.processing')).to_be_visible()
                    admin.get_by_role('button', name='Завершить заказ').click()
                    expect(admin.locator('.status.completed')).to_be_visible()
                    page.reload()
                    expect(page.locator('.status.completed')).to_be_visible()
                    shot(page, '16-completed', 'Завершённый заказ в личном кабинете покупателя')
                    passed('Обработка администратором отражается у покупателя')

                    route(page, base, 'orders', 'Мои заявки')
                    expect(page.locator('#view article')).to_have_count(1)
                    route(page, base, 'admin', 'Не удалось открыть страницу')
                    expect(page.locator('#view')).to_contain_text('Требуются права администратора')
                    passed('Покупателю запрещён доступ в админ-панель')
                    route(admin, base, 'admin/products', 'Материалы каталога')
                    expect(admin.locator('form[data-form="product"]')).to_have_count(7)
                    passed('Администратор видит редактор каталога')

                    page.set_viewport_size({'width': 390, 'height': 844})
                    for path, title, name in [('catalog', 'Каталог материалов', '17-mobile-catalog'),
                                              ('product/3', 'Тротуарная плитка', '18-mobile-product'),
                                              (order_url.split('#/')[1], None, '19-mobile-result')]:
                        page.goto(base + '/#/' + path)
                        if title:
                            expect(page.locator('#view h1')).to_have_text(title)
                        else:
                            expect(page.locator('.status.completed')).to_be_visible()
                        no_overflow(page)
                        for table in page.locator('.table-scroll').all():
                            assert table.evaluate('(el) => el.scrollWidth <= el.clientWidth + 1'), 'Таблица обрезана на узком экране'
                        shot(page, name, 'Эмуляция области просмотра 390×844: ' + path.split('/')[0])
                    passed('Мобильная ширина: каталог, карточка и результат без горизонтальной обрезки')
                    page.set_viewport_size({'width': 1366, 'height': 900})
                    route(page, base, 'catalog', 'Каталог материалов')
                    page.get_by_label('Поиск по каталогу').focus()
                    page.keyboard.type('плитка')
                    page.keyboard.press('Tab')
                    assert page.locator('select[name="category"]').evaluate('(el) => el === document.activeElement')
                    page.keyboard.press('Tab')
                    page.keyboard.press('Enter')
                    expect(page.locator('.card')).to_have_count(1)
                    passed('Поиск с клавиатуры: ввод, Tab и Enter')

                    route(page, base, 'product/3', 'Тротуарная плитка')
                    cdp = buyer.new_cdp_session(page)
                    cdp.send('Network.enable')
                    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 300, 'downloadThroughput': -1, 'uploadThroughput': -1})
                    page.get_by_role('button', name='Добавить в заявку').click()
                    expect(page.get_by_role('button', name='Добавить в заявку')).to_be_disabled()
                    expect(page.locator('#cart-count')).to_have_text('1')
                    expect(page.get_by_role('button', name='Добавить в заявку')).to_be_enabled()
                    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 0, 'downloadThroughput': -1, 'uploadThroughput': -1})
                    cdp.detach()
                    passed('При задержке сети 300 мс кнопки блокируются до завершения запроса')
                    route(page, base, 'cart', 'Заявка на расчёт')
                    page.get_by_role('link', name='Перейти к оформлению').click()
                    expect(page.locator('#view h1')).to_have_text('Получить расчёт стоимости')
                    page.get_by_label('Телефон *', exact=True).fill('+7 900 000-00-00')
                    page.get_by_role('checkbox').check()
                    page.get_by_role('button', name='Отправить заявку').click()
                    expect(page.locator('.status.awaiting_quote')).to_be_visible()
                    page.get_by_role('button', name='Отменить заявку', exact=True).click()
                    expect(page.locator('.status.cancelled')).to_be_visible()
                    shot(page, '20-cancelled', 'Отмена отдельной тестовой заявки до расчёта')
                    passed('Отмена новой заявки через интерфейс')

                    route(admin, base, 'admin/products', 'Материалы каталога')
                    new = admin.locator('form[data-form="product"]').first
                    new.locator('input[name="name"]').fill('Тестовый материал')
                    new.locator('input[name="slug"]').fill('browser-test')
                    new.locator('textarea[name="description"]').fill('Материал для проверки редактора в браузере.')
                    new.get_by_role('button', name='Добавить материал').click()
                    expect(admin.locator('form[data-form="product"]')).to_have_count(8)
                    added = admin.locator('form[data-form="product"][data-id="7"]')
                    added.locator('input[name="active"]').uncheck()
                    added.get_by_role('button', name='Сохранить материал').click()
                    expect(admin.locator('#notice')).to_contain_text('Материал сохранён')
                    route(page, base, 'catalog', 'Каталог материалов')
                    expect(page.locator('.card')).to_have_count(6)
                    passed('Администратор создаёт и скрывает материал; публичный каталог обновляется')

                    port = sock.getsockname()[1]
                    server.should_exit = True
                    thread.join(timeout=10)
                    assert not thread.is_alive(), 'Не удалось остановить сервер перед перезапуском'
                    sock.close()
                    sock = socket.socket()
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    sock.bind(('127.0.0.1', port))
                    server = uvicorn.Server(uvicorn.Config(create_app(db), log_level='warning'))
                    thread = threading.Thread(target=server.run, kwargs={'sockets': [sock]}, daemon=True)
                    thread.start()
                    deadline = time.monotonic() + 15
                    while not server.started:
                        if time.monotonic() > deadline:
                            raise RuntimeError('Сервер не запустился повторно')
                        time.sleep(.03)
                    page.goto(order_url)
                    expect(page.locator('.status.completed')).to_be_visible()
                    passed('После перезапуска сервера сохраняются сессия и завершённый заказ')
                    page.get_by_role('button', name='Выйти', exact=True).click()
                    expect(page.locator('#account-link')).to_have_text('Войти')
                    page.goto(base + '/#/orders')
                    expect(page.get_by_role('heading', name='Вход в аккаунт')).to_be_visible()
                    passed('Выход из аккаунта закрывает личные заявки')
                    browser.close()
                except Exception:
                    try:
                        shot(page, 'failure-screen', 'Экран в момент остановки проверки')
                    except Exception:
                        pass
                    raise
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            sock.close()

try:
    run()
    if report['page_errors']:
        raise RuntimeError('В браузере есть необработанные JavaScript-ошибки')
    report['status'] = 'passed'
except Exception as error:
    report['status'] = 'failed'
    report['error'] = str(error)
    (OUT / 'error.txt').write_text(traceback.format_exc(), encoding='utf-8')
    print('Проверка остановлена:', error, flush=True)
finally:
    report['finished_at_utc'] = datetime.now(timezone.utc).isoformat()
    (OUT / 'browser-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    archive = ROOT / 'Результат_браузерной_проверки.zip'
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as output:
        for file in sorted(OUT.iterdir()):
            output.write(file, file.name)
    print('Архив результата:', archive, flush=True)
    print('Статус:', report['status'], flush=True)
sys.exit(0 if report['status'] == 'passed' else 1)
