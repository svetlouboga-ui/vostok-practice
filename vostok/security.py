"""Хеширование паролей, серверные сессии, CSRF и проверка ролей."""
import hashlib
import hmac
import secrets
import time
from fastapi import HTTPException
from .db import now

COOKIE='vostok_session'
ROUNDS=600000
LIFETIME=8*60*60

def password_hash(password):
    salt=secrets.token_hex(16)
    digest=hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(salt),ROUNDS)
    return f'pbkdf2_sha256${ROUNDS}${salt}${digest.hex()}'

def password_check(password, stored):
    try:
        algorithm,rounds,salt,digest=stored.split('$')
        if algorithm!='pbkdf2_sha256':return False
        test=hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(salt),int(rounds)).hex()
        return hmac.compare_digest(test,digest)
    except (ValueError,TypeError):return False

def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()

def session(con,request):
    raw=request.cookies.get(COOKIE,'')
    if not raw:return None
    return con.execute('SELECT s.*,u.name,u.email,u.role FROM sessions s LEFT JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires_at>?',(token_hash(raw),int(time.time()))).fetchone()

def new_session(con,response,user_id=None,old=None,secure=False):
    raw=secrets.token_urlsafe(32);hashed=token_hash(raw);csrf=secrets.token_urlsafe(32)
    con.execute('INSERT INTO sessions(token_hash,user_id,csrf,expires_at) VALUES(?,?,?,?)',(hashed,user_id,csrf,int(time.time())+LIFETIME))
    if old:
        con.execute('UPDATE cart_items SET session_hash=? WHERE session_hash=?',(hashed,old['token_hash']))
        con.execute('DELETE FROM sessions WHERE token_hash=?',(old['token_hash'],))
    response.set_cookie(COOKIE,raw,max_age=LIFETIME,httponly=True,secure=secure,samesite='lax',path='/')
    return hashed,csrf

def require(con,request,csrf=False,login=False,admin=False):
    s=session(con,request)
    if not s:raise HTTPException(401,'Сессия истекла. Обновите страницу.')
    if csrf and not hmac.compare_digest(request.headers.get('X-CSRF-Token',''),s['csrf']):
        raise HTTPException(403,'Недействительный защитный токен')
    if (login or admin) and not s['user_id']:raise HTTPException(401,'Войдите в личный кабинет')
    if admin and s['role']!='admin':raise HTTPException(403,'Требуются права администратора')
    return s

def create_user(con,email,name,password,role='customer'):
    cur=con.execute('INSERT INTO users(email,name,password_hash,role,created_at) VALUES(?,?,?,?,?)',(email.lower(),name,password_hash(password),role,now()))
    return cur.lastrowid

def login_bucket(request,email):
    peer=request.client.host if request.client else 'local'
    return hashlib.sha256((peer+'|'+email.lower()).encode()).hexdigest()
