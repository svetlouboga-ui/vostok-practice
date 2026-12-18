"""HTTP API интегрированной системы и раздача пользовательского интерфейса."""
from contextlib import asynccontextmanager
from pathlib import Path
import os,secrets,sqlite3,time
from fastapi import FastAPI,HTTPException,Request,Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse,JSONResponse
from fastapi.staticfiles import StaticFiles
from .db import initialize,transaction,now,audit
from .models import Registration,Credentials,CartItem,OrderInput,Quote,PaymentInput,Simulation,StatusInput,ProductInput
from .security import session,new_session,require,create_user,password_check,login_bucket,COOKIE
from .orders import cart,owned_order,order_data,apply_quote
from .payments import start_payment,simulate

ROOT=Path(__file__).resolve().parent.parent

def create_app(db_path=None,secure_cookie=False):
    path=str(db_path or os.getenv('VOSTOK_DB',ROOT/'instance/vostok.sqlite3'))
    secure_cookie=secure_cookie or os.getenv('VOSTOK_SECURE_COOKIE')=='1'
    @asynccontextmanager
    async def lifespan(app):
        initialize(path)
        yield
    app=FastAPI(title='Восток: интеграция модулей',version='1.0.0',lifespan=lifespan)
    app.state.db_path=path

    @app.middleware('http')
    async def headers(request,call_next):
        response=await call_next(request)
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['X-Frame-Options']='DENY'
        response.headers['Referrer-Policy']='same-origin'
        if request.url.path.startswith('/api/'):
            response.headers['Cache-Control']='no-store'
        elif request.url.path=='/':
            response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid(request,exc):
        def description(error):
            kind=error['type'];context=error.get('ctx',{})
            if 'phone' in error['loc']:
                return 'Введите российский номер из 11 цифр, начиная с +7 или 8'
            if kind=='string_too_short':return f"Введите не менее {context['min_length']} символов"
            if kind=='string_too_long':return f"Введите не более {context['max_length']} символов"
            if kind=='missing':return 'Заполните обязательное поле'
            if kind=='literal_error':return 'Выберите допустимое значение'
            if kind=='extra_forbidden':return 'Передано лишнее поле'
            if kind in {'int_type','int_parsing','decimal_parsing','decimal_type'}:return 'Укажите корректное число'
            if kind in {'greater_than','greater_than_equal'}:return 'Укажите положительное значение'
            if kind in {'less_than','less_than_equal'}:return 'Значение превышает допустимый предел'
            if kind in {'string_pattern_mismatch','decimal_max_digits','decimal_max_places'}:return 'Проверьте формат значения'
            return error['msg'].removeprefix('Value error, ')
        errors=[{'field':'.'.join(str(x) for x in e['loc'] if x!='body'),'message':description(e)} for e in exc.errors()]
        return JSONResponse(status_code=422,content={'error':{'code':'validation_error','message':'Проверьте заполнение полей','fields':errors}})

    @app.exception_handler(HTTPException)
    async def http_error(request,exc):
        return JSONResponse(status_code=exc.status_code,content={'error':{'code':f'http_{exc.status_code}','message':str(exc.detail)}})

    @app.get('/api/session')
    def get_session(request:Request,response:Response):
        with transaction(path,True) as con:
            con.execute('DELETE FROM sessions WHERE expires_at<=?',(int(time.time()),))
            s=session(con,request)
            if not s:
                sid,csrf=new_session(con,response,secure=secure_cookie)
                return {'csrf_token':csrf,'user':None}
            user={k:s[k] for k in ['name','email','role']} if s['user_id'] else None
            if user:user['id']=s['user_id']
            return {'csrf_token':s['csrf'],'user':user}

    @app.post('/api/auth/register',status_code=201)
    def register(data:Registration,request:Request,response:Response):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True)
            if s['user_id']:raise HTTPException(409,'Сначала выйдите из текущего аккаунта')
            if con.execute('SELECT 1 FROM users WHERE email=?',(data.email,)).fetchone():raise HTTPException(409,'Этот адрес уже зарегистрирован')
            uid=create_user(con,data.email,data.name,data.password)
            _,csrf=new_session(con,response,uid,s,secure_cookie)
            return {'csrf_token':csrf,'user':{'id':uid,'name':data.name,'email':data.email,'role':'customer'}}

    @app.post('/api/auth/login')
    def login(data:Credentials,request:Request,response:Response):
        # Попытки фиксируются отдельной транзакцией, чтобы отказ не откатил счётчик.
        with transaction(path,True) as con:
            require(con,request,csrf=True)
            bucket=login_bucket(request,data.email);stamp=int(time.time())
            con.execute('DELETE FROM auth_attempts WHERE attempted_at<?',(stamp-900,))
            attempts=con.execute('SELECT COUNT(*) FROM auth_attempts WHERE bucket=?',(bucket,)).fetchone()[0]
            if attempts>=5:raise HTTPException(429,'Слишком много попыток. Повторите через 15 минут.')
            con.execute('INSERT INTO auth_attempts(bucket,attempted_at) VALUES(?,?)',(bucket,stamp))
        with transaction(path,True) as con:
            s=require(con,request,csrf=True)
            u=con.execute('SELECT * FROM users WHERE email=?',(data.email,)).fetchone()
            if not u or not password_check(data.password,u['password_hash']):raise HTTPException(401,'Неверная почта или пароль')
            con.execute('DELETE FROM auth_attempts WHERE bucket=?',(bucket,))
            _,csrf=new_session(con,response,u['id'],s,secure_cookie)
            return {'csrf_token':csrf,'user':{k:u[k] for k in ['id','name','email','role']}}

    @app.post('/api/auth/logout')
    def logout(request:Request,response:Response):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True)
            con.execute('DELETE FROM sessions WHERE token_hash=?',(s['token_hash'],))
            _,csrf=new_session(con,response,secure=secure_cookie)
            return {'csrf_token':csrf,'user':None}

    @app.get('/api/products')
    def products(q:str='',category:str=''):
        if len(q)>100 or len(category)>40:raise HTTPException(422,'Слишком длинный поисковый запрос')
        with transaction(path) as con:
            rows=con.execute('SELECT * FROM products WHERE active=1 AND (name LIKE ? OR description LIKE ?) AND (?=\'\' OR category=?) ORDER BY id',('%'+q+'%','%'+q+'%',category,category)).fetchall()
            return {'items':[dict(r) for r in rows]}

    @app.get('/api/cart')
    def get_cart(request:Request):
        with transaction(path) as con:return cart(con,require(con,request)['token_hash'])

    @app.put('/api/cart/items')
    def put_item(data:CartItem,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True);p=con.execute('SELECT * FROM products WHERE id=? AND active=1',(data.product_id,)).fetchone()
            if not p:raise HTTPException(404,'Материал не найден или недоступен')
            if p['unit']=='шт' and data.quantity!=data.quantity.to_integral_value():raise HTTPException(422,'Для штучного товара укажите целое количество')
            con.execute('INSERT INTO cart_items(session_hash,product_id,quantity_milli) VALUES(?,?,?) ON CONFLICT(session_hash,product_id) DO UPDATE SET quantity_milli=excluded.quantity_milli',(s['token_hash'],data.product_id,int(data.quantity*1000)))
            return cart(con,s['token_hash'])

    @app.delete('/api/cart/items/{product_id}')
    def delete_item(product_id:int,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True)
            con.execute('DELETE FROM cart_items WHERE session_hash=? AND product_id=?',(s['token_hash'],product_id))
            return cart(con,s['token_hash'])

    @app.post('/api/orders',status_code=201)
    def checkout(data:OrderInput,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True,login=True)
            old=con.execute('SELECT * FROM orders WHERE user_id=? AND submission_key=?',(s['user_id'],data.submission_key)).fetchone()
            if old:return order_data(con,old)
            items=con.execute('SELECT p.*,c.quantity_milli FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.session_hash=?',(s['token_hash'],)).fetchall()
            if not items:raise HTTPException(409,'Добавьте материалы в заявку')
            if any(not r['active'] for r in items):raise HTTPException(409,'Один из материалов недоступен. Удалите его из заявки.')
            if any(r['unit']=='шт' and r['quantity_milli']%1000 for r in items):
                raise HTTPException(409,'Единица материала изменилась. Уточните количество в заявке.')
            stamp=now();number='V-'+secrets.token_hex(5).upper()
            cur=con.execute("INSERT INTO orders(number,user_id,submission_key,customer_name,phone,organization,delivery,address,comment,consent,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,1,'awaiting_quote',?,?)",(number,s['user_id'],data.submission_key,data.name,data.phone,data.organization,data.delivery,data.address,data.comment,stamp,stamp))
            oid=cur.lastrowid
            con.executemany('INSERT INTO order_items(order_id,product_id,name,unit,quantity_milli) VALUES(?,?,?,?,?)',[(oid,r['id'],r['name'],r['unit'],r['quantity_milli']) for r in items])
            con.execute('DELETE FROM cart_items WHERE session_hash=?',(s['token_hash'],));audit(con,s['user_id'],oid,'request_created')
            return order_data(con,owned_order(con,oid,s['user_id']))

    @app.get('/api/orders')
    def my_orders(request:Request):
        with transaction(path) as con:
            s=require(con,request,login=True)
            return {'items':[order_data(con,o) for o in con.execute('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC',(s['user_id'],))]}

    @app.get('/api/orders/{oid}')
    def my_order(oid:int,request:Request):
        with transaction(path) as con:
            s=require(con,request,login=True);return order_data(con,owned_order(con,oid,s['user_id']))

    @app.post('/api/orders/{oid}/cancel')
    def cancel(oid:int,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True,login=True);o=owned_order(con,oid,s['user_id'])
            if o['status'] not in ('awaiting_quote','awaiting_payment'):raise HTTPException(409,'Отмена недоступна в текущем статусе')
            con.execute("UPDATE orders SET status='cancelled',updated_at=? WHERE id=?",(now(),oid))
            con.execute("UPDATE payments SET status='cancelled',updated_at=? WHERE order_id=? AND status='pending'",(now(),oid));audit(con,s['user_id'],oid,'request_cancelled')
            return order_data(con,owned_order(con,oid,s['user_id']))

    @app.post('/api/orders/{oid}/payments',status_code=201)
    def payment(oid:int,data:PaymentInput,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True,login=True);return start_payment(con,owned_order(con,oid,s['user_id']),data.idempotency_key,s['user_id'])

    @app.post('/api/payments/{pid}/simulate')
    def payment_result(pid:str,data:Simulation,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True,login=True)
            p=con.execute('SELECT * FROM payments WHERE id=?',(pid,)).fetchone()
            if not p:raise HTTPException(404,'Попытка оплаты не найдена')
            o=owned_order(con,p['order_id'],s['user_id'])
            return simulate(con,p,o,data.result,s['user_id'])

    @app.get('/api/admin/orders')
    def admin_orders(request:Request):
        with transaction(path) as con:
            require(con,request,admin=True)
            return {'items':[order_data(con,o) for o in con.execute('SELECT * FROM orders ORDER BY id DESC')]}

    @app.post('/api/admin/orders/{oid}/quote')
    def quote(oid:int,data:Quote,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True,admin=True);o=owned_order(con,oid,s['user_id'],True)
            apply_quote(con,o,data,s['user_id'])
            return order_data(con,owned_order(con,oid,s['user_id'],True))

    @app.post('/api/admin/orders/{oid}/status')
    def change_status(oid:int,data:StatusInput,request:Request):
        with transaction(path,True) as con:
            s=require(con,request,csrf=True,admin=True);o=owned_order(con,oid,s['user_id'],True)
            expected={'paid':'processing','processing':'completed'}
            if expected.get(o['status'])!=data.status:raise HTTPException(409,'Недопустимый переход статуса')
            con.execute('UPDATE orders SET status=?,updated_at=? WHERE id=?',(data.status,now(),oid));audit(con,s['user_id'],oid,'status_'+data.status)
            return order_data(con,owned_order(con,oid,s['user_id'],True))

    @app.get('/api/admin/products')
    def admin_products(request:Request):
        with transaction(path) as con:
            require(con,request,admin=True);return {'items':[dict(p) for p in con.execute('SELECT * FROM products ORDER BY id')]}

    @app.post('/api/admin/products',status_code=201)
    def add_product(data:ProductInput,request:Request):
        with transaction(path,True) as con:
            require(con,request,csrf=True,admin=True)
            if con.execute('SELECT 1 FROM products WHERE slug=?',(data.slug,)).fetchone():raise HTTPException(409,'Такой код материала уже существует')
            cur=con.execute('INSERT INTO products(slug,name,category,description,unit,active) VALUES(?,?,?,?,?,?)',(data.slug,data.name,data.category,data.description,data.unit,int(data.active)))
            return dict(con.execute('SELECT * FROM products WHERE id=?',(cur.lastrowid,)).fetchone())

    @app.put('/api/admin/products/{pid}')
    def edit_product(pid:int,data:ProductInput,request:Request):
        with transaction(path,True) as con:
            require(con,request,csrf=True,admin=True)
            if not con.execute('SELECT 1 FROM products WHERE id=?',(pid,)).fetchone():raise HTTPException(404,'Материал не найден')
            if con.execute('SELECT 1 FROM products WHERE slug=? AND id<>?',(data.slug,pid)).fetchone():raise HTTPException(409,'Такой код материала уже существует')
            con.execute('UPDATE products SET slug=?,name=?,category=?,description=?,unit=?,active=? WHERE id=?',(data.slug,data.name,data.category,data.description,data.unit,int(data.active),pid))
            return dict(con.execute('SELECT * FROM products WHERE id=?',(pid,)).fetchone())

    @app.get('/api/admin/orders/{oid}/events')
    def events(oid:int,request:Request):
        with transaction(path) as con:
            s=require(con,request,admin=True);owned_order(con,oid,s['user_id'],True)
            return {'items':[dict(e) for e in con.execute('SELECT id,event,actor_id,created_at FROM audit_log WHERE order_id=? ORDER BY id',(oid,))]}

    app.mount('/static',StaticFiles(directory=ROOT/'static'),name='static')
    @app.get('/',include_in_schema=False)
    def index():return FileResponse(ROOT/'static/index.html')
    return app

app=create_app()
