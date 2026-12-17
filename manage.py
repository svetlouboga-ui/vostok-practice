"""Администрирование локальной установки без пароля в исходном коде."""
import argparse,getpass,os
from pathlib import Path
from vostok.db import initialize,transaction
from vostok.security import create_user
from vostok.models import Registration

def main():
    p=argparse.ArgumentParser(description='Подготовка системы «Восток»')
    p.add_argument('command',choices=['initdb','create-admin']);p.add_argument('email',nargs='?')
    args=p.parse_args();db=os.getenv('VOSTOK_DB',str(Path(__file__).parent/'instance/vostok.sqlite3'));initialize(db)
    if args.command=='initdb':print('База данных и каталог готовы.');return
    email=args.email or input('Почта администратора: ')
    password=getpass.getpass('Пароль (не менее 10 символов): ')
    if password!=getpass.getpass('Повторите пароль: '):p.error('Пароли не совпали')
    data=Registration(email=email,name='Администратор',password=password)
    with transaction(db,True) as con:
        if con.execute('SELECT 1 FROM users WHERE email=?',(data.email,)).fetchone():p.error('Пользователь с таким адресом уже существует')
        create_user(con,data.email,data.name,data.password,'admin')
    print('Администратор создан. Войдите в сайт с указанными данными.')

if __name__=='__main__':main()
