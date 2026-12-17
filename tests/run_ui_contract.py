"""Реальное выполнение обработчиков app.js с временной SQLite и HTTP API.
Не является проверкой визуальной вёрстки в браузере. Нужен Node.js >= 20.
"""
import json,os,shutil,socket,subprocess,sys,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
import uvicorn
from vostok.app import create_app
from vostok.db import initialize,transaction
from vostok.security import create_user

node=os.getenv('CODEX_PRIMARY_RUNTIME_NODE') or shutil.which('node')
if not node:raise SystemExit('Для дополнительной проверки JavaScript нужен Node.js >= 20. Базовые 33 теста запускаются отдельно.')
temporary=ROOT/'.test-tmp';temporary.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=temporary) as temp:
    db=Path(temp)/'ui.sqlite3';initialize(db)
    with transaction(db,True) as con:
        create_user(con,'ui-admin@example.test','Тестовый администратор','Local-test-only-2026!','admin')
    sock=socket.socket();sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    server=uvicorn.Server(uvicorn.Config(create_app(db),log_level='error',lifespan='on'))
    thread=threading.Thread(target=server.run,kwargs={'sockets':[sock]},daemon=True);thread.start()
    deadline=time.monotonic()+10
    while not server.started:
        if time.monotonic()>deadline:raise RuntimeError('Локальный сервер не запустился')
        time.sleep(.02)
    try:
        result=subprocess.run([node,str(ROOT/'tests/ui_contract.mjs'),f'http://127.0.0.1:{port}'],check=False,timeout=45)
    finally:
        server.should_exit=True;thread.join(timeout=5);sock.close()
    if result.returncode:raise SystemExit(result.returncode)
temporary.rmdir()
