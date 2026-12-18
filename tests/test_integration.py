"""Проверки взаимодействия HTTP API, SQLite и платёжного имитатора."""
import json
import shutil
import sqlite3
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from vostok.app import create_app
from vostok.db import initialize,transaction,now
from vostok.security import password_hash,password_check,COOKIE

ROOT=Path(__file__).resolve().parents[1]
PASSWORD='Local-test-only-2026!'

class IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.seed=tempfile.TemporaryDirectory();cls.seed_db=Path(cls.seed.name)/'seed.sqlite3';initialize(cls.seed_db)
        hashed=password_hash(PASSWORD)
        with transaction(cls.seed_db,True) as con:
            for email,name,role in [('admin@example.test','Администратор','admin'),('buyer@example.test','Покупатель','customer'),('other@example.test','Другой покупатель','customer')]:
                con.execute('INSERT INTO users(email,name,password_hash,role,created_at) VALUES(?,?,?,?,?)',(email,name,hashed,role,now()))

    @classmethod
    def tearDownClass(cls):cls.seed.cleanup()

    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.db=Path(self.tmp.name)/'test.sqlite3';shutil.copyfile(self.seed_db,self.db)
        self.app=create_app(self.db);self.client=TestClient(self.app);self.client.__enter__()
        self.csrf=self.client.get('/api/session').json()['csrf_token']
        self.extra=[]

    def tearDown(self):
        for client in self.extra:client.__exit__(None,None,None)
        self.client.__exit__(None,None,None);self.tmp.cleanup()

    def call(self,method,path,data=None,client=None,csrf=None):
        return (client or self.client).request(method,'/api'+path,json=data,headers={'X-CSRF-Token':csrf or self.csrf})

    def login(self,client=None,email='buyer@example.test'):
        c=client or self.client;token=c.get('/api/session').json()['csrf_token']
        r=self.call('POST','/auth/login',{'email':email,'password':PASSWORD},c,token);self.assertEqual(r.status_code,200,r.text)
        if c is self.client:self.csrf=r.json()['csrf_token']
        return r.json()['csrf_token']

    def admin(self):
        c=TestClient(self.app);c.__enter__();self.extra.append(c);return c,self.login(c,'admin@example.test')

    def item(self,pid=3,quantity='2'):
        r=self.call('PUT','/cart/items',{'product_id':pid,'quantity':quantity});self.assertEqual(r.status_code,200,r.text);return r.json()

    def order(self,key='test-order-0001'):
        payload={'name':'Тестовый покупатель','phone':'+7 900 000-00-00','delivery':'pickup','consent':True,'submission_key':key}
        r=self.call('POST','/orders',payload);self.assertEqual(r.status_code,201,r.text);return r.json()

    def ready(self):self.login();self.item();return self.order()

    def quoted(self):
        o=self.ready();a,t=self.admin();r=self.call('POST',f"/admin/orders/{o['id']}/quote",{'items':[{'product_id':3,'unit_price_kopeks':75000}]},a,t);self.assertEqual(r.status_code,200,r.text);return r.json(),a,t

    def payment(self,oid,key='test-payment-0001'):
        r=self.call('POST',f'/orders/{oid}/payments',{'idempotency_key':key});self.assertEqual(r.status_code,201,r.text);return r.json()

    def test_01_catalog_search_filter(self):
        self.assertEqual(len(self.client.get('/api/products').json()['items']),6)
        rows=self.client.get('/api/products',params={'q':'плитка','category':'Благоустройство'}).json()['items']
        self.assertEqual([p['id'] for p in rows],[3])
        self.assertEqual(self.client.get('/api/products?q=несуществующий').json()['items'],[])

    def test_02_cart_session_isolation(self):
        self.item();other=TestClient(self.app);other.__enter__();self.extra.append(other);other.get('/api/session')
        self.assertEqual(other.get('/api/cart').json()['count'],0)

    def test_03_cart_update_delete(self):
        self.item(quantity='2.125');r=self.item(quantity='4.5');self.assertEqual(r['items'][0]['quantity'],'4.5')
        self.assertEqual(self.call('DELETE','/cart/items/3').json()['count'],0)

    def test_04_invalid_quantities(self):
        for value in ['0','-1','1.0001','100001','NaN','Infinity']:
            with self.subTest(value=value):self.assertEqual(self.call('PUT','/cart/items',{'product_id':3,'quantity':value}).status_code,422)
        self.assertEqual(self.call('PUT','/cart/items',{'product_id':1,'quantity':'1.5'}).status_code,422)

    def test_05_missing_product(self):
        self.assertEqual(self.call('PUT','/cart/items',{'product_id':9999,'quantity':'2'}).status_code,404)

    def test_06_csrf(self):
        r=self.client.put('/api/cart/items',json={'product_id':3,'quantity':'2'});self.assertEqual(r.status_code,403)

    def test_07_registration_no_privilege_escalation(self):
        data={'email':'new@example.test','password':PASSWORD,'name':'Новый пользователь','role':'admin'}
        self.assertEqual(self.call('POST','/auth/register',data).status_code,422)
        data.pop('role');r=self.call('POST','/auth/register',data);self.assertEqual(r.status_code,201)
        self.assertEqual(r.json()['user']['role'],'customer')
        with transaction(self.db) as con:
            stored=con.execute('SELECT password_hash FROM users WHERE email=?',(data['email'],)).fetchone()[0]
        self.assertNotEqual(stored,PASSWORD);self.assertTrue(password_check(PASSWORD,stored))

    def test_08_session_rotation_retains_cart(self):
        self.item();old=self.client.cookies[COOKIE];self.login()
        self.assertNotEqual(self.client.cookies[COOKIE],old);self.assertEqual(self.client.get('/api/cart').json()['count'],1)
        with transaction(self.db) as con:self.assertEqual(con.execute('SELECT COUNT(*) FROM sessions').fetchone()[0],1)

    def test_09_login_rate_limit(self):
        data={'email':'buyer@example.test','password':'wrong-password-123'}
        for _ in range(5):self.assertEqual(self.call('POST','/auth/login',data).status_code,401)
        self.assertEqual(self.call('POST','/auth/login',data).status_code,429)

    def test_10_customer_cannot_access_admin(self):
        self.login();self.assertEqual(self.client.get('/api/admin/orders').status_code,403)

    def test_11_anonymous_cannot_checkout(self):
        self.item();data={'name':'Тест','phone':'+79000000000','delivery':'pickup','consent':True,'submission_key':'anonymous-01'}
        self.assertEqual(self.call('POST','/orders',data).status_code,401)

    def test_12_empty_cart_rejected(self):
        self.login();data={'name':'Тест','phone':'+79000000000','delivery':'pickup','consent':True,'submission_key':'empty-cart-01'}
        self.assertEqual(self.call('POST','/orders',data).status_code,409)

    def test_13_validation_preserves_cart_and_db(self):
        self.login();self.item();data={'name':'Тест','phone':'123','delivery':'delivery','address':'','consent':False,'submission_key':'invalid-form-01'}
        r=self.call('POST','/orders',data);self.assertEqual(r.status_code,422);self.assertIn('fields',r.json()['error'])
        phone_error=next(e for e in r.json()['error']['fields'] if e['field']=='phone')
        self.assertIn('Введите российский номер',phone_error['message'])
        with transaction(self.db) as con:self.assertEqual(con.execute('SELECT COUNT(*) FROM orders').fetchone()[0],0)
        self.assertEqual(self.client.get('/api/cart').json()['count'],1)

    def test_14_checkout_idempotency(self):
        self.login();self.item();one=self.order();two=self.order();self.assertEqual(one['id'],two['id'])
        self.assertEqual(self.client.get('/api/cart').json()['count'],0)
        self.assertEqual(one['items'][0]['quantity_milli'],2000)

    def test_15_foreign_order_hidden(self):
        o=self.ready();other=TestClient(self.app);other.__enter__();self.extra.append(other);self.login(other,'other@example.test')
        self.assertEqual(other.get('/api/orders/'+str(o['id'])).status_code,404)

    def test_16_payment_before_quote_denied(self):
        o=self.ready();self.assertEqual(self.call('POST',f"/orders/{o['id']}/payments",{'idempotency_key':'too-early-01'}).status_code,409)

    def test_17_quote_is_server_calculated(self):
        o,a,t=self.quoted();self.assertEqual(o['total_kopeks'],150000)
        self.assertEqual(self.call('POST',f"/orders/{o['id']}/payments",{'idempotency_key':'tamper-price-01','amount_kopeks':1}).status_code,422)

    def test_18_quote_missing_duplicate_negative(self):
        o=self.ready();a,t=self.admin()
        for items in [[{'product_id':1,'unit_price_kopeks':200}],[{'product_id':3,'unit_price_kopeks':200}]*2,[{'product_id':3,'unit_price_kopeks':-10}]]:
            with self.subTest(items=items):self.assertEqual(self.call('POST',f"/admin/orders/{o['id']}/quote",{'items':items},a,t).status_code,422)
        with transaction(self.db) as con:self.assertIsNone(con.execute('SELECT total_kopeks FROM orders').fetchone()[0])

    def test_19_success_replay_cannot_double_pay(self):
        o,_,_=self.quoted();p=self.payment(o['id']);same=self.payment(o['id']);self.assertEqual(p['id'],same['id'])
        for _ in range(2):self.assertEqual(self.call('POST',f"/payments/{p['id']}/simulate",{'result':'succeeded'}).status_code,200)
        order=self.client.get('/api/orders/'+str(o['id'])).json();self.assertEqual(order['status'],'paid')
        with transaction(self.db) as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM audit_log WHERE event='sandbox_payment_succeeded'").fetchone()[0],1)
        self.assertEqual(self.call('POST',f"/payments/{p['id']}/simulate",{'result':'failed'}).status_code,409)

    def test_20_decline_then_retry(self):
        o,_,_=self.quoted();p=self.payment(o['id']);self.call('POST',f"/payments/{p['id']}/simulate",{'result':'failed'})
        self.assertEqual(self.client.get('/api/orders/'+str(o['id'])).json()['status'],'awaiting_payment')
        second=self.payment(o['id'],'retry-payment-02');self.assertNotEqual(p['id'],second['id'])
        self.assertEqual(self.call('POST',f"/payments/{second['id']}/simulate",{'result':'succeeded'}).status_code,200)

    def test_21_pending_payment_freezes_quote(self):
        o,a,t=self.quoted();self.payment(o['id'])
        self.assertEqual(self.call('POST',f"/admin/orders/{o['id']}/quote",{'items':[{'product_id':3,'unit_price_kopeks':80000}]},a,t).status_code,409)

    def test_22_cancel_invalidates_payment(self):
        o,_,_=self.quoted();p=self.payment(o['id']);self.assertEqual(self.call('POST',f"/orders/{o['id']}/cancel").status_code,200)
        self.assertEqual(self.call('POST',f"/payments/{p['id']}/simulate",{'result':'succeeded'}).status_code,409)

    def test_23_admin_fulfilment_state_machine(self):
        o,a,t=self.quoted()
        self.assertEqual(self.call('POST',f"/admin/orders/{o['id']}/status",{'status':'completed'},a,t).status_code,409)
        p=self.payment(o['id']);self.call('POST',f"/payments/{p['id']}/simulate",{'result':'succeeded'})
        for target in ['processing','completed']:
            self.assertEqual(self.call('POST',f"/admin/orders/{o['id']}/status",{'status':target},a,t).json()['status'],target)
        self.assertGreaterEqual(len(a.get(f"/api/admin/orders/{o['id']}/events").json()['items']),5)

    def test_24_catalog_admin_and_order_snapshot(self):
        o=self.ready();a,t=self.admin();p=a.get('/api/admin/products').json()['items'][2]
        p['name']='Новое название плитки';p['active']=False;p.pop('id')
        self.assertEqual(self.call('PUT','/admin/products/3',p,a,t).status_code,200)
        self.assertEqual(len(self.client.get('/api/products').json()['items']),5)
        self.assertEqual(self.client.get('/api/orders/'+str(o['id'])).json()['items'][0]['name'],'Тротуарная плитка')

    def test_25_catalog_change_rechecked_at_checkout(self):
        self.login();self.item(quantity='2.125');a,t=self.admin();p=a.get('/api/admin/products').json()['items'][2];p['unit']='шт';p.pop('id')
        self.call('PUT','/admin/products/3',p,a,t)
        data={'name':'Тест','phone':'+79000000000','delivery':'pickup','consent':True,'submission_key':'changed-unit-01'}
        self.assertEqual(self.call('POST','/orders',data).status_code,409)

    def test_26_data_persists_in_new_application(self):
        o=self.ready();new_app=create_app(self.db)
        with TestClient(new_app) as c:
            self.login(c);self.assertEqual(c.get('/api/orders/'+str(o['id'])).json()['number'],o['number'])

    def test_27_fk_and_integrity(self):
        with transaction(self.db) as con:
            self.assertEqual(con.execute('PRAGMA foreign_keys').fetchone()[0],1)
            self.assertEqual(con.execute('PRAGMA integrity_check').fetchone()[0],'ok')
        with self.assertRaises(sqlite3.IntegrityError):
            with transaction(self.db,True) as con:con.execute("INSERT INTO cart_items(session_hash,product_id,quantity_milli) VALUES('missing',3,1000)")

    def test_28_sql_injection_is_data(self):
        result=self.client.get('/api/products',params={'q':"'; DROP TABLE products; --"})
        self.assertEqual(result.status_code,200);self.assertEqual(len(self.client.get('/api/products').json()['items']),6)

    def test_29_cookie_and_response_headers(self):
        c=TestClient(self.app)
        with c:
            r=c.get('/api/session');cookie=r.headers['set-cookie'].lower()
            self.assertIn('httponly',cookie);self.assertIn('samesite=lax',cookie)
            self.assertEqual(r.headers['cache-control'],'no-store')
            self.assertEqual(c.get('/').headers['x-frame-options'],'DENY')

    def test_30_logout_and_expired_session(self):
        self.login();old=self.client.cookies[COOKIE];self.call('POST','/auth/logout')
        self.assertNotEqual(old,self.client.cookies[COOKIE]);self.assertEqual(self.client.get('/api/orders').status_code,401)
        with transaction(self.db,True) as con:con.execute('UPDATE sessions SET expires_at=0')
        self.assertEqual(self.client.get('/api/cart').status_code,401)
        self.assertEqual(self.client.get('/api/session').status_code,200)

    def test_31_parallel_payment_results_are_idempotent(self):
        o,_,_=self.quoted();p=self.payment(o['id']);cookie=self.client.cookies[COOKIE]
        def pay(_):
            with TestClient(self.app) as c:
                c.cookies.set(COOKIE,cookie)
                return c.post(f"/api/payments/{p['id']}/simulate",json={'result':'succeeded'},headers={'X-CSRF-Token':self.csrf}).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:self.assertEqual(list(pool.map(pay,[1,2])),[200,200])
        with transaction(self.db) as con:self.assertEqual(con.execute("SELECT COUNT(*) FROM audit_log WHERE event='sandbox_payment_succeeded'").fetchone()[0],1)

    def test_32_full_flow_and_json_artifacts(self):
        self.login();self.item();o=self.order();a,t=self.admin()
        calculated=self.call('POST',f"/admin/orders/{o['id']}/quote",{'items':[{'product_id':3,'unit_price_kopeks':75000}]},a,t).json()
        p=self.payment(o['id']);paid=self.call('POST',f"/payments/{p['id']}/simulate",{'result':'succeeded'}).json()
        final=self.call('POST',f"/admin/orders/{o['id']}/status",{'status':'processing'},a,t).json()
        final=self.call('POST',f"/admin/orders/{o['id']}/status",{'status':'completed'},a,t).json()
        self.assertEqual(final['status'],'completed');self.assertEqual(final['total_kopeks'],150000)
        artifact={'source':'Actual TestClient execution; fictional fixture data; sandbox payment only','catalog_response':self.client.get('/api/products?q=плитка').json(),'created_order':o,'quoted_order':calculated,'created_payment':{k:v for k,v in p.items() if k!='idempotency_key'},'payment_result':{k:v for k,v in paid.items() if k!='idempotency_key'},'completed_order':final,'events':a.get(f"/api/admin/orders/{o['id']}/events").json()}
        dest=ROOT/'docs/examples';dest.mkdir(parents=True,exist_ok=True);(dest/'integration-flow.json').write_text(json.dumps(artifact,ensure_ascii=False,indent=2))

    def test_33_interface_assets_are_served(self):
        response=self.client.get('/')
        self.assertEqual(response.status_code,200)
        self.assertIn('/static/app.js',response.text)
        self.assertIn('/static/style.css',response.text)
        for file in ['app.js','style.css','products/foundation.svg','products/wall.svg','products/paving.svg','products/curb.svg','products/slab.svg','products/ring.svg']:
            with self.subTest(file=file):self.assertEqual(self.client.get('/static/'+file).status_code,200)

if __name__=='__main__':unittest.main(verbosity=2)
