"""Подключения SQLite, транзакции и начальные данные каталога."""
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3

PRODUCTS = [
 ('foundation','Блоки фундаментные','Строительство','Бетонные блоки для устройства оснований. Размеры и исполнение уточняются по проекту.','шт'),
 ('wall','Камни стеновые','Строительство','Материалы для кладки стен и перегородок. Марка и требуемое количество согласуются при расчёте.','шт'),
 ('paving','Тротуарная плитка','Благоустройство','Плитка для пешеходных дорожек и площадок. Размер, рисунок и цвет уточняются при расчёте.','м²'),
 ('curb','Бордюры','Благоустройство','Бортовые камни для оформления дорожек и разделения покрытий.','шт'),
 ('slab','Плиты перекрытия','Строительство','Железобетонные изделия для перекрытий. Тип и размеры подбираются по спецификации.','шт'),
 ('ring','Кольца стеновые','Строительство','Железобетонные кольца для сборных сооружений. Диаметр и высота согласуются по проекту.','шт'),
]

def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')

def connect(path):
    con = sqlite3.connect(path, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute('PRAGMA foreign_keys=ON')
    con.execute('PRAGMA busy_timeout=10000')
    return con

@contextmanager
def transaction(path, write=False):
    con = connect(path)
    try:
        if write:
            con.execute('BEGIN IMMEDIATE')
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()

def initialize(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with transaction(path, True) as con:
        con.executescript(Path(__file__).with_name('schema.sql').read_text())
        con.executemany('INSERT OR IGNORE INTO products(slug,name,category,description,unit) VALUES(?,?,?,?,?)', PRODUCTS)

def audit(con, actor, order, event):
    con.execute('INSERT INTO audit_log(actor_id,order_id,event,created_at) VALUES(?,?,?,?)', (actor,order,event,now()))
